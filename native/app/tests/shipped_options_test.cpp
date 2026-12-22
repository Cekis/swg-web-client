// shipped_options_test: the client's own ConfigFile and OptionManager with the shipped settings file. client.cfg is loaded
// first, then the @files, as at a start. Without a saved value an option starts at the shipped value, "Default" gives the
// shipped value and not the engine's, a saved value wins, and only the player's own choices are saved.
// Runner: shipped_options_test.sh. Exit 0 = pass.
#include "sharedFoundation/FirstSharedFoundation.h"
#include "sharedFoundation/ExitChain.h"
#include "sharedFile/Iff.h"
#define private public
#include "sharedFoundation/ConfigFile.h"
#include "sharedUtility/OptionManager.h"
#undef private
#include <emscripten/emscripten.h>
#include <cstdio>
#include <cstring>

bool akhdShippedOption(char const *section, char const *name, bool original);
int akhdShippedOption(char const *section, char const *name, int original);
float akhdShippedOption(char const *section, char const *name, float original);

static int checks, fails;
static void is(char const *what, float got, float want)
{
	++checks;
	if (got != want) ++fails;
	std::printf("%s %s: %g%s", got == want ? "ok  " : "FAIL", what, got, got == want ? "\n" : "");
	if (got != want) std::printf(", want %g\n", want);
}

struct Options
{
	bool shadows, antialias, bloom; int skeletal; float lodBias, forceHigh;
	OptionManager manager;
	explicit Options(Iff *saved) : shadows(false), antialias(false), bloom(true), skeletal(0), lodBias(1.f), forceHigh(4.5f)
	{
		if (saved) manager.load(*saved);
		manager.registerOption(shadows, "ClientObject", "renderShadows");
		manager.registerOption(antialias, "ClientGraphics/Antialias", "enable");
		manager.registerOption(bloom, "ClientGame/Bloom", "enable");
		manager.registerOption(skeletal, "ClientObject", "skeletalShadows");
		manager.registerOption(lodBias, "ClientSkeletalAnimation", "lodBias");
		manager.registerOption(forceHigh, "ClientProceduralTerrainAppearance_LevelOfDetail", "forceHighThreshold");
	}
};

static void start(bool hd)
{
	ConfigFile::install();
	ConfigFile::loadFile("/client.cfg");
	if (hd) ConfigFile::loadFromCommandLine("@/remaster_gfx.cfg");
}

int main(int argc, char **argv)
{
	bool const hd = argc < 2 || std::strcmp(argv[1], "original") != 0;   // original: no settings file, the engine's values
	start(hd);
	Options fresh(0);
	is("start: shadows", fresh.shadows, hd); is("start: antialias", fresh.antialias, hd); is("start: bloom", fresh.bloom, !hd);
	is("start: character shadows", fresh.skeletal, hd ? 1 : 0); is("start: character detail", fresh.lodBias, hd ? 2.f : 1.f); is("start: terrain", fresh.forceHigh, hd ? 60.f : 4.5f);
	is("HD controls", ConfigFile::getKeyBool("NextGen/PostProcessing", "sceneGrade", false), hd);
	is("Default: contrast", ConfigFile::getKeyInt("NextGen/PostProcessing", "sceneContrastPercent", 106), hd ? 100 : 106);
	is("Default: game resolution", ConfigFile::getKeyInt("NextGen/PostProcessing", "gameResolutionTier", 0), 0);

	fresh.shadows = false; fresh.lodBias = 1.25f;   // the player's choices
	Iff file(1024); fresh.manager.save(file);
	ConfigFile::remove(); start(hd);   // the next start of the game reads its settings files again
	Iff again(file.getRawDataSize(), file.getRawData(), false);
	Options next(&again);
	is("saved: shadows", next.shadows, false); is("saved: character detail", next.lodBias, 1.25f);
	is("not chosen: terrain", next.forceHigh, hd ? 60.f : 4.5f); is("not chosen: antialias", next.antialias, hd);
	is("Default after saving: shadows", akhdShippedOption("ClientObject", "renderShadows", true), true);
	is("Default after saving: character detail", akhdShippedOption("ClientSkeletalAnimation", "lodBias", 1.f), hd ? 2.f : 1.f);
	is("Default after saving: terrain", akhdShippedOption("ClientProceduralTerrainAppearance_LevelOfDetail", "forceHighThreshold", 4.5f), hd ? 60.f : 4.5f);
	is("Default after saving: antialias", akhdShippedOption("ClientGraphics/Antialias", "enable", false), hd);
	is("Default after saving: bloom", akhdShippedOption("ClientGame/Bloom", "enable", true), !hd);
	std::printf("shipped_options_test (%s): %d checks, %d failures\n", hd ? "HD" : "original", checks, fails);
	std::fflush(stdout);
	emscripten_force_exit(fails ? 1 : 0);
}
