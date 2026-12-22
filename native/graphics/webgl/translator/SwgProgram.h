#pragma once
#include <stddef.h>
#include <GLES3/gl3.h>
#ifdef __cplusplus
extern "C" {
#else
#include <stdbool.h>
#endif
// Single GL context. Sources retain caller ownership; lengths are bytes.
// Returns 0 with swg_program_error() on unsupported or failed compilation.
GLuint swg_program_link(const char* vsName,const void* vsData,size_t vsBytes,const char* psName,const void* psData,size_t psBytes);
// Float4 register counts from c0. Textures use D3D sN -> texture unit N.
// 0 position, 1 normal, 2 and 3 BGRA normalized colors, 4..11 texcoords.
void swg_program_viewport(int width,int height);
void swg_program_tests(int fog,unsigned fogARGB,int alphaCmp,unsigned alphaRef);
void swg_program_target(int offscreen);
void swg_program_point(int sprite,float size);
// Pass actual slot masks immediately before every link. PS1.x infers sampler
// dimensions from these masks. PS2.0 declares them in the bytecode.
void swg_program_sampler_cubes(unsigned mask);
void swg_program_sampler_volumes(unsigned mask);
void swg_program_opacity(float alpha);
bool swg_program_bind(GLuint program,const float* vsRegisters,int vsCount,const float* psRegisters,int psCount);
void swg_program_release(GLuint program);
void swg_program_forget_all(void);
const char* swg_program_error(void);
#ifdef __cplusplus
}
#endif
