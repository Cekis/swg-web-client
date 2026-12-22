// TOWN-CPU gate for patch 60: updateCuiAndNextGenConfig as the browser build compiles it must update the UI every frame and
// never check nextgen.cfg on disk. "native" is the same function's text without __EMSCRIPTEN__: it must still check about
// twice a second, which also proves that the counter works. The real config watcher is used; stat() is counted.
#include "NextGenConfig.h"
#include <cstdio>
#include <cmath>
#include <sys/stat.h>
static int s_stats, s_cui; static float s_sum;
extern "C" int __real_stat(const char *, struct stat *);
extern "C" int __wrap_stat(const char *p, struct stat *b) { ++s_stats; return __real_stat(p, b); }
struct SwgCuiManager { static void update(float t) { ++s_cui; s_sum += t; } };
#define IGNORE_RETURN(x) static_cast<void>(x)
char const * const kNextGenConfigFileName = "nextgen.cfg"; float const kNextGenConfigPollIntervalSeconds = 0.5f;
namespace browser { swg::nextgen::config::NextGenConfigWatcher s_nextGenConfigWatcher;
#include "browser.inc"
}
namespace native { swg::nextgen::config::NextGenConfigWatcher s_nextGenConfigWatcher;
#include "native.inc"
}
static int checks, wrong;
static void check(bool ok, char const *what, int got) { ++checks; wrong += !ok; printf("%s %s: %d\n", ok ? "ok" : "WRONG", what, got); }
static void run(void (*f)(float)) { s_stats = s_cui = 0; s_sum = 0; for (int i = 0; i < 1200; ++i) f(1.f / 60.f); }
int main()
{
	FILE *f = fopen(kNextGenConfigFileName, "w"); fputs("[NextGen]\npresetName=a\n", f); fclose(f);
	swg::nextgen::config::LoadReport r;
	browser::s_nextGenConfigWatcher.attach(kNextGenConfigFileName, &r); native::s_nextGenConfigWatcher.attach(kNextGenConfigFileName, &r);
	run(native::updateCuiAndNextGenConfig);
	check(s_stats >= 38 && s_stats <= 41, "native text, file checks in 20 s (38 to 41 wanted)", s_stats);
	check(s_cui == 1200, "native text, UI updates (1200 wanted)", s_cui); float const sum = s_sum;
	run(browser::updateCuiAndNextGenConfig);
	check(s_stats == 0, "browser text, file checks in 20 s (0 wanted)", s_stats);
	check(s_cui == 1200, "browser text, UI updates (1200 wanted)", s_cui);
	check(s_sum == sum, "browser text, same elapsed time handed to the UI (1 = yes)", s_sum == sum);
	printf("compared %d checks, %d wrong\n", checks, wrong); return wrong != 0;
}
