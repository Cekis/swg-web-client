// PerThreadData.cpp  (WASM platform layer; R3-engine row worker, 2026-12-21)
// Compiles the native client's win32 PerThreadData.cpp unchanged over the Win32 emulation (TlsAlloc/TlsGetValue/
// TlsSetValue/TlsFree, Gate, RecursiveMutex). See app/tests/r3_sync_test.cpp.
#include "../win32/PerThreadData.cpp"
