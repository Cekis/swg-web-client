// Mechanical GLES translation of Fernjoin Direct3d9_TerrainBlend.h, fcd7107f.
R"AKT(precision highp float;
precision highp int;
uniform vec4 pc[32];
uniform vec4 uRaster;
uniform float uOpacity;
uniform vec4 uFog;
uniform ivec2 uAlpha;
in float vf;
in vec4 v0,v1,swgTex0,t1,t2,t3,t4,t5,t6,t7;
layout(location=0) out vec4 color;
precision highp sampler2D;
vec4 tex2D(sampler2D s,vec2 p){return texture(s,p);}
vec4 tex2D(sampler2D s,vec2 p,vec2 u,vec2 v){return textureGrad(s,p,u,v);}
vec4 tex2Dbias(sampler2D s,vec4 p){return texture(s,p.xy,p.w);}
float saturate(float x){return clamp(x,0.,1.);}
vec2 saturate(vec2 x){return clamp(x,0.,1.);}
vec3 saturate(vec3 x){return clamp(x,0.,1.);}
vec4 saturate(vec4 x){return clamp(x,0.,1.);}

#ifndef AK_RELIEF_FILTER
#define AK_RELIEF_FILTER 0
#endif
#ifndef AK_TERRAIN_VARIANCE
#define AK_TERRAIN_VARIANCE 0
#endif
#if AK_VARIANT == 0
#define SPEC 0
#define EMIT t2.x
#define GEO t2.yzw
#define VIEW t3.xyz
#define HALF_VECTOR vec3(0.,0.,1.)
#endif
#if AK_VARIANT == 1
#define SPEC 1
#define EMIT t3.x
#define GEO t3.yzw
#define VIEW t4.xyz
#define HALF_VECTOR t2.xyz
#endif
#if AK_VARIANT == 2
#define SPEC 0
#define EMIT t3.x
#define GEO t3.yzw
#define VIEW t4.xyz
#define HALF_VECTOR vec3(0.,0.,1.)
#endif
#if AK_VARIANT == 3
#define SPEC 1
#define EMIT t4.x
#define GEO t4.yzw
#define VIEW t5.xyz
#define HALF_VECTOR t3.xyz
#endif
#if AK_VARIANT == 4
#define SPEC 1
#define EMIT t4.x
#define GEO t4.yzw
#define VIEW t5.xyz
#define HALF_VECTOR t3.xyz
#endif
#if AK_VARIANT == 5
#define SPEC 0
#define EMIT t4.x
#define GEO t4.yzw
#define VIEW t5.xyz
#define HALF_VECTOR vec3(0.,0.,1.)
#endif
#if AK_VARIANT == 6
#define SPEC 1
#define EMIT t5.x
#define GEO t5.yzw
#define VIEW t6.xyz
#define HALF_VECTOR t4.xyz
#endif
#if AK_VARIANT == 7
#define SPEC 1
#define EMIT t5.x
#define GEO t5.yzw
#define VIEW t6.xyz
#define HALF_VECTOR t4.xyz
#endif
#if AK_VARIANT == 8
#define SPEC 1
#define EMIT t5.x
#define GEO t5.yzw
#define VIEW t6.xyz
#define HALF_VECTOR t4.xyz
#endif
#if AK_VARIANT == 9
#define SPEC 0
#define EMIT t5.x
#define GEO t5.yzw
#define VIEW t6.xyz
#define HALF_VECTOR vec3(0.,0.,1.)
#endif
#if AK_VARIANT == 10
#define SPEC 1
#define EMIT t6.x
#define GEO t6.yzw
#define VIEW t7.xyz
#define HALF_VECTOR t5.xyz
#endif
#if AK_VARIANT == 11
#define SPEC 0
#define EMIT t5.x
#define GEO t5.yzw
#define VIEW t6.xyz
#define HALF_VECTOR vec3(0.,0.,1.)
#endif
#if AK_VARIANT == 12
#define SPEC 1
#define EMIT t6.x
#define GEO t6.yzw
#define VIEW t7.xyz
#define HALF_VECTOR t5.xyz
#endif
#if AK_VARIANT == 13
#define SPEC 1
#define EMIT t6.x
#define GEO t6.yzw
#define VIEW t7.xyz
#define HALF_VECTOR t5.xyz
#endif
#if AK_VARIANT == 14
#define SPEC 1
#define EMIT t6.x
#define GEO t6.yzw
#define VIEW t7.xyz
#define HALF_VECTOR t5.xyz
#endif
// Terrain microstructure for Source VS 2.0 output. Shared UV gradient for all
// randomized samples prevents a discontinuous mip choice at cell boundaries.
#define cPower pc[0]
#define cKey pc[1]
#define cSpecular pc[2]
#define cSide pc[3]
#define cBack pc[4]
#define cMaterial pc[7]
uniform sampler2D s0;
#define sD0 s0
uniform sampler2D s1;
#define sN0 s1
uniform sampler2D s2;
#define map2 s2
uniform sampler2D s3;
#define map3 s3
uniform sampler2D s4;
#define map4 s4
uniform sampler2D s5;
#define map5 s5
uniform sampler2D s6;
#define map6 s6
uniform sampler2D s7;
#define map7 s7

// Single-layer matte has room for the same relief as the specular passes.
#ifndef AK_GROUND_FLOOR
#define AK_GROUND_FLOOR 0
#endif
// Matt tiles of several layers had to fit 22 registers and 64 reads, so they kept a plainer shading than the matt tile of one
// layer beside them: the tile border showed. With the floor all tiles run the same code.
#define AK_FULL (SPEC || AK_VARIANT == 0 || AK_GROUND_FLOOR)
// Keep the reflectivity texture and specular output exclusive to SPEC.
#define AK_RELIEF_LAYER (SPEC || ((AK_VARIANT == 0 || AK_GROUND_FLOOR) && AK_RELIEF_FILTER && AK_LANDSCAPE))
// Only the landscape programs with a full relief layer and tagged flight
// distance can use the extra octave. The multi-layer matte path stays intact.
#ifndef AK_DETAIL_CONTINUITY
#define AK_DETAIL_CONTINUITY 0
#endif
#define AK_CONTINUOUS (AK_DETAIL_CONTINUITY && AK_LANDSCAPE && AK_RELIEF_FILTER && AK_FLIGHT && AK_RELIEF_LAYER)
// Only the verified continuous terrain variants have the extra budget.
#ifndef AK_GROUND_IRRADIANCE
#define AK_GROUND_IRRADIANCE 0
#endif
#define AK_GROUND (AK_CONTINUOUS && AK_GROUND_IRRADIANCE)
#ifndef AK_GROUND_FILTER
#define AK_GROUND_FILTER 0
#endif
#define AK_ALBEDO_FILTER (AK_CONTINUOUS && AK_GROUND_FILTER)
#define AK_PLAIN (AK_GROUND_FLOOR && AK_FLIGHT && AK_FULL && AK_LANDSCAPE)
// What has weight 0 is not read: side planes on flat ground, the fine octave far away, the ninety-meter octave nearby, a layer
// where its mask is 0. A read inside a branch needs its slopes given, so they are worked out before.
#define AK_SKIP (AK_GROUND_FLOOR && AK_CONTINUOUS && AK_GROUND_FILTER >= 4)
#if AK_SKIP
#define AK_TAP(s,p,a,b) tex2D(s,p,a,b)
#define AK_TAPB(s,p,l,a,b) tex2D(s,p,a,b)
#else
#define AK_TAP(s,p,a,b) tex2D(s,p)
#define AK_TAPB(s,p,l,a,b) tex2Dbias(s,vec4(p,0.,l))
#endif
// R5-PAVING. A layer whose picture has a man-made pattern (paving, tiles; list in draw/GroundPatterns.inc) is read once, at its own place
// and size, as the original does: no shifted copies, no turned or enlarged ones, no side pictures. Its lines stay where they are.
#ifndef AK_PATTERNS
#define AK_PATTERNS 0
#endif
#if AK_PATTERNS
#define AK_UNLESS(x,y) (f.pattern ? (y) : (x))
#define AK_LAYER(k) patterned(plain,pc[6].k)
#else
#define AK_UNLESS(x,y) x
#define AK_LAYER(k) f
#endif
struct Footprint
{
#if AK_PATTERNS
    bool pattern;
#endif
#if AK_SKIP
    vec2 yzx, yzy, xyx, xyy, brx, bry, bbx, bby, mcx, mcy; // slopes: side planes, broad, broad blurred, ninety-meter
    vec4 sideYZ, sideXY; // side planes, blurred as the colour wants it
#endif
    vec2 u0, u1, u2, dx, dy;
    vec3 weights;
#if AK_LANDSCAPE
    // World-space planes share their origin with the pre-existing X/-Z UVs.
    vec2 yz, xy, axis, grain, broad;
    vec3 tangent, bitangent;
    float nearMix, farMix, transition;
#if AK_CONTINUOUS
    float unresolved;
#if AK_CONTINUOUS && AK_GROUND_FILTER >= 4
    float groundRange;
#endif
#endif
#if AK_TERRAIN_VARIANCE && AK_FULL
    float preserve;
#endif
#if AK_RELIEF_LAYER
    float tangentScale;
#endif
#if AK_FLIGHT && AK_FULL
    float flightMix;
#endif
#endif
};
vec2 tileOffset(vec2 k)
{
    vec2 q = fract(k.x * vec2(.17137,.83779) + k.y * vec2(.53983,.27917));
    return fract((q + .371) * (13.79 + dot(q, vec2(7.33, 11.03))));
}
Footprint footprint(vec2 uv)
{
    Footprint f;
    f.dx = dFdx(uv);
    f.dy = dFdy(uv);
    // Triangular lattice. Each lattice vertex owns one wrap offset and a
    // hexagonal support. The unshared weight vanishes on each shared edge.
    vec2 lattice = vec2(uv.x - .577350269 * uv.y, 1.154700538 * uv.y) * .89;
    vec2 cell = floor(lattice);
    vec2 local = lattice - cell;
    float d = 1.0 - local.x - local.y;
    vec2 source = d >= 0. ? cell : cell + 1.;
    vec2 pair = d >= 0. ? local : 1. - local.yx;
    vec3 w = vec3(abs(d),pair);
    f.weights = w*w;
    f.u0 = uv + tileOffset(source);
    f.u1 = uv + tileOffset(cell + vec2(1.,0.));
    f.u2 = uv + tileOffset(cell + vec2(0.,1.));
    return f;
}
#if AK_LANDSCAPE
void landscape(inout Footprint f, vec4 position, vec3 normal)
{
    // An unextended VS exports only xy. Require our range tag before using
    // the extra lanes and validate the normal before reconstructing a basis.
    float valid = step(3.0,position.w) * step(.3,dot(normal,normal));
    vec3 n = normalize(mix(vec3(0.,1.,0.), normal, valid));
    vec2 uv = position.xy;
    float h = position.z * AK_SCALE * valid;
    float dist = max(0., position.w - 4.);
#if AK_TERRAIN_VARIANCE && AK_FULL
#if AK_CONTINUOUS
    // Maintain contrast through the ground-to-flight handoff without
    // exaggerating the lowest mips in the far field.
    f.preserve = valid * (1. - .5*smoothstep(28.,310.,dist));
#else
    f.preserve = valid * (1. - smoothstep(28.,90.,dist));
#endif
#endif
    f.yz = vec2(h, uv.y);
    f.xy = vec2(uv.x, h);
#if AK_SKIP
    vec2 hd = vec2(dFdx(h),dFdy(h));
    f.yzx = vec2(hd.x,f.dx.y); f.yzy = vec2(hd.y,f.dy.y);
    f.xyx = vec2(f.dx.x,hd.x); f.xyy = vec2(f.dy.x,hd.y);
    f.brx = vec2(.17*f.dx.x+.08*f.dx.y,.17*f.dx.y-.08*f.dx.x);
    f.bry = vec2(.17*f.dy.x+.08*f.dy.y,.17*f.dy.y-.08*f.dy.x);
#endif
    vec2 steep = n.xz * n.xz;
    vec2 axes = steep * steep;
    float slope = smoothstep(.16, .76, dot(steep,vec2(1.,1.)));
    f.axis = slope * axes / max(.0001, axes.x + axes.y);
    // Match the VS terrain tangent frame, orthonormalized on steep faces.
#if AK_RELIEF_LAYER
    // transformTerrainDot3 uses two *unnormalized* cross products. Its i
    // and j both have length |N x X|, yet the PS uses unit-length axes.
    // Undo that scale in the light vectors, bounded near the X pole.
    f.tangentScale = inversesqrt(max(.015625,n.y*n.y+n.z*n.z));
    f.bitangent = vec3(0., n.z, -n.y) * f.tangentScale;
    f.tangent = cross(f.bitangent,n);
#endif
#if AK_FLIGHT && AK_FULL
    // Meters from the tagged vertex program, shared by every material pass.
    f.flightMix = valid * smoothstep(28.,310.,dist);
#endif
#if AK_CONTINUOUS
    // Keep the full-resolution stochastic surface. Spend the secondary
    // sample on a slower, quarter-turned layer between base and broad
    // instead of repeating narrow strokes nearly four times per tile.
    // Shared lattice offsets are computed before material-specific relief.
    // The same bounded phase field drives all complementary mask passes.
    vec3 blend = f.weights / dot(f.weights,vec3(1.,1.,1.));
    vec2 phase = blend.x*(f.u0-uv) + blend.y*(f.u1-uv) + blend.z*(f.u2-uv);
#if AK_CONTINUOUS && AK_GROUND_FILTER >= 4
    // A rotated 12.5 m octave sits between the base and broad surfaces
    // at normal scale. Keep the phase warp small and the UV stationary.
    f.grain = .32*vec2(uv.y,-uv.x) + .04*(phase-.5);
#else
    f.grain = .64*vec2(uv.y,-uv.x) + .14*(phase-.5);
#endif
    f.transition = 1.55*(phase.x-.5);
    float footprint2 = max(dot(f.dx,f.dx),dot(f.dy,f.dy));
#if defined(AK_TERRAIN_AF) && AK_TERRAIN_AF > 1
    // Squared major/minor axes of the UV Jacobian. The minor axis controls
    // the filtered mip until the hardware anisotropy limit is reached.
    float xx = dot(f.dx,f.dx), yy = dot(f.dy,f.dy), xy = dot(f.dx,f.dy);
    float major = .5*(xx+yy+sqrt(max(0.,(xx-yy)*(xx-yy)+4.*xy*xy)));
    float jacobianDet = f.dx.x*f.dy.y-f.dx.y*f.dy.x;
    footprint2 = max(major*(1.0/float(AK_TERRAIN_AF*AK_TERRAIN_AF)), jacobianDet*jacobianDet/max(major,1e-14));
#endif
    f.unresolved = saturate((65536.0 * footprint2 - 1.0) * (1.0/15.0));
#else
    f.grain = uv * 3.73;
#endif
    f.broad = vec2(.17*uv.x+.08*uv.y,.17*uv.y-.08*uv.x);
#if AK_CONTINUOUS
    // Keep the fine octave through player and ground-camera ranges.
    // Fade by footprint as well as distance when a grazing surface minifies.
#if AK_CONTINUOUS && AK_GROUND_FILTER >= 4
    // Transfer some of the fine texture to larger features at oblique
    // ground ranges. The original flight response resumes at 64. m.
    f.groundRange = saturate(.08*dist);
    f.nearMix = saturate(1. - .015625*dist) * (1. - slope) * (1.-f.unresolved);
    f.farMix = (.25 + .32*f.flightMix) * (1. - slope) + .24*f.groundRange*f.nearMix;
#if AK_SKIP
    // Once for all layers of the tile.
    float blur = exp2(.60 + .64*f.nearMix), side = EMIT>0. ? 1. : 1.6471821;
    f.bbx = f.brx*blur; f.bby = f.bry*blur;
    f.mcx = f.brx.yx*.25 + vec2(.02,-.02)*f.yzx.x; f.mcy = f.bry.yx*.25 + vec2(.02,-.02)*f.yzy.x;
    f.sideYZ = vec4(f.yzx,f.yzy)*side; f.sideXY = vec4(f.xyx,f.xyy)*side;
#endif
#else
    f.nearMix = saturate(1. - .02*dist) * (1. - slope) * (1.-f.unresolved);
    f.farMix = (.25 + .32*f.flightMix) * (1. - slope);
#endif
#else
    f.nearMix = (1. - smoothstep(3.,28.,dist)) * (1. - slope);
    f.farMix = (.14 + .44*smoothstep(12.,150.,dist)) * (1. - slope);
#endif
#if !AK_CONTINUOUS
    // The same world-anchored field is used on *every* pass of a tile.
    // Using layer-specific height here would break complementary masks.
    vec2 wave = sin(uv * vec2(5.52,8.27) + uv.yx * vec2(1.27,-2.63));
    f.transition = .52 * wave.x * wave.y;
#endif
}
#endif
#if AK_PATTERNS
// pc[6]: 3 for a picture with a man-made pattern, for the colour pictures of units 0, 2, 3, 5 (draw/GroundPatterns.inc).
// The masks between layers use f.transition, which stays the same for all layers of a tile.
Footprint patterned(Footprint f,float way)
{
    f.pattern = way > 2.5;
    if(f.pattern) {
        f.u0 = f.u1 = f.u2 = t1.xy;
        f.weights = vec3(1.,0.,0.);
#if AK_LANDSCAPE
        f.axis = vec2(0.); f.nearMix = 0.; f.farMix = 0.;
#if AK_FLIGHT && AK_FULL
        f.flightMix = 0.;
#endif
#endif
    }
    return f;
}
#endif
struct Light
{
    vec3 ambient, tint, key, view, halfway;
    float emission;
};
float mask(Footprint f, float a)
{
#if AK_LANDSCAPE
    a = saturate(a + a * (1.-a) * f.transition);
#endif
    // The remap preserves the endpoints and stays monotone.
    return mix(a,a*a*(3.0-2.0*a),.42);
}
#define FETCH(s,u) tex2D(s,u,f.dx,f.dy)
#if AK_ALBEDO_FILTER
#define AK_PATTERN_RELIEF ownNormal
#else
#define AK_PATTERN_RELIEF FETCH(relief,f.u0).rgb
#endif
vec4 layer(Footprint f, Light l, sampler2D albedo, sampler2D relief, sampler2D reflectivity)
{
    vec3 heights = AK_UNLESS(vec3(FETCH(relief,f.u0).a,FETCH(relief,f.u1).a,FETCH(relief,f.u2).a),vec3(FETCH(relief,f.u0).a));
    vec3 w = f.weights * (.68 + heights * .64);
    w /= dot(w,vec3(1.,1.,1.));
#if AK_RELIEF_LAYER && AK_LANDSCAPE
    // Authored relief maps do not share a height zero. Take the local
    // reference at the same UV, three mips coarser, before moving the UV.
    // Each tap keeps its own baseline as its lattice weight tends to zero.
    vec2 coarseX = f.dx * 8., coarseY = f.dy * 8.;
    vec3 reliefDelta = heights - AK_UNLESS(vec3(tex2D(relief,f.u0,coarseX,coarseY).a,
        tex2D(relief,f.u1,coarseX,coarseY).a, tex2D(relief,f.u2,coarseX,coarseY).a),vec3(tex2D(relief,f.u0,coarseX,coarseY).a));
    float recess = saturate(-dot(reliefDelta,w) * 3.);
    vec2 parallax = l.view.xy * .02;
    f.u0 += reliefDelta.x*parallax;
    f.u1 += reliefDelta.y*parallax;
    f.u2 += reliefDelta.z*parallax;
#elif !AK_LANDSCAPE
    vec2 parallax = l.view.xy * .02;
    f.u0 += (heights.x-.5)*parallax;
    f.u1 += (heights.y-.5)*parallax;
    f.u2 += (heights.z-.5)*parallax;
#endif
#if AK_ALBEDO_FILTER
    // Sharpened intermediate levels alias in oblique views. Expand both
    // axes equally so anisotropy and the commonTerm lattice phase survive.
    // Only diffuse RGB and the specular mask need this footprint.
#if AK_GROUND_FILTER == 2
    // Half the previous log2 expansion. Keep the broad and grain
    // octaves independent so mid-scale shapes survive minification.
    float footprintScale = l.emission>0. ? 1.0 : 1.27;
)AKT"
R"AKT(#elif AK_GROUND_FILTER == 3
    // Pre-filtered mip chain. Keep actual UV derivatives.
    float footprintScale = 1.0;
#else
#if AK_CONTINUOUS && AK_GROUND_FILTER >= 4
    float footprintScale = l.emission>0. ? 1.0 : 1.65 - .24*(1.-f.groundRange) + .25*f.nearMix;
#else
    float footprintScale = l.emission>0. ? 1.0 : 1.65;
#endif
#endif
    vec2 adx=f.dx*footprintScale, ady=f.dy*footprintScale;
#if AK_PATTERNS
    // One copy needs no softening against its neighbours: sharp from above. At a slant one read of a picture with fine joints sparkles
    // while walking, so a few reads share the long side of the pixel. All other copies are not read, the sum stays far below theirs.
#ifndef AK_PATTERN_TAPS
#define AK_PATTERN_TAPS 4
#define AK_PATTERN_SLANT 3.
#endif
    vec4 ownColor = vec4(0.);
    vec3 ownNormal = vec3(0.);
    float ownSpec = 0.;
    if(f.pattern) {
        float A = f.dx.x*f.dx.x+f.dy.x*f.dy.x, B = f.dx.x*f.dx.y+f.dy.x*f.dy.y, C = f.dx.y*f.dx.y+f.dy.y*f.dy.y, det = f.dx.x*f.dy.y-f.dx.y*f.dy.x;
        float longest = max(1e-20,.5*(A+C+sqrt((A-C)*(A-C)+4.*B*B))), slant = mix(AK_PATTERN_SLANT,1.,saturate(l.view.z*1.85));
        vec2 along = A > C ? vec2(longest-C,B) : vec2(B,longest-A);
        along = dot(along,along) > 0. ? normalize(along) : vec2(1.,0.);
        vec2 far = along*sqrt(longest)*slant, wide = vec2(-along.y,along.x)*(abs(det)/sqrt(longest)*slant);
        float shape = longest*longest/max(1e-30,det*det); // long side against short side, squared
        int taps = shape > 36. ? 2*AK_PATTERN_TAPS : shape > 4. ? AK_PATTERN_TAPS : 1;
        float part = 1./float(taps);
        for(int i = 0; i < taps; i++) {
            vec2 q = f.u0 + (float(i)*part + .5*part - .5)*far;
            ownColor += part*tex2D(albedo,q,far*part,wide);
            ownNormal += part*tex2D(relief,q,far*part,wide).rgb;
#if SPEC
            ownSpec += part*tex2D(reflectivity,q,far*part,wide).r;
#endif
        }
    }
#endif
    vec4 color = AK_UNLESS(w.x*tex2D(albedo,f.u0,adx,ady) + w.y*tex2D(albedo,f.u1,adx,ady)
                 + w.z*tex2D(albedo,f.u2,adx,ady),ownColor);
#else
    vec4 color = AK_UNLESS(w.x * FETCH(albedo,f.u0) + w.y * FETCH(albedo,f.u1) + w.z * FETCH(albedo,f.u2),FETCH(albedo,f.u0));
#endif
    vec3 normal = AK_UNLESS(w.x * FETCH(relief,f.u0).rgb + w.y * FETCH(relief,f.u1).rgb + w.z * FETCH(relief,f.u2).rgb,AK_PATTERN_RELIEF);
#if AK_LANDSCAPE
    // Sample the two side planes with their own implicit gradients. Blend
    // gradients in the commonTerm geometric frame to keep a flat normal flat.
    vec2 axis = f.axis;
    float top = 1. - axis.x - axis.y;
#if AK_RELIEF_LAYER
#if AK_SKIP
    vec4 sideX = vec4(.5,.5,1.,0.), sideZ = sideX;
    if(axis.x > 0.) sideX = tex2D(relief,f.yz,f.yzx,f.yzy);
    if(axis.y > 0.) sideZ = tex2D(relief,f.xy,f.xyx,f.xyy);
#else
    vec4 sideX = AK_UNLESS(tex2D(relief,f.yz),vec4(.5,.5,1.,0.)), sideZ = AK_UNLESS(tex2D(relief,f.xy),vec4(.5,.5,1.,0.));
#endif
#if AK_CONTINUOUS && AK_GROUND_FILTER >= 4
    // Ignore lattice-cell derivative jumps in the same manner as the
    // primary projection. Keep relief and color at the same location.
#if AK_SKIP
    vec4 grain = vec4(.5,.5,1.,0.);
    if(f.nearMix > 0.) grain = tex2D(relief,f.grain,.32*vec2(f.dx.y,-f.dx.x),.32*vec2(f.dy.y,-f.dy.x));
#else
    vec4 grain = AK_UNLESS(tex2D(relief,f.grain,.32*vec2(f.dx.y,-f.dx.x),.32*vec2(f.dy.y,-f.dy.x)),vec4(.5,.5,1.,0.));
#endif
#else
    vec4 grain = AK_UNLESS(tex2D(relief,f.grain),vec4(.5,.5,1.,0.));
#endif
    vec3 broadNormal = AK_UNLESS(AK_TAP(relief,f.broad,f.brx,f.bry).xyz,vec3(.5,.5,1.)) * 2. - 1.;
    // Bring the rotated macro texture's gradient back into the top plane.
    broadNormal.xy = .904819 * broadNormal.xy + vec2(-.425797,.425797) * broadNormal.yx;
#endif
#if AK_VARIANT != 5 || AK_GROUND_FLOOR
#if AK_ALBEDO_FILTER
#if AK_GROUND_FILTER == 2
    vec3 broad = tex2D(albedo,f.broad).rgb;
    vec3 fine = tex2Dbias(albedo,vec4(f.grain,0.,.35)).rgb;
#elif AK_GROUND_FILTER == 3
    vec3 broad = tex2D(albedo,f.broad).rgb;
    vec3 fine = tex2D(albedo,f.grain).rgb;
#else
#if AK_CONTINUOUS && AK_GROUND_FILTER >= 4
    // A wide pixel can cross several strokes on the rotated projection.
    // Co-filterTerm broad reflectivity, restoring the former bias in flight.
    float broadBias = .60 + .64*f.nearMix;
    vec3 broad = AK_UNLESS(AK_TAPB(albedo,f.broad,broadBias,f.bbx,f.bby).rgb,vec3(0.));
#else
    vec3 broad = tex2Dbias(albedo,vec4(f.broad,0.,.60)).rgb;
#endif
#if AK_CONTINUOUS && AK_GROUND_FILTER >= 4
    // Filter the intermediate albedo along both projected axes.
#if AK_SKIP
    vec3 fine = broad;
    if(f.nearMix > 0.) fine = tex2D(albedo,f.grain,.8*vec2(f.dx.y,-f.dx.x),.8*vec2(f.dy.y,-f.dy.x)).rgb;
#else
    vec3 fine = AK_UNLESS(tex2D(albedo,f.grain,.8*vec2(f.dx.y,-f.dx.x),.8*vec2(f.dy.y,-f.dy.x)).rgb,vec3(0.));
#endif
#else
    vec3 fine = tex2Dbias(albedo,vec4(f.grain,0.,.65)).rgb;
#endif
#endif
#else
    vec3 broad = AK_UNLESS(tex2D(albedo,f.broad).rgb,vec3(0.));
    vec3 fine = AK_UNLESS(tex2D(albedo,f.grain).rgb,vec3(0.));
#endif
    color.rgb = mix(color.rgb, broad, f.farMix);
#if AK_CONTINUOUS
    // Reference the material mean. Subtracting the broad octave here
    // made its net coefficient negative close to the viewer.
    vec3 centerRGB = tex2D(albedo,vec2(.5,.5),vec2(2.,0.),vec2(0.,2.)).rgb;
#if AK_ALBEDO_FILTER
#if AK_GROUND_FILTER >= 2
#if AK_CONTINUOUS && AK_GROUND_FILTER >= 4
    float grainWeight = (.24 + .16*f.groundRange)*f.nearMix;
#else
    float grainWeight = .24 * f.nearMix;
#endif
#else
    float grainWeight = .13 * f.nearMix;
#endif
#else
    float grainWeight = .35 * f.nearMix;
#endif
#if AK_CONTINUOUS && AK_TERRAIN_VARIANCE && AK_GROUND_FILTER == 5
    // A terminal mip averaged in light can sit above the mean encoded
    // sample. Estimate part of this offset from two decorrelated octaves.
    // Attenuate by resolution, slope and distance. Never alter the flight
    // pivot, alpha, emissive surfaces, or untagged vertex programs.
    float contrast = dot(fine-broad,vec3(.2126,.7152,.0722));
    float offset = min(.08,1.55*contrast*contrast);
    float support = l.emission>0. ? 0. : f.nearMix*f.preserve;
#if AK_VARIANT != 10
    // Keep the original factorization on the remaining paths to stay in 22. temps.
    vec3 localMean = centerRGB - centerRGB*(offset*support);
#else
    vec3 localMean = centerRGB*(1.-offset*support);
#endif
    color.rgb = saturate(color.rgb + grainWeight * clamp(fine-localMean,-.25,.25));
#else
    color.rgb = saturate(color.rgb + grainWeight * clamp(fine-centerRGB,-.25,.25));
#endif
#else
    vec3 delta = fine - broad;
    color.rgb = saturate(color.rgb + .26 * f.nearMix * clamp(delta,-.27,.27));
#endif
#endif
#if AK_ALBEDO_FILTER
    // Match the side-plane footprint to the top through the cross-fade.
    // Keep the native sample for emissive receivers, including alpha.
#if AK_GROUND_FILTER == 2
    float sideBias = l.emission>0. ? 0.0 : .35;
#elif AK_GROUND_FILTER == 3
    float sideBias = 0.0;
#else
    float sideBias = l.emission>0. ? 0.0 : .72;
#endif
#if AK_SKIP
    color *= top;
    if(axis.x > 0.) color += axis.x*tex2D(albedo,f.yz,f.sideYZ.xy,f.sideYZ.zw);
    if(axis.y > 0.) color += axis.y*tex2D(albedo,f.xy,f.sideXY.xy,f.sideXY.zw);
#else
    color = AK_UNLESS(top*color + axis.x*tex2Dbias(albedo,vec4(f.yz,0.,sideBias))
                      + axis.y*tex2Dbias(albedo,vec4(f.xy,0.,sideBias)),color);
#endif
#else
    color = AK_UNLESS(top * color + axis.x * tex2D(albedo,f.yz) + axis.y * tex2D(albedo,f.xy),color);
#endif
#if AK_TERRAIN_VARIANCE && AK_FULL
    // Approximate retained variance from the combined tap coefficients.
    // The macro image also contributes negatively to the grain difference.
#if AK_CONTINUOUS
    vec2 other = vec2(f.farMix,grainWeight);
#else
    float grainWeight = .26 * f.nearMix;
    vec2 other = vec2(f.farMix - grainWeight,grainWeight);
#endif
    float projected = dot(w,w)*(1.-f.farMix)*(1.-f.farMix)+dot(other,other);
    float energy = projected*top*top + dot(axis,axis);
    float boost = .8 * f.preserve * (min(1.55,inversesqrt(max(.25,energy)))-1.);
#if !AK_CONTINUOUS
    // The final full-chain mip is a per-albedo approximation of mean RGB.
    vec3 centerRGB = tex2D(albedo,vec2(.5,.5),vec2(2.,0.),vec2(0.,2.)).rgb;
#endif
#if AK_ALBEDO_FILTER
    // Restore some luminance contrast lost in the stochastic blend.
    // Never amplify colour noise. Leave constant and neutral inputs alone.
#if AK_CONTINUOUS && AK_TERRAIN_VARIANCE && AK_GROUND_FILTER == 5
    vec3 residual = color.rgb-localMean;
#else
    vec3 residual = color.rgb-centerRGB;
#endif
    float y = dot(residual,vec3(.2126,.7152,.0722));
#if AK_GROUND_FILTER >= 2
    // Preserve more mixed luminance while keeping chroma gain below unity.
#if AK_CONTINUOUS && AK_GROUND_FILTER >= 4
    vec3 recoveredRGB = boost*((.24+.24*f.nearMix)*y - .52*(residual-y));
#else
    vec3 recoveredRGB = boost*(.65*y - .24*(residual-y));
#endif
#else
    vec3 recoveredRGB = boost*(.24*y - .52*(residual-y));
#endif
#else
    vec3 recoveredRGB = (color.rgb-centerRGB)*boost;
#endif
    color.rgb += clamp(recoveredRGB,-.6*color.rgb,.6*(1.-color.rgb));
#endif
#if AK_FLIGHT && AK_FULL
    // Extend the existing 4. m and 21. m scales to an oblique ~90. m octave.
    // The y component keeps relief on vertical cliffs. Keep coordinates
    // world locked: interpolating the UV with distance would swim in flight.
    vec2 macroUV = f.broad.yx*.25 + vec2(.02,-.02)*f.yz.x;
#if AK_SKIP
    vec3 macroColor = centerRGB;
    vec2 macroN = vec2(0.);
    if(f.flightMix > 0.) {
        macroColor = tex2D(albedo,macroUV,f.mcx,f.mcy).rgb;
        macroN = tex2D(relief,macroUV,f.mcx,f.mcy).xy * 2. - 1.;
    }
#else
    vec3 macroColor = AK_UNLESS(tex2D(albedo,macroUV).rgb,vec3(0.));
#endif
#if AK_CONTINUOUS
    // The broad and ninety-meter octaves are projected differently.
    // Recover the macro slope through the transpose of its coordinate
    // transform (X, height, -Z) and project it onto the same terrain basis.
#if !AK_SKIP
    vec2 macroN = AK_UNLESS(tex2D(relief,macroUV).xy,vec2(.5)) * 2. - 1.;
#endif
    vec3 macroSlope = vec3(.904819*macroN.y-.425797*macroN.x,
                              .425797*(macroN.x-macroN.y),
                              -.904819*macroN.x-.425797*macroN.y);
    vec2 macroTangent = vec2(dot(macroSlope,f.tangent),dot(macroSlope,f.bitangent));
#endif
#if !AK_TERRAIN_VARIANCE && !AK_CONTINUOUS
    vec3 centerRGB = tex2D(albedo,vec2(.5,.5),vec2(2.,0.),vec2(0.,2.)).rgb;
#endif
    // A signed residual avoids a constant exposure change and keeps a
    // constant albedo flat. Limit excursions on strongly painted surfaces.
    vec3 macroDelta = clamp(macroColor-centerRGB,-.25,.25);
    color.rgb = saturate(color.rgb + .42*f.flightMix*macroDelta);
#endif
#if AK_RELIEF_LAYER
    vec2 dx = (sideX.xy * 2. - 1.) * axis.x;
    vec2 dz = (sideZ.xy * 2. - 1.) * axis.y;
    vec3 gradient = vec3(dz.x,dx.x + dz.y,-dx.y);
#if !AK_ALBEDO_FILTER
    vec2 perturb = vec2(dot(gradient,f.tangent),dot(gradient,f.bitangent));
#endif
    vec3 raw = normal * 2. - 1.;
    // The broad projection must move the normal at the same rate as
    // albedo, including across tile and camera-distance transitions.
    raw = mix(raw,broadNormal,f.farMix);
    float variance = saturate(1. - dot(raw,raw)) * top;
    // Recover shallow relief lost to filtering without multiplying sharp
    // rock faces or turning a uniform normal into a directional bias.
    float shallow = saturate(1. - 4. * dot(raw.xy,raw.xy));
#if AK_RELIEF_FILTER
    // Fade the shallow-normal boost with the major projected UV axis.
    // Preserve the 256. and finer levels. Stop boosting at 64. texels/tile.
    // Shortened normals already carry variance. Only supply a lower bound
    // for unit-length filtered mips, without adding it twice or changing walls.
#if AK_CONTINUOUS
    float unresolved = f.unresolved;
#else
    float footprint2 = max(dot(f.dx,f.dx),dot(f.dy,f.dy));
#if defined(AK_TERRAIN_AF) && AK_TERRAIN_AF > 1
    // Squared major/minor axes of the UV Jacobian. The minor axis controls
    // the filtered mip until the hardware anisotropy limit is reached.
    float xx = dot(f.dx,f.dx), yy = dot(f.dy,f.dy), xy = dot(f.dx,f.dy);
    float major = .5*(xx+yy+sqrt(max(0.,(xx-yy)*(xx-yy)+4.*xy*xy)));
    float jacobianDet = f.dx.x*f.dy.y-f.dx.y*f.dy.x;
    footprint2 = max(major*(1.0/float(AK_TERRAIN_AF*AK_TERRAIN_AF)), jacobianDet*jacobianDet/max(major,1e-14));
#endif
    float unresolved = saturate((65536.0 * footprint2 - 1.0) * (1.0/15.0));
#endif
    variance = max(variance, .04 * unresolved * top);
#if AK_ALBEDO_FILTER
    raw.xy *= 1. + .28 * shallow * shallow * (1. - unresolved);
#else
    raw.xy *= 1. + .75 * shallow * shallow * (1. - unresolved);
#endif
#else
    raw.xy *= 1. + .75 * shallow * shallow;
#endif
#if AK_CONTINUOUS
    vec2 grainN = grain.xy * 2. - 1.;
    grainN = vec2(-grainN.y,grainN.x);
#if AK_ALBEDO_FILTER
    // UV=(X,-Z), sideX=(Y,-Z), sideZ=(X,Y). Sum the three
    // gradients in the world frame before projecting onto terrain.
    vec2 upper = (raw.xy + grainN * (.24*f.nearMix))*top;
    gradient.xz += vec2(upper.x,-upper.y);
    vec2 tangent = vec2(dot(gradient,f.tangent),dot(gradient,f.bitangent));
#else
    vec2 tangent = (raw.xy + grainN * (.48*f.nearMix)) * top + perturb;
#endif
    tangent += .32*f.flightMix*macroTangent;
#else
    vec2 tangent = (raw.xy + (grain.xy * 2. - 1.) * (.37*f.nearMix)) * top + perturb;
#endif
    normal = normalize(vec3(tangent, max(.28, raw.z * top + axis.x * (2.*sideX.z-1.) + axis.y * (2.*sideZ.z-1.))));
    // Only the stochastic top projection has a measured cavity term.
    recess *= top * (1. - f.farMix);
#else
    // The non-specular path may blend three materials in one PS2a pass.
    // Fade lateral normals to the geometric surface to stay in 22. registers.
    normal = normalize(vec3((normal.xy * 2. - 1.) * top, max(.28,normal.z * 2. - 1.)));
#endif
#else
    normal = normalize(normal * 2. - 1.);
#endif
    float nl = dot(normal,l.key);
#if AK_FLIGHT && AK_FULL && AK_LANDSCAPE
    // Match the AK_BASE object ramp. The terrain VS has already tinted
    // ambient, but leaves the directional term for this shader.
#if AK_CONTINUOUS && AK_TERRAIN_VARIANCE && AK_GROUND_FILTER == 5 && AK_VARIANT == 10 && !AK_GROUND
    // The two directional weights already saturate. Clamp only the
    // angular falloff, avoiding redundant operations on the PS2a path.
    float facing = nl;
#else
    float facing = clamp(nl,-1.,1.);
#endif
    vec3 front = max(vec3(0.),cKey.rgb);
    vec3 sideLight = max(vec3(0.),cKey.rgb+cSide.rgb);
    vec3 back = max(vec3(0.),sideLight-cBack.rgb);
#if AK_GROUND
    // c1/c3/c4 contain the directional, tangent and rear illumination.
    // Integrate the sky over the broad receiver, no)AKT"
R"AKT(t every normal texel.
    // Only the sun sees fine relief. Let grazing slopes transition smoothly.
    float plane = l.key.z;
    float sun = saturate(mix(plane,facing,.72))*saturate(1.+5.*plane);
    vec3 field = mix(sideLight*sideLight,back*back,saturate(-plane));
    vec3 hemi = sqrt(mix(field,front*front,sun));
#else
    vec3 sky = .65*sideLight + .35*back;
#if AK_CONTINUOUS && AK_TERRAIN_VARIANCE && AK_GROUND_FILTER == 5 && AK_VARIANT == 10
    vec3 bounce = sky*(.48+.22*saturate(1.-abs(facing)));
#else
    vec3 bounce = sky*(.48+.22*(1.-abs(facing)));
#endif
    vec3 direct = mix(sideLight*sideLight,front*front,saturate(facing))
                  + (back*back-sideLight*sideLight)*saturate(-facing);
    vec3 hemi = sqrt(max(vec3(0.),direct+bounce*bounce));
#endif
#else
    vec3 hemi = cKey.rgb + cSide.rgb * (1. - max(nl,0.)) + cBack.rgb * min(nl,0.);
#endif
#if AK_LANDSCAPE && AK_RELIEF_LAYER
    hemi *= 1. - .32 * recess * (1. - saturate(nl));
#endif
    float lum = color.a * l.emission;
#if AK_PLAIN
    // The original's light on our picture and our normal, term by term: the floor for what follows.
    vec3 plain = color.rgb * max(saturate(l.ambient + l.tint*(cKey.rgb + cSide.rgb*(1.-max(nl,0.)) + cBack.rgb*min(nl,0.))),lum);
#endif
#if AK_FLIGHT && AK_FULL && AK_LANDSCAPE
#if AK_RELIEF_FILTER
    // Combine the tinted directional and ambient terms in squared space.
    // Keep the original emissive floor and output alpha.
    vec3 litHemi = l.tint*hemi;
#if AK_CONTINUOUS
    // Attenuate indirect light in measured recesses. Leave the key,
    // authored emission floor and output alpha intact.
    vec3 ambient = l.ambient * (1. - .25*recess);
    vec4 result = vec4(color.rgb * max(sqrt(ambient*ambient + litHemi*litHemi),lum),.5*lum);
#else
    vec4 result = vec4(color.rgb * max(sqrt(l.ambient*l.ambient + litHemi*litHemi),lum),.5*lum);
#endif
#else
    vec4 result = vec4(color.rgb * max(l.ambient+l.tint*hemi,lum),.5*lum);
#endif
#else
    vec4 result = vec4(color.rgb * max(saturate(l.ambient+l.tint*hemi),lum),.5*lum);
#endif
#if SPEC
#if AK_ALBEDO_FILTER
    // Co-filterTerm reflectivity with albedo. The mask is independent of
    // normal variance, which is accounted for once by the width below.
    float spec = AK_UNLESS(w.x*tex2D(reflectivity,f.u0,adx,ady).r + w.y*tex2D(reflectivity,f.u1,adx,ady).r
               + w.z*tex2D(reflectivity,f.u2,adx,ady).r,ownSpec);
#else
    float spec = AK_UNLESS(w.x * FETCH(reflectivity,f.u0).r + w.y * FETCH(reflectivity,f.u1).r + w.z * FETCH(reflectivity,f.u2).r,FETCH(reflectivity,f.u0).r);
#endif
#if AK_LANDSCAPE
    // Broaden the lobe as the filtered normals diverge and conserve its
    // integral. Keep the original specular map, power and material tint.
#if AK_ALBEDO_FILTER
#if AK_GROUND_FILTER == 2
    spec = mix(spec,tex2D(reflectivity,f.broad).r,f.farMix)*top
        + axis.x*tex2Dbias(reflectivity,vec4(f.yz,0.,.35)).r
        + axis.y*tex2Dbias(reflectivity,vec4(f.xy,0.,.35)).r;
#elif AK_GROUND_FILTER == 3
    spec = mix(spec,tex2D(reflectivity,f.broad).r,f.farMix)*top
        + axis.x*tex2D(reflectivity,f.yz).r
        + axis.y*tex2D(reflectivity,f.xy).r;
#else
#if AK_CONTINUOUS && AK_GROUND_FILTER >= 4
#if AK_SKIP
    spec = mix(spec,AK_UNLESS(tex2D(reflectivity,f.broad,f.bbx,f.bby).r,0.),f.farMix)*top;
    if(axis.x > 0.) spec += axis.x*tex2D(reflectivity,f.yz,f.yzx*1.6471821,f.yzy*1.6471821).r;
    if(axis.y > 0.) spec += axis.y*tex2D(reflectivity,f.xy,f.xyx*1.6471821,f.xyy*1.6471821).r;
#else
    spec = mix(spec,AK_UNLESS(tex2Dbias(reflectivity,vec4(f.broad,0.,broadBias)).r,0.),f.farMix)*top
#endif
#else
    spec = mix(spec,tex2Dbias(reflectivity,vec4(f.broad,0.,.60)).r,f.farMix)*top
#endif
#if !AK_SKIP
        + AK_UNLESS(axis.x*tex2Dbias(reflectivity,vec4(f.yz,0.,.72)).r
        + axis.y*tex2Dbias(reflectivity,vec4(f.xy,0.,.72)).r,0.);
#endif
#endif
    // A cliff can occupy the full pixel. Charge measured normal variance
    // for the side projection only for its own fraction of the footprint.
    vec3 sx = sideX.xyz*2.-1.;
    vec3 sz = sideZ.xyz*2.-1.;
    variance += dot(axis,saturate(.995-vec2(dot(sx,sx),dot(sz,sz))));
#else
    spec = mix(spec,tex2D(reflectivity,f.broad).r,f.farMix) * top
        + axis.x * tex2D(reflectivity,f.yz).r + axis.y * tex2D(reflectivity,f.xy).r;
#endif
#if AK_PLAIN
    float plainSpec = spec;
#endif
#if AK_GROUND
    // The old highlight survived even on a patch facing away from the key.
    spec *= sun;
#endif
    float power = max(cPower.w,1.);
    float filtered = power / (1. + .33 * power * variance);
    spec *= (filtered + 2.)/(power + 2.) * (1. - .55*recess);
    vec3 r = cSpecular.rgb*cMaterial.rgb*spec*pow(saturate(dot(normal,l.halfway)),filtered);
#if AK_PLAIN
    plain += cSpecular.rgb*cMaterial.rgb*(plainSpec*(filtered + 2.)/(power + 2.)*pow(saturate(dot(normal,l.halfway)),filtered));
#endif
#else
    vec3 r = cSpecular.rgb*cMaterial.rgb*spec*pow(saturate(dot(normal,l.halfway)),cPower.w);
#endif
    result += vec4(r,.5*cMaterial.a*dot(r,vec3(.3,.59,.11)));
#endif
#if AK_FLIGHT && AK_FULL && AK_LANDSCAPE
#if AK_GROUND
    // Match the masonry shoulder without changing the resolve or LUT.
    float peak = max(result.r,max(result.g,result.b));
    float over = max(0.,peak-.76);
    result.rgb *= (peak-over+over/(1.+over/.24))/max(.00001,peak);
#else
    // Similar hue-preserving shoulder as AK_BASE, before pass weights.
    float peak = max(result.r,max(result.g,result.b));
    float over = max(0.,peak-.75);
    result.rgb *= (peak-over+over/(1.+over/.25))/max(.0001,peak);
#endif
#endif
#if AK_PLAIN
    // Before the masks of the passes, so that the shares of a tile still add up to one.
    result.rgb = max(result.rgb,plain);
#endif
    return result;
}

#if AK_SKIP && !SPEC
vec4 share(float w,Footprint f, Light l, sampler2D albedo, sampler2D relief)
{
    return w > 0. ? w*layer(f,l,albedo,relief,albedo) : vec4(0.);
}
#endif
vec4 terrainValue(){
    vec3 indirect=v0.rgb,vertex=v1.rgb,t0=swgTex0.xyz;
    Light l;
    l.ambient = indirect;
    l.tint = vertex;
    l.key = normalize(t0);
    l.view = normalize(VIEW);
    l.halfway = normalize(HALF_VECTOR);
    l.emission = EMIT;
    Footprint f = footprint(t1.xy);
#if AK_LANDSCAPE
    landscape(f,t1,GEO);
#if AK_RELIEF_LAYER
    vec3 toUnitFrame = vec3(f.tangentScale,f.tangentScale,1.);
    l.key = normalize(t0 * toUnitFrame);
    l.view = normalize(VIEW * toUnitFrame);
    l.halfway = normalize(HALF_VECTOR * toUnitFrame);
#endif
#endif
#if AK_PATTERNS
#if AK_VARIANT == 2 || AK_VARIANT == 5 || AK_VARIANT == 9 || AK_VARIANT == 11
    Footprint plain = f;
#endif
    f = patterned(f,pc[6].x);
#endif
#if AK_VARIANT == 0
    return layer(f,l,sD0,sN0,sD0);
#endif
#if AK_VARIANT == 1
    return layer(f,l,sD0,sN0,map2);
#endif
#if AK_VARIANT == 2
#if AK_SKIP
    float m = mask(f,tex2D(map4,t2.xy).a);
    return share(1.-m,f,l,sD0,sN0)
         + share(m,AK_LAYER(y),l,map2,map3);
#else
    return mix(layer(f,l,sD0,sN0,sD0),layer(AK_LAYER(y),l,map2,map3,sD0),mask(f,tex2D(map4,t2.xy).a));
#endif
#endif
#if AK_VARIANT == 3
#if AK_SKIP
    float weight = (1. - mask(f,tex2D(map2,t2.xy).a));
    return weight > 0. ? layer(f,l,sD0,sN0,map3) * weight : vec4(0.);
#else
    return layer(f,l,sD0,sN0,map3) * (1. - mask(f,tex2D(map2,t2.xy).a));
#endif
#endif
#if AK_VARIANT == 4
#if AK_SKIP
    float weight = mask(f,tex2D(map2,t2.xy).a);
    return weight > 0. ? layer(f,l,sD0,sN0,map3) * weight : vec4(0.);
#else
    return layer(f,l,sD0,sN0,map3) * mask(f,tex2D(map2,t2.xy).a);
#endif
#endif
#if AK_VARIANT == 5
#if AK_SKIP
    float m = mask(f,tex2D(map4,t2.xy).a);
    float q = mask(f,tex2D(map7,t3.xy).a);
    return share((1.-m)*(1.-q),f,l,sD0,sN0)
         + share(m*(1.-q),AK_LAYER(y),l,map2,map3)
         + share(q,AK_LAYER(w),l,map5,map6);
#else
    return mix(mix(layer(f,l,sD0,sN0,sD0),layer(AK_LAYER(y),l,map2,map3,sD0),mask(f,tex2D(map4,t2.xy).a)),layer(AK_LAYER(w),l,map5,map6,sD0),mask(f,tex2D(map7,t3.xy).a));
#endif
#endif
#if AK_VARIANT == 6
#if AK_SKIP
    float weight = (1. - mask(f,tex2D(map2,t2.xy).a)) * (1. - mask(f,tex2D(map3,t3.xy).a));
    return weight > 0. ? layer(f,l,sD0,sN0,map4) * weight : vec4(0.);
#else
    return layer(f,l,sD0,sN0,map4) * (1. - mask(f,tex2D(map2,t2.xy).a)) * (1. - mask(f,tex2D(map3,t3.xy).a));
#endif
#endif
#if AK_VARIANT == 7
#if AK_SKIP
    float weight = mask(f,tex2D(map2,t2.xy).a) * (1. - mask(f,tex2D(map3,t3.xy).a));
    return weight > 0. ? layer(f,l,sD0,sN0,map4) * weight : vec4(0.);
#else
    return layer(f,l,sD0,sN0,map4) * mask(f,tex2D(map2,t2.xy).a) * (1. - mask(f,tex2D(map3,t3.xy).a));
#endif
#endif
#if AK_VARIANT == 8
#if AK_SKIP
    float weight = mask(f,tex2D(map2,t3.xy).a);
    return weight > 0. ? layer(f,l,sD0,sN0,map3) * weight : vec4(0.);
#else
    return layer(f,l,sD0,sN0,map3) * mask(f,tex2D(map2,t3.xy).a);
#endif
#endif
#if AK_VARIANT == 9
#if AK_SKIP
    float m = mask(f,tex2D(map4,t2.xy).a);
    float q = mask(f,tex2D(map5,t3.xy).a);
    return share((1.-m)*(1.-q),f,l,sD0,sN0)
         + share(m*(1.-q),AK_LAYER(y),l,map2,map3);
#else
    return mix(layer(f,l,sD0,sN0,sD0),layer(AK_LAYER(y),l,map2,map3,sD0),mask(f,tex2D(map4,t2.xy).a)) * (1. - mask(f,tex2D(map5,t3.xy).a));
#endif
#endif
#if AK_VARIANT == 10
#if AK_SKIP
    float weight = (1. - mask(f,tex2D(map2,t2.xy).a)) * (1. - mask(f,tex2D(map3,t3.xy).a)) * (1. - mask(f,tex2D(map4,t4.xy).a));
    return weight > 0. ? layer(f,l,sD0,sN0,map5) * weight : vec4(0.);
#else
    return layer(f,l,sD0,sN0,map5) * (1. - mask(f,tex2D(map2,t2.xy).a)) * (1. - mask(f,tex2D(map3,t3.xy).a)) * (1. - mask(f,tex2D(map4,t4.xy).a));
#endif
#endif
#if AK_VARIANT == 11
#if AK_SKIP
    float m = mask(f,tex2D(map5,t4.xy).a);
    float q = mask(f,tex2D(map2,t3.xy).a);
    return share((1.-m)*q,f,l,sD0,sN0)
         + share(m*q,AK_LAYER(z),l,map3,map4);
#else
    return mix(layer(f,l,sD0,sN0,sD0),layer(AK_LAYER(z),l,map3,map4,sD0),mask(f,tex2D(map5,t4.xy).a)) * mask(f,tex2D(map2,t3.xy).a);
#endif
#endif
#if AK_VARIANT == 12
    return layer(f,l,sD0,sN0,map5) * mask(f,tex2D(map2,t2.xy).a) * (1. - mask(f,tex2D(map3,t3.xy).a)) * (1. - mask(f,tex2D(map4,t4.xy).a));
#endif
#if AK_VARIANT == 13
#if AK_SKIP
    float weight = mask(f,tex2D(map2,t3.xy).a) * (1. - mask(f,tex2D(map3,t4.xy).a));
    return weight > 0. ? layer(f,l,sD0,sN0,map4) * weight : vec4(0.);
#else
    return layer(f,l,sD0,sN0,map4) * mask(f,tex2D(map2,t3.xy).a) * (1. - mask(f,tex2D(map3,t4.xy).a));
#endif
#endif
#if AK_VARIANT == 14
#if AK_SKIP
    float weight = mask(f,tex2D(map2,t4.xy).a);
    return weight > 0. ? layer(f,l,sD0,sN0,map3) * weight : vec4(0.);
#else
    return layer(f,l,sD0,sN0,map3) * mask(f,tex2D(map2,t4.xy).a);
#endif
#endif
}
void main(){
 vec4 o=terrainValue();
 o.a*=uOpacity;
 int cmp=uAlpha.x, a=int(floor(clamp(o.w,0.,1.)*255.+.5)), ref=uAlpha.y;
 if(cmp==1||(cmp==2&&a>=ref)||(cmp==3&&a!=ref)||(cmp==4&&a>ref)||(cmp==5&&a<=ref)||(cmp==6&&a==ref)||(cmp==7&&a<ref))discard;
 color=vec4(mix(o.rgb,uFog.rgb,uFog.w*(1.-clamp(vf,0.,1.))),o.a);
}
)AKT"
