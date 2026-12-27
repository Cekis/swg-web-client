// Synthetic geometry and colors only. All GL commands below go through the
// current Classic browser-owner headers from the selected checkout.
#include <emscripten.h>
#include <stdio.h>
#include "SharedGlCommands.h"
#include "SharedScene.h"
#include "PresentBridge.inc"

#if !defined(__wasm64__) || !defined(__EMSCRIPTEN_PTHREADS__) || !SWG_SHARED_GPU
#error This proof requires the shared wasm64 pthread implementation
#endif

namespace {
constexpr int side = 128;
constexpr int repeated = 4096;
GLfloat vertices[repeated * 6];
GLubyte texels[side * side * 4];

int fail(char const *where, char const *detail = "") {
 SwgSharedCommands::sync([&] {
  EM_ASM({ Module['proofFailure'](UTF8ToString($0),UTF8ToString($1)); },where,detail);
 });
 return 1;
}

GLuint shader(GLenum kind, char const *source) {
 GLuint const id = glCreateShader(kind);
 glShaderSource(id, 1, &source, nullptr);
 glCompileShader(id);
 GLint ok = 0;
 glGetShaderiv(id, GL_COMPILE_STATUS, &ok);
 if (ok) return id;
 char log[500] = {};
 glGetShaderInfoLog(id, sizeof(log), nullptr, log);
 fail("shader compile", log);
 return 0;
}

bool capture(int stage) {
 GLubyte rgba[4] = {};
 glReadPixels(side/2,side/2,1,1,GL_RGBA,GL_UNSIGNED_BYTE,rgba);
 if (glGetError() != GL_NO_ERROR || !SwgScreen::send(side, side)) return false;
 SwgSharedCommands::sync([&] {
  EM_ASM({ Module['proofDrawn']($0,$1,$2,$3,$4); },
    stage, int(rgba[0]), int(rgba[1]), int(rgba[2]), int(rgba[3]));
 });
 return true;
}

int nextCommand() {
 // A small sleep is legal only on the client pthread. The page thread never waits.
 for (int tries=0; tries<3000; ++tries) {
  int command=0;
  SwgSharedCommands::sync([&] { command=EM_ASM_INT({ return Module['proofNext']() | 0; }); });
  if (command==3) {
   // For a non-mandatory scene frame, HiddenPause.inc consults exactly this
   // visibility word. Deliver the decision even when there will be no draw.
   int const hidden=swg_frame_hidden();
   SwgSharedCommands::sync([&] { EM_ASM({ Module['proofVisibility']($0); },hidden); });
   if (!hidden) return 1;
   continue;
  }
  if (command) return command;
  emscripten_thread_sleep(10);
 }
 return -1;
}
}

int main() {
 if (emscripten_is_main_browser_thread() || emscripten_is_main_runtime_thread()) return fail("not on game pthread");
 int id=-1;
 SwgSharedCommands::sync([&] { id=EM_ASM_INT({ return Module['proofId'] | 0; }); });
 if (id<0 || id>1 || swg_shared_gpu_abi()!=1) return fail("unknown frame or ABI");
 // Arm the real library_swg_frame.js page observer. Opening a fixture is
 // like a mandatory first frame. Subsequent scale requests honor the bit.
 (void)swg_frame_hidden();
 if (!SwgSharedGpu::gameTexture("texture/proof_static.dds") ||
     SwgSharedGpu::gameTexture("texture/ui_proof.dds") ||
     SwgSharedGpu::gameTexture("texture/portrait_proof.dds") ||
     SwgSharedGpu::gameTexture("texture/subfolder/proof.dds")) return fail("static eligibility");
 if (SwgSharedGpu::readingMesh ||
     !SwgSharedGpu::gameMesh("appearance/proof.msh") ||
     !SwgSharedGpu::gameMesh("appearance/mesh/proof.msh") ||
     SwgSharedGpu::gameMesh("appearance/mesh/nested/proof.msh") ||
     SwgSharedGpu::gameMesh("appearance/mesh/../proof.msh") ||
     SwgSharedGpu::gameMesh("appearance/proof.sat") ||
     SwgSharedGpu::gameMesh(nullptr)) return fail("mesh owner eligibility");

 // Same selector and context options in both frame documents, as in State.inc.
 EmscriptenWebGLContextAttributes cfg;
 emscripten_webgl_init_context_attributes(&cfg);
 cfg.majorVersion=2; cfg.minorVersion=0;
 cfg.alpha=false; cfg.antialias=false; cfg.depth=true; cfg.stencil=true;
 cfg.premultipliedAlpha=false; cfg.preserveDrawingBuffer=true;
 auto const handle=emscripten_webgl_create_context("#draw",&cfg);
 if (!handle || emscripten_webgl_make_context_current(handle)!=EMSCRIPTEN_RESULT_SUCCESS ||
     emscripten_webgl_get_current_context()!=handle || !SwgScreen::attach(false)) return fail("create or attach #draw");
 int width=0, height=0;
 if (emscripten_webgl_get_drawing_buffer_size(handle,&width,&height)!=EMSCRIPTEN_RESULT_SUCCESS ||
     width!=side || height!=side) return fail("drawing buffer extent");
 swg_gpu_scene(id ? "naboo" : "rori");
 int bound=0;
 SwgSharedCommands::sync([&] {
  bound=EM_ASM_INT({
   return Module['proofBound'](GLctx,$0,$1,$2,$3) ? 1 : 0;
  }, id, int(sizeof(void *)), int(sizeof(vertices)), int(sizeof(texels)));
 });
 if (!bound) return fail("crossed frame binding");

 // Force an overflow of the deferred command array. The first clear must
 // remain red/green even though the next batch switches the clear color.
 glViewport(0,0,side,side);
 SwgSharedCommands::flush();
 for (int i=0;i<511;++i) glClearColor(id?0.0f:1.0f,id?1.0f:0.0f,0,1);
 glClear(GL_COLOR_BUFFER_BIT);
 glClearColor(0,0,1,1);
 if (!capture(0)) return fail("queue boundary");

 GLuint const vs=shader(GL_VERTEX_SHADER,
  "#version 300 es\nlayout(location=0) in vec2 pos;\n"
  "void main(){gl_Position=vec4(pos,0.,1.);}");
 GLuint const fs=shader(GL_FRAGMENT_SHADER, id ?
  "#version 300 es\nprecision highp float;\nuniform sampler2D imageColor;out vec4 frag;\n"
  "void main(){vec4 t=texelFetch(imageColor,ivec2(gl_FragCoord.xy),0);frag=vec4(t.gbr,1.);}" :
  "#version 300 es\nprecision highp float;\nuniform sampler2D imageColor;out vec4 frag;\n"
  "void main(){vec4 t=texelFetch(imageColor,ivec2(gl_FragCoord.xy),0);frag=vec4(t.rgb,1.);}");
 if (!vs || !fs) return 1;
 GLuint const program=glCreateProgram();
 glAttachShader(program,vs); glAttachShader(program,fs);
 glLinkProgram(program);
 GLint linked=0; glGetProgramiv(program,GL_LINK_STATUS,&linked);
 if (!linked) {
  char log[500]={};
  glGetProgramInfoLog(program,sizeof(log),nullptr,log);
  return fail("program link",log);
 }
 glDeleteShader(vs); glDeleteShader(fs);
 glUseProgram(program);
 GLint const sampler=glGetUniformLocation(program,"imageColor");
 if (sampler<0) return fail("sampler location");
 glUniform1i(sampler,0);

 GLfloat const triangle[]={-1,-1,3,-1,-1,3};
 for (int i=0;i<repeated;++i) memcpy(vertices+6*i,triangle,sizeof(triangle));
 GLubyte const color[]={213,97,43,255};
 for (int i=0;i<side*side;++i) memcpy(texels+4*i,color,sizeof(color));

 GLuint vao=0, vbo=0, texture=0, unmarked=0;
 glGenVertexArrays(1,&vao);
 glBindVertexArray(vao);
 int const outside=SwgSharedGpu::swg_gpu_mesh_scope("appearance/mesh/proof.msh",-1);
 int const inside=SwgSharedGpu::swg_gpu_mesh_scope("appearance/proof.sat",-1);
 if (outside || !inside || SwgSharedGpu::readingMesh) return fail("nested private scope");
 // Same bytes and usage as the eligible VBO, but from a private producer.
 // A usage-only heuristic would double the pooled buffer reference count.
 glGenBuffers(1,&unmarked);
 glBindBuffer(GL_ARRAY_BUFFER,unmarked);
 glBufferData(GL_ARRAY_BUFFER,sizeof(vertices),vertices,GL_STATIC_DRAW);
 SwgSharedGpu::swg_gpu_mesh_scope(nullptr,inside);
 if (!SwgSharedGpu::readingMesh) return fail("mesh owner not restored");
 glGenBuffers(1,&vbo);
 glBindBuffer(GL_ARRAY_BUFFER,vbo);
 unsigned const beforeBuffer=SwgSharedCommands::Detail::batch().count;
 if (vbo && SwgSharedGpu::readingMesh) SwgSharedGpu::mark(false);
 if (SwgSharedCommands::Detail::batch().count!=beforeBuffer+1) return fail("buffer provenance was not queued");
 glBufferData(GL_ARRAY_BUFFER,sizeof(vertices),vertices,GL_STATIC_DRAW);
 SwgSharedGpu::swg_gpu_mesh_scope(nullptr,outside);
 if (SwgSharedGpu::readingMesh) return fail("mesh owner escaped");
 glEnableVertexAttribArray(0);
 glVertexAttribPointer(0,2,GL_FLOAT,GL_FALSE,0,nullptr);
 if (glGetError()!=GL_NO_ERROR) return fail("buffer upload");
 glActiveTexture(GL_TEXTURE0);
 glGenTextures(1,&texture);
 glBindTexture(GL_TEXTURE_2D,texture);
 unsigned const beforeMark=SwgSharedCommands::Detail::batch().count;
 if (texture && SwgSharedGpu::gameTexture("texture/proof_static.dds")) SwgSharedGpu::mark(true);
 if (SwgSharedCommands::Detail::batch().count!=beforeMark+1) return fail("texture provenance was not queued");
 glTexStorage2D(GL_TEXTURE_2D,1,GL_RGBA8,side,side);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_BASE_LEVEL,0);
 glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAX_LEVEL,0);
 glTexSubImage2D(GL_TEXTURE_2D,0,0,0,side,side,GL_RGBA,GL_UNSIGNED_BYTE,texels);
 if (glGetError()!=GL_NO_ERROR) return fail("texture upload");

 int stage=1;
 for (;;) {
  // Intentionally no restoration of GL bindings here. The owner has to
  // preserve each session's VAO, sampler, program and texture across swaps.
  glClearColor(0,0,1,1);
  glClear(GL_COLOR_BUFFER_BIT);
  glDrawArrays(GL_TRIANGLES,0,3);
  if (!capture(stage++)) return fail("draw or present");
  int const cmd=nextCommand();
  if (cmd==2) break;
  if (cmd!=1) return fail("worker command timeout");
 }
 SwgScreen::detach();
 glUseProgram(0);
 glDeleteProgram(program);
 glBindVertexArray(0);
 glDeleteVertexArrays(1,&vao);
 glDeleteBuffers(1,&vbo);
 glDeleteBuffers(1,&unmarked);
 glDeleteTextures(1,&texture);
 if (glGetError()!=GL_NO_ERROR) return fail("resource cleanup");
 if (emscripten_webgl_destroy_context(handle)!=EMSCRIPTEN_RESULT_SUCCESS ||
     emscripten_webgl_get_current_context()!=0) return fail("context cleanup");
 SwgSharedCommands::sync([]{ EM_ASM({Module['proofClosed']();}); });
 return 0;
}
