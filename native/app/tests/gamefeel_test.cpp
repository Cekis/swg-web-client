// gamefeel_test (R4-nextgen row worker): native HD GameFeel units on wasm64.
// Runs the native HD unit test nextgen/GameFeelNextGen/tests/test_gamefeel_smoke.cpp UNCHANGED, linked against the
// CameraDynamics/CosmeticHitStop/TraumaCameraShake/XInputHaptics objects from the published clientObject.a (the wasm64
// build of the byte-identical native TUs), plus ImpactFrameController.cpp, which the native test also needs (native HD
// does not link it either). Then drives the native wire header GameFeelNextGenWireBridge exactly as the
// SWG_NEXTGEN_GAMEFEEL_LINKED hook sites do (GameCamera::alter/jitter, ClientCombatPlaybackManager, ClientEffect,
// SkeletalAppearance2), in its native default state (nothing in native calls bridge initialize()).
// Built and run by logs/hd-parity/rows/R4-nextgen/run-tests.sh (run-wasm64.sh flags + the archive objects).
#undef NDEBUG
#include <cassert>
#include <cstdio>
#define main gamefeel_native_main
#include "${SWG_NEXTGEN_SRC}/nextgen/GameFeelNextGen/tests/test_gamefeel_smoke.cpp"
#undef main
#include "${SWG_NEXTGEN_SRC}/nextgen/GameFeelNextGen/ImpactFrameController.cpp"
#include "${SWG_NEXTGEN_SRC}/nextgen/Wave3Integration/GameFeelNextGenWire.h"

static int checks = 0, failures = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failures; std::printf("FAIL line %d: %s\n", __LINE__, #c); } } while (0)

static void bridgeAsHooked()
{
	using namespace swg::nextgen;
	wave3::GameFeelNextGenWireBridge & b = wave3::GameFeelNextGenWireBridge::instance();
	// Native default state: config all-on, haptics enabled flag set by the default config only via initialize(),
	// which native never calls; the members are default-constructed.
	CHECK(b.getConfig().enableTraumaShake && b.getConfig().enableCosmeticHitStop && b.getConfig().enableXInputHaptics);
	gamefeel::CameraBasis basis(gamefeel::Vec3(1, 0, 0), gamefeel::Vec3(0, 1, 0), gamefeel::Vec3(0, 0, 1));
	gamefeel::CameraShakeOffset quiet = b.tickFrame(0.016f, basis);          // GameCamera::alter, no trauma
	CHECK(quiet.translation.x == 0.0f && quiet.translation.y == 0.0f && quiet.translation.z == 0.0f && quiet.yawRad == 0.0f);
	b.onLegacyJitter(0.0f, 0.0f, 1.0f, 0.5f, 0.05f, 20.0f);                  // GameCamera::jitter
	float moved = 0.0f;
	for (int i = 0; i < 10; ++i)
	{
		gamefeel::CameraShakeOffset o = b.tickFrame(0.016f, basis);
		moved += std::fabs(o.translation.x) + std::fabs(o.translation.y) + std::fabs(o.translation.z) + std::fabs(o.pitchRad) + std::fabs(o.yawRad) + std::fabs(o.rollRad);
	}
	CHECK(moved > 0.0f);                                                       // trauma shake runs once linked
	for (int i = 0; i < 400; ++i) (void)b.tickFrame(0.016f, basis);          // decays back to rest
	gamefeel::CameraShakeOffset rest = b.tickFrame(0.016f, basis);
	CHECK(std::fabs(rest.translation.x) + std::fabs(rest.translation.y) + std::fabs(rest.translation.z) + std::fabs(rest.yawRad) + std::fabs(rest.pitchRad) < 1e-4f);
	// ClientCombatPlaybackManager hit: cosmetic hit-stop freezes the visual dt of both entities, not others.
	b.onCombatHit(11u, 22u, true, false, 900);
	CHECK(b.resolveVisualAlterDt(11u, 0.016f) < 0.016f);
	CHECK(b.resolveVisualAlterDt(22u, 0.016f) < 0.016f);
	CHECK(b.resolveVisualAlterDt(33u, 0.016f) == 0.016f);
	for (int i = 0; i < 60; ++i) (void)b.tickFrame(0.016f, basis);
	CHECK(b.resolveVisualAlterDt(11u, 0.016f) == 0.016f);                     // released after 2-4 frames' worth
	// ClientEffect impact feeds the haptics envelope state (motors are never driven: XInput is never loaded).
	b.onClientEffectImpact(5.0f, 50.0f, 0.85f);
	(void)b.tickFrame(0.016f, basis); (void)b.tickFrame(0.016f, basis);
	CHECK(b.getHaptics().getActiveEffectCount() >= 1u);
	b.shutdown();
	CHECK(b.getHaptics().getActiveEffectCount() == 0u);
}

int main()
{
	if (gamefeel_native_main() != 0) { std::printf("FAIL native test_gamefeel_smoke\n"); return 1; }   // assert() aborts on any failure
	bridgeAsHooked();
	std::printf("gamefeel_test: %d checks, %d failures\n", checks + 119, failures);
	return failures ? 1 : 0;
}
