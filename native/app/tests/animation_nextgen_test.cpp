// animation_nextgen_test (R4-nextgen row worker): native HD SkeletonNextGenSolver on wasm64.
// Runs the native HD verification harness nextgen/AnimationNextGen/tests/test_animation_nextgen.cpp UNCHANGED, linked
// against SkeletonNextGenSolver.o from the published clientSkeletalAnimation.a (wasm64 build of the byte-identical
// native TU). Built and run by logs/hd-parity/rows/R4-nextgen/run-tests.sh.
#include <cstdio>
// Harness accommodation only: the native test calls std::snprintf, which STLport 4.5.3 does not export into std.
namespace std { using ::snprintf; }
#define main animation_native_main
#include "${SWG_NEXTGEN_SRC}/nextgen/AnimationNextGen/tests/test_animation_nextgen.cpp"
#undef main
int main()
{
	int rc = animation_native_main();
	std::printf("animation_nextgen_test: %d checks, %d failures\n", g_checks, g_failures + (rc != 0 && !g_failures));
	return rc;
}
