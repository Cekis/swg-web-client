#!/usr/bin/env bash
# Host-only probe of the real queue header. Requires a 64-bit C++14 toolchain
# and GLES3 development headers. No GL library, game files or browser required.
set -euo pipefail
D=$(mktemp -d)
trap 'rm -rf "$D"' EXIT
BASE=$(cd "$(dirname "$0")" && pwd)
INC=${SWG_QUEUE_INCLUDE:-"$BASE/../draw"}
mkdir -p "$D/emscripten"
cat > "$D/emscripten/threading.h" <<'CPP'
#pragma once
#include <pthread.h>
extern "C" bool emscripten_is_main_runtime_thread();
extern "C" bool emscripten_is_main_browser_thread();
extern "C" pthread_t emscripten_main_runtime_thread_id();
CPP
cat > "$D/emscripten/html5.h" <<'CPP'
#pragma once
#include <stdint.h>
#include <pthread.h>
using EMSCRIPTEN_WEBGL_CONTEXT_HANDLE = uintptr_t;
using em_webgl_context_callback = bool (*)(int, void const *, void *);
struct EmscriptenWebGLContextAttributes { int majorVersion; };
extern "C" {
void emscripten_webgl_init_context_attributes(EmscriptenWebGLContextAttributes *);
uintptr_t emscripten_webgl_create_context(char const *, EmscriptenWebGLContextAttributes const *);
int emscripten_webgl_destroy_context(uintptr_t);
bool emscripten_webgl_enable_extension(uintptr_t, char const *);
uintptr_t emscripten_webgl_get_current_context();
int emscripten_webgl_get_drawing_buffer_size(uintptr_t, int *, int *);
int emscripten_webgl_make_context_current(uintptr_t);
int emscripten_set_canvas_element_size(char const *, int, int);
int emscripten_set_webglcontextlost_callback_on_thread(char const *, void *, bool, em_webgl_context_callback, pthread_t);
int emscripten_set_webglcontextrestored_callback_on_thread(char const *, void *, bool, em_webgl_context_callback, pthread_t);
}
CPP
cat > "$D/emscripten.h" <<'CPP'
#pragma once
#define EMSCRIPTEN_KEEPALIVE
#define EM_ASM(code, value) observe(value)
CPP
cat > "$D/other.cpp" <<'CPP'
#include "SharedGlCommands.h"
void selectProgram(GLuint p) { ::glUseProgram(p); }
void queueDraws(GLsizei n) { for (int i=0; i<n; ++i) glDrawArrays(GL_TRIANGLES, i, 3); }
void queueRows(GLint slot, GLsizei count, GLfloat const *p) { ::glUniform4fv(slot,count,p); }
CPP
cat > "$D/main.cpp" <<'CPP'
#include <cassert>
#include <condition_variable>
#include <mutex>
#include <thread>
#include <vector>
#include <GLES3/gl3.h>
#include <emscripten/html5.h>
#include <emscripten/threading.h>

struct em_proxying_queue {
 std::mutex mutex;
 std::condition_variable wake;
 void (*task)(void *) = nullptr;
 void *data = nullptr;
 bool done = false;
 unsigned count = 0;
};
em_proxying_queue queue;
pthread_t const page = pthread_self();
extern "C" bool emscripten_is_main_runtime_thread() { return 0!=pthread_equal(page,pthread_self()); }
extern "C" bool emscripten_is_main_browser_thread() { return emscripten_is_main_runtime_thread(); }
extern "C" pthread_t emscripten_main_runtime_thread_id() { return page; }
extern "C" em_proxying_queue *emscripten_proxy_get_system_queue() { return &queue; }
extern "C" bool emscripten_proxy_sync(em_proxying_queue *q, pthread_t who, void (*task)(void *), void *data) {
 assert(q==&queue && pthread_equal(who,page) && !emscripten_is_main_runtime_thread());
 std::unique_lock<std::mutex> lock(queue.mutex);
 assert(!queue.task);
 ++queue.count;
 queue.data=data;
 queue.task=task;
 queue.wake.notify_one();
 queue.wake.wait(lock,[]{return !queue.task;});
 return true;
}

uintptr_t const large=0x1000000a0ULL;
std::vector<int> order;
int draws=0;
static void logCall(int value) { assert(emscripten_is_main_runtime_thread()); order.push_back(value); }
extern "C" void glUseProgram(GLuint p) { assert(p==19); logCall(1); }
extern "C" void glBindBufferRange(GLenum target,GLuint index,GLuint id,GLintptr off,GLsizeiptr count) {
 assert(target==GL_UNIFORM_BUFFER && id==98 && index==1 && uintptr_t(off)==large && uintptr_t(count)==large+32);
 logCall(2);
}
extern "C" void glUniform4f(GLint i, GLfloat a, GLfloat b, GLfloat c, GLfloat d) {
 assert(i==-2 && a==1.5f && b==-0.25f && c==3 && d==2);
 logCall(3);
}
extern "C" void glDrawElements(GLenum mode, GLsizei count, GLenum type, void const *offset) {
 assert(mode==GL_TRIANGLES && count==3 && type==GL_UNSIGNED_SHORT && uintptr_t(offset)==large);
 logCall(4);
}
extern "C" void glBufferSubData(GLenum target, GLintptr at, GLsizeiptr size, void const *data) {
 assert(target==GL_ARRAY_BUFFER && uintptr_t(at)==large && size==4 && *static_cast<unsigned const *>(data)==42);
 logCall(5);
}
extern "C" void glDrawArrays(GLenum mode,GLint first,GLsizei n) {
 assert(emscripten_is_main_runtime_thread() && mode==GL_TRIANGLES && first==draws && n==3);
 ++draws;
}
extern "C" GLenum glGetError() { logCall(6); return GL_INVALID_ENUM; }
extern "C" uintptr_t emscripten_webgl_get_current_context() { logCall(7); return large; }
extern "C" void glClear(GLbitfield mask) { assert(mask==GL_COLOR_BUFFER_BIT); logCall(8); }

void observe(char const *) { assert(false); }
void observe(int texture) { logCall(texture ? 10 : 9); }
extern "C" void glBufferData(GLenum target, GLsizeiptr size, void const *data, GLenum usage) {
 assert(target==GL_ARRAY_BUFFER && usage==GL_STATIC_DRAW && size==4 && *static_cast<unsigned const *>(data)==42);
 logCall(11);
}
extern "C" void glTexStorage2D(GLenum target,GLsizei levels,GLenum fmt,GLsizei w,GLsizei h) {
 assert(target==GL_TEXTURE_2D && levels==1 && fmt==GL_RGBA8 && w==8 && h==8);
 logCall(12);
}
uint32_t const bits[] = {0x80000000u,0x7fc00222u,0x3f000000u};
extern "C" void glUniform3fv(GLint location, GLsizei count, GLfloat const *p) {
 assert(location==21 && count==1 && !__builtin_memcmp(bits,p,sizeof bits));
 logCall(location);
}
extern "C" void glUniform4fv(GLint location, GLsizei count, GLfloat const *p) {
 if (location==22) assert(!p && count==1);
 else if (location==23) assert(!p && count==0);
 else if (location==-1) assert(count==1);
 else {
  assert(p && (count==1 || count==68 || count==69));
  for (int i=0;i<count*4;++i) assert(p[i]==location+i);
 }
 logCall(location);
}
extern "C" void glUniform4iv(GLint location, GLsizei count, GLint const *p) {
 assert(count==4);
 for (int i=0;i<16;++i) assert(p[i]==i-location);
 logCall(location);
}
#include "SharedGlCommands.h"
#include "SharedScene.h"
void selectProgram(GLuint);
void queueDraws(GLsizei);
void queueRows(GLint,GLsizei,GLfloat const *);

void vectors() {
 unsigned before=queue.count;
 order.clear();
 auto send=[](int slot,int n) {
  GLfloat v[69*4];
  for (int i=0;i<4*n;++i) v[i]=GLfloat(slot+i);
  queueRows(slot,n,v); // stack lifetime ends here
 };
 GLfloat f[3]; __builtin_memcpy(f,bits,sizeof f);
 glUniform3fv(21,1,f); f[0]=f[1]=f[2]=0;
 send(31,68);
 glClear(GL_COLOR_BUFFER_BIT);
 GLint iv[16];
 for (int i=0;i<16;++i) iv[i]=i-32;
 glUniform4iv(32,4,iv);
 for (int &v:iv) v=0;
 assert(order.empty() && queue.count==before);
 send(33,69); // above the renderer's maximum, wait for the worker's pointer
 assert(order==std::vector<int>({21,31,8,32,33}) && queue.count==before+1);
 glUniform4fv(22,1,nullptr);
 glUniform4fv(23,0,nullptr);
 glUniform4fv(-1,1,reinterpret_cast<GLfloat const*>(uintptr_t(1)));
 assert(queue.count==before+4 && order.back()==-1);

 order.clear();
 before=queue.count;
 for (int i=0;i<16;++i) send(100+i,68);
 assert(queue.count==before+1 && order.size()==15);
 for (int slot=200;slot<265;++slot) {
  for (int i=0;i<16;++i) iv[i]=i-slot;
  glUniform4iv(slot,4,iv);
 }
 assert(queue.count==before+2 && order.size()==80);
 SwgSharedCommands::flush();
 assert(queue.count==before+3 && order.size()==81);
 for (int i=0;i<16;++i) assert(order[i]==100+i);
 for (int i=0;i<65;++i) assert(order[i+16]==200+i);

 order.clear();
 before=queue.count;
 for (int i=0;i<512;++i) glClear(GL_COLOR_BUFFER_BIT);
 send(301,1);
 send(302,1); // cannot overwrite 301 after the command queue wrapped
 assert(queue.count==before+1 && order.size()==512);
 SwgSharedCommands::sync([&]{ send(303,1); });
 assert(queue.count==before+2 && order.size()==515);
 for (int i=0;i<3;++i) assert(order[512+i]==301+i);
}

void worker() {
 selectProgram(19);
 glBindBufferRange(GL_UNIFORM_BUFFER,1,98,large,large+32);
 glUniform4f(-2,1.5f,-0.25f,3,2);
 glDrawElements(GL_TRIANGLES,3,GL_UNSIGNED_SHORT,reinterpret_cast<void const *>(large));
 assert(order.empty());
 unsigned local=42;
 glBufferSubData(GL_ARRAY_BUFFER,large,4,&local);
 local=0;
 assert(order==std::vector<int>({1,2,3,4,5}) && queue.count==1);
 queueDraws(1300);
 assert(draws==1024 && queue.count==3);
 assert(glGetError()==GL_INVALID_ENUM);
 assert(draws==1300 && queue.count==4);
 assert(emscripten_webgl_get_current_context()==large);
 int answer=0;
 glClear(GL_COLOR_BUFFER_BIT);
 SwgSharedCommands::sync([&]{
   assert(emscripten_is_main_runtime_thread() && order.back()==8);
   glClear(GL_COLOR_BUFFER_BIT); // nested page call must never proxy to itself
   answer=73;
 });
 assert(answer==73 && queue.count==6);
 glClear(GL_COLOR_BUFFER_BIT);
 SwgSharedCommands::flush();
 SwgSharedCommands::flush();
 assert(queue.count==7 && order==std::vector<int>({1,2,3,4,5,6,7,8,8,8}));
 order.clear();
 local=42;
 SwgSharedGpu::mark(true);
 glTexStorage2D(GL_TEXTURE_2D,1,GL_RGBA8,8,8);
 SwgSharedGpu::mark(false);
 assert(order.empty() && queue.count==7);
 glBufferData(GL_ARRAY_BUFFER,4,&local,GL_STATIC_DRAW);
 assert(order==std::vector<int>({10,12,9,11}) && queue.count==8);
 vectors();
 std::lock_guard<std::mutex> lock(queue.mutex);
 queue.done=true;
 queue.wake.notify_one();
}

int main() {
 std::thread game(worker);
 {
  std::unique_lock<std::mutex> lock(queue.mutex);
  for (;;) {
   queue.wake.wait(lock,[]{return queue.task || queue.done;});
   if (queue.done) break;
   queue.task(queue.data);
   queue.task=nullptr;
   queue.wake.notify_one();
  }
 }
 game.join();
 assert(draws==1300 && queue.count==17);
}
CPP
"${CXX:-c++}" -std=gnu++14 -O2 -pthread -DSWG_SHARED_GPU=1 -ffunction-sections -fdata-sections \
  -I"$D" -I"$INC" "$D/main.cpp" "$D/other.cpp" -Wl,--gc-sections -o "$D/queue-probe"
"$D/queue-probe"
