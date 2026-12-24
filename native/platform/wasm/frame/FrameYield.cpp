// FrameYield.cpp (PERF-LOOP): C entry points of library_swg_frame.js (see there).
//
// Real functions, not JS-library symbols: the graphics archive refers to them weakly, and wasm-ld leaves a
// weak reference to a JS-library function null without a word, even with -Wl,--undefined. The renderer then falls
// back to the readback present. Link this as an object (app/build-app.sh srcs), not inside an archive.
#include <emscripten/emscripten.h>

extern "C" int swg_frame_js_yield(void);
extern "C" int swg_frame_js_can_wait(void);
extern "C" int swg_frame_js_nap(void);
extern "C" void swg_frame_js_quiet(int on);

// 1: suspended until the browser took the finished picture. 0: could not suspend. 2: no refresh has ever come.
extern "C" EMSCRIPTEN_KEEPALIVE int swg_frame_yield(void) { return swg_frame_js_yield(); }

// 1: this browser can suspend the game thread. Never suspends.
extern "C" EMSCRIPTEN_KEEPALIVE int swg_frame_can_wait(void) { return swg_frame_js_can_wait(); }

// 1: about 1 ms in the event loop (4 ms while the page is hidden). 0: could not suspend.
extern "C" EMSCRIPTEN_KEEPALIVE int swg_frame_nap(void) { return swg_frame_js_nap(); }

// 1: wait without making browser objects ([Direct3d9] quietFrameWait). Call it on the game thread, between two yields.
extern "C" EMSCRIPTEN_KEEPALIVE void swg_frame_quiet(int on) { swg_frame_js_quiet(on); }
