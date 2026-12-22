#if !defined(__wasm64__)
#error This target requires wasm64.
#endif
static_assert(sizeof(void*)==8, "64-bit client required");
#include "Common.h"
#include "NullStage.h"
#include "ABI.inc"
#ifdef SWG_GL07_RIVER
#include "River.inc"
#endif
#include "ClipCloud.h"
#include "Buffers.inc"
#include "Pixels.inc"
#include "TextureUpload.h"
#include "Textures.inc"
#ifdef SWG_CONTACT
#include "Contact.inc"
#endif
#include "Grade.inc"
#include "Gamma.inc"
#include "State.inc"
#include "Shaders.inc"
#include "Fixed.inc"
#include "Capture.inc"
#include "Api.inc"
