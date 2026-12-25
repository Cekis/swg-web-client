// Settings of both editions in one run: each edition must answer exactly as a run that was started in it, also for
// what the player chose, over any order of switches, saves and new starts.
// Runner: edition_settings_test.sh. Exit 0 = pass.
#include "stub.h"
#include "sharedFile/FileEdition.h"
#include <unistd.h>
#define private public
#include "ConfigFile.cpp"
#include "OptionManager.cpp"
#undef private
std::map<std::string, Saved> g_saved;
static thread_local int t_load=-1; static int t_choice=1;
FileEdition::Type FileEdition::getChoice () { return Type (t_choice); }
void FileEdition::setChoice (Type e) { t_choice=e; }
FileEdition::Type FileEdition::getCurrent () { return t_load<0?getChoice ():Type (t_load); }
FileEdition::Scope::Scope (Type e) : m_previous (t_load) { t_load=e; }
FileEdition::Scope::~Scope () { t_load=m_previous; }
static bool nowOriginal () { return FileEdition::getChoice ()==FileEdition::Original; }

#ifndef SECOND_FILE
#define SECOND_FILE "second.iff"   // the other edition's own choices wait in a second file
#endif
static int g_faults;
#define CHECK(a) do { if (!(a)) { ++g_faults; printf ("FAULT line %d: %s\n", __LINE__, #a); } } while (0)
static void file (char const * n, std::string const & t) { FILE * f=fopen (n, "wb"); fputs (t.c_str (), f); fclose (f); }

struct Run { bool shadows; float far; int tier; bool fresh; float plain; int asked; float alone; int kept; }; // the variables of a program
static Run r; static int const * g_kept; static OptionManager * g_options;
static void kept () { SWG_KEPT(int, k, 1+ConfigFile::getKeyInt ("A", "asked", 7)); r.kept=k; g_kept=&k; }
static void readAll () {
	r.asked=ConfigFile::getKeyInt ("A", "asked", 7);
	kept (); // what a function keeps on its own
	g_options->registerOption (r.shadows, "Client", "shadows");
	r.far=100.f; g_options->registerOption (r.far, "Client", "far");
	g_options->registerOption (r.tier, "Client", "tier", 2);
	g_options->registerOption (r.fresh, "Client", "fresh");
}
static void readOnce () { g_options->registerOption (r.plain, "Client", "plain"); g_options->registerOption (r.alone, "Client", "alone"); }
static void begin (int mode) { // 0 Classic alone, 1 HD alone, 2 both from Classic, 3 both from HD
	if (ConfigFile::isInstalled ()) ConfigFile::remove ();
	namedReset ();
	ConfigFile::install (); t_choice=mode&1;
	ConfigFile::loadFile ("client.cfg");
	file ("edition_live.cfg", mode==2?"[EditionSwap]\nbeginOriginal=1\n":"[EditionSwap]\nbeginOriginal=0\n");
	ConfigFile::loadFromCommandLine (mode==0?"-s Extra word=3":mode==1?"@hd.cfg -s Extra word=3":"@edition_live.cfg @hd.cfg -s Extra word=3");
	if (mode>1) { CHECK (ConfigFileEdition::hasBoth ()); CHECK (ConfigFileEdition::beginsOriginal ()==(mode==2)); ConfigFileEdition::setCheck (nowOriginal); }
	std::string const late="[Late]\nx=4\n"; ConfigFile::loadFromBuffer (late.c_str (), int (late.size ()));
	delete g_options; g_options=new OptionManager; g_options->load ("options.iff");
	r=Run (); r.tier=1; r.fresh=true; r.plain=5.f; r.alone=3.f; ConfigFileEdition::read (readAll); readOnce ();
}
static void change () { g_options->rememberChoices (SECOND_FILE); t_choice=!t_choice; g_options->readAgain (); }
static std::string all () {
	char b [400]; r.kept=g_kept?*g_kept:0;
	snprintf (b, sizeof b, "%d %g %d %d %g %d %g | %d %d %d %s %d %d", r.shadows, r.far, r.tier, r.fresh, r.plain, r.asked, r.alone, ConfigFile::getKeyInt ("Late", "x", 0), ConfigFile::getKeyInt ("Extra", "word", 0),
		ConfigFile::getKeyInt ("A", "client", 1), ConfigFile::getKeyString ("A", "tree", 1, "-"), ConfigFile::getKeyBool ("Client", "shadows", false), ConfigFile::getKeyInt ("Client", "tier", 50));
	return b;
}

int main (int, char ** a) {
	if (chdir (a [1])) return 2;
	file ("client.cfg", "[A]\nclient=2\ntree=one\n[Client]\nplain=6\n.include \"inc.cfg\"\n"); file ("inc.cfg", "[A]\ninc=1\n");
	file ("hd.cfg", "[A]\ntree=two\nasked=9\n[Client]\nshadows=1\nfar=8000\ntier=3\nfresh=1\nalone=4\n");
	// every set of the player's own choices, and long chains of switches with saves and new starts between them
	for (int mask=0; mask<32; ++mask) {
		g_saved.clear (); begin (1);   // the choices are made in a run in HD and saved there
		if (mask&1) r.shadows=false; if (mask&2) r.far=100.f; if (mask&4) r.tier=2; if (mask&8) r.plain=77.f; if (mask&16) r.alone=3.f;
		g_options->save ("options.iff"); std::map<std::string, Saved> const own=g_saved;
		begin (0); std::string const classic=all ();
		g_saved=own; begin (1); std::string const hd=all ();
		CHECK (classic!=hd);
		for (int from=2; from<4; ++from) {
			g_saved=own; begin (from);
			for (int step=0; step<10; ++step) {
				std::string const & want=t_choice?hd:classic;
				if (all ()!=want) { ++g_faults; if (g_faults<9) printf ("FAULT mask=%d from=%d step=%d edition=%d\n  has  %s\n  want %s\n", mask, from, step, t_choice, all ().c_str (), want.c_str ()); }
				if (step%3==1) { // saved here, then a new start in either edition
					int const now=t_choice; g_options->save ("options.iff");
					begin (0); CHECK (all ()==classic); begin (1); CHECK (all ()==hd);
					begin (now?3:2); CHECK (all ()==(now?hd:classic));
				}
				change ();
			}
		}
	}
	// a choice made after a switch stays in both; back to the shipped value is no choice any more
	g_saved.clear (); begin (2); r.tier=2; change (); CHECK (r.tier==2); CHECK (r.far==8000.f); r.tier=3; change (); CHECK (r.tier==1);
	// a choice made in the running game, in an option that no file of Classic names, is there again after a switch and back
	g_saved.clear (); begin (2); r.tier=2; r.plain=9.f; change (); change (); CHECK (r.tier==2); CHECK (r.plain==9.f); CHECK (ConfigFile::getKeyInt ("Client", "tier", 50)==2);
	r.tier=1; change (); change (); CHECK (r.tier==1);
	size_t const saved=g_options->m_savedOptionList->size (); for (int i=0; i<10; ++i) change (); CHECK (g_options->m_savedOptionList->size ()==saved);
	CHECK (g_options->m_registeredOptionList->size ()==6);
	CHECK (ConfigFileEdition::getNumberOfReaders ()==1); // the kept one belongs to the first run
	{ ConfigFileEdition::Scope const answer (true); CHECK (ConfigFileEdition::isOriginal ()); { ConfigFileEdition::Scope const other (false); CHECK (!ConfigFileEdition::isOriginal ()); } }
	{ FileEdition::Scope const load (t_choice?FileEdition::Original:FileEdition::Hd); CHECK (ConfigFileEdition::isOriginal ()==!t_choice); }
	// one set without the word
	ConfigFile::remove (); ConfigFile::install (); ConfigFile::loadFromCommandLine ("-s A b=x@edition_live.cfg"); CHECK (!ConfigFileEdition::hasBoth ()); CHECK (!ConfigFileEdition::isOriginal ());
	printf ("settings: %d faults\n", g_faults); return g_faults!=0;
}
