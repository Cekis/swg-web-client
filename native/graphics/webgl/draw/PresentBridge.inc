// WebGL2 + PROXY_TO_PTHREAD. The native game loop does not return to JS between
// frames. Keep the public HWND canvas as the input target; only #draw is transferred.
// One reusable RGBA buffer per size. The page never waits for the renderer.
#pragma once
#include <emscripten.h>
#include <pthread.h>
#include <stdint.h>
namespace SwgScreen {
static bool attach() {
    if (!EM_ASM_INT({
        return GLctx.canvas instanceof OffscreenCanvas &&
            typeof GLctx.readPixels === 'function' &&
            typeof SharedArrayBuffer !== 'undefined';
    })) return false;
    int generation=MAIN_THREAD_EM_ASM_INT({
        var canvas = document.querySelector(Module['SWG_CANVAS'] || '#canvas');
        // Preserve the entire pthread key on wasm64. The wasm32 i32 argument can be signed.
        var raw = $0;
        var keyNumber = Number(raw);
        if (!Number.isSafeInteger(keyNumber)) return 0;
        if (keyNumber<0 && typeof raw === "number" && keyNumber>=-2147483648) keyNumber+=4294967296;
        if (keyNumber<=0) return 0;
        var worker = PThread.pthreads[keyNumber];
        if (!worker || !canvas || canvas === Module['canvas'] || !globalThis.crossOriginIsolated) return 0;
        var view = canvas.getContext('2d',{alpha:false});
        if (!view || typeof view.putImageData !== 'function') return 0;
        var frame = null;
        var rows = null;
        var key = 'swgScreen';
        var old = Module[key];
        if (old && old.active) return 0;
        var id = old ? old.id + 1 : 1;
        var stats = ({id:id, active:true, shown:0, width:0, height:0, failed:0, displayMs:0});
        function display(ev) {
            var msg = ev.data;
            if (!msg || msg.swgPresent !== id || !msg.credit) return;
            var credit = msg.credit;
            var status = -1;
            try {
                if (Atomics.load(credit,0) !== 1 || !stats.active || !canvas.isConnected) throw Error('invalid display state');
                var start = performance.now();
                if(msg.buffer) {
                    var w=msg.width; var h=msg.height; var pitch=w*4;
                    if (!Number.isInteger(w) || !Number.isInteger(h) || w<1 || h<1 ||
                        !(msg.buffer instanceof SharedArrayBuffer) || msg.buffer.byteLength !== pitch*h)
                        throw Error('invalid pixel dimensions');
                    if (canvas.width!==w) canvas.width=w;
                    if (canvas.height!==h) canvas.height=h;
                    frame = view.createImageData(w,h);
                    rows = new Array(h);
                    for(var y=0;y<h;++y)
                        rows[y]=new Uint8Array(msg.buffer,(h-1-y)*pitch,pitch);
                }
                if(!frame || canvas.width!==frame.width || canvas.height!==frame.height)
                    throw Error('display frame lost');
                var offset=0;
                for(var i=0;i<rows.length;++i){
                    frame.data.set(rows[i],offset);
                    offset+=rows[i].length;
                }
                view.putImageData(frame,0,0);
                stats.width = canvas.width;
                stats.height = canvas.height;
                stats.displayMs += performance.now() - start;
                ++stats.shown;
                status = 0;
            } catch (e) {
                ++stats.failed;
                stats.error = String(e);
            } finally {
                Atomics.store(credit,0,status);
                Atomics.notify(credit,0,1);
            }
        }
        stats.detach = function() {
            worker.removeEventListener('message',display);
            frame = null; rows = null;
            stats.active = false;
            stats.detach = null;
        };
        worker.addEventListener('message',display);
        Module[key] = stats;
        return id;
    }, reinterpret_cast<uintptr_t>(pthread_self()));
    if (!generation) return false;
    return EM_ASM_INT({
        Module['swgTransfer'] = ({id:$0, credit:new Int32Array(new SharedArrayBuffer(4)),
                              sent:0, skipped:0, sendMs:0});
        return 1;
    }, generation) != 0;
}

static bool send() {
    return EM_ASM_INT({
        var state=Module['swgTransfer'];
        if (!state) return 0;
        var credit=state.credit;
        var before=Atomics.compareExchange(credit,0,0,1);
        if (before === 1) { ++state.skipped; return 1; }
        if (before !== 0) return 0;
        try {
            var start=performance.now();
            var width=GLctx.drawingBufferWidth; var height=GLctx.drawingBufferHeight;
            var resize=state.width!==width || state.height!==height;
            if(resize) {
                if(width<1 || height<1 || width*height>64000000) throw Error('invalid framebuffer size');
                state.rgba = new Uint8Array(new SharedArrayBuffer(width*height*4));
                state.width=width;
                state.height=height;
            }
            // Present only runs on the default backbuffer with tight RGBA8 packing.
            GLctx.readPixels(0,0,width,height,GLctx.RGBA,GLctx.UNSIGNED_BYTE,state.rgba);
            if(GLctx.getError()!==GLctx.NO_ERROR) throw Error('readback failed');
            self.postMessage({swgPresent:state.id,credit:credit,width:width,height:height,
                              buffer:resize?state.rgba.buffer:null});
            ++state.sent;
            state.sendMs+=performance.now()-start;
            return 1;
        } catch(e) {
            state.error=String(e);
            Atomics.store(credit,0,-1);
            return 0;
        }
    }) != 0;
}
static void detach() {
    int id=EM_ASM_INT({
        var state=Module['swgTransfer'];
        if(!state) return 0;
        Module['swgTransfer']=null;
        return state.id;
    });
    if (id) MAIN_THREAD_EM_ASM({
        var state = Module['swgScreen'];
        if (state && state.id===$0 && state.active) state.detach();
    }, id);
}
}
