// Pass 43 SSAO and caster spline, exact 8a1db25a shader lineage. Regenerate via transpile.py.
static char const vs[]=R"SSAO(#version 300 es
void main(){
 vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(2.*v-1.,0.,1.);
}
)SSAO";
static char const ps[]=R"SSAO(#version 300 es
precision highp float;
precision highp int;
uniform vec4 swgParams[9];
uniform highp sampler2D gSceneDepth;
uniform highp sampler2D gCasterDepth;
layout(location=0) out vec4 result;
vec4 sceneTap(vec4 v){return textureLod(gSceneDepth,vec2(v.x,1.-v.y),0.);}
vec4 tileTap(vec4 v){return textureLod(gCasterDepth,v.xy,0.);}
float saturate(float x){return clamp(x,0.,1.);}
vec3 saturate(vec3 x){return clamp(x,0.,1.);}
#define gTileU swgParams[5]
#define gTileV swgParams[6]
#define gTileZ swgParams[7]
#define gTileParams swgParams[8]
#define gInvResNearFar swgParams[0]
#define gProjRadiusInt swgParams[1]
#define gContrastParams swgParams[2]
#define gFadeMode swgParams[3]
#define gSunView swgParams[4]
const float kTwoPi = 6.2831853;
const vec4 kSamples[12] = vec4[12](
    vec4( 0.2300, 0.0000, 0.9732, 0.22),
    vec4(-0.2950, 0.2700, 0.9165, 0.28),
    vec4( 0.0440, -0.5020, 0.8637, 0.36),
    vec4( 0.3530, 0.4340, 0.8289, 0.46),
    vec4(-0.6290, -0.0730, 0.7740, 0.58),
    vec4( 0.5790, -0.3870, 0.7176, 0.72),
    vec4(-0.1860, 0.7310, 0.6565, 0.86),
    vec4(-0.3520, -0.7260, 0.5914, 1.00),
    vec4( 0.0000, 0.3400, 0.9404, 0.35),
    vec4( 0.4400, -0.2200, 0.8706, 0.55),
    vec4(-0.4600, -0.2800, 0.8427, 0.75),
    vec4( 0.2100, 0.6400, 0.7391, 1.00)
);
float linearizeDepth(float d)
{
    float n = gInvResNearFar.z;
    float f = gInvResNearFar.w;
    return (n * f) / max(f - d * (f - n), 1e-4);
}
vec3 reconstructViewPos(vec2 uv, float linearZ)
{
    vec2 ndc = vec2(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    return vec3(ndc.x * gProjRadiusInt.x * linearZ,
                  ndc.y * gProjRadiusInt.y * linearZ,
                  linearZ);
}
vec3 reconstructViewNormal(vec2 uv, vec3 centerPos)
{
    vec2 dx = vec2(gInvResNearFar.x, 0.0);
    vec2 dy = vec2(0.0, gInvResNearFar.y);
    vec4 raw;
    raw.x = sceneTap(vec4(uv-dx,0,0)).r;
    raw.y = sceneTap(vec4(uv-dy,0,0)).r;
    raw.z = sceneTap(vec4(uv+dx,0,0)).r;
    raw.w = sceneTap(vec4(uv+dy,0,0)).r;
    float ncp = gInvResNearFar.z;
    float fcp = gInvResNearFar.w;
    vec4 z = (ncp*fcp) / max(fcp-raw*(fcp-ncp),1e-4);
    vec2 back = centerPos.z-z.xy;
    vec2 ahead = z.zw-centerPos.z;
    bvec2 forward = lessThan(abs(ahead),abs(back));
    vec2 slope = mix(back,ahead,forward);
    vec2 sideZ = mix(z.xy,z.zw,forward);
    vec2 scale = gProjRadiusInt.xy*vec2(2,-2);
    vec3 ray = vec3((uv-0.5)*scale,1.0);
    vec2 stepXY = (gInvResNearFar.xy*scale)*sideZ;
    vec3 dPdx = ray*slope.x + vec3(stepXY.x,0,0);
    vec3 dPdy = ray*slope.y + vec3(0,stepXY.y,0);
    vec3 n = cross(dPdx, dPdy);
    float len2 = dot(n, n);
    float tolerance = max(1e-24,1e-8 * dot(dPdx,dPdx) * dot(dPdy,dPdy));
    return (len2 > tolerance) ? (n * inversesqrt(max(len2,tolerance))) : vec3(0.0, 0.0, -1.0);
}
float directionalContact(vec2 uv, vec3 pos, vec3 normal)
{
    float facing = saturate((dot(normal, gSunView.xyz) - 0.03) * 4.0);
    float reach = min(2.4, 0.36 + pos.z * 0.10) + clamp((pos.z-28.0)*0.073,0.0,24.0);
    float bias = 0.012 + pos.z * 0.0012;
    vec2 pixel = gInvResNearFar.xy;
    vec2 toUV = vec2(0.5, -0.5) / max(gProjRadiusInt.xy,1e-4);
    float occlusion = 0.0;
    
    for (int tap = 1; tap <= 8; ++tap)
    {
        float t = float(tap) * 0.125;
        float travel = reach * t * (0.35 + 0.65 * t);
        vec3 probe = pos + gSunView.xyz * travel;
        if (probe.z <= gInvResNearFar.z || probe.z >= gInvResNearFar.w)
            break;
        vec2 p = 0.5 + toUV * (probe.xy / probe.z);
        vec2 margin = min(p, 1.0 - p) / pixel;
        float edge = min(margin.x, margin.y);
        if (edge < 0.5)
            break;
        vec2 delta = (p - uv) / pixel;
        float z = sceneTap(vec4(p, 0, 0)).r;
        if (z < 0.99999 && dot(delta, delta) > 1.0)
        {
            float dz = probe.z - linearizeDepth(z);
            float thickness = bias * 3.0 + 0.045 + travel * 0.17;
            float hit = smoothstep(bias, bias * 2.0, dz) *
                        (1.0 - smoothstep(thickness * 0.6, thickness, dz));
            hit *= saturate((edge - 0.5) * 0.125) * (1.0 - t * t * 0.8);
            occlusion = max(occlusion, hit);
        }
    }
    return occlusion * facing * clamp(gSunView.w, 0.0, 0.65);
}
float casterOcclusion(vec3 pos, vec3 normal)
{
    vec4 p = vec4(pos,1.0);
    vec3 q = vec3(dot(gTileU,p),dot(gTileV,p),dot(gTileZ,p));
    vec3 margin = min(q,1.0-q);
    float border = min(min(margin.x,margin.y),margin.z);
    if (border <= gTileParams.y) return 0.0;
    float facing = saturate(dot(normal,-gTileZ.xyz) / gTileParams.z);
    float spanScale = max(1.0,gTileParams.w);
    float bias = (0.055 + 0.16 * (1.0-facing) + 0.0125*(spanScale-1.0)) * gTileParams.z;
    vec2 pitch = gTileParams.yy;
    vec2 grid = q.xy / pitch;
    vec2 mid = (floor(grid) + 0.5) * pitch;
    vec2 t = fract(grid);
    vec3 a, b, c;
    a.x = tileTap(vec4(mid-pitch,0,0)).r;
    a.y = tileTap(vec4(mid+vec2(0,-pitch.y),0,0)).r;
    a.z = tileTap(vec4(mid+vec2(pitch.x,-pitch.y),0,0)).r;
    b.x = tileTap(vec4(mid-vec2(pitch.x,0),0,0)).r;
    b.y = tileTap(vec4(mid,0,0)).r;
    b.z = tileTap(vec4(mid+vec2(pitch.x,0),0,0)).r;
    c.x = tileTap(vec4(mid+vec2(-pitch.x,pitch.y),0,0)).r;
    c.y = tileTap(vec4(mid+vec2(0,pitch.y),0,0)).r;
    c.z = tileTap(vec4(mid+pitch,0,0)).r;
    vec2 grad = vec2(dot(normal,gTileU.xyz),dot(normal,gTileV.xyz)) *
        ((48.0*48.0)*spanScale*spanScale*gTileParams.y*gTileParams.z/max(facing,0.08));
    float plane = q.z-bias;
    float cap = min(0.99999,plane+(0.15+0.10*spanScale)*gTileParams.z);
    vec3 z = (plane-dot(grad,t-0.5)) + vec3(-grad.x,0,grad.x);
    a = saturate((min(vec3(cap),z-grad.y)-a)*2000.0);
    b = saturate((min(vec3(cap),z)-b)*2000.0);
    c = saturate((min(vec3(cap),z+grad.y)-c)*2000.0);
    vec2 d = t-0.5;
    vec2 e = max(vec2(0.0),0.375-abs(d));
    vec2 lo = max(-d,0.0) + (2.0/3.0)*e*e;
    vec2 hi = lo+d;
    vec2 center = 1.0-lo-hi;
    vec3 k = vec3(lo.x,center.x,hi.x);
    vec3 filtered = vec3(dot(a,k),dot(b,k),dot(c,k));
    float coverage = dot(filtered,vec3(lo.y,center.y,hi.y));
    float direct = saturate(facing*(1.8-0.175*spanScale));
    return coverage * smoothstep(0.01,0.10,border) *
           direct * gTileParams.x;
}
vec4 nativeContact(vec2 uv,vec2 screenPos)
{
    float rawDepth = sceneTap(vec4(uv, 0.0, 0.0)).r;
    if (rawDepth >= 0.99999)
        return vec4(1.0, 1.0, 1.0, 1.0);
    float viewZ = linearizeDepth(rawDepth);
    bool hasKey = dot(gSunView.xyz,gSunView.xyz) > 0.5;
    float farLimit = hasKey ? max(gFadeMode.w,min(480.0,gInvResNearFar.w*0.8)) : gFadeMode.w;
    if (viewZ >= farLimit)
        return vec4(1.0, 1.0, 1.0, 1.0);
    vec3 viewPos = reconstructViewPos(uv, viewZ);
    vec3 normal = reconstructViewNormal(uv, viewPos);
    float visibility = 1.0;
     if (gProjRadiusInt.w > 0.0)
    {
        float ang = fract(52.9829189 * fract(dot(screenPos + gFadeMode.y * 5.588238, vec2(0.06711056, 0.00583715)))) * kTwoPi;
        vec3 randVec = vec3(cos(ang), sin(ang), 0.0);
        vec3 tangent = randVec - normal * dot(randVec, normal);
        float tLen2 = dot(tangent, tangent);
        tangent = (tLen2 > 1e-6) ? (tangent * inversesqrt(tLen2)) : vec3(1.0, 0.0, 0.0);
        vec3 bitangent = cross(normal, tangent);
        float radiusMacro = max(gProjRadiusInt.z, 0.15);
        float radiusContact = radiusMacro * clamp(gContrastParams.z, 0.12, 0.8);
        radiusMacro += hasKey ? clamp((viewZ-28.0)*0.025,0.0,7.5) : 0.;
        float baseBias = max(gContrastParams.y, 0.01) * (1.0 + viewZ * 0.008);
        float invTanX = 1.0 / max(gProjRadiusInt.x, 1e-4);
        float invTanY = 1.0 / max(gProjRadiusInt.y, 1e-4);
        float occMacro = 0.0;
        float occContact = 0.0;
        
        for (int i = 0; i < 12; ++i)
        {
            bool isContact = (i >= 8);
            vec4 k = kSamples[i];
            float radius = isContact ? radiusContact : radiusMacro;
            float bias = isContact ? (baseBias * 0.55) : baseBias;
            vec3 dir = tangent * k.x + bitangent * k.y + normal * k.z;
            vec3 samplePos = viewPos + dir * (radius * k.w);
            float invZ = 1.0 / max(samplePos.z, 1e-4);
            vec2 suv = vec2(
                samplePos.x * invZ * invTanX * 0.5 + 0.5,
                0.5 - samplePos.y * invZ * invTanY * 0.5);
            if (suv.x >= 0.0 && suv.x <= 1.0 && suv.y >= 0.0 && suv.y <= 1.0)
            {
                float sampleZ = linearizeDepth(sceneTap(vec4(suv, 0.0, 0.0)).r);
                float deltaZ = samplePos.z - sampleZ;
                if (deltaZ > bias)
                {
                    vec3 blocker = reconstructViewPos(suv,sampleZ)-viewPos;
                    float d2 = dot(blocker,blocker);
                    float horizon = dot(normal,blocker)-bias;
                    float elevation = saturate(horizon*inversesqrt(max(1e-7,d2))*3.5);
                    float rangeCheck = elevation*(1.0-smoothstep(0.45,1.35,d2/(radius*radius)));
                    float depthWeight = saturate(deltaZ / max(radius * 0.45, 1e-3));
                    float contrib = rangeCheck * mix(0.65, 1.0, depthWeight);
                    if (isContact)
                        occContact += contrib;
                    else
                        occMacro += contrib;
                }
            }
        }
        occMacro *= (1.0 / 8.0);
        occContact *= (1.0 / 4.0);
        float contactW = saturate(gContrastParams.w);
        float occCombined = mix(occMacro, max(occMacro, occContact * 1.15), contactW);
        float strength = gProjRadiusInt.w * max(gFadeMode.x, 0.5);
        visibility = saturate(1.0 - occCombined * strength);
        visibility = pow(max(visibility, 1e-4), max(gContrastParams.x, 0.5));
        visibility = max(visibility, 0.45);
        float wideWeight = hasKey ? smoothstep(48.,120.,viewZ) : 0.;
        visibility = mix(visibility,max(0.65,1.-occMacro*strength),wideWeight);
    }
    float shadow = 0.0;
     if (gSunView.w > 0.0 && dot(normal, gSunView.xyz) > 0.03)
        shadow = directionalContact(uv, viewPos, normal);
     if (gTileParams.x > 0.0)
        shadow = max(shadow,casterOcclusion(viewPos,normal));
    visibility = max(0.45,visibility*(1.0-shadow));
    float distFade = saturate((farLimit - viewZ) / max(farLimit - gFadeMode.z, 1.0));
    visibility = mix(1.0, visibility, distFade);
    return vec4(visibility, visibility, visibility, visibility);
}

void main(){
 vec2 pix=vec2(gl_FragCoord.x,1./gInvResNearFar.y-gl_FragCoord.y);
 result=nativeContact(pix*gInvResNearFar.xy,floor(pix));
}
)SSAO";
