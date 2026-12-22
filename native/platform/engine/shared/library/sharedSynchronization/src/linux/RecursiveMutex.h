// RecursiveMutex.h  (WASM platform layer; R3-engine row worker, 2026-12-21)
// The native client's win32 sharedSynchronization RecursiveMutex.h, unchanged, over the Win32 emulation
// (CRITICAL_SECTION / CreateSemaphore / CreateEvent in platform/wasm/win32). Replaces the pthread version.
#include "../win32/RecursiveMutex.h"
