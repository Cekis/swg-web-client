// Run with c++ -std=c++14 camera_transition_test.cpp -o camera_transition_test && ./camera_transition_test
#include "../../source/engine/client/library/clientGame/src/shared/camera/CameraTransition.h"

#include <cstdio>
#include <cstdlib>

namespace
{
	int checks = 0;

	void check(bool const passed, char const * const name)
	{
		if (!passed)
		{
			std::fprintf(stderr, "FAIL %s\n", name);
			std::exit(1);
		}
		++checks;
	}
}

int main()
{
	using CameraTransition::resolveYaw;
	using CameraTransition::ZoomLimit;

	float yaw = 1.f;
	float offset = 0.5f;
	resolveYaw(true, yaw, offset);
	check(yaw == 1.f && offset == 0.5f, "orbit leaves avatar yaw alone in chase");
	offset += 0.25f; // a final locked look command before the mode switch
	resolveYaw(false, yaw, offset);
	check(yaw == 1.75f && offset == 0.f, "free mode keeps this frame's full look angle");
	resolveYaw(false, yaw, offset);
	check(yaw == 1.75f && offset == 0.f, "no jump on the next frame");
	offset -= 0.5f;
	resolveYaw(false, yaw, offset);
	resolveYaw(true, yaw, offset);
	check(yaw == 1.25f && offset == 0.f, "negative orbit and switch back to chase");

	ZoomLimit outward(2.f, true); // zooming out toward 10 with a wall at 7
	check(outward.rayLength() == 2.25f, "simple ray ends at this frame's camera plus clearance");
	outward.hit(7.f);
	check(!outward.colliding() && outward.distance(false) == 2.f, "a distant hit cannot accelerate zoom out");
	outward.hit(2.125f);
	check(outward.distance(false) == 1.875f, "wall inside near-plane margin");
	ZoomLimit inward(8.f, true); // zooming in toward 2 with a wall at 7
	check(inward.rayLength() > 7.f, "inward zoom still checks the wall");
	inward.hit(7.f);
	check(inward.colliding() && inward.distance(false) == 6.75f, "inward zoom clears the wall");
	check(inward.distance(true) == 6.75f, "simple ray keeps existing ship behavior");
	inward.hit(0.125f);
	check(inward.distance(false) == 0.f, "close hit enters first person without moving forward");

	ZoomLimit diamond(8.f, false);
	check(diamond.rayLength() == 8.f && !diamond.colliding(), "diamond checks the current distance");
	diamond.hit(6.f);
	diamond.hit(2.f);
	diamond.hit(3.f);
	diamond.hit(4.f);
	check(diamond.colliding() && diamond.distance(false) == 2.f, "nearest of four rays wins");
	check(diamond.distance(true) == 8.f, "diamond retains the ship exemption");
	ZoomLimit zero(0.f, false);
	zero.hit(0.f);
	check(zero.distance(false) == 0.f && !zero.colliding(), "zero distance remains finite");

	std::printf("Camera transition checks passed %d\n", checks);
	return 0;
}
