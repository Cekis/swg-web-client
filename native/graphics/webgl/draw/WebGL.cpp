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
#include "PerfBlock.inc"
#include "Buffers.inc"
#include "Pixels.inc"
#include "TextureUpload.h"
#define glCompressedTexSubImage2D PerfBlock::texCompressed
#define glCompressedTexSubImage3D PerfBlock::texCompressed3
#define glTexSubImage2D PerfBlock::tex
#define glTexSubImage3D PerfBlock::tex3
#include "Textures.inc"
#undef glCompressedTexSubImage2D
#undef glCompressedTexSubImage3D
#undef glTexSubImage2D
#undef glTexSubImage3D
#include "Demand.inc"
#include "Room.inc"
#ifdef SWG_CONTACT
#include "Contact.inc"
#endif
#include "Grade.inc"
#include "Gamma.inc"
#include "State.inc"
#include "Known.inc"
#include "Shaders.inc"
#include "KeptGround.inc"
#include "Fixed.inc"
#include "Instances.inc"
#include "Ahead.inc"
#include "Life.inc"
#include "Capture.inc"
#include "Api.inc"
