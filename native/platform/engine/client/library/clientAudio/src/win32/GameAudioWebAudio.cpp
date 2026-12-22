// See GameAudioWebAudio.h. Link with -sAUDIO_WORKLET=1 -sWASM_WORKERS=1 -Wl,--undefined=swg_gameaudio_webaudio.
#include "GameAudioWebAudio.h"

extern "C" const SwgWebAudioApi *swg_gameaudio_webaudio(void)
{
    static const SwgWebAudioApi api = {
        emscripten_create_audio_context,
        emscripten_audio_context_sample_rate,
        emscripten_start_wasm_audio_worklet_thread_async,
        emscripten_create_wasm_audio_worklet_processor_async,
        emscripten_create_wasm_audio_worklet_node,
        emscripten_audio_node_connect,
        emscripten_destroy_web_audio_node,
        emscripten_destroy_audio_context,
    };
    return &api;
}
