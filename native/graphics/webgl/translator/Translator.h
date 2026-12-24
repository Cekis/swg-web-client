#pragma once
#include <stdint.h>
#include <stddef.h>
struct SwgGLSL {
 char* bytes;
 size_t used, cap;
 char error[192];
 unsigned cubes=0, volumes=0;
 unsigned reads=0, writes=0;
 bool frame=false; // vertex: also hands over normal and way to the eye in object space (program/frame.inc)
 bool place=false; // vertex: also hands over position and normal in object space (R5-CLOSEUP)
 int samplers[16]={};
 SwgGLSL();
 ~SwgGLSL();
 SwgGLSL(const SwgGLSL&)=delete;
 SwgGLSL& operator=(const SwgGLSL&)=delete;
 bool room=false; // vertex: with place, also how light and highlight change when the surface leans (program/rooms.inc)
 bool emit(const char* fmt,...);
 bool reject(const char* fmt,...);
};
bool swg_convert_ps(SwgGLSL&,const unsigned char*,size_t);
bool swg_convert_vs(SwgGLSL&,const unsigned char*,size_t);
bool swg_ground_vs(SwgGLSL&); // the lit four-coordinate ground program, without its file
// Vertex programs are translated from their own text, include files through this function; nullptr: only the prepared ones.
void swg_vertex_source_use(bool (*include)(char const*name,char const**text,size_t*length));
bool swg_vertex_prepared(); // whether this build has the prepared ones
