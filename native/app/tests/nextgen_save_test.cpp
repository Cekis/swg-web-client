// nextgen_save_test (files lane, 2026-12-21): div-branch-alter-6b137374562a. NextGenOptionsBridge::saveToFile writes
// <path>.tmp and moves it over <path>: natively MoveFileExA(REPLACE_EXISTING | WRITE_THROUGH), in the port
// std::rename into the writable game folder (SWGUSERFS at /swg, library_swg_userfs.js). This runs the native HD unit
// test nextgen/UiNextGenHooks/tests/test_options_persistence.cpp unchanged inside that folder, then checks the
// replace semantics native gives on NTFS: the target is replaced in place (also when an existing name differs only in
// case), no .tmp is left behind, a failed save leaves no .tmp, and the engine's reader (OsFile) sees the new bytes at
// once. Durability (IndexedDB write-through, pagehide flush) is the browser test's job (app/tests/userfs-browser).
#include "sharedFoundation/FirstSharedFoundation.h"
#include "sharedFile/OsFile.h"
#include <dirent.h>
#include <stdio.h>
#include <string.h>
#include <string>

#define main native_options_persistence_main
#include "test_options_persistence.cpp"   // -I nextgen/UiNextGenHooks/tests (the native HD unit test)
#undef main

extern "C" int *swg_userfs_generation();

static int fails, checks;
#define EXPECT(c) do { ++checks; if (!(c)) { fprintf(stderr, "FAIL %s:%d %s\n", __FILE__, __LINE__, #c); ++fails; } } while (0)

static int countMatching(char const *dir, char const *needle)
{
	DIR *const d = opendir(dir);
	if (!d) return -1;
	int n = 0;
	while (dirent const *e = readdir(d)) if (strcasestr(e->d_name, needle)) ++n;
	closedir(d);
	return n;
}
static std::string osRead(char const *name)
{
	OsFile *const f = OsFile::open(name);
	if (!f) return "<none>";
	std::string out(static_cast<size_t>(f->length()), '\0');
	int const n = out.empty() ? 0 : f->read(&out[0], static_cast<int>(out.size()));
	delete f;
	out.resize(n > 0 ? static_cast<size_t>(n) : 0);
	return out;
}

int main()
{
	// 1. The native HD unit test, unchanged, in the game folder.
	char arg0[] = "test_options_persistence", arg1[] = "nextgen_stock_safe.cfg", arg2[] = "scratch_nextgen.cfg";
	char *argv[] = {arg0, arg1, arg2, 0};
	EXPECT(native_options_persistence_main(3, argv) == 0);
	EXPECT(countMatching(".", ".tmp") == 0);

	// 2. Replace an existing file whose name differs in case (NTFS: same file), as nextgen.cfg saved by the options page
	// over a staged/restored NextGen.cfg.
	EXPECT(writeText("NextGen.cfg", "[NextGen]\npresetName=old\n"));
	int const g0 = __atomic_load_n(swg_userfs_generation(), __ATOMIC_ACQUIRE);
	NextGenOptionsBridge bridge;
	EXPECT(bridge.loadFromFile("nextgen.cfg"));
	bridge.setUiScale(1.5f);
	EXPECT(bridge.apply() != DIRTY_NONE);
	EXPECT(bridge.saveToFile("nextgen.cfg"));
	EXPECT(countMatching(".", "nextgen.cfg") == 1);   // one entry: replaced, not a second case variant
	EXPECT(countMatching(".", ".tmp") == 0);
	std::string const saved = readText("nextgen.cfg");
	EXPECT(saved.find("uiScalingFactor=1.5") != std::string::npos);
	EXPECT(osRead("NEXTGEN.CFG") == saved);             // the engine reader sees the replaced bytes at once
	EXPECT(__atomic_load_n(swg_userfs_generation(), __ATOMIC_ACQUIRE) > g0);

	// 3. A save that cannot create its temporary file fails and leaves nothing behind (native: ofstream fails first).
	EXPECT(!bridge.saveToFile("no_such_dir/nextgen.cfg"));
	EXPECT(countMatching(".", ".tmp") == 0);

	printf("nextgen_save_test: %d checks, %d failures\n", checks, fails);
	return fails ? 1 : 0;
}
