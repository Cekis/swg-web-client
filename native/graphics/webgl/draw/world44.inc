// Native exclusion and sampler role list from Direct3d9_StaticShaderData.cpp, 500d6803.
namespace World44 {
static unsigned level(int setting,bool available,float cap){
 if(setting<2||!available||!(cap>=2.f))return 1;
 unsigned n=16;while(n>1&&(n>unsigned(setting)||n>cap))n/=2;
 return n;
}
static bool candidate(bool shaderProgram,bool local,unsigned af,int small,int mip,int large){
 // Native VSPS only. The FFP path preserves its authored filters.
 return shaderProgram&&local&&af>1&&small==2&&mip==2&&large==2;
}
static int terrainBlendLayer(char const *name)
{
    static char const prefix[] = "shader/terrain_dot3_blend";
    if (!name || strncmp(name,prefix,sizeof(prefix)-1))
        return -1;
    char const *p = name + (sizeof(prefix)-1);
    if (*p < '0' || *p > '3' || (strcmp(p+1,".sht") && strcmp(p+1,"_spec.sht")))
        return -1;
    return *p - '0';
}



// Keep render resources out of the world filter. The older substring test
// mistook e.g. a radar mast, a TV face and Corellian towers for UI or sky.
static bool excludedWorldName(char const *path, bool surfaceMasks)
{
    char const *common[] = {"/ui", "/2d_", "/3d_vertex", "/pt_", "/sw_", "/must_explosion_glow",
        "/reticle", "/post_", "/smaa_", "/fxaa_", "/icon", "/font", "/hud", "cursor", "loading",
        "postprocess", "particle", "bloom", "lookup", "ng_lut", "effect/"};
    for (unsigned int i=0; i<sizeof(common)/sizeof(*common); ++i)
        if (strstr(path,common[i])) return true;
    if (!surfaceMasks)
        return strstr(path,"radar") || strstr(path,"sky_") || strstr(path,"cloud") ||
               strstr(path,"shadow") || strstr(path,"screen_");

    char const *base = strrchr(path,'/');
    base = base ? base+1 : path;
    char const *reserved[] = {"new_radar_blip","radar_","screen_","grad_sky","gradient_sky",
        "blue_sky","ig88_groundsky","sky_","cloud","must_steam_cloud","shadow",
        "frst_fern_shadow","postprocess","lut_"};
    for (unsigned int i=0; i<sizeof(reserved)/sizeof(*reserved); ++i)
        if (!strncmp(base,reserved[i],strlen(reserved[i]))) return true;
    return false;
}

// PERF-04 (PERF-CPU lane): the exclusion test is a pure function of the name and one start-up option, but it runs
// for two names on every texture bind (24 substring searches each; about 17 ms of a 4K Rori frame). Remember the
// answer per name. The slot is chosen by address only; the stored text is compared in full before it is used, so a
// recycled address or a colliding slot recomputes instead of returning another name's answer.
template<bool (*Test)(char const*,bool)> static bool excludedCached(char const *path, bool surfaceMasks)
{
    struct Entry { char const *key; unsigned char state; char text[119]; };
    static Entry entries[2048];
    uintptr_t const h = reinterpret_cast<uintptr_t>(path);
    Entry &e = entries[((h>>4) ^ (h>>15)) & 2047u];
    unsigned char const want = surfaceMasks ? 2 : 0;
    if (e.key==path && (e.state&2)==want && !strcmp(e.text,path)) return (e.state&1)!=0;
    bool const result = Test(path,surfaceMasks);
    size_t const length = strlen(path);
    if (length < sizeof(e.text))
    {
        memcpy(e.text,path,length+1);
        e.state = static_cast<unsigned char>(want | (result ? 1 : 0));
        e.key = path;
    }
    return result;
}

static bool worldTextureSlot(Tag tag, Texture const *texture, bool placeholder, bool global, char const *shaderName, bool surfaceMasks)
{
    if (placeholder || global || !texture || texture->isRenderTarget() || texture->isCubeMap() || texture->isVolumeMap() ||
        texture->getMipmapLevelCount() < 2 || !shaderName)
        return false;
    char const *name = texture->getName();
    if (!name || strncmp(name,"texture/",8)) return false;
    size_t const length = strlen(name);
    if (length <= 12 || strcmp(name + length - 4,".dds")) return false;

    switch (tag)
    {
        case TAG(E,M,I,S): case TAG(M,A,S,K): case TAG(H,U,E,B):
            if (!surfaceMasks) return false;
            break;
        case TAG(L,V,L,0): case TAG(L,V,L,1): case TAG(L,V,L,2): case TAG(L,V,L,3):
        case TAG(N,R,M,0): case TAG(N,R,M,1): case TAG(N,R,M,2): case TAG(N,R,M,3):
        case TAG(A,U,X,0): case TAG(A,U,X,1): case TAG(A,U,X,2): case TAG(A,U,X,3):
            if (terrainBlendLayer(shaderName) < 0) return false;
            break;
        case TAG(M,A,I,N): case TAG(N,R,M,L): case TAG(D,E,T,A): case TAG(S,P,E,C):
        case TAG(C,N,R,M): case TAG(D,T,L,A): case TAG(D,T,L,B): case TAG(D,I,R,T): case TAG(D,C,A,L):
            break;
        default: return false;
    }
    return !excludedCached<excludedWorldName>(name,surfaceMasks) && !excludedCached<excludedWorldName>(shaderName,surfaceMasks);
}

}
