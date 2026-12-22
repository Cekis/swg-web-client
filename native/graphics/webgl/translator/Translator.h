#pragma once
#include <stdint.h>
#include <stddef.h>
struct SwgGLSL {
 char* bytes;
 size_t used, cap;
 char error[192];
 unsigned cubes=0, volumes=0;
 unsigned reads=0, writes=0;
 int samplers[16]={};
 SwgGLSL();
 ~SwgGLSL();
 SwgGLSL(const SwgGLSL&)=delete;
 SwgGLSL& operator=(const SwgGLSL&)=delete;
 bool emit(const char* fmt,...);
 bool reject(const char* fmt,...);
};
bool swg_convert_ps(SwgGLSL&,const unsigned char*,size_t);
bool swg_convert_vs(SwgGLSL&,const unsigned char*,size_t);
