// Lit programs of the game beyond the 68 of cases.inc, written by families/gen.py from the shipped programs. See select.h.
static constexpr Family families[]={
 {{"pixel_program/a_simple_cbmp_ps20.psh",756,0x78bc1848c1424a31ULL,"AK_F_A_SIMPLE_CBMP",true,false,263,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;\n"
  "#define FAM_SURFACE \n"},
 {{"pixel_program/a_detail_cbmp_ps20.psh",844,0x52a4ce09d0b0e1a4ULL,"AK_F_A_DETAIL_CBMP",true,false,271,7,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t3.xyz;\n"
  "#define FAM_SURFACE base.rgb*=texture(s2,t2.xy).rgb;\n"},
 {{"pixel_program/h_color2_cbmp_ps20.psh",892,0xcebfa965512b29e4ULL,"AK_F_H_COLOR2_CBMP",true,false,263,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;\n"
  "#define FAM_SURFACE base.rgb*=mix(tintA.rgb,tintB.rgb,base.a);\n"},
 {{"pixel_program/h_simple_cbmp_ps20.psh",808,0xd1935019aab58298ULL,"AK_F_H_SIMPLE_CBMP",true,false,263,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;\n"
  "#define FAM_SURFACE base.rgb*=tintA.rgb;\n"},
 {{"pixel_program/h_color2w_cbmp_ps20.psh",1044,0x18e8f0be3a1911d9ULL,"AK_F_H_COLOR2W_CBMP",true,false,263,7,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;\n"
  "#define FAM_SURFACE base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s2,baseUV).a);\n"},
 {{"pixel_program/a_alpha_cbmp_ps20.psh",760,0xf5073e6cbb1fb751ULL,"AK_F_A_ALPHA_CBMP",true,false,263,3,0},false,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;\n"
  "#define FAM_SURFACE famCover=base.a;\n"},
 {{"pixel_program/h_alpha_cbmp_ps20.psh",812,0xea2ce95e7a9e1d64ULL,"AK_F_H_ALPHA_CBMP",true,false,263,3,0},false,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;\n"
  "#define FAM_SURFACE base.rgb*=tintA.rgb;famCover=base.a;\n"},
 {{"pixel_program/a_punchout_cbmp_ps20.psh",784,0x2dd601eb4ac58123ULL,"AK_F_A_PUNCHOUT_CBMP",true,false,263,3,0},false,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;\n"
  "#define FAM_SURFACE famCover=base.a;if(famCover<0.5)discard;\n"},
 {{"pixel_program/a_2blend_dirt_cbmp_ps20.psh",1000,0x7494646fdeef0971ULL,"AK_F_A_2BLEND_DIRT_CBMP",true,false,319,31,0},false,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s4\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;uniform highp sampler2D s4;\n"
  "#define FAM_INPUTS vec2 reliefUV=t4.xy;vec3 L=t5.xyz;\n"
  "#define FAM_SURFACE base.rgb=mix(texture(s1,t1.xy).rgb,base.rgb,texture(s2,t2.xy).a);base.rgb*=texture(s3,t3.xy).rgb;\n"},
 {{"pixel_program/a_detail_dirt_cbmp_ps20.psh",928,0x08d4203467366ae3ULL,"AK_F_A_DETAIL_DIRT_CBMP",true,false,287,15,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t4.xyz;\n"
  "#define FAM_SURFACE base.rgb*=texture(s2,t2.xy).rgb*texture(s3,t3.xy).rgb;\n"},
 {{"pixel_program/a_emismap_cbmp_ps20.psh",804,0xeb6f73dd5991bdb8ULL,"AK_F_A_EMISMAP_CBMP",true,false,263,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz*2.-1.;\n"
  "#define FAM_SURFACE famEmit=vec3(base.a);\n"},
 {{"pixel_program/a_simple_bump_decal_ps20.psh",760,0x58ba4ae4dce7bee7ULL,"AK_F_A_SIMPLE_BUMP_DECAL",true,false,271,7,0},true,
  "#define AK_FAMILY 1\n"
  "#define RADIANCE_SURFACE 1\n"
  "#define reliefMap s2\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec2 reliefUV=t2.xy;vec3 L=t3.xyz;\n"
  "#define FAM_SURFACE vec4 decal=texture(s1,t1.xy);base.rgb=mix(base.rgb,decal.rgb,decal.a);famFlat=decal.a;\n"},
 {{"pixel_program/a_specmap_cbmp_detail_ps20.psh",1192,0x14cd7eb1d8f3a5d7ULL,"AK_F_A_SPECMAP_CBMP_DETAIL",true,false,799,7,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define reliefMap s2\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec2 reliefUV=t2.xy;vec3 L=t3.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t4.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;base.rgb*=texture(s1,t1.xy).rgb;\n"},
 {{"pixel_program/a_specmap_cbmp_aniso_ps20.psh",1264,0xd9a83760b5ca1856ULL,"AK_F_A_SPECMAP_CBMP_ANISO",true,false,783,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;\n"},
 {{"pixel_program/a_specmap_cbmp_aniso_detail_ps20.psh",1352,0x34f68e24bfae6375ULL,"AK_F_A_SPECMAP_CBMP_ANISO_DETAIL",true,false,799,7,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define reliefMap s2\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec2 reliefUV=t2.xy;vec3 L=t3.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t4.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;base.rgb*=texture(s1,t1.xy).rgb;\n"},
 {{"pixel_program/h_specmap_cbmp_aniso_ps20.psh",1312,0x4c14c71c83fdff45ULL,"AK_F_H_SPECMAP_CBMP_ANISO",true,false,783,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;base.rgb*=tintA.rgb;\n"},
 {{"pixel_program/h_color2_specmap_cbmp_aniso_ps20.psh",1456,0x80348ead95e17b89ULL,"AK_F_H_COLOR2_SPECMAP_CBMP_ANISO",true,false,783,7,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define PAINT_SURFACE 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s2,baseUV).a;base.rgb*=mix(tintA.rgb,tintB.rgb,base.a);\n"},
 {{"pixel_program/h_color2w_specmap_bump_ps20.psh",1336,0xde84a27b57175bc8ULL,"AK_F_H_COLOR2W_SPECMAP_BUMP",true,false,783,15,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s3,baseUV).a;base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s2,baseUV).a);\n"},
 {{"pixel_program/h_color2w_specmap_bump_detail_ps20.psh",1420,0x1004b2526f539e07ULL,"AK_F_H_COLOR2W_SPECMAP_BUMP_DETAIL",true,false,799,31,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;uniform highp sampler2D s4;\n"
  "#define FAM_INPUTS vec2 reliefUV=t2.xy;vec3 L=t3.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t4.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s3,baseUV).a;base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s2,baseUV).a);base.rgb*=texture(s4,t1.xy).rgb;\n"},
 {{"pixel_program/h_color2w_specmap_cbmp_aniso_ps20.psh",1588,0xa8eac86edb337a19ULL,"AK_F_H_COLOR2W_SPECMAP_CBMP_ANISO",true,false,783,15,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s3,baseUV).a;base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s2,baseUV).a);\n"},
 {{"pixel_program/h_color2w_specmap_bump_emismap_ps20.psh",1408,0xfccae35261ad6cddULL,"AK_F_H_COLOR2W_SPECMAP_BUMP_EMISMAP",true,false,783,31,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;uniform highp sampler2D s4;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s3,baseUV).a;famEmit=vec3(texture(s4,baseUV).a);base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s2,baseUV).a);\n"},
 {{"pixel_program/a_specmap_bump_emismap_ps20.psh",1028,0x9a59c8127b766ad5ULL,"AK_F_A_SPECMAP_BUMP_EMISMAP",true,false,783,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;famEmit=vec3(relief.a);\n"},
 {{"pixel_program/a_detail_specmap_cbmp_emismap_bloom_ps20.psh",1316,0xb499e83d6408f198ULL,"AK_F_A_DETAIL_SPECMAP_CBMP_EMISMAP_BLOOM",true,false,799,15,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_BLOOM 1\n"
  "#define reliefMap s2\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;\n"
  "#define FAM_INPUTS vec2 reliefUV=t2.xy;vec3 L=t3.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t4.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;float e=texture(s3,baseUV).a;famEmit=vec3(e);famBloom=e;base.rgb*=texture(s1,t1.xy).rgb;\n"},
 {{"pixel_program/a_specmap_cbmp_aniso_emismap_bloom_ps20.psh",1388,0xe4fd8ba53fef6b60ULL,"AK_F_A_SPECMAP_CBMP_ANISO_EMISMAP_BLOOM",true,false,783,7,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_BLOOM 1\n"
  "#define FAM_GLOWS 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;float e=texture(s2,baseUV).a;famEmit=vec3(e);famBloom=e;\n"},
 {{"pixel_program/h_color2w_envmask_specmap_cbmp_ps20.psh",1724,0x77b066f4488b67bbULL,"AK_F_H_COLOR2W_ENVMASK_SPECMAP_CBMP",true,false,1023,31,16},false,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_CUBE s4\n"
  "#define reliefMap s3\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;uniform highp samplerCube s4;\n"
  "#define FAM_WORLD 1\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;vec3 viewer=t4.xyz;vec3 row0=t5.xyz,row1=t6.xyz,row2=t7.xyz;\n"
  "#define FAM_SURFACE vec4 m=texture(s2,baseUV);famMask=m.r;famEnv=m.a;base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s1,baseUV).a);\n"},
 {{"pixel_program/h_color2_envmask_specmap_cbmp_ps20.psh",1592,0x135b38b120b17671ULL,"AK_F_H_COLOR2_ENVMASK_SPECMAP_CBMP",true,false,1023,15,8},false,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_CUBE s3\n"
  "#define reliefMap s2\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp samplerCube s3;\n"
  "#define FAM_WORLD 1\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;vec3 viewer=t4.xyz;vec3 row0=t5.xyz,row1=t6.xyz,row2=t7.xyz;\n"
  "#define FAM_SURFACE vec4 m=texture(s1,baseUV);famMask=m.r;famEnv=m.a;base.rgb*=mix(tintA.rgb,tintB.rgb,base.a);\n"},
 {{"pixel_program/a_specmap_aniso_ps20.psh",1128,0xb1681c0ccab74c55ULL,"AK_F_A_SPECMAP_ANISO",true,false,775,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t2.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s1,baseUV).a;\n"},
 {{"pixel_program/h_color2_envmask_specmap_ps20.psh",1308,0x0dbc7b066e878ffaULL,"AK_F_H_COLOR2_ENVMASK_SPECMAP",true,false,783,7,4},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_CUBE s2\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp samplerCube s2;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;vec3 viewer=t2.xyz;\n"
  "#define FAM_SURFACE vec4 m=texture(s1,baseUV);famMask=m.r;famEnv=m.a;base.rgb*=mix(tintA.rgb,tintB.rgb,base.a);\n"},
 {{"pixel_program/h_color2_envmask_specmap_aniso_ps20.psh",1464,0x5ba33e8258671c86ULL,"AK_F_H_COLOR2_ENVMASK_SPECMAP_ANISO",true,false,783,7,4},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_CUBE s2\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp samplerCube s2;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;vec3 viewer=t2.xyz;\n"
  "#define FAM_SURFACE vec4 m=texture(s1,baseUV);famMask=m.r;famEnv=m.a;base.rgb*=mix(tintA.rgb,tintB.rgb,base.a);\n"},
 {{"pixel_program/h_color2_envmask_specmap_emismap_ps20.psh",1376,0x0e4b8185f592c776ULL,"AK_F_H_COLOR2_ENVMASK_SPECMAP_EMISMAP",true,false,783,15,8},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_CUBE s3\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp samplerCube s3;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;vec3 viewer=t2.xyz;\n"
  "#define FAM_SURFACE vec4 m=texture(s2,baseUV);famMask=m.r;famEnv=m.a;famEmit=vec3(texture(s1,baseUV).a);base.rgb*=mix(tintA.rgb,tintB.rgb,base.a);\n"},
 {{"pixel_program/h_envmask_specmap_aniso_ps20.psh",1380,0xf54ba986c188f5a4ULL,"AK_F_H_ENVMASK_SPECMAP_ANISO",true,false,783,7,4},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_CUBE s2\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp samplerCube s2;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;vec3 viewer=t2.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s1,baseUV).a;famEnv=base.a;base.rgb*=tintA.rgb;\n"},
 {{"pixel_program/a_envmask_specmap_detail_ps20.psh",1256,0x156e4bd50031a718ULL,"AK_F_A_ENVMASK_SPECMAP_DETAIL",true,false,799,15,8},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_CUBE s3\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp samplerCube s3;\n"
  "#define FAM_INPUTS vec3 N=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t4.xyz;vec3 viewer=t3.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s2,baseUV).a;famEnv=base.a;base.rgb*=texture(s1,t1.xy).rgb;\n"},
 {{"pixel_program/a_envmask_specmap_detail_emismap_ps20.psh",1272,0x4f841e0fca4a6d36ULL,"AK_F_A_ENVMASK_SPECMAP_DETAIL_EMISMAP",true,false,799,15,8},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_CUBE s3\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp samplerCube s3;\n"
  "#define FAM_INPUTS vec3 N=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t4.xyz;vec3 viewer=t3.xyz;\n"
  "#define FAM_SURFACE vec4 m=texture(s2,baseUV);famEnv=m.r;famMask=m.a;famEmit=vec3(base.a);base.rgb*=texture(s1,t1.xy).rgb;\n"},
 {{"pixel_program/a_specmap_emismap_bloom_ps20.psh",1036,0x1003636b57ef777aULL,"AK_F_A_SPECMAP_EMISMAP_BLOOM",true,false,775,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_BLOOM 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t2.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;float e=texture(s1,baseUV).a;famEmit=vec3(e);famBloom=e;\n"},
 {{"pixel_program/a_specmap_emismap_pp_ps20.psh",980,0x91cb5ace5f7b767bULL,"AK_F_A_SPECMAP_EMISMAP_PP",true,false,775,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t2.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;famEmit=vec3(texture(s1,baseUV).a);\n"},
 {{"pixel_program/a_specmap_aniso_emismap_ps20.psh",1144,0x6c13c60e3d74c655ULL,"AK_F_A_SPECMAP_ANISO_EMISMAP",true,false,775,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_GLOWS 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t2.xyz;\n"
  "#define FAM_SURFACE vec4 m=texture(s1,baseUV);famMask=m.a;famEmit=m.rgb;\n"},
 {{"pixel_program/h_color2w_specmap_emismap_ps20.psh",1284,0xb13cc4734e7054a7ULL,"AK_F_H_COLOR2W_SPECMAP_EMISMAP",true,false,775,15,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t2.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s2,baseUV).a;famEmit=vec3(texture(s3,baseUV).a);base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s1,baseUV).a);\n"},
 {{"pixel_program/h_color2_detail_specmap_ps20.psh",1192,0x8531b05a42941f6eULL,"AK_F_H_COLOR2_DETAIL_SPECMAP",true,false,783,7,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define PAINT_SURFACE 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec3 N=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s2,baseUV).a;base.rgb*=mix(tintA.rgb,tintB.rgb,base.a);base.rgb*=texture(s1,t1.xy).rgb;\n"},
 {{"pixel_program/h_detail_specmap_ps20.psh",1120,0xf5b6e8524b32262bULL,"AK_F_H_DETAIL_SPECMAP",true,false,799,7,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec3 N=t3.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t4.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s2,t2.xy).a;base.rgb*=tintA.rgb;base.rgb*=texture(s1,t1.xy).rgb;\n"},
 {{"pixel_program/a_replace0_specmap_decal_ps20.psh",1000,0x33e9a076ca20cd78ULL,"AK_F_A_REPLACE0_SPECMAP_DECAL",true,false,783,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec3 N=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;vec4 r=texture(s1,t1.xy);base.rgb=mix(base.rgb,r.rgb,r.a);\n"},
 {{"pixel_program/a_2blend_specmap_dirt_ps20.psh",1224,0x90380a1b3f8fbd37ULL,"AK_F_A_2BLEND_SPECMAP_DIRT",true,false,895,31,0},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;uniform highp sampler2D s4;\n"
  "#define FAM_INPUTS vec3 N=t5.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t6.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s4,t4.xy).a;base.rgb=mix(texture(s1,t1.xy).rgb,base.rgb,texture(s2,t2.xy).a);base.rgb*=texture(s3,t3.xy).rgb;\n"},
 {{"pixel_program/a_2blend_specmap_dirt_aniso_ps20.psh",1328,0x2b4d1f8f994778b2ULL,"AK_F_A_2BLEND_SPECMAP_DIRT_ANISO",true,false,831,15,0},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;\n"
  "#define FAM_INPUTS vec3 N=t4.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t5.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;base.rgb=mix(texture(s1,t1.xy).rgb,base.rgb,texture(s2,t2.xy).a);base.rgb*=texture(s3,t3.xy).rgb;\n"},
 {{"pixel_program/a_2blend_ps20.psh",768,0xa66f642b12437b37ULL,"AK_F_A_2BLEND",true,false,271,7,0},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec3 N=t3.xyz;\n"
  "#define FAM_SURFACE base.rgb=mix(texture(s1,t1.xy).rgb,base.rgb,texture(s2,t2.xy).a);\n"},
 {{"pixel_program/a_detail_dirt_ps20.psh",780,0x05901959ab39a237ULL,"AK_F_A_DETAIL_DIRT",true,false,271,7,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec3 N=t3.xyz;\n"
  "#define FAM_SURFACE base.rgb*=texture(s1,t1.xy).rgb*texture(s2,t2.xy).rgb;\n"},
 {{"pixel_program/a_3uv_blend_ps20.psh",768,0x58536f26711d8b56ULL,"AK_F_A_3UV_BLEND",true,false,271,7,0},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec3 N=t3.xyz;\n"
  "#define FAM_SURFACE base.rgb=mix(texture(s1,t1.xy).rgb,base.rgb,texture(s2,t2.xy).a);\n"},
 {{"pixel_program/a_replace0_decal_ps20.psh",700,0x73db6285e4deda99ULL,"AK_F_A_REPLACE0_DECAL",true,false,263,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec3 N=t2.xyz;\n"
  "#define FAM_SURFACE vec4 r=texture(s1,t1.xy);base.rgb=mix(base.rgb,r.rgb,r.a);\n"},
 {{"pixel_program/h_color2w_pp_ps20.psh",852,0xb828404006be8e05ULL,"AK_F_H_COLOR2W_PP",true,false,259,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;\n"
  "#define FAM_SURFACE base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s1,baseUV).a);\n"},
 {{"pixel_program/h_alpha_pp_ps20.psh",664,0xc2338fc3d39f8f5dULL,"AK_F_H_ALPHA_PP",true,false,259,1,0},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SAMPLERS \n"
  "#define FAM_INPUTS vec3 N=t1.xyz;\n"
  "#define FAM_SURFACE base.rgb*=tintA.rgb;famCover=base.a;\n"},
 {{"pixel_program/h_punchout_ps20.psh",688,0x0302c4af491f0138ULL,"AK_F_H_PUNCHOUT",true,false,259,1,0},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SAMPLERS \n"
  "#define FAM_INPUTS vec3 N=t1.xyz;\n"
  "#define FAM_SURFACE base.rgb*=tintA.rgb;famCover=base.a;if(famCover<0.5)discard;\n"},
 {{"pixel_program/h_alpha_color2_pp_ps20.psh",840,0x9d067f1a9906d172ULL,"AK_F_H_ALPHA_COLOR2_PP",true,false,259,3,0},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;\n"
  "#define FAM_SURFACE float hueB=texture(s1,baseUV).a;float hueA=clamp(base.a-hueB,0.,1.);famCover=clamp(base.a+hueB,0.,1.);base.rgb*=mix(tintB.rgb,tintA.rgb,hueA);\n"},
 {{"pixel_program/a_emismap_bloom_ps20.psh",720,0x6185465e0f541e2fULL,"AK_F_A_EMISMAP_BLOOM",true,false,259,1,0},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_BLOOM 1\n"
  "#define FAM_SAMPLERS \n"
  "#define FAM_INPUTS vec3 N=t1.xyz;\n"
  "#define FAM_SURFACE famGlow=base.a;famBloom=base.a;\n"},
 {{"pixel_program/a_punchout_emismap_bloom_ps20.psh",800,0xa5bcaeafafc2e9e2ULL,"AK_F_A_PUNCHOUT_EMISMAP_BLOOM",true,false,259,3,0},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_BLOOM 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;\n"
  "#define FAM_SURFACE if(base.a<0.5)discard;famGlow=texture(s1,baseUV).a;famBloom=famGlow;\n"},
 {{"pixel_program/a_punchout_emismap_ps20.psh",732,0x37111f0901e289dfULL,"AK_F_A_PUNCHOUT_EMISMAP",true,false,259,3,0},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;\n"
  "#define FAM_SURFACE famCover=base.a;if(famCover<0.5)discard;famGlow=texture(s1,baseUV).a;\n"},
 {{"pixel_program/a_envmask_pp_ps20.psh",796,0x41ad0f159b01e875ULL,"AK_F_A_ENVMASK_PP",true,false,263,3,2},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_CUBE s1\n"
  "#define FAM_SAMPLERS uniform highp samplerCube s1;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 viewer=t2.xyz;\n"
  "#define FAM_SURFACE famEnv=base.a;\n"},
 {{"pixel_program/h_envmask_pp_ps20.psh",848,0x2440861f67179d81ULL,"AK_F_H_ENVMASK_PP",true,false,263,3,2},true,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_CUBE s1\n"
  "#define FAM_SAMPLERS uniform highp samplerCube s1;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 viewer=t2.xyz;\n"
  "#define FAM_SURFACE famEnv=base.a;base.rgb*=tintA.rgb;\n"},
 {{"pixel_program/a_alpha_envmask_ps20.psh",872,0x6a9cace4febb36b0ULL,"AK_F_A_ALPHA_ENVMASK",true,false,263,7,4},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_CUBE s2\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp samplerCube s2;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 viewer=t2.xyz;\n"
  "#define FAM_SURFACE famEnv=texture(s1,baseUV).a;famCover=clamp(base.a+famEnv,0.,1.);\n"},
 {{"pixel_program/a_punchout_envmask_ps20.psh",896,0x6c46735ee4e58913ULL,"AK_F_A_PUNCHOUT_ENVMASK",true,false,263,7,4},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_CUBE s2\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp samplerCube s2;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 viewer=t2.xyz;\n"
  "#define FAM_SURFACE famEnv=texture(s1,baseUV).a;famCover=clamp(base.a+famEnv,0.,1.);if(famCover<0.5)discard;\n"},
 {{"pixel_program/h_alpha_color2_envmask_ps20.psh",1104,0xe256480769a28a80ULL,"AK_F_H_ALPHA_COLOR2_ENVMASK",true,false,263,15,8},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_CUBE s3\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp samplerCube s3;\n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 viewer=t2.xyz;\n"
  "#define FAM_SURFACE float hueB=texture(s1,baseUV).a;float hueA=clamp(base.a-hueB,0.,1.);famEnv=texture(s2,baseUV).a;famCover=clamp(base.a+hueA+famEnv,0.,1.);base.rgb*=mix(tintB.rgb,tintA.rgb,hueA);\n"},
 {{"pixel_program/a_specmap_bump_aniso_detail_ps20.psh",1260,0x58dd3c0b7be50db5ULL,"AK_F_A_SPECMAP_BUMP_ANISO_DETAIL",true,false,799,7,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define AK_SURFACE_ENERGY 1\n"
  "#define FAM_OWN_GLOW 1\n"
  "#define reliefMap s2\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;\n"
  "#define FAM_INPUTS vec2 reliefUV=t2.xy;vec3 L=t3.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t4.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;base.rgb*=texture(s1,t1.xy).rgb;\n"},
 {{"pixel_program/h_color2w_specmap_bump_aniso_detail_ps20.psh",1580,0xfc552039192c90e7ULL,"AK_F_H_COLOR2W_SPECMAP_BUMP_ANISO_DETAIL",true,false,799,31,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_OWN_GLOW 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;uniform highp sampler2D s4;\n"
  "#define FAM_INPUTS vec2 reliefUV=t2.xy;vec3 L=t3.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t4.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s3,baseUV).a;base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s2,baseUV).a);base.rgb*=texture(s4,t1.xy).rgb;\n"},
 {{"pixel_program/h_color2w_specmap_cbmp_aniso_detail_ps20.psh",1672,0x141d1cc2cfc367bcULL,"AK_F_H_COLOR2W_SPECMAP_CBMP_ANISO_DETAIL",true,false,799,31,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_OWN_GLOW 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;uniform highp sampler2D s4;\n"
  "#define FAM_INPUTS vec2 reliefUV=t2.xy;vec3 L=t3.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t4.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s3,baseUV).a;base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s2,baseUV).a);base.rgb*=texture(s4,t1.xy).rgb;\n"},
 {{"pixel_program/a_specmap_bump_emismap_vcolor_ps20.psh",1044,0x55453e66a615d04fULL,"AK_F_A_SPECMAP_BUMP_EMISMAP_VCOLOR",true,false,799,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_VCOLOR vec3(t4)\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;famEmit=vec3(relief.a);\n"},
 {{"pixel_program/a_specmap_bump_aniso_emismap_ps20.psh",1188,0xdf49d1e9ebb05abeULL,"AK_F_A_SPECMAP_BUMP_ANISO_EMISMAP",true,false,783,3,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_GLOWS 1\n"
  "#define FAM_OWN_GLOW 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;famEmit=vec3(relief.a);\n"},
 {{"pixel_program/h_color2w_specmap_bump_aniso_ps20.psh",1496,0xd44b22556dc18bb2ULL,"AK_F_H_COLOR2W_SPECMAP_BUMP_ANISO",true,false,783,15,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_OWN_GLOW 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s3,baseUV).a;base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s2,baseUV).a);\n"},
 {{"pixel_program/h_color2w_specmap_bump_aniso_emismap_ps20.psh",1664,0xb1be1af60b229244ULL,"AK_F_H_COLOR2W_SPECMAP_BUMP_ANISO_EMISMAP",true,false,783,31,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_GLOWS 1\n"
  "#define FAM_OWN_GLOW 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;uniform highp sampler2D s4;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s3,baseUV).a;famEmit=vec3(texture(s4,baseUV).a);base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s2,baseUV).a);\n"},
 {{"pixel_program/h_color2w_specmap_cbmp_aniso_emismap_ps20.psh",1756,0xf2a2478f8503cc3eULL,"AK_F_H_COLOR2W_SPECMAP_CBMP_ANISO_EMISMAP",true,false,783,31,0},true,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_GLOWS 1\n"
  "#define FAM_OWN_GLOW 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;uniform highp sampler2D s2;uniform highp sampler2D s3;uniform highp sampler2D s4;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v1.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=texture(s3,baseUV).a;famEmit=vec3(texture(s4,baseUV).a);base.rgb*=mix(vec3(1.),tintA.rgb,base.a)*mix(vec3(1.),tintB.rgb,texture(s2,baseUV).a);\n"},
 {{"pixel_program/specmap_bump_light_pass_ps20.psh",844,0x2cea8b5a32ff977dULL,"AK_F_SPECMAP_BUMP_LIGHT_PASS",true,false,271,3,0},false,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_SHINE_ONLY 1\n"
  "#define FAM_OWN_SHINE 1\n"
  "#define FAM_LAMPS_IN_SHINE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v0.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;base=vec4(0.);\n"},
 {{"pixel_program/specmap_cbmp_light_pass_ps20.psh",936,0xe24ad8bab7f65702ULL,"AK_F_SPECMAP_CBMP_LIGHT_PASS",true,false,271,3,0},false,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_SHINE_ONLY 1\n"
  "#define FAM_OWN_SHINE 1\n"
  "#define FAM_LAMPS_IN_SHINE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v0.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;base=vec4(0.);\n"},
 {{"pixel_program/specmap_bump_aniso_light_pass_ps20.psh",1008,0xa12ab09b8bbb5f6aULL,"AK_F_SPECMAP_BUMP_ANISO_LIGHT_PASS",true,false,271,3,0},false,
  "#define AK_FAMILY 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_SHINE_ONLY 1\n"
  "#define FAM_OWN_SHINE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v0.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;base=vec4(0.);\n"},
 {{"pixel_program/specmap_cbmp_aniso_light_pass_ps20.psh",1100,0x47f157b175486124ULL,"AK_F_SPECMAP_CBMP_ANISO_LIGHT_PASS",true,false,271,3,0},false,
  "#define AK_FAMILY 1\n"
  "#define FAM_COMPRESSED 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_SHINE_ONLY 1\n"
  "#define FAM_OWN_SHINE 1\n"
  "#define reliefMap s1\n"
  "#define FAM_SAMPLERS uniform highp sampler2D s1;\n"
  "#define FAM_INPUTS vec2 reliefUV=t1.xy;vec3 L=t2.xyz;vec3 vertexSpecular=v0.xyz;vec3 H=t3.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;base=vec4(0.);\n"},
 {{"pixel_program/specmap_light_pass_pp_ps20.psh",788,0x02c0a041ecb72623ULL,"AK_F_SPECMAP_LIGHT_PASS_PP",true,false,263,1,0},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define FAM_SHINE_ONLY 1\n"
  "#define FAM_OWN_SHINE 1\n"
  "#define FAM_SAMPLERS \n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 vertexSpecular=v0.xyz;vec3 H=t2.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;base=vec4(0.);\n"},
 {{"pixel_program/specmap_aniso_light_pass_ps20.psh",924,0x75a61a50cdfdb068ULL,"AK_F_SPECMAP_ANISO_LIGHT_PASS",true,false,263,1,0},false,
  "#define AK_FAMILY 1\n"
  "#define OBJ_NORMAL 1\n"
  "#define FAM_SPEC 1\n"
  "#define ANISO_LOBE 1\n"
  "#define FAM_SHINE_ONLY 1\n"
  "#define FAM_MASK_TWICE 1\n"
  "#define FAM_OWN_SHINE 1\n"
  "#define FAM_SAMPLERS \n"
  "#define FAM_INPUTS vec3 N=t1.xyz;vec3 vertexSpecular=v0.xyz;vec3 H=t2.xyz;\n"
  "#define FAM_SURFACE famMask=base.a;base=vec4(0.);\n"},
};
static constexpr size_t familiesFirst=58; // the ones after these: shinyReliefRest
