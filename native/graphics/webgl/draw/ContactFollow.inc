// Variant of the contact program for webShadowContactSun (see Contact.inc), made from the shipped text.
// Where the sun map covers a point, the map carries the shadow. The short ray then only closes the gap at the
// foot of things, as dark as the map: the old one reached 2.4 m in eight steps, which showed as dark bands.
// And where the sun reaches the ground, no ring: the wide corner shading keeps a fifth there, all of it in shade.
static char const followCover[]=R"SSAO(
float mapCover(vec3 pos){
 if(gTileParams.x<=0.)return 0.;
 vec4 p=vec4(pos,1.);
 vec3 q=vec3(dot(gTileU,p),dot(gTileV,p),dot(gTileZ,p));
 vec3 m=min(q,1.-q);
 return smoothstep(.01,.10,min(min(m.x,m.y),m.z));
}
// Is there anything between this point and the sun in the map, however close? The shadow itself keeps 5.5 cm away from
// surfaces, and the ray only has to fill that strip. A ray that just passes behind something thin finds nothing here.
float mapBlocks(vec3 pos, vec3 normal){
 vec4 p=vec4(pos,1.);
 vec3 q=vec3(dot(gTileU,p),dot(gTileV,p),dot(gTileZ,p));
 float facing=saturate(dot(normal,-gTileZ.xyz)/gTileParams.z),span=max(1.,gTileParams.w);
 vec2 grad=vec2(dot(normal,gTileU.xyz),dot(normal,gTileV.xyz))*(2304.*span*span*gTileParams.y*gTileParams.z/max(facing,.08));
 vec2 grid=q.xy/gTileParams.y,mid=floor(grid)+.5,t=grid-mid;
 float n=0.;
 for(int j=-1;j<2;++j)for(int i=-1;i<2;++i){
  vec2 o=vec2(float(i),float(j));
  vec2 w=max(vec2(0.),1.-abs(o-t)*.75);
  n=max(n,saturate(w.x*w.y*8.)*saturate((q.z+dot(grad,o-t)-.01*gTileParams.z-tileTap(vec4((mid+o)*gTileParams.y,0,0)).r)*8000.));
 }
 return n;
}
float directionalContact()SSAO";
static bool followSwap(std::string&s,char const*from,char const*to){
 std::string::size_type const at=s.find(from);
 if(at==std::string::npos||s.find(from,at+1)!=std::string::npos)return false;
 s.replace(at,std::strlen(from),to);return true;
}
// One step's hit test as shipped, and what replaces it: the place where the ray enters the surface, by halving the step
// four times. Before, each step threw its own shifted copy of an edge, and a ray that only passes behind a corner counted.
static char const followHit[]=R"SSAO(        if (z < 0.99999 && dot(delta, delta) > 1.0)
        {
            float dz = probe.z - linearizeDepth(z);
            float thickness = bias * 3.0 + 0.045 + travel * 0.17;
            float hit = smoothstep(bias, bias * 2.0, dz) *
                        (1.0 - smoothstep(thickness * 0.6, thickness, dz));
            hit *= saturate((edge - 0.5) * 0.125) * (1.0 - t * t * 0.8);
            occlusion = max(occlusion, hit);
        }
)SSAO";
static char const followEntry[]=R"SSAO(        float dz = probe.z - linearizeDepth(z);
        bool behind = z < 0.99999 && dot(delta, delta) > 1.0 && dz > bias;
        if (behind && front)
        {
            float a = t - stride, met = t, depth = dz;
            for (int half_ = 0; half_ < 4; ++half_)
            {
                float m = 0.5 * (a + met);
                vec3 at = pos + gSunView.xyz * (reach * m * (0.35 + 0.65 * m));
                float gap = at.z - linearizeDepth(sceneTap(vec4(0.5 + toUV * (at.xy / at.z), 0, 0)).r);
                if (gap > bias) { met = m; depth = gap; } else a = m;
            }
            float thickness = bias * 3.0 + 0.045 + reach * met * (0.35 + 0.65 * met) * 0.17;
            float hit = smoothstep(bias, bias * 2.0, dz) *
                        (1.0 - smoothstep(thickness * 0.6, thickness, depth));
            // Far behind the surface at the entry: perhaps the ray only passes behind something thin, such as a boot.
            // Then the map decides whether anything stands between this point and the sun.
            float close_ = bias + reach * (met - a) * 1.65 + 0.004 + pos.z * gProjRadiusInt.x * pixel.x * 4.0;
            float behind = smoothstep(close_, close_ + 0.012, depth) * cover;
            if (hit > 0.0 && behind > 0.0) hit *= 1.0 - behind * (1.0 - mapBlocks(pos, normal));
            hit *= saturate((edge - 0.5) * 0.125) * (1.0 - met * met * 0.8);
            occlusion = max(occlusion, hit);
        }
        front = !behind || dz < bias * 2.0; // a step that only just enters leaves the full count to the next one
)SSAO";
// Unchanged text when anything is not as expected.
static std::string followText(std::string const&shipped){
 std::string s(shipped);
 bool const ok=
  followSwap(s,"float directionalContact(vec2 uv, vec3 pos, vec3 normal)",(std::string(followCover)+"vec2 uv, vec3 pos, vec3 normal, float cover)").c_str())&&
  followSwap(s,"    float bias = 0.012 + pos.z * 0.0012;\n",
   "    float bias = 0.012 + pos.z * 0.0012;\n"
   "    reach = mix(reach, min(reach, 0.25 + 192.0*max(1.0,gTileParams.w)*gTileParams.y), cover);\n")&&
  followSwap(s,"    float occlusion = 0.0;\n","    float occlusion = 0.0;\n    bool front = true;\n")&&
  followSwap(s,"    for (int tap = 1; tap <= 8; ++tap)\n",
   "    // No sun map at all (rooms, night): the ray is all there is, and eight steps jump over a leg and leave shreds.\n"
   "    int taps = gTileParams.x > 0.0 ? 8 : 16;\n    float stride = 1.0 / float(taps);\n    for (int tap = 1; tap <= taps; ++tap)\n")&&
  followSwap(s,"float t = float(tap) * 0.125;","float t = float(tap) * stride;")&&
  followSwap(s,followHit,followEntry)&&
  followSwap(s,"occlusion * facing * clamp(gSunView.w, 0.0, 0.65);","occlusion * facing * mix(clamp(gSunView.w, 0.0, 0.65), gTileParams.x, cover);")&&
  followSwap(s,"    float shadow = 0.0;\n","    float shadow = 0.0;\n    float cover = mapCover(viewPos);\n")&&
  followSwap(s,"directionalContact(uv, viewPos, normal);","directionalContact(uv, viewPos, normal, cover);")&&
  followSwap(s,"    visibility = max(0.45,visibility*(1.0-shadow));\n",
   "    if (cover > 0.0)\n    {\n"
   "        float lit = saturate((dot(normal, gSunView.xyz) - 0.03) * 4.0) * (1.0 - saturate(shadow / gTileParams.x));\n"
   "        visibility = mix(visibility, 1.0, 0.8 * lit * cover * saturate(gTileParams.x * 2.5));\n    }\n"
   "    visibility = max(0.45,visibility*(1.0-shadow));\n");
 return ok?s:shipped;
}
