static const char source[]=R"SWGGL07(precision highp float;
precision highp int;
uniform vec4 pc[32];
uniform vec4 uRaster;
uniform float uOpacity;
uniform vec4 uFog;
uniform ivec2 uAlpha;
in float vf;
in vec4 v0,v1,swgTex0,t1,t2,t3,t4,t5,t6,t7;
layout(location=0) out vec4 color;
vec4 sampleBiased(highp sampler2D tex,vec4 p){return texture(tex,p.xy,p.w);}
vec4 saturate(vec4 x){return clamp(x,0.,1.);}
vec2 saturate(vec2 x){return clamp(x,0.,1.);}
vec2 positive(vec2 x){return max(x,vec2(0.));}
vec3 positive(vec3 x){return max(x,vec3(0.));}
float positive(float x){return max(x,0.);}
float saturate(float x){return clamp(x,0.,1.);}
vec3 saturate(vec3 x){return clamp(x,0.,1.);}

#if defined(AK_HULL_COMP) || defined(AK_HULL_EMIT) || defined(AK_HULL_LOD)
#define HULL_SURFACE 1
#endif
#if defined(AK_LIGHTING) && (defined(HULL_SURFACE) || defined(AK_COCKPIT_COMP) || defined(AK_BASE) || defined(AK_DETAIL))
#define RADIANCE_SURFACE 1
#endif
#ifndef AK_SIGNED_SKY
#define AK_SIGNED_SKY 0
#endif
#ifndef AK_SHEET_LOBE
#define AK_SHEET_LOBE 0
#endif
#ifndef AK_MASONRY_IRRADIANCE
#define AK_MASONRY_IRRADIANCE 0
#endif
#if AK_MASONRY_IRRADIANCE && defined(AK_SCENE_RADIANCE) && defined(AK_BRDF) && defined(AK_LIGHTING) && (defined(AK_BASE) || defined(AK_DETAIL) || defined(AK_SPEC) || defined(AK_SPEC_DETAIL) || defined(AK_WINDOW_EMISSIVE))
#define AK_RECEIVER 1
#endif
#ifndef AK_MASONRY_FILTER
#define AK_MASONRY_FILTER 0
#endif
#if AK_MASONRY_FILTER && defined(AK_SCENE_RADIANCE) && defined(AK_BRDF) && defined(AK_LIGHTING) && (defined(AK_BASE) || defined(AK_DETAIL) || defined(AK_SPEC) || defined(AK_SPEC_DETAIL) || defined(AK_WINDOW_EMISSIVE))
#define AK_SURFACE_FILTER 1
#endif
// Only mapped opaque surfaces with a verified RGB relief channel.
// Keep foliage, paint, tinted costumes, ship decals and cubemaps separate.
#if defined(AK_SCENE_RADIANCE) && defined(AK_LIGHTING) && defined(AK_BRDF) && (defined(AK_BASE) || defined(AK_DETAIL) || defined(AK_DIRT) || defined(AK_SPEC_DETAIL) || defined(AK_CARVED))
#define AK_RELIEF_LIGHT 1
#endif
// Stock cutouts and blends have no normal sampler. Object-space
// inputs also apply to the unbumped two-detail dirt program.
#if defined(AK_FAR_ALPHA) || defined(AK_FAR_PUNCHOUT) || defined(AK_FAR_DIRT)
#define OBJ_NORMAL 1
#elif defined(AK_FAR_COLOR2_ANISO)
#define AK_OBJ_H_COLOR2_SPECMAP_PP 1
#define ANISO_LOBE 1
#endif
// Non-bump programs provide the geometric normal in object space.
// Do not interpret the detail, specular or cubemap slot as a normal.
#if defined(AK_OBJ_A_DETAIL_SPECMAP) || defined(AK_OBJ_A_DETAIL_PP)
#define OBJ_DETAIL 1
#endif
#if defined(AK_OBJ_A_ENVMASK_SPECMAP) || defined(AK_OBJ_H_ENVMASK_SPECMAP) || defined(AK_OBJ_A_ENVMASK_SPEC)
#define OBJ_CUBE 1
#endif
#if defined(AK_OBJ_A_SPEC_PP) || defined(AK_OBJ_H_SPEC_PP) || defined(AK_OBJ_A_ENVMASK_SPEC)
#define OBJ_UNMASKED 1
#endif
#if defined(AK_HULL_LOD) || defined(OBJ_CUBE) || defined(OBJ_UNMASKED) || defined(AK_OBJ_A_SPECMAP_PP) || defined(AK_OBJ_H_SPECMAP_PP) || defined(AK_OBJ_H_COLOR2_SPECMAP_PP) || defined(AK_OBJ_A_DETAIL_SPECMAP) || defined(AK_OBJ_H_SPECMAP_ANISO)
#define OBJ_SPEC 1
#define HAS_SPEC 1
#endif
#if defined(OBJ_SPEC) || defined(OBJ_DETAIL) || defined(AK_OBJ_A_SIMPLE_PP) || defined(AK_OBJ_H_SIMPLE_PP) || defined(AK_OBJ_H_COLOR2_PP)
#define OBJ_NORMAL 1
#endif
#if defined(AK_HUE_COMP) || defined(AK_TINT_COMP) || defined(AK_SPEC_COMP) || defined(AK_ENV_COMP) || defined(AK_HAIR_COMP) || defined(AK_EMIT_COMP) || defined(AK_HULL_COMP) || defined(AK_HULL_EMIT) || defined(AK_COCKPIT_COMP)
#define COMPRESSED_NORMAL 1
#endif
#if defined(AK_OBJ_H_SPECMAP_ANISO) || defined(AK_HUE_ANISO) || defined(AK_TINT_ANISO) || defined(AK_SPEC_ANISO)
#define ANISO_LOBE 1
#endif
#if defined(COMPRESSED_NORMAL) || defined(ANISO_LOBE) || defined(AK_SPEC) || defined(AK_SPEC_FULL) || defined(AK_SPEC_DETAIL) || defined(AK_TINT_SPEC) || defined(AK_HUE_SPEC)
#define HAS_SPEC 1
#endif
#ifdef FAM_COMPRESSED
#define COMPRESSED_NORMAL 1
#endif
#ifdef FAM_SPEC
#define HAS_SPEC 1
#endif
// Restrict paint response to two-hue materials that carry a separate
// reflectance channel. The object's colour alpha remains a palette mix.
#if defined(AK_LIGHTING) && (defined(AK_HUE_SPEC) || defined(AK_HUE_ANISO) || defined(AK_HUE_COMP) || defined(AK_OBJ_H_COLOR2_SPECMAP_PP))
#define PAINT_SURFACE 1
#endif
#if defined(AK_LIGHTING) && (defined(AK_SPEC_DETAIL) || defined(AK_OBJ_A_DETAIL_SPECMAP))
#define DETAIL_SURFACE 1
#endif
// RGB-only energy accounting for opaque, non-emissive materials. Leave
// cubemaps, ship paint, cutouts, bloom assets and their alpha contract alone.
#if defined(AK_SCENE_RADIANCE) && defined(AK_LIGHTING) && defined(AK_BRDF) && defined(HAS_SPEC) && !defined(HULL_SURFACE) && !defined(AK_COCKPIT_COMP) && !defined(AK_HAIR_COMP) && !defined(AK_EMIT_COMP) && !defined(AK_ENV_COMP) && !defined(OBJ_CUBE)
#define AK_SURFACE_ENERGY 1
#endif
#if defined(AK_BRDF) && (defined(AK_FAMILY) || defined(AK_NEVER_DARKER))
#define AK_FLOOR 1
#endif
#define localDirection pc[0]
#ifdef AK_STEADY
// The light is added up in squares. Kept as squares up to the end that is one root for every pixel instead of up to six.
#define akFirst(square) vec3 akKey2 = square
#define akKeep(square) akKey2 = square
// ... and the colour with it: akShow for the first time, akShowAgain for another light
#define akShow(square) vec3 akRgb2 = square; vec3 rgb = base.rgb * sqrt(akRgb2); akRgb2 *= base.rgb*base.rgb
#define akShowAgain(square) akRgb2 = square; rgb = base.rgb * sqrt(akRgb2); akRgb2 *= base.rgb*base.rgb
#define akSum(square) akRgb2 = square; rgb = sqrt(akRgb2)
#define akWrap(square) vec3 wrapped2 = square, wrapped = sqrt(wrapped2)
#else
#define akAcross dot(L,H)
#define akFirst(square) vec3 key = sqrt(square)
#define akKeep(square) key = sqrt(square)
#define akShow(square) vec3 rgb = base.rgb * sqrt(square)
#define akShowAgain(square) rgb = base.rgb * sqrt(square)
#define akSum(square) rgb = sqrt(square)
#define akRgb2 rgb*rgb
#define akWrap(square) vec3 wrapped = sqrt(square)
#define wrapped2 wrapped*wrapped
#define akKey2 key*key
#endif
#define keyDiffuse pc[1]
#define keySpecular pc[2]
#define tangentMinusDiffuse pc[3]
#define tangentMinusBack pc[4]
#define tintA pc[5]
#define tintB pc[6]
#define materialSpec pc[7]
uniform highp sampler2D s0;
#define baseMap s0
#if defined(AK_FAMILY)
FAM_SAMPLERS
#elif defined(OBJ_NORMAL)
#if defined(AK_FAR_DIRT)
uniform highp sampler2D s1;
#define secondMap s1
uniform highp sampler2D s2;
#define maskMap s2
uniform highp sampler2D s3;
#define dirtMap s3
#elif defined(AK_HULL_LOD)
uniform highp sampler2D s1;
#define hueMap s1
uniform highp sampler2D s2;
#define specMap s2
#elif defined(OBJ_DETAIL)
uniform highp sampler2D s1;
#define detailMap s1
#ifdef OBJ_SPEC
uniform highp sampler2D s2;
#define specMap s2
#endif
#elif defined(OBJ_SPEC) && !defined(OBJ_UNMASKED)
uniform highp sampler2D s1;
#define specMap s1
#endif
#ifdef AK_OBJ_A_ENVMASK_SPEC
uniform highp samplerCube s1;
#define environmentMap s1
#elif defined(OBJ_CUBE)
uniform highp samplerCube s2;
#define environmentMap s2
#endif
#elif defined(AK_DIRT)
uniform highp sampler2D s1;
#define secondMap s1
uniform highp sampler2D s2;
#define maskMap s2
uniform highp sampler2D s3;
#define dirtMap s3
uniform highp sampler2D s4;
#define reliefMap s4
#elif defined(AK_SPEC_DETAIL)
uniform highp sampler2D s1;
#define detailMap s1
uniform highp sampler2D s2;
#define reliefMap s2
#elif defined(AK_ENV_COMP)
uniform highp sampler2D s1;
#define specMap s1
uniform highp sampler2D s2;
#define reliefMap s2
uniform highp samplerCube s3;
#define environmentMap s3
#else
uniform highp sampler2D s1;
#define reliefMap s1
#if defined(AK_HULL_COMP) || defined(AK_HULL_EMIT)
uniform highp sampler2D s2;
#define hueMap s2
uniform highp sampler2D s3;
#define specMap s3
#ifdef AK_HULL_EMIT
uniform highp sampler2D s4;
#define emissionMap s4
#endif
#elif defined(AK_DETAIL)
uniform highp sampler2D s2;
#define detailMap s2
#elif defined(AK_HUE_COMP) || defined(AK_HAIR_COMP)
uniform highp sampler2D s2;
#define specMap s2
#ifdef AK_HAIR_COMP
uniform highp sampler2D s3;
#define hueMap s3
#endif
#elif defined(AK_EMIT_COMP) || defined(AK_COCKPIT_COMP)
uniform highp sampler2D s2;
#define emissionMap s2
#endif
#endif

#if defined(AK_MATERIAL_MAP) && defined(AK_BRDF) && defined(HAS_SPEC)
#define HAS_MATERIAL_MAP 1
// Companion of the MAIN texture: green = metal, alpha = roughness. A one-texel texture means there is none.
uniform highp sampler2D s15;
vec3 surfaceF0;
#define SURFACE_F0 surfaceF0
#else
#define SURFACE_F0 (saturate(materialSpec.rgb) * 0.16)
#endif
#ifdef AK_BRDF
// GGX with correlated visibility. Preserve the Legacy material register
// contract rather than treating the hue and specular masks as ORM data.
// Legacy COLOR/TEXCOORD varyings have a half vector instead of a view
// vector. No ORM, probe or new constants are assumed for these effects.
float surfaceRoughness(float mask)
{
	float width2 = 2.0 / (max(1.0, localDirection.w) + 2.0);
	return clamp(sqrt(sqrt(width2)) + 0.17 * (1.0 - mask), 0.32, 0.9);
}

#ifdef AK_WOVEN
// Woven shine is a ring beside the highlight. From far that ring is narrower than what one pixel sees of the turning surface, and flashes:
// it is spread as wide as that, and as much flatter. The sum of the light stays.
// Worked out once, by the highlight; the floor (never darker) uses the same.
float akSpread = 1.0;
float akWoven(float h, float power)
{
	float wide = power * akSpread;
	return positive(pow(1.0 - abs(1.0 - 1.25 * h), wide) - 0.15) * (wide + 1.0) / (power + 1.0);
}
#endif
vec3 surfaceSpecular(vec3 N, vec3 L, vec3 H, float mask, float roughness,
                       vec3 otherLights, out vec3 diffuseLoss)
{
	float ndl = saturate(dot(N,L));
	float ndh = saturate(dot(N,H));
	float vdh = saturate(akAcross);
	// The stock VS passes H = normalize(V + L). Invert the reflection
	// before clamping cosines so a back-facing view cannot produce a glint.
	float viewCos = dot(N, 2.0 * vdh * H - L);
	float ndv = saturate(viewCos);
	float a = roughness * roughness;
	float a2 = a * a;
	float denom = ndh * ndh * (a2 - 1.0) + 1.0;
	float D = a2 / (3.14159265 * denom * denom);
	// Joint Smith visibility times N.L. Guard simultaneous grazing angles.
	vec2 c = vec2(ndl, ndv);
	vec2 projected = sqrt(a2 + (1.0 - a2) * c*c);
	float visibility = 0.5 * ndl / max(dot(c, projected.yx), 0.0001);
	vec3 f0 = SURFACE_F0;
	float f = 1.0 - vdh;
	float grazing = saturate(50.0 * max(f0.r, max(f0.g, f0.b)));
	vec3 F = mix(f0, vec3(grazing), f*f*f*f*f);
	// Fade the last two degrees of perturbed normals to suppress the
	// discontinuity when a bump tilts away from the viewer.
	float visible = saturate(ndv * 32.0);
	diffuseLoss = F * (mask * ndl * visible);
	vec3 response = F * (D * visibility);
#ifdef ANISO_LOBE
	// Keep a secondary off-axis lobe from the two-hue armor/cloth shader.
#ifdef AK_WOVEN
	float power = max(0.15, localDirection.w * 0.15), turnX = dFdx(ndh), turnY = dFdy(ndh);
	akSpread = inversesqrt(1.0 + power * power * min(1.0, turnX*turnX + turnY*turnY));
	response += f0 * (akWoven(ndh, power) * ndl);
#else
	float peak = 1.0 - abs(1.0 - 1.25 * ndh);
	response += f0 * (positive(pow(peak, max(0.15, localDirection.w * 0.15)) - 0.15) * ndl);
#endif
#endif
	return mask * (otherLights + keySpecular.rgb * (visible * response));
}
#endif

void main(){
 vec4 t0=swgTex0; if(uRaster.w>0.)t0=vec4(gl_PointCoord.x,uRaster.z<0.?1.-gl_PointCoord.y:gl_PointCoord.y,0.,1.);

vec3 indirect = v0.xyz;
#if defined(HAS_SPEC) && !defined(AK_FAMILY)
vec3 vertexSpecular = v1.xyz;
#endif
vec2 baseUV = t0.xy;
#if defined(AK_FAMILY)
FAM_INPUTS
#elif defined(AK_FAR_DIRT)
vec2 secondUV = t1.xy;
vec2 maskUV = t2.xy;
vec2 dirtUV = t3.xy;
vec3 N = t4.xyz;
#elif defined(AK_OBJ_A_DETAIL_SPECMAP)
vec2 detailUV = t1.xy;
vec2 specUV = t2.xy;
vec3 N = t3.xyz;
vec3 H = t4.xyz;
#elif defined(AK_OBJ_A_DETAIL_PP)
vec2 detailUV = t1.xy;
vec3 N = t2.xyz;
#elif defined(OBJ_CUBE)
vec3 N = t1.xyz;
vec3 viewer = t2.xyz;
vec3 H = t3.xyz;
#elif defined(OBJ_SPEC)
vec3 N = t1.xyz;
vec3 H = t2.xyz;
#elif defined(OBJ_NORMAL)
vec3 N = t1.xyz;
#elif defined(AK_DIRT)
vec2 secondUV = t1.xy;
vec2 maskUV = t2.xy;
vec2 dirtUV = t3.xy;
vec2 reliefUV = t4.xy;
vec3 L = t5.xyz;
#elif defined(AK_SPEC_DETAIL)
vec2 detailUV = t1.xy;
vec2 reliefUV = t2.xy;
vec3 L = t3.xyz;
vec3 H = t4.xyz;
#elif defined(AK_DETAIL)
vec2 reliefUV = t1.xy;
vec2 detailUV = t2.xy;
vec3 L = t3.xyz;
#else
vec2 reliefUV = t1.xy;
vec3 L = t2.xyz;
#ifdef HAS_SPEC
            
vec3 H = t3.xyz;
#ifdef AK_COCKPIT_COMP
            
vec3 cabinColor = t4.xyz;
#elif defined(AK_ENV_COMP)
            
vec3 viewer = t4.xyz;
vec3 row0 = t5.xyz;
vec3 row1 = t6.xyz;
vec3 row2 = t7.xyz;
#endif
#endif
#endif
            
#if defined(HAS_MATERIAL_MAP) && defined(AK_EYE_MAP) && defined(OBJ_NORMAL)
	// Iris behind the cornea: red is its depth below the surface (0 outside the iris). An eye is a ball, so the change of
	// the normal across the screen gives the directions of the texture; the original eye models carry no tangents.
	if (textureSize(s15, 0).x > 1) {
		vec3 eyeN = N * inversesqrt(max(dot(N,N),0.0001));
		vec3 nx = dFdx(eyeN), ny = dFdy(eyeN);
		vec2 ux = dFdx(baseUV), uy = dFdy(baseUV);
		float area = ux.x*uy.y - ux.y*uy.x;
		float depth = texture(s15, baseUV).r;
		if (depth > 0.0 && abs(area) > 1e-12) {
			vec3 alongU = (nx*uy.y - ny*ux.y) / area, alongV = (ny*ux.x - nx*uy.x) / area;
			vec3 eyeL = localDirection.xyz, eyeH = H * inversesqrt(max(dot(H,H),0.0001));
			vec3 view = 2.0 * saturate(dot(eyeL,eyeH)) * eyeH - eyeL;
			float facing = dot(eyeN,view);
			vec3 bent = (eyeN*facing - view) / max(facing,0.35) * (0.18/1.376*depth) * saturate(facing*4.0);
			vec2 shift = vec2(dot(bent,alongU)/max(dot(alongU,alongU),0.0001), dot(bent,alongV)/max(dot(alongV,alongV),0.0001));
			baseUV += shift * min(1.0, 0.06*inversesqrt(max(dot(shift,shift),1e-8)));
		}
	}
#endif
#if defined(AK_WOVEN) && defined(FAM_GLOWS)
	// Lights itself, so its colours show undimmed, and from far they flicker once no false shine lies over them: a twentieth of a level softer.
	vec4 base = texture(baseMap, baseUV, 0.05);
#else
	vec4 base = texture(baseMap, baseUV);
#endif
#if defined(AK_SEAMLESS) && defined(PAINT_SURFACE)
	// Faces use the two-colour program of dyed armour but have no dye (both tints pure white); the neck and scalp beside them use
	// the plain one. As paint, the face got another light than the scalp: an edge along the hairline.
	bool paintless = min(min(tintA.r,min(tintA.g,tintA.b)),min(tintB.r,min(tintB.g,tintB.b))) >= 1.0;
#endif
#ifdef AK_WINDOW_EMISSIVE
	// The paired a_simple_bump_vs11_for_ps11 explicitly packs L into [0,1].
	L = L * 2.0 - 1.0;
#endif
#ifdef AK_SURFACE_FILTER
	// Retain authored edges, average fine-scale chatter within the same
	// material. Never blur a fade, hue or coverage channel together with RGB.
	vec3 lower = sampleBiased(baseMap,vec4(baseUV,0.0,1.35)).rgb;
	float contrast = abs(dot(base.rgb-lower,vec3(.2126,.7152,.0722)));
	base.rgb = mix(base.rgb,lower,.58*saturate(1.25-4.5*contrast));
#endif
#ifdef OBJ_NORMAL
	vec3 L = localDirection.xyz;
#else
	vec4 relief = texture(reliefMap, reliefUV);
#endif
#if defined(AK_CUTOUT) || defined(AK_FAR_PUNCHOUT)
	if (base.a - 0.5 < 0.0) discard;
#endif
#if defined(OBJ_DETAIL) || defined(AK_DETAIL) || defined(AK_SPEC_DETAIL)
#ifdef AK_SURFACE_FILTER
	base.rgb *= sampleBiased(detailMap,vec4(detailUV,0.0,.40)).rgb;
#else
	base.rgb *= texture(detailMap, detailUV).rgb;
#endif
#elif defined(AK_DIRT) || defined(AK_FAR_DIRT)
#ifdef AK_W26_INTERIOR
	// Only DTLA matches reliefMap. Use the same coverage for the
	// colour, tangent frame and recesses without reading the mask twice.
	float wallWeight = texture(maskMap,maskUV).a;
	base.rgb = mix(texture(secondMap,secondUV).rgb,base.rgb,wallWeight);
#elif defined(AK_SURFACE_FILTER)
	vec3 second = texture(secondMap, secondUV).rgb;
	vec3 secondLow = sampleBiased(secondMap,vec4(secondUV,0.0,1.35)).rgb;
	float delta = abs(dot(second-secondLow,vec3(.2126,.7152,.0722)));
	second = mix(second,secondLow,.58*saturate(1.25-4.5*delta));
	base.rgb = mix(second,base.rgb,texture(maskMap,maskUV).a);
#else
	base.rgb = mix(texture(secondMap, secondUV).rgb, base.rgb, texture(maskMap, maskUV).a);
#endif
	base.rgb *= texture(dirtMap, dirtUV).rgb;
#endif
#if defined(HULL_SURFACE)
	// Unpainted metal (both masks zero) keeps its original albedo.
	float hueB = texture(hueMap,baseUV).a;
	base.rgb *= mix(vec3(1.0), tintA.rgb, base.a) * mix(vec3(1.0), tintB.rgb, hueB);
#elif defined(AK_HAIR_COMP)
	float hue = texture(hueMap, baseUV).a;
	base.rgb *= mix(tintA.rgb, tintB.rgb, hue);
#elif defined(AK_OBJ_H_COLOR2_SPECMAP_PP) || defined(AK_OBJ_H_COLOR2_PP) || defined(AK_HUE) || defined(AK_HUE_SPEC) || defined(AK_HUE_ANISO) || defined(AK_HUE_COMP)
	base.rgb *= mix(tintA.rgb, tintB.rgb, base.a);
#elif defined(AK_OBJ_H_SIMPLE_PP) || defined(AK_OBJ_H_SPEC_PP) || defined(AK_OBJ_H_SPECMAP_PP) || defined(AK_OBJ_H_ENVMASK_SPECMAP) || defined(AK_OBJ_H_SPECMAP_ANISO)
	base.rgb *= tintA.rgb;
#elif defined(AK_TINT) || defined(AK_TINT_SPEC) || defined(AK_TINT_BLEND) || defined(AK_TINT_ANISO) || defined(AK_TINT_COMP)
	base.rgb *= tintA.rgb;
#endif
#ifdef AK_FAMILY
	// What this program does with its pictures; the light below is the same for all.
	float famMask = 0.0, famEnv = 0.0, famCover = 1.0, famGlow = 0.0, famBloom = 0.0, famFlat = 0.0;
	vec3 famEmit = vec3(0.0);
	FAM_SURFACE
#endif
#ifdef AK_CLOSEUP
#ifdef OBJ_NORMAL
	base.rgb *= akCloseup(baseMap,baseUV,true);
#else
	base.rgb *= akCloseup(baseMap,baseUV,false);
#endif
#endif

	// Use the authored normal and the same signed hemispheric interpolation
	// as the Source pixel_program/include/functions.inc. DOT3 vertex shaders
	// leave the key out of COLOR0 and the light manager supplies its deltas.
#ifdef COMPRESSED_NORMAL
	// DXT5nm stores x in alpha and y in green. Block compression can
	// push a sample outside the unit disk, so clamp before sqrt.
	vec2 xy = relief.ag * 2.0 - 1.0;
	vec3 N = vec3(xy, sqrt(saturate(1.0 - dot(xy,xy))));
#elif !defined(OBJ_NORMAL)
	vec3 N = relief.rgb * 2.0 - 1.0;
#endif
#if defined(AK_FLOOR) && !defined(OBJ_NORMAL)
	vec3 floorN = N; // as the original reads it: not sharpened, not smoothed
#ifdef COMPRESSED_NORMAL
	floorN.z = sqrt(abs(1.0 - dot(xy,xy))); // and with its own rule for slopes over 1
#endif
#endif
#if defined(AK_MIP_ROUGHNESS) && defined(AK_SURFACE_ENERGY) && (defined(AK_SPEC) || defined(AK_SPEC_DETAIL))
#define AK_FILTERED_VARIANCE 1
	// These W2 programs have RGB normals. Read the lost vector length
	// before modifying N. Averaged unit normals carry their unresolved
	// angular variance in 1 - |mean N|^2. Ignore 8-bit rounding and
	// bound the contribution from mixed or partially covered texels.
	float filteredVariance = clamp(0.995 - dot(N,N), 0.0, 0.12);
#endif
#if defined(PAINT_SURFACE) && !defined(OBJ_NORMAL)
	// Recover shallow slopes lost to filtered normal maps. Never change a
	// flat or geometric normal. The alpha reflectance channel stays intact.
#ifdef AK_SEAMLESS
	if (!paintless)
#endif
	N.xy *= 1.08;
#endif
#if defined(AK_RELIEF_LIGHT)
#if defined(AK_CARVED)
	// Existing displacement in RGBN.a tracks the large relief on the
	// stone and the 2:1 copper fascia. Tile alpha is never used as height.
#if defined(AK_DETAIL)
	vec2 stepUV = vec2(6.0,6.0)/1024.0;
#elif defined(AK_BASE)
	vec2 stepUV = vec2(4.0,8.0)/1024.0;
#else
	vec2 stepUV = vec2(3.0,3.0)/1024.0;
#endif
	vec4 broad = sampleBiased(reliefMap,vec4(reliefUV,0.0,1.0));
	vec4 leftR = sampleBiased(reliefMap,vec4(reliefUV-vec2(stepUV.x,0),0,1.30));
	vec4 rightR = sampleBiased(reliefMap,vec4(reliefUV+vec2(stepUV.x,0),0,1.30));
	vec4 topR = sampleBiased(reliefMap,vec4(reliefUV-vec2(0,stepUV.y),0,1.30));
	vec4 bottomR = sampleBiased(reliefMap,vec4(reliefUV+vec2(0,stepUV.y),0,1.30));
	vec2 meanSlope = broad.rg*2.0-1.0;
	vec2 deltaSlope = N.xy-meanSlope;
	float variation = saturate(6.0*dot(deltaSlope,deltaSlope));
	vec2 smoothSlope = mix(N.xy,meanSlope,0.48*variation);
	vec2 lipA = vec2(leftR.r,topR.g)*2.0-1.0;
	vec2 lipB = 1.0-vec2(rightR.r,bottomR.g)*2.0;
	// Suppress isolated texture borders, independent of wrap/clamp. The
	// wider stencil never displaces a UV or samples the color map.
	vec2 bounds = 0.5-abs(fract(reliefUV)-0.5);
	vec2 supported = saturate(bounds/stepUV-1.0);
	vec2 inward = saturate(min(lipA,lipB)-0.016)*supported;
	vec2 reliefDelta = 0;
#if !defined(AK_SPEC)
	vec2 hA = vec2(leftR.a,topR.a)-broad.a;
	vec2 hB = vec2(rightR.a,bottomR.a)-broad.a;
	vec2 gradient = hA-hB;
	// A broad bevel must slope in the authored direction at both scales.
	// Limit the recovered tilt and retire it on steep or inswgCoherent detail.
	vec2 agree = saturate(80.0*gradient*meanSlope);
	reliefDelta = clamp(0.55*gradient,-0.19,0.19)*agree*supported;
	vec2 wallsA = saturate((hA-0.025)*3.3)*saturate(5.0*max(lipA,meanSlope))*supported;
	vec2 wallsB = saturate((hB-0.025)*3.3)*saturate(5.0*max(lipB,-meanSlope))*supported;
#else
	// Tiles use paired RGB-facing lips. A flat face or a lone step
	// cannot create a seam shadow.
	vec2 wallsA = saturate(inward*2.25);
	vec2 wallsB = wallsA;
#endif
	float reliefWeight = saturate(1.0-variation-1.65*dot(smoothSlope,smoothSlope));
	float agreement = saturate(35.0*dot(N.xy,meanSlope));
	N.xy = smoothSlope + (0.36*meanSlope*agreement + reliefDelta)*reliefWeight;
#else
	// Sample the existing material footprint, not screen depth. At 1024
	// this spans three texels either side of a joint. A wider mip suppresses
	// one-texel chatter. The fixed UV radius fades naturally with distance.
	vec2 radius = vec2(0.0029296875,0.0);
#if defined(AK_SURFACE_RESPONSE) && (defined(AK_DETAIL) || defined(AK_DIRT))
	// The existing five relief taps also carry smoothed height in alpha
	// on the observed masonry. Require matching normal slopes before using
	// height. Flat or absent height and uncorrelated masks get no support.
	vec4 westH  = sampleBiased(reliefMap,vec4(reliefUV-radius.xy,0.0,0.85));
	vec4 eastH  = sampleBiased(reliefMap,vec4(reliefUV+radius.xy,0.0,0.85));
	vec4 northH = sampleBiased(reliefMap,vec4(reliefUV-radius.yx,0.0,0.85));
	vec4 southH = sampleBiased(reliefMap,vec4(reliefUV+radius.yx,0.0,0.85));
	vec2 west = westH.rg, east = eastH.rg, north = northH.rg, south = southH.rg;
#else
	vec2 west  = sampleBiased(reliefMap,vec4(reliefUV-radius.xy,0.0,0.85)).rg;
	vec2 east  = sampleBiased(reliefMap,vec4(reliefUV+radius.xy,0.0,0.85)).rg;
	vec2 north = sampleBiased(reliefMap,vec4(reliefUV-radius.yx,0.0,0.85)).rg;
	vec2 south = sampleBiased(reliefMap,vec4(reliefUV+radius.yx,0.0,0.85)).rg;
#endif
	// Inward facing normal pairs identify recesses. A uniform tilt,
	// isolated texture border or single bevel cannot close a horizon.
	vec2 inward = saturate(min(vec2(west.x,north.y),1.0-vec2(east.x,south.y))*2.0-1.016);
	float cavity = saturate(2.8 * (inward.x+inward.y));
	// Blend out the unresolved part of a slope and retain the direction
	// of a swgCoherent bevel. No boost to an isolated one-sample spike.
	vec4 wideRelief = sampleBiased(reliefMap,vec4(reliefUV,0.0,1.0));
	vec2 wideSlope = wideRelief.rg * 2.0 - 1.0;
	vec2 residual = N.xy - wideSlope;
	float variation = saturate(6.0 * dot(residual,residual));
	float alignmentWeight = saturate(35.0 * dot(N.xy,wideSlope));
	vec2 reliefSlope = mix(N.xy,wideSlope,0.54 * variation);
	float bevel = alignmentWeight * saturate(1.0 - variation - 1.65 * dot(reliefSlope,reliefSlope));
#ifdef AK_SURFACE_FILTER
	// Let long swgCoherent bevels carry highlights without amplifying
	// quantization on otherwise flat stucco.
	N.xy = reliefSlope * (1.0 + 0.30 * bevel);
#else
	N.xy = reliefSlope * (1.0 + 0.68 * bevel);
#endif
#endif
#elif defined(RADIANCE_SURFACE) && !defined(OBJ_NORMAL)
	// Retain shallow authored slopes at close range. Blend back to the
	// original slopes on steep bevels and at high spatial frequency.
	// ps_2_b does not guarantee explicit derivatives. Estimate the lost
	// detail from a one-mip wider sample on the same authored normal map.
	vec4 wideNormal = sampleBiased(reliefMap, vec4(reliefUV,0.0,1.0));
#ifdef COMPRESSED_NORMAL
	vec2 slopeDelta = N.xy - (wideNormal.ag * 2.0 - 1.0);
#else
	vec2 slopeDelta = N.xy - (wideNormal.rg * 2.0 - 1.0);
#endif
	float variance = min(1.0, 2.0 * dot(slopeDelta,slopeDelta));
	float swgCoherent = saturate(1.0 - 5.0 * variance - 1.8 * dot(N.xy,N.xy));
	N.xy *= 1.0 + 0.32 * swgCoherent;
#endif
#ifdef AK_W26_INTERIOR
	// The second coat carries no authored relief. Blend toward the
	// geometric normal where that coat covers the underlying plaster.
	N = mix(vec3(0.0,0.0,1.0),N,wallWeight);
#endif
#ifdef AK_FAMILY
	N = mix(N,vec3(0.0,0.0,1.0),famFlat);
#endif
#if defined(AK_NAMED_RELIEF) && defined(OBJ_NORMAL)
	N = akRelief(N,baseUV);
#endif
#ifdef AK_CLOSEUP
	N += akSlope;
#endif
#ifdef AK_FLOOR
	// The surface and the light as the original has them; ours are used for everything above this floor.
#ifdef OBJ_NORMAL
	vec3 floorN = N;
#else
#ifdef AK_FAMILY
	floorN = mix(floorN,vec3(0.0,0.0,1.0),famFlat);
#endif
#ifdef AK_CLOSEUP
	floorN += akSlope;
#endif
#endif
#if defined(HAS_SPEC) || defined(OBJ_NORMAL) || defined(COMPRESSED_NORMAL)
	floorN *= inversesqrt(max(dot(floorN,floorN),0.0001));
#endif
	vec3 floorSoft = floorN;
#if defined(AK_NEVER_DARKER) && !defined(OBJ_NORMAL) && !defined(FAM_OWN_SHINE)
	// The light of the floor reads the relief two picture levels coarser: read sharp, it flashes on our finer relief when the camera moves.
	// Mirrors keep floorN.
	// The level is worked out here: the same through texture(..., 2.0) costs twice as much, for filtering at a slant that a floor does not need.
	vec2 floorUVx = dFdx(reliefUV), floorUVy = dFdy(reliefUV);
	float floorSize = float(textureSize(reliefMap,0).x);
	vec4 floorRelief = textureLod(reliefMap, reliefUV, 2.0 + max(0.0, log2(max(1e-9,floorSize*floorSize*max(dot(floorUVx,floorUVx),dot(floorUVy,floorUVy))))*0.5));
#ifdef COMPRESSED_NORMAL
	vec2 floorXY = floorRelief.ag * 2.0 - 1.0;
	floorSoft = vec3(floorXY, sqrt(abs(1.0 - dot(floorXY,floorXY)))); // the original's own rule for slopes over 1
#else
	floorSoft = floorRelief.rgb * 2.0 - 1.0;
#endif
#ifdef AK_FAMILY
	floorSoft = mix(floorSoft,vec3(0.0,0.0,1.0),famFlat);
#endif
#ifdef AK_CLOSEUP
	floorSoft += akSlope;
#endif
#if defined(HAS_SPEC) || defined(COMPRESSED_NORMAL)
	floorSoft *= inversesqrt(max(dot(floorSoft,floorSoft),0.0001));
#endif
#endif
	float floorFacing = dot(floorSoft,L);
#endif
	N *= inversesqrt(max(dot(N,N), 0.0001));
#ifdef AK_BRDF
#if defined(AK_SEAMLESS) && !defined(OBJ_NORMAL)
	// Where the picture is mirrored, the directions of its two halves differ and L shrinks between them. The original keeps it
	// short, so the light passes smoothly from one half to the other. Stretched back to full length it pointed straight at the
	// surface: a bright line down the middle of the forehead.
#ifdef AK_STEADY
	float span = 1.0; // the frame is put right below, nothing is left to shorten
#else
	float span = min(1.0, sqrt(dot(L,L)));
#endif
#endif
#ifdef AK_STEADY
	vec3 up = akUp * inversesqrt(max(dot(akUp,akUp),1e-20));
	L = akTilt(L, dot(up,localDirection.xyz));
#else
	L *= inversesqrt(max(dot(L,L), 0.0001));
#endif
#endif
	float facing = clamp(dot(N,L), -1.0, 1.0);
#if defined(AK_SEAMLESS) && defined(AK_BRDF) && !defined(OBJ_NORMAL)
	facing *= span;
#endif
#ifdef AK_LIGHTING
	// Legacy ramps are display-referred. Interpolate squared radiances,
	// preserving the authored front and back colors. Use a broad diffuse
	// sky lobe estimated from the two shadow-facing directional samples.
	// No constant ambient pedestal, no added light in unlit interiors.
	vec3 front = positive(keyDiffuse.rgb);
	vec3 tangent = positive(keyDiffuse.rgb + tangentMinusDiffuse.rgb);
	vec3 back = positive(tangent - tangentMinusBack.rgb);
#ifdef AK_RECEIVER
	// The paired tangent frame carries the geometric sun angle in L.z.
	// The non-bump dirt variant instead has an object-space normal.
#ifdef OBJ_NORMAL
	float plane = facing;
#else
	float plane = L.z;
#endif
#if AK_SIGNED_SKY && (defined(AK_BASE) || defined(AK_DETAIL)) && !defined(AK_CARVED)
	// The horizon used to depend only on the triangle. A recessed side
	// facing away from the key then lost the mapped normal entirely.
	// Use the signed tilt for sky visibility as well as sun incidence.
	// Attenuate noisy slopes with the existing wider-mip comparison.
	float mapped = mix(plane,facing,0.84-0.48*variation);
	float sun = saturate(mapped)*saturate(1.0+5.0*plane);
	vec3 field = mix(tangent*tangent,back*back,saturate(-mapped));
#else
	float sun = saturate(mix(plane,facing,.72))*saturate(1.0+5.0*plane);
	vec3 field = mix(tangent*tangent,back*back,saturate(-plane));
#endif
	vec3 sky = sqrt(field);
	vec3 hemi = mix(field,front*front,sun);
	vec3 bounce = 0;
#else
	vec3 sky = 0.65 * tangent + 0.35 * back;
#ifdef AK_W26_INTERIOR
	// COLOR0 already contains baked cell radiosity plus local lights.
	// Leave the directional ramp intact without a second outdoor bounce.
	vec3 bounce = 0;
#else
	vec3 bounce = sky * (0.48 + 0.22 * (1.0 - abs(facing)));
#endif
	vec3 hemi = mix(tangent*tangent, front*front, saturate(facing))
		+ (back*back - tangent*tangent) * saturate(-facing);
#endif
	akFirst(positive(hemi + bounce*bounce));
#if defined(AK_LEAF_TRANSMISSION) && !defined(AK_LEAF_CONTINUITY) && defined(AK_SCENE_RADIANCE) && defined(AK_BRDF) && (defined(AK_BLEND) || defined(AK_CUTOUT))
	// Only the approved MAIN/NRML pass receives this private c7.w marker.
	// The same two samples and authored coverage are used for every pass.
	if (materialSpec.a == -37.0)
	{
		// Thin sheets transmit a portion of direct light from behind.
		// Subtract the tangent floor so a uniform ambient field is unchanged.
		vec3 directEnergy = positive(front*front - tangent*tangent);
		float side = saturate(1.0 - abs(facing));
#ifdef AK_SURFACE_RESPONSE
		// Transmission is broader than the relief on the lit side. A thin sheet
		// follows the card normal for part of its path. Let darker pigments
		// absorb a larger share of through-light. No use of alpha as thickness.
		float sheet = mix(facing, L.z, 0.55);
		float rear = saturate(-sheet);
		float through = 0.56 * rear + 0.10 * side * side;
		vec3 pigment = 0.20 + 0.80 * saturate(2.5 * base.rgb);
#else
		float through = 0.34 * saturate(-facing) + 0.075 * side * side;
		vec3 pigment = 0.50 + 0.50 * saturate(2.0 * base.rgb);
#endif
		akKeep(positive(hemi + bounce*bounce + directEnergy * pigment * through));
	}
#endif
#ifdef AK_RELIEF_LIGHT
#ifdef AK_CARVED
	// A source aimed across a rim loses direct radiance only on the
	// opposite side. A fully lit cap retains its incident key energy.
	vec2 opposed = min(wallsA,wallsB);
	float trench = saturate(dot(opposed,vec2(.70,.70)) + dot(inward,vec2(1.3,1.3)));
	float obscured = dot(wallsA,saturate(-L.xy)) + dot(wallsB,saturate(L.xy));
	float blocker = saturate(obscured-0.32*saturate(L.z));
	float keyAccess = 1.0 - max(0.64*blocker,0.24*trench);
	float skyAccess = 1.0 - max(0.46*trench,0.18*saturate(dot(wallsA+wallsB,vec2(.5,.5))));
#ifdef AK_DETAIL
	// The approved 1024-square overarch contains a single long inset.
	// Interrogate the four authored lips in the existing alpha map.
	// Only their excess above this fragment can obscure its sky or sun.
	vec2 cell = fract(reliefUV)*1024.0;
	vec4 gap = vec4(cell.x-69.0,955.0-cell.x,cell.y-137.0,371.0-cell.y);
	float margin = min(min(gap.x,gap.y),min(gap.z,gap.w));
	float inset = saturate(margin*0.18)*saturate(1.0-4.0*broad.a);
#ifdef AK_LEDGE_GUARD
	// The ledges borrow only the low center of the recess atlas. The
	// unwrapped second UV distinguishes their disconnected charts.
	// Suppress only the long-range lip test. Keep all local relief.
	float houseLow = min(.060-abs(detailUV.y-.374),detailUV.x-.12);
	float houseHigh = min(.066-abs(detailUV.y-.775),detailUV.x-.45);
	float capitol = min(.021-abs(detailUV.y-.586),detailUV.x+2.67);
	float ledge = min(.915-abs(baseUV.x),max(capitol,max(houseLow,houseHigh)));
	inset *= 1.0-saturate(250.0*ledge);
#endif
	vec4 lip;
	lip.x = texture(reliefMap,vec2(63.5/1024.0,reliefUV.y)).a;
	lip.y = texture(reliefMap,vec2(960.5/1024.0,reliefUV.y)).a;
	lip.z = texture(reliefMap,vec2(reliefUV.x,131.5/1024.0)).a;
	lip.w = texture(reliefMap,vec2(reliefUV.x,374.5/1024.0)).a;
	// Broad penumbra for a shallow reveal. Limit the effect on the
	// most distant interior and fade it smoothly before the UV border.
	vec4 rise = saturate(1.35*(lip-broad.a-0.14));
	vec4 rangeUV = max(gap,0.0)*(1.0/34.0);
	vec4 azimuth = saturate(vec4(-L.x,L.x,-L.y,L.y));
	vec4 silhouette = saturate(3.0*(azimuth*rise-rangeUV*saturate(L.z)));
	vec4 aperture = rise/(1.0+rangeUV*rangeUV);
	float shade = dot(silhouette*aperture,vec4(.55,.55,.55,.55));
	keyAccess = min(keyAccess,1.0-inset*min(.60,shade));
	skyAccess = min(skyAccess,1.0-inset*min(.36,dot(aperture,vec4(.26,.26,.26,.26))));
#endif
#else
	// A recess loses broad irradiance even away from the sun. Only the
	// portion of the tangent light aimed across the groove sees its lip.
	// Apply visibility to squared light, not albedo or bloom coverage.
	float horizon = saturate(4.0 * (dot(abs(L.xy),inward) - positive(L.z)));
	float keyAccess = 1.0 - cavity * (0.22 + 0.44 * horizon);
	float skyAccess = 1.0 - 0.55 * cavity;
#if defined(AK_SURFACE_RESPONSE) && (defined(AK_DETAIL) || defined(AK_DIRT))
	// A single raised edge can screen a grazing key even if it has no
	// opposing lip. The earlier paired-slope term only recognized grooves.
	// Directions below are ordered west, east, north, south in tangent UV.
	vec4 neighbors = vec4(westH.a,eastH.a,northH.a,southH.a);
	vec4 slopes = vec4(west.x,1.0-east.x,north.y,1.0-south.y)*2.0-1.0;
	vec4 ridges = saturate((neighbors-wideRelief.a-0.025)*4.0) * saturate(slopes*5.0);
	vec4 aim = saturate(vec4(-L.x,L.x,-L.y,L.y));
	float blocker = saturate(dot(ridges,aim)-0.48*saturate(L.z));
	float enclosure = saturate(dot(ridges,vec4(.5,.5,.5,.5)));
	// Intersect visibility instead of multiplying the two cavity estimates.
	keyAccess = min(keyAccess,1.0-0.58*blocker);
	skyAccess = min(skyAccess,1.0-0.40*enclosure);
#endif
#endif
#ifdef AK_W26_INTERIOR
	keyAccess = mix(1.0,keyAccess,wallWeight);
	skyAccess = mix(1.0,skyAccess,wallWeight);
#endif
	// Separate the excess over the tangent floor. A recess screens the
	// broad sky and bounced light even when the key is below the horizon.
#ifdef AK_RECEIVER
	vec3 beam = positive(front*front-field) * sun;
#else
	vec3 beam = positive(front*front - tangent*tangent) * saturate(facing);
#endif
	akKeep(beam*keyAccess + (positive(hemi-beam) + bounce*bounce)*skyAccess);
#ifndef AK_W26_INTERIOR
	indirect *= sqrt(skyAccess);
#endif
#endif
#if defined(AK_LEAF_CONTINUITY) && defined(AK_SCENE_RADIANCE) && defined(AK_BRDF) && !defined(AK_RECEIVER) && !defined(AK_SURFACE_FILTER) && (defined(AK_BLEND) || defined(AK_CUTOUT) || defined(AK_BASE) || defined(AK_FAR_ALPHA) || defined(AK_FAR_PUNCHOUT))
	// Only a verified template/slot pair uploads this marker. The object
	// variant supplies an object-space light, so its z is not a sheet angle.
	if (materialSpec.a == -37.0)
	{
#ifdef OBJ_NORMAL
		float sheet = facing;
#else
		float sheet = mix(facing,L.z,0.55);
#endif
		// Broaden the cosine near grazing for leaves with unresolved
		// orientations. Split one incident budget across front and back.
		float broad = sqrt(0.10 + 0.90*sheet*sheet);
		float forward = 0.5*(broad+sheet);
		float reverse = 0.5*(broad-sheet);
		vec3 pigment = 0.42 + 0.58*saturate(2.5*base.rgb);
		vec3 coefficient = forward + 0.66*reverse*pigment;
#if AK_SHEET_LOBE
		// The broad projected cosine integrates to 0.596, versus 0.5
		// for a plane. Retain the grazing fill, redistribute the excess
		// at both peaks. Blend a fraction toward the spherical mean.
		// The base supplies pigment once. Avoid a second saturated tint
		// on the transmitted fraction of strongly colored foliage.
		float reflectance = dot(pigment,vec3(.2126,.7152,.0722));
		vec3 through = 0.66*mix(pigment,vec3(reflectance),0.65);
		vec3 projected = forward + reverse*through;
		coefficient = 0.72*projected + (0.28*0.25)*(1.0+through);
#endif
		vec3 direct = positive(front*front-tangent*tangent);
		// The existing key already includes the direct front cosine.
		// Preserve sky, back and local lights. Opaque reeds also retain
		// relief visibility, applied to both sides of the blade.
#ifdef AK_RELIEF_LIGHT
		direct *= keyAccess;
#endif
		akKeep(positive(akKey2 + direct*(coefficient-saturate(facing))));
	}
#if defined(AK_CANOPY) && (defined(AK_BLEND) || defined(AK_FAR_ALPHA))
	// Only exact, non-specular tree pairs may supply these c7 flags.
	// Integrate unresolved normals toward a broad distribution instead of
	// pointing every sub-leaf in a whole sprite along its single normal.
	if (materialSpec.a == -38.0)
	{
		float wood = materialSpec.r;
		float packedTree = materialSpec.g;
		float sprite = materialSpec.b;
#ifdef OBJ_NORMAL
		float sheet = facing;
#else
		float sheet = mix(facing,L.z,0.55);
#endif
		float broad = sqrt(0.24 + 0.76*sheet*sheet);
		vec3 trans = 0.58 * (0.50 + 0.50*saturate(2.5*base.rgb));
#if AK_CANOPY == 2
		// Negative b is a scoped test tag. Never feed it into the normal
		// spread term. Isolate reverse transmission in both lobe terms.
		trans *= saturate(sprite + 1.0);
		sprite = saturate(sprite);
#endif
		vec3 cosine = 0.5 * ((broad + sheet) + (broad - sheet) * trans);
		// The spherical mean of each signed cosine lobe is 1/4.
		float spread = 0.26 + 0.24*(1.0-base.a) + 0.24*(packedTree+sprite);
		vec3 incident = mix(cosine,0.25*(1.0+trans),spread);
		// A woody ribbon represents an opaque round twig. Backfaces get
		// the same distribution as front faces, without leaf transmission.
		incident = mix(incident,vec3(0.20+0.48*abs(sheet)),wood);
		vec3 direct = positive(front*front-tangent*tangent);
		akKeep(positive(hemi + bounce*bounce + direct*(incident-saturate(facing))));

		// Retain baked veins and seasonal hue. Compress only the bright
		// yellow-green excess, not the orange leaves or the whole scene.
		float y = dot(base.rgb,vec3(0.2126,0.7152,0.0722));
		float yellow = saturate(4.0*(min(base.r,base.g)-base.b-0.08)) *
			saturate(8.0*(base.g-base.r+0.04)) * saturate(4.0*(y-0.25));
		float dark = saturate(1.0-2.0*y);
		float gain = 1.0 + (0.36 + 0.18*wood + 0.16*sprite)*dark*dark
			- 0.16*yellow - 0.24*packedTree*saturate(4.0*(y-0.42));
		base.rgb = mix(base.rgb,vec3(y),0.22*yellow)*gain;
	}
#endif
#endif
#ifdef AK_STEADY
	vec3 key = sqrt(akKey2);
#endif
#else
	vec3 key = keyDiffuse.rgb + (1.0 - positive(facing)) * tangentMinusDiffuse.rgb
		+ min(0.0, facing) * tangentMinusBack.rgb;
#ifdef AK_STEADY
	vec3 akKey2 = key*key;
#endif
#endif
#ifdef AK_EMIT_COMP
	float emission = texture(emissionMap, baseUV).a;
	key += emission;
#endif
#ifdef AK_BRDF
#if defined(RADIANCE_SURFACE)
	// COLOR0 already includes the cockpit/nearby point lights. Accumulate
	// in the same squared-light approximation as the hemisphere above.
	// A single source keeps its intensity, two bright lights no longer
	// flatten the surface as soon as their display values sum to one.
	vec3 irradiance = indirect*indirect + akKey2;
#ifdef AK_COCKPIT_COMP
	// The cockpit mesh modulates diffuse with vertex colour but never
	// its instrument illumination. Only the cockpit uses emissive bloom.
	irradiance *= cabinColor*cabinColor;
#endif
#if defined(AK_COCKPIT_COMP) || defined(AK_HULL_EMIT)
	float emission = texture(emissionMap,baseUV).a;
	irradiance += emission*emission;
#endif
#ifdef AK_FAMILY
	irradiance += famEmit*famEmit;
#endif
	akShow(irradiance);
#else
	// Keep light above unity until the LDR shoulder, or a bright material
	// loses relief before specular is even added.
	// Match terrain, plaster and nearby fixtures. Tints and energy
    // losses remain in their original material branches.
#if defined(AK_SCENE_RADIANCE) && !defined(AK_EMIT_COMP)
#ifdef AK_WINDOW_EMISSIVE
	// MAIN.a is emission. Keep the authored emissive floor and fade in c2.a.
	akShow(indirect*indirect + akKey2 + base.a*base.a);
#elif defined(FAM_VCOLOR)
	// The colour painted on the corners dims the light, never the glow and never the shine.
	vec3 famPaint = FAM_VCOLOR;
	akShow((indirect*indirect + akKey2)*famPaint*famPaint + famEmit*famEmit);
#elif defined(AK_FAMILY)
	akShow(indirect*indirect + akKey2 + famEmit*famEmit);
#else
    akShow(indirect*indirect + akKey2);
#endif
#else
    vec3 rgb = base.rgb * positive(indirect + key);
#ifdef AK_STEADY
	vec3 akRgb2 = rgb*rgb;
#endif
#endif
#endif
#else
	vec3 rgb = base.rgb * saturate(indirect + key);
#endif
#if defined(AK_ENV_COMP) && !defined(AK_BRDF)
	// Source ENVM binds a cubemap. Sample reflection in world space.
	vec3 normalWorld = N.x * row0 + N.y * row1 + N.z * row2;
	vec3 reflected = reflect(-normalize(viewer), normalWorld);
	rgb = mix(rgb, texture(environmentMap, reflected).rgb, base.a);
#endif
	float alpha = keySpecular.a;
#ifdef AK_FAMILY
	vec3 famSky = vec3(0.0);
	rgb = mix(rgb, base.rgb, famGlow);
	alpha *= famCover;
#if defined(FAM_BLOOM) && !defined(HAS_SPEC)
	if (keyDiffuse.a <= 0.0) alpha = famBloom * tintA.r;
#endif
#if defined(FAM_CUBE) && !defined(HAS_SPEC)
	// No highlight here, so nothing says how rough the surface is: the reflection keeps the original's full share.
	famSky = texture(FAM_CUBE, reflect(-viewer*inversesqrt(max(dot(viewer,viewer),0.0001)), N)).rgb;
	rgb = mix(rgb, famSky, famEnv);
#endif
#endif
#if defined(AK_CUTOUT) || defined(AK_BLEND) || defined(AK_TINT_BLEND) || defined(AK_FAR_ALPHA) || defined(AK_FAR_PUNCHOUT)
	alpha *= base.a;
#elif defined(HAS_SPEC)
#ifdef AK_FAMILY
	float mask = famMask;
#elif defined(OBJ_UNMASKED)
	float mask = 1.0;
#elif defined(AK_OBJ_A_DETAIL_SPECMAP)
	float mask = texture(specMap, specUV).a;
#elif defined(HULL_SURFACE) || defined(OBJ_SPEC) || defined(AK_HUE_COMP) || defined(AK_HAIR_COMP) || defined(AK_ENV_COMP)
	float mask = texture(specMap, baseUV).a;
#elif defined(AK_HUE_SPEC) || defined(AK_HUE_ANISO)
	float mask = relief.a;
#elif defined(AK_SPEC_FULL)
	float mask = 1.0;
#else
	float mask = base.a;
#endif
	// Keep both material and vertex specular. Suppress direct highlights on
	// the unlit side without suppressing contributions from other lights.
#ifdef AK_STEADY
	vec3 halfway = localDirection.xyz + akLook * inversesqrt(max(dot(akLook,akLook),1e-20));
	halfway *= inversesqrt(max(dot(halfway,halfway),1e-8));
	H = akTilt(H, dot(up,halfway));
	akAcross = dot(localDirection.xyz,halfway);
#else
	H *= inversesqrt(max(dot(H,H), 0.0001));
#endif
#ifdef AK_BRDF
	float roughness = surfaceRoughness(mask);
#ifdef HAS_MATERIAL_MAP
	// Same join as the armour of the older web client: the shine mask still gates the finish, half of the squared
	// roughness comes from the map (materialMapPercent=50; 100 = the map alone, without the mask). Metal only turns the colour of the highlight towards the surface colour.
	surfaceF0 = saturate(materialSpec.rgb) * 0.16;
	vec4 finishMap = texture(s15, baseUV);
	if (textureSize(s15, 0).x > 1) {
		float authored = clamp(finishMap.a, 0.34, 0.98);
		float share = MAP_SHARE * 0.01;
		roughness = sqrt(mix(roughness*roughness, authored*authored, share <= 0.5 ? share*mask : mix(0.5*mask, 1.0, 2.0*share - 1.0)));
		float metal = saturate(finishMap.g);
		vec3 own = base.rgb * (dot(surfaceF0,vec3(0.2126,0.7152,0.0722)) / max(0.05,dot(base.rgb,vec3(0.2126,0.7152,0.0722))));
#ifndef FAM_SHINE_ONLY // no surface colour here to turn it towards
		surfaceF0 = mix(surfaceF0, min(own,vec3(1.0)), metal);
#endif
	}
#endif
#ifdef AK_FILTERED_VARIANCE
	// Use the larger estimate of GGX alpha squared. The wider mip
	// measures some of the same energy, so never add both estimates.
#ifdef AK_RELIEF_LIGHT
	filteredVariance = max(filteredVariance, 0.085 * variation);
#endif
	float widthSquared = roughness * roughness;
	roughness = min(0.90, sqrt(sqrt(widthSquared * widthSquared + filteredVariance)));
#elif defined(AK_RELIEF_LIGHT)
	// Gloss on the metal-detail family uses the existing MAIN alpha.
	// A widening footprint broadens the lobe over unresolved seams.
	roughness = min(0.90,sqrt(sqrt(roughness*roughness*roughness*roughness + 0.085 * variation)));
#endif
#if defined(AK_HULL_COMP) || defined(AK_HULL_EMIT) || defined(AK_COCKPIT_COMP)
	// Broaden the GGX footprint on unresolved seams rather than adding
	// contrast to a subpixel highlight. A flat surface keeps its power.
	roughness = min(0.90,sqrt(sqrt(roughness*roughness*roughness*roughness + 0.16 * variance)));
#endif
#ifdef AK_CALM_HIGHLIGHTS
	{
		// R5-FILAMENT-06. How fast the surface turns against the highlight between neighbouring pixels (bump, curvature and
		// far detail alike). A highlight narrower than that sparkles when the camera moves, so widen it to the pixel. The
		// estimates above measure some of the same turning: take the larger one, never the sum. Energy stays (GGX is normalized).
		vec3 turning = N - H;
		vec3 turnX = dFdx(turning), turnY = dFdy(turning);
		float sharp = surfaceRoughness(mask);
		sharp *= sharp;
		roughness = max(roughness, min(0.90, sqrt(sqrt(sharp * sharp + min(0.2, 0.30 * (dot(turnX,turnX) + dot(turnY,turnY)))))));
	}
#endif
#ifdef PAINT_SURFACE
	// The two-hue maps already contain painted highlight and shade. Share
	// direct light between diffuse and the reflective finish. Avoid adding
	// the full environment colour to a deeply saturated paint layer.
	vec3 paint = base.rgb / max(0.05, max(base.r,max(base.g,base.b)));
	float finish = sqrt(mask) * saturate(2.0 * max(materialSpec.r,max(materialSpec.g,materialSpec.b)));
	vec3 paintKey = tangent + saturate(facing)*(front-tangent) + saturate(-facing)*(back-tangent);
	vec3 paintLight = mix(key, paintKey, finish) * (1.0 - 0.36 * finish * saturate(facing));
	#ifdef AK_SEAMLESS
	if (!paintless) {
#endif
	#ifdef AK_SCENE_RADIANCE
    akShowAgain(indirect*indirect + paintLight*paintLight);
#ifdef AK_SURFACE_ENERGY
#ifdef AK_STEADY
	akKey2 = paintLight*paintLight;
#else
	key = paintLight;
#endif
#endif
#else
    rgb = base.rgb * positive(indirect + paintLight);
#ifdef AK_STEADY
	akRgb2 = rgb*rgb;
#endif
#endif
#ifdef AK_SEAMLESS
	}
#endif
#elif defined(DETAIL_SURFACE)
	// A rough specular detail material sees the broad key even near the
	// terminator. Blend squared light at grazing angles. Preserve the
	// front and back poles and leave zero-mask samples unchanged.
	float spread = 0.30 * roughness * sqrt(mask) * (1.0 - abs(facing));
	#ifdef AK_RELIEF_LIGHT
	akWrap(positive(mix(akKey2,front*front*keyAccess,spread)));
#else
	akWrap(positive(mix(akKey2,front*front,spread)));
#endif
	#ifdef AK_SCENE_RADIANCE
    akShowAgain(indirect*indirect + wrapped2);
#ifdef AK_SURFACE_ENERGY
#ifdef AK_STEADY
	akKey2 = wrapped2;
#else
	key = wrapped;
#endif
#endif
#else
    rgb = base.rgb * positive(indirect + wrapped);
#ifdef AK_STEADY
	akRgb2 = rgb*rgb;
#endif
#endif
#endif
	vec3 diffuseLoss;
#ifdef FAM_OWN_SHINE
	vec3 spec = vec3(0.0); // a second drawing step (fur, glass, visors, hair strands): the original's shine, worked out with the floor below
	diffuseLoss = spec;
#ifdef AK_WOVEN
	{
		float power = max(0.15, localDirection.w * 0.15), turning = saturate(dot(N,H)), turnX = dFdx(turning), turnY = dFdy(turning);
		akSpread = inversesqrt(1.0 + power * power * min(1.0, turnX*turnX + turnY*turnY));
	}
#endif
#else
	vec3 spec = surfaceSpecular(N,L,H,mask,roughness,vertexSpecular,diffuseLoss);
#endif
#ifdef FAM_VCOLOR
	diffuseLoss *= famPaint;
#endif
#if defined(AK_SEAMLESS) && !defined(OBJ_NORMAL)
	spec = mix(mask * vertexSpecular, spec, span);
	diffuseLoss *= span;
#endif
#if defined(AK_LIGHTING) && !defined(OBJ_CUBE) && !defined(AK_ENV_COMP) && !defined(FAM_CUBE) && !defined(FAM_SHINE_ONLY)
	// Not for a second drawing step: added on top of a colour it cannot see, the sky made fur up to a tenth too bright.
	// Where ENVM is absent, approximate broad reflected sky from c1/c3/c4.
	// Use the existing surface mask. MAIN.a is often hue, not reflectance.
	vec3 view = 2.0 * saturate(akAcross) * H - L;
	float nv = saturate(dot(N,view));
	float rim = 1.0 - nv;
	vec3 f0 = SURFACE_F0;
	vec3 fSky = mix(f0, max(f0, 1.0 - roughness), rim*rim*rim*rim*rim);
	float alignment = saturate(dot(reflect(-view,N),L));
	vec3 reflectedSky = mix(sky, front, 0.40 * alignment * alignment);
#ifdef AK_RELIEF_LIGHT
	reflectedSky *= sqrt(skyAccess);
#endif
#ifdef PAINT_SURFACE
	// Tint the broad return only. The dielectric highlight remains the
	// colour of the key. Suppress the broad return on dark unpainted trim.
#ifdef AK_SEAMLESS
	if (!paintless)
#endif
	reflectedSky *= mix(vec3(0.12,0.12,0.12),paint,0.88) * (0.4 + 0.6 * finish);
#endif
	// One transfer for the indirect reflection. Preserve disabled masks and
	// keep the reflected energy out of emissive/bloom alpha.
	vec3 reflection = sqrt(positive(fSky)) * reflectedSky
		* (mask * (1.0 - 0.60 * roughness) * saturate(nv * 16.0));
	reflection *= saturate(50.0 * max(f0.r,max(f0.g,f0.b)));
	akSum(akRgb2 + reflection*reflection);
#endif
	// Only direct diffuse shares energy with this lobe. Keep the vertex
	// lights, hemisphere fill and emissive terms independent.
	#ifdef AK_SURFACE_ENERGY
	// GGX returns an energy fraction. Only remove the reflected part of
	// the direct beam. Never subtract from ambient, reflection or COLOR0.
	vec3 incident = positive(front*front - tangent*tangent);
	vec3 vertexReturn = mask * vertexSpecular;
	vec3 beamReturn = positive(spec - vertexReturn) * keySpecular.rgb;
#ifdef AK_RECEIVER
	beamReturn *= saturate(1.0+5.0*plane);
#endif
#ifdef AK_RELIEF_LIGHT
	incident *= keyAccess;
	beamReturn *= keyAccess;
#endif
	vec3 spent = base.rgb * base.rgb * min(akKey2,incident*diffuseLoss);
	// COLOR1 is display-referred. The directional lobe already has one
	// factor of keySpecular, so multiply only its light by itself above.
	vec3 specEnergy = vertexReturn*vertexReturn + beamReturn;
	float bloomScale = tangentMinusDiffuse.a > 0.0 ? 0.25 : 1.0;
	rgb = sqrt(positive(akRgb2 - spent) + bloomScale * specEnergy);
#else
	rgb = positive(rgb - base.rgb * keyDiffuse.rgb * diffuseLoss);
#endif
#if defined(AK_ENV_COMP) || defined(OBJ_CUBE) || defined(FAM_CUBE)
#if defined(OBJ_CUBE) || (defined(FAM_CUBE) && !defined(FAM_WORLD))
	// The legacy visor passes both viewer and N in object space.
	vec3 nWorld = N;
#else
	// ENVM has its own reflection coverage in MAIN.a. Orthonormality of
	// interpolated basis rows is not guaranteed. Normalize in world space.
#ifdef AK_FAMILY
	vec3 nWorld = floorN.x * row0 + floorN.y * row1 + floorN.z * row2; // a mirror: the original's direction
#else
	vec3 nWorld = N.x * row0 + N.y * row1 + N.z * row2;
	nWorld *= inversesqrt(max(dot(nWorld,nWorld), 0.0001));
#if defined(AK_FLOOR) && defined(COMPRESSED_NORMAL)
	if(dot(xy,xy) > 1.0) nWorld = floorN.x * row0 + floorN.y * row1 + floorN.z * row2;
#endif
#endif
#endif
	viewer *= inversesqrt(max(dot(viewer,viewer), 0.0001));
	vec3 reflected = reflect(-viewer,nWorld);
	float angle = 1.0 - saturate(dot(viewer,nWorld));
	float falloff = mix(1.0 - 0.65 * roughness, 1.0, angle*angle*angle*angle*angle);
	// Positive bias softens reflection detail only when the cube has mips.
#ifdef AK_FAMILY
	// The original's full share and sharpness: these are mirrors (helmets, droids, chrome) and nobody has looked at them yet.
	famSky = texture(FAM_CUBE, reflected).rgb;
	rgb = mix(rgb, famSky, famEnv);
#else
	vec3 environment = texture(environmentMap, reflected, 3.0 * roughness * roughness).rgb;
	rgb = mix(rgb, environment, base.a * falloff);
#endif
#endif
#else
#ifdef ANISO_LOBE
	// Preserve the authored off-axis cloth and hair highlight.
	float peak = 1.0 - abs(1.0 - 1.25 * saturate(dot(H,N)));
	float shine = positive(pow(peak, localDirection.w * 0.15) - 0.15) * saturate(facing);
#else
	float lobe = pow(saturate(dot(H,N)), max(1.0, localDirection.w));
	float shine = lobe * saturate(facing * 5.0);
#endif
	vec3 spec = mask * (vertexSpecular + keySpecular.rgb * materialSpec.rgb * shine);
#endif
	#ifndef AK_SURFACE_ENERGY
	rgb += spec * (tangentMinusDiffuse.a > 0.0 ? 0.50 : 1.0);
#endif
#ifdef AK_HAIR_COMP
	alpha = saturate(base.a + hue) * keySpecular.a;
#else
#if defined(AK_FAR_COLOR2_ANISO) || defined(FAM_OWN_GLOW)
	// Stock bloom alpha comes from the authored off-axis lobe before
	// RGB scaling, independently of the new material's reflected light.
	float stockPeak = 1.0 - abs(1.0 - 1.25 * saturate(dot(H,N)));
	float stockLobe = positive(pow(stockPeak, localDirection.w * 0.15) - 0.15);
#ifdef FAM_OWN_GLOW
	stockLobe *= saturate(dot(L,N));
#else
	stockLobe *= saturate(dot(localDirection.xyz,N));
#endif
	vec3 glowSource = (stockLobe * keySpecular.rgb * materialSpec.rgb + vertexSpecular) * mask;
	float glow = dot(glowSource, vec3(0.30,0.59,0.11)) * (tangentMinusDiffuse.a > 0.0 ? 0.65 : 1.0);
#else
	float glow = dot(spec, vec3(0.30,0.59,0.11)) * (tangentMinusDiffuse.a > 0.0 ? 0.65 : 1.0);
#endif
#if defined(AK_EMIT_COMP) || defined(AK_COCKPIT_COMP)
	glow += emission * tintA.r;
#endif
#ifdef FAM_BLOOM
	glow += famBloom * tintA.r;
#endif
#ifdef FAM_SHINE_ONLY
	alpha = keyDiffuse.a > 0.0 ? keySpecular.a * glow : glow;
#else
	alpha = keyDiffuse.a > 0.0 ? keySpecular.a : glow;
#endif
#endif
#endif
#ifdef AK_BRDF
	// Preserve hue and midtones while fitting legacy additive highlights
	// in the LDR main target. Apply before quantization, leave alpha alone.
	float peakRgb = max(rgb.r,max(rgb.g,rgb.b));
	float over = positive(peakRgb - 0.76);
	rgb *= (peakRgb - over + over / (1.0 + over / 0.24)) / max(0.00001, peakRgb);
#endif
#ifdef AK_FLOOR
	// Light plus shine of the original, term by term, are the floor: our light adds squares, so two weak lamps, or a lamp and its
	// shine, came out darker than the original's plain sum.
	vec3 floorLit = v0.xyz + keyDiffuse.rgb + (1.0 - positive(floorFacing)) * tangentMinusDiffuse.rgb + min(floorFacing,0.0) * tangentMinusBack.rgb;
#ifdef AK_COCKPIT_COMP
	floorLit = saturate(floorLit) * cabinColor;
#endif
#ifdef FAM_VCOLOR
	floorLit = saturate(floorLit) * famPaint;
#endif
#if defined(AK_EMIT_COMP) && defined(AK_NEVER_DARKER)
	// Glow is not light from outside: ours has it already, and here it only made glowing edges flash.
#elif defined(AK_EMIT_COMP) || defined(AK_HULL_EMIT) || defined(AK_COCKPIT_COMP)
	floorLit += emission;
#elif defined(AK_WINDOW_EMISSIVE)
	floorLit += base.a;
#elif defined(AK_FAMILY)
	floorLit += famEmit;
#endif
	vec3 floorRgb = base.rgb * saturate(floorLit);
#ifdef AK_FAMILY
	floorRgb = mix(mix(floorRgb, base.rgb, famGlow), famSky, famEnv);
#elif defined(AK_ENV_COMP) || defined(OBJ_CUBE)
	floorRgb = mix(floorRgb, environment, base.a);
#endif
#ifdef HAS_SPEC
#ifdef FAM_OWN_SHINE
	floorSoft = N; // here it is not a floor but the shine itself: as sharp as our relief, spread below
	floorFacing = facing;
#endif
	float floorHalf = saturate(dot(H,floorSoft));
#ifdef ANISO_LOBE
#ifdef AK_WOVEN
	float floorShine = akWoven(floorHalf, max(0.0, localDirection.w) * 0.15) * saturate(floorFacing);
#else
	float floorShine = positive(pow(1.0 - abs(1.0 - 1.25 * floorHalf), localDirection.w * 0.15) - 0.15) * saturate(floorFacing);
#endif
#else
	float floorShine = pow(floorHalf, localDirection.w);
#if defined(AK_NEVER_DARKER) || defined(FAM_OWN_SHINE)
	// Where the surface turns against the highlight faster than the pixels can show, the same shine is spread wider and flatter. The sum
	// of the light stays.
	vec3 floorTurn = floorSoft - H, floorTurnX = dFdx(floorTurn), floorTurnY = dFdy(floorTurn);
	float floorPower = max(localDirection.w,0.0);
	float floorWide = floorPower / (1.0 + floorPower * min(0.3, 0.3 * (dot(floorTurnX,floorTurnX) + dot(floorTurnY,floorTurnY))));
	floorShine = pow(floorHalf, floorWide) * (floorWide + 1.0) / (floorPower + 1.0);
#endif
#endif
	vec3 floorKey = materialSpec.rgb * floorShine;
	bool floorRoom = false;
#if defined(AK_NEVER_DARKER) && !defined(FAM_OWN_SHINE)
	// Rooms with baked light: their lamps reach a wall only as shine, the colour of the key light is black there (CellObject.cpp). The
	// original room programs spread that shine like plain light (N.L instead of the highlight), times the shine colour of the material, cut at 1 together with the lamps. Divided by
	// N.z the slopes of the relief average to the flat wall.
	floorRoom = keyDiffuse.r + keyDiffuse.g + keyDiffuse.b <= 0.0;
	if(floorRoom) floorKey = materialSpec.rgb * positive(floorFacing / max(floorSoft.z,0.3));
#endif
#ifdef FAM_LAMPS_IN_SHINE
	floorKey += vertexSpecular * floorShine;
	floorKey *= keySpecular.rgb;
#else
	floorKey = vertexSpecular + keySpecular.rgb * floorKey;
#endif
	if(floorRoom) floorKey = min(floorKey,vec3(1.0));
	vec3 floorSpec = mask * floorKey;
#ifdef AK_HULL_LOD
	floorSpec *= mask; // the original takes the mask twice here
#endif
	floorRgb += floorSpec * (tangentMinusDiffuse.a > 0.0 && !floorRoom ? 0.5 : 1.0);
#endif
#ifdef FAM_OWN_SHINE
	rgb = floorRgb;
#else
	rgb = max(rgb, floorRgb);
#endif
#endif
#ifdef FAM_OWN_SHINE
	alpha = dot(floorSpec, vec3(0.30,0.59,0.11)) * (tangentMinusDiffuse.a > 0.0 ? 0.65 : 1.0) * (keyDiffuse.a > 0.0 ? keySpecular.a : 1.0);
#endif
#ifdef FAM_SHINE_ONLY
	rgb *= keySpecular.a; // a second drawing step, added on top: it fades by getting darker
#ifdef FAM_MASK_TWICE
	rgb *= mask; // the original takes it twice here
#endif
#endif
	vec4 o=vec4(rgb,alpha);
 o.a*=uOpacity;
 int cmp=uAlpha.x, a=int(floor(clamp(o.w,0.,1.)*255.+.5)), ref=uAlpha.y;
 if(cmp==1||(cmp==2&&a>=ref)||(cmp==3&&a!=ref)||(cmp==4&&a>ref)||(cmp==5&&a<=ref)||(cmp==6&&a==ref)||(cmp==7&&a<ref))discard;
 color=vec4(mix(o.rgb,uFog.rgb,uFog.w*(1.-clamp(vf,0.,1.))),o.a);
}
)SWGGL07";
