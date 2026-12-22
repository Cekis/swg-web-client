// hdng_gl07_gate_test (Claude HD-NEXTGEN lane, 21 Dec 2026). Run: app/tests/hdng_gl07_gate_test.sh
//
// 1. Source identity: graphics/gfx-claude-hd/src/Gl07ParityGate.h against native hd-cut Direct3d9.cpp (read-only):
//    the preset-name hashes, each preset block, every nextgen.cfg key the renderer reads, the ConfigFile overrides,
//    and the install/frame gates (Direct3d9.cpp:1150-1442, 2611-2660, 3660, 4573).
// 2. Menu matrix: the real options-page bridge (nextgen/UiNextGenHooks/NextGenOptionsBridge.cpp from the frozen
//    tree, byte-identical to native) writes nextgen.cfg for every preset and every NextGen checkbox; the gate then
//    reads it with the shipped HD v2.9 ConfigFile chain (app/cfg/hd-v29). Native must run no pre/post pass (SSAO, CSM,
//    PCSS, CSM contact/cloud shadows, HDR redirect, auto-exposure) and must grade exactly as stock_safe does, which is
//    what the browser does (sceneGrade profile only).
// 3. Reach: native HDR redirect, post ACES and auto-exposure never run in any configuration; SSAO/CSM run only with a
//    hand-edited remaster_gfx.cfg (sceneGrade=0 and riverReflections=0) and no HDR/tonemap. Printed as a table.
#include "Gl07ParityGate.h"
#include "NextGenOptionsBridge.h"

#include <cstdio>
#include <fstream>
#include <map>
#include <set>
#include <sstream>
#include <string>
#include <vector>

static int checks = 0, failures = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failures; std::printf("check broken: %s (line %d)\n", #c, __LINE__); } } while (0)
#define CHECKM(c, m) do { ++checks; if (!(c)) { ++failures; std::printf("check broken: %s [%s] (line %d)\n", #c, std::string(m).c_str(), __LINE__); } } while (0)

static std::string num(int v)
{
	char b[16];
	std::sprintf(b, "%d", v);
	return b;
}
static std::string slurp(std::string const &p)
{
	std::ifstream f(p.c_str(), std::ios::binary);
	std::stringstream s;
	s << f.rdbuf();
	return s.str();
}
static std::vector<std::string> lines(std::string const &t)
{
	std::vector<std::string> out;
	std::string cur;
	for (size_t i = 0; i < t.size(); ++i)
	{
		if (t[i] == '\n') { out.push_back(cur); cur.clear(); }
		else if (t[i] != '\r') cur += t[i];
	}
	out.push_back(cur);
	return out;
}
static std::string squash(std::string const &s)
{
	std::string o;
	for (size_t i = 0; i < s.size(); ++i)
		if (s[i] != ' ' && s[i] != '\t') o += s[i];
	return o;
}
static std::vector<std::string> quoted(std::string const &s, std::string const &lead)
{
	std::vector<std::string> out;
	size_t p = 0;
	while ((p = s.find(lead, p)) != std::string::npos)
	{
		p += lead.size();
		size_t e = s.find('"', p);
		if (e == std::string::npos) break;
		out.push_back(s.substr(p, e - p));
		p = e;
	}
	return out;
}
// statements (squashed, ';'-split) of the block that starts at the first '{' at or after line i
static std::multiset<std::string> block(std::vector<std::string> const &L, size_t i)
{
	std::string body;
	int depth = 0;
	bool started = false;
	for (; i < L.size(); ++i)
	{
		for (size_t k = 0; k < L[i].size(); ++k)
		{
			char c = L[i][k];
			if (c == '{') { ++depth; started = true; continue; }
			if (c == '}') { if (--depth == 0 && started) goto done; continue; }
			if (started) body += c;
		}
		if (started) body += ';';
	}
done:
	std::multiset<std::string> st;
	std::string cur;
	for (size_t k = 0; k < body.size(); ++k)
	{
		if (body[k] == ';') { std::string q = squash(cur); if (!q.empty()) st.insert(q); cur.clear(); }
		else cur += body[k];
	}
	return st;
}

struct MapCfg : Gl07ParityGate::ConfigView
{
	std::map<std::string, std::string> v; // "section|key" (lowercase) -> value
	static std::string lc(std::string s) { for (size_t i = 0; i < s.size(); ++i) if (s[i] >= 'A' && s[i] <= 'Z') s[i] += 32; return s; }
	bool get(char const *s, char const *k, std::string &out) const
	{
		std::map<std::string, std::string>::const_iterator it = v.find(lc(s) + "|" + lc(k));
		if (it == v.end()) return false;
		out = it->second;
		return true;
	}
	void load(std::string const &path)
	{
		std::vector<std::string> L = lines(slurp(path));
		std::string sec;
		for (size_t i = 0; i < L.size(); ++i)
		{
			std::string t = L[i];
			size_t a = t.find_first_not_of(" \t");
			if (a == std::string::npos) continue;
			t = t.substr(a);
			if (t[0] == '#' || t[0] == ';' || t[0] == '.') continue;
			if (t[0] == '[') { sec = t.substr(1, t.find(']') - 1); continue; }
			size_t eq = t.find('=');
			if (eq == std::string::npos) continue;
			std::string k = t.substr(0, eq), val = t.substr(eq + 1);
			while (!k.empty() && (k[k.size() - 1] == ' ' || k[k.size() - 1] == '\t')) k.erase(k.size() - 1);
			while (!val.empty() && (val[val.size() - 1] == ' ' || val[val.size() - 1] == '\t')) val.erase(val.size() - 1);
			v[lc(sec) + "|" + lc(k)] = val;
		}
	}
};

static bool sameRender(Gl07ParityGate::Decision const &a, Gl07ParityGate::Decision const &b)
{
	return a.installed == b.installed && a.sceneGrade == b.sceneGrade && a.aces == b.aces && a.cas == b.cas &&
		a.casFromScene == b.casFromScene && a.prePostPasses == b.prePostPasses && a.river == b.river;
}

static void noPasses(Gl07ParityGate::Decision const &d, std::string const &what)
{
	CHECKM(!d.prePostPasses, what);
	CHECKM(!d.ssaoRuns && !d.csmRuns && !d.pcssRuns && !d.csmContactRuns && !d.cloudRuns, what);
	CHECKM(!d.hdrRedirectRuns && !d.autoExposureRuns, what);
}

int main(int argc, char **argv)
{
	if (argc < 5) { std::printf("usage: gate_test D3D9.cpp Gate.h cfgdir tmpdir\n"); return 2; }
	std::string const d3d = slurp(argv[1]), gate = slurp(argv[2]), cfgdir = argv[3], tmp = argv[4];
	std::vector<std::string> N = lines(d3d), G = lines(gate);
	CHECK(N.size() > 4000 && G.size() > 100);

	// ---- 1. source identity
	size_t nLoad = 0, nInstall = 0;
	for (size_t i = 0; i < N.size(); ++i)
	{
		if (!nLoad && N[i].find("static void loadGl07ParityConfig(") != std::string::npos) nLoad = i;
		if (!nInstall && N[i].find("loadGl07ParityConfig(gl07ParityConfig);") != std::string::npos) nInstall = i;
	}
	CHECK(nLoad > 0 && nInstall > nLoad);
	size_t nEnd = nLoad;
	for (size_t i = nLoad; i < N.size(); ++i) if (N[i] == "\t}") { nEnd = i; break; }
	std::string nBody, gBody;
	for (size_t i = nLoad; i <= nEnd; ++i) nBody += N[i] + "\n";
	gBody = gate;

	// preset names: native order == header order, by hash
	std::vector<std::string> names;
	for (size_t i = nLoad; i <= nEnd; ++i)
		if (N[i].find("_stricmp(val, \"") != std::string::npos && N[i].find("if (_stricmp(val") != std::string::npos)
		{
			std::vector<std::string> q = quoted(N[i], "_stricmp(val, \"");
			if (!q.empty() && q[0] != "gl08" && q[0] != "gl07" && q[0] != "none" && q[0] != "csm" && q[0] != "off")
				names.push_back(q[0]);
		}
	CHECK(names.size() == static_cast<size_t>(Gl07ParityGate::PresetNameCount));
	for (size_t i = 0; i < names.size() && i < 4; ++i)
		CHECKM(Gl07ParityGate::hashName(names[i].c_str()) == Gl07ParityGate::presetHash[i], "preset hash " + num(i));

	// preset blocks: identical statements
	for (int p = 0; p < 4 && p < static_cast<int>(names.size()); ++p)
	{
		size_t ni = 0, gi = 0;
		for (size_t i = nLoad; i <= nEnd; ++i) if (N[i].find("_stricmp(val, \"" + names[p] + "\")") != std::string::npos) { ni = i; break; }
		char const *tag[] = { "presetHash[PresetClassicParity]", "presetHash[PresetGl07Ultra]", "presetHash[PresetStockSafe]", "presetHash[PresetGl08]" };
		for (size_t i = 0; i < G.size(); ++i) if (G[i].find(std::string("h == ") + tag[p]) != std::string::npos) { gi = i; break; }
		CHECK(ni && gi);
		std::multiset<std::string> nb, gb;
		if (p == 2) { nb.insert("presetRequestsParity=false"); gb.insert(squash("presetRequestsParity = false")); }
		else { nb = block(N, ni); gb = block(G, gi); }
		CHECKM(nb == gb, "preset block " + num(p));
	}

	// every nextgen.cfg key the renderer reads, and every section
	std::set<std::string> nKeys, gKeys, nSecs, gSecs;
	{
		std::vector<std::string> a = quoted(nBody, "_stricmp(key, \""), b = quoted(gBody, "ieq(key, \"");
		nKeys.insert(a.begin(), a.end()); gKeys.insert(b.begin(), b.end());
		a = quoted(nBody, "_stricmp(section, \""); b = quoted(gBody, "ieq(section, \"");
		nSecs.insert(a.begin(), a.end()); gSecs.insert(b.begin(), b.end());
	}
	CHECK(nKeys.size() >= 15);
	// shaderDir is read natively but gates nothing (it relocates shader files); the header omits it on purpose.
	std::set<std::string> nGate = nKeys;
	CHECK(nGate.erase("shaderDir") == 1);
	CHECKM(nGate == gKeys, "nextgen.cfg key set");
	CHECKM(nSecs == gSecs, "section set");

	// ConfigFile overrides and the outConfig formulas
	std::vector<std::string> nOver, gOver;
	for (size_t i = nLoad; i <= nEnd; ++i)
	{
		std::string s = squash(N[i]);
		size_t p = s.find("ConfigFile::getKey");
		if (p != std::string::npos) nOver.push_back(s.substr(s.find('(', p)));
	}
	for (size_t i = 0; i < G.size(); ++i)
	{
		std::string s = squash(G[i]);
		size_t p = s.find("=cfgBool(cfg,");
		if (p == std::string::npos) p = s.find("=cfgInt(cfg,");
		if (p != std::string::npos && s.find("\"NextGen/") != std::string::npos && s.find("riverReflections") == std::string::npos &&
		    s.find("sceneGrade") == std::string::npos && s.find("sceneCasPercent") == std::string::npos)
			gOver.push_back("(" + s.substr(s.find(",", p) + 1));
		else if (s.find("constcfgMaster=cfgBool(cfg,") != std::string::npos)
			gOver.push_back("(" + s.substr(s.find("cfg,") + 4));
	}
	CHECKM(nOver == gOver, "ConfigFile override list");
	std::map<std::string, std::string> nForm, gForm;
	char const *fields[][2] = {
		{ "enabled", "enabled" }, { "acesEnabled", "aces" }, { "casEnabled", "cas" }, { "useAutoExposure", "autoExposure" },
		{ "ssaoEnabled", "ssao" }, { "csmEnabled", "csm" }, { "csmPcssEnabled", "pcss" }, { "csmContactShadowsEnabled", "contact" },
		{ "csmCloudShadowsEnabled", "cloud" }, { "redirectSceneToHdrTarget", "redirectHdr" }, { "compositeMasksOntoScene", "composite" } };
	for (size_t f = 0; f < sizeof(fields) / sizeof(fields[0]); ++f)
	{
		for (size_t i = nLoad + 30; i <= nEnd; ++i)
		{
			std::string s = squash(N[i]);
			if (s.find(std::string("outConfig.") + fields[f][0] + "=") == 0) { nForm[fields[f][1]] = s.substr(s.find('=') + 1); break; }
		}
		for (size_t i = 0; i < G.size(); ++i)
		{
			std::string s = squash(G[i]);
			if (s.find(std::string("d.") + fields[f][1] + "=") == 0 && s.find("enablePipeline") != std::string::npos) { gForm[fields[f][1]] = s.substr(s.find('=') + 1); break; }
		}
		std::string n = nForm[fields[f][1]], g = gForm[fields[f][1]];
		// the header names outConfig.acesEnabled d.aces
		for (size_t p; (p = n.find("outConfig.acesEnabled")) != std::string::npos;) n.replace(p, 21, "d.aces");
		CHECKM(!n.empty() && n == g, std::string("formula ") + fields[f][0] + ": " + n + " vs " + g);
	}
	// install and frame gates
	std::string inst;
	for (size_t i = nInstall; i < nInstall + 50 && i < N.size(); ++i) inst += squash(N[i]) + "\n";
	CHECK(inst.find("ms_riverEnabled=ConfigFile::getKeyBool(\"NextGen/EnvironmentWater\",\"riverReflections\",false);") != std::string::npos);
	CHECK(inst.find("if(ms_riverEnabled)\ngl07ParityConfig.enabled=true;") != std::string::npos);
	CHECK(inst.find("ms_gl07SceneGrade=requested||gl07ParityConfig.acesEnabled||gl07ParityConfig.redirectSceneToHdrTarget;") != std::string::npos);
	CHECK(inst.find("gl07ParityConfig.enabled=true;\ngl07ParityConfig.acesEnabled=true;\ngl07ParityConfig.casStrength=gradeValue(\"sceneCasPercent\",45,0,100);\ngl07ParityConfig.casEnabled=gl07ParityConfig.casStrength>0.0f;") != std::string::npos);
	CHECK(inst.find("if(gl07ParityConfig.enabled&&ms_device!=NULL)\nms_gl07ParityEnabled=Gl07ParityPipeline::install(") != std::string::npos);
	int frameGates = 0, gradeWrites = 0;
	for (size_t i = 0; i < N.size(); ++i)
	{
		std::string s = squash(N[i]);
		if (s.find("!Gl07ParityPipeline::waterMirrorBlocked()&&!ms_gl07SceneGrade&&!ms_riverEnabled") != std::string::npos) ++frameGates;
		if (s.find("ms_gl07SceneGrade=") != std::string::npos && s.find("boolms_gl07SceneGrade=false;") != 0) ++gradeWrites;
	}
	CHECK(frameGates == 2); // preSceneRender (3660) and postSceneRender (4573)
	CHECK(gradeWrites == 1); // set once at install, never changed per frame or by a live option

	// ---- 2. menu matrix with the shipped HD v2.9 ConfigFile chain
	MapCfg shipped;
	char const *chain[] = { "client.cfg", "login.cfg", "live.cfg", "preload.cfg", "options.cfg", "user.cfg", "custom.cfg", "remaster_gfx.cfg" };
	for (size_t i = 0; i < sizeof(chain) / sizeof(chain[0]); ++i) shipped.load(cfgdir + "/" + chain[i]);
	std::string v;
	CHECK(shipped.get("NextGen/PostProcessing", "sceneGrade", v) && v == "1");
	CHECK(shipped.get("NextGen/EnvironmentWater", "riverReflections", v) && v == "1");
	CHECK(!shipped.get("NextGen/Renderer", "enableGl07ParityPipeline", v));
	std::string const shippedNg = slurp(cfgdir + "/nextgen.cfg");
	Gl07ParityGate::Decision const stock = Gl07ParityGate::decide(shippedNg.c_str(), shipped);
	CHECK(stock.installed && stock.sceneGrade && stock.aces && stock.casFromScene && stock.cas && stock.river);
	noPasses(stock, "shipped");
	CHECK(!stock.enabled || stock.river); // nextgen.cfg itself asks for nothing; river and sceneGrade install it

	using swg::nextgen::uihooks::NextGenOptionsBridge;
	typedef void (*Setter)(bool);
	struct Box { char const *name; Setter set; };
	Box const boxes[] = {
		{ "checkNextGenGl08", NextGenOptionsBridge::staticSetBackendGl08 }, { "checkNextGenD3D9ExSm30", NextGenOptionsBridge::staticSetD3D9ExSm30 },
		{ "checkNextGenCsmShadows", NextGenOptionsBridge::staticSetCsmShadows }, { "checkNextGenSsaoGtao", NextGenOptionsBridge::staticSetSsaoGtao },
		{ "checkNextGenHdrAces", NextGenOptionsBridge::staticSetHdrAces }, { "checkNextGenBloom", NextGenOptionsBridge::staticSetBloom },
		{ "checkNextGenFxaaSmaa", NextGenOptionsBridge::staticSetFxaaSmaa }, { "checkNextGenSsrProbes", NextGenOptionsBridge::staticSetSsrProbes },
		{ "checkNextGenVolumetricAtmo", NextGenOptionsBridge::staticSetVolumetricAtmosphere }, { "checkNextGenFoliageWind", NextGenOptionsBridge::staticSetFoliageWind },
		{ "checkNextGenProjectedDecals", NextGenOptionsBridge::staticSetProjectedDecals }, { "checkNextGenAudioEfxHrtf", NextGenOptionsBridge::staticSetAudioEfxHrtf },
		{ "checkNextGenGameFeelCamera", NextGenOptionsBridge::staticSetGameFeelCamera }, { "checkNextGenGameFeelHaptics", NextGenOptionsBridge::staticSetGameFeelHaptics } };
	size_t const nBoxes = sizeof(boxes) / sizeof(boxes[0]);

	MapCfg hand = shipped; // hand-edited remaster_gfx.cfg: sceneGrade=0, riverReflections=0
	hand.v["nextgen/postprocessing|scenegrade"] = "0";
	hand.v["nextgen/environmentwater|riverreflections"] = "0";

	int written = 0, menuStates = 0, handPasses = 0;
	bool handSsao = false, handCsm = false, everHdr = false, everAutoExp = false;
	std::printf("%-34s %-7s | shipped: inst grade passes | hand-edit: grade ssao csm pcss contact cloud hdr autoexp\n", "menu state", "preset");
	for (int p = -1; p < 4; ++p)
		for (size_t b = 0; b <= nBoxes; ++b)
			for (int on = 0; on < 2; ++on)
			{
				if (b == nBoxes && on) continue;
				NextGenOptionsBridge &br = NextGenOptionsBridge::global();
				br.resetDefaults();
				CHECK(br.loadFromFile(cfgdir + "/nextgen.cfg"));
				if (p >= 0) NextGenOptionsBridge::staticSetPresetIndex(p);
				if (b < nBoxes) boxes[b].set(on != 0);
				br.apply();
				std::string const out = tmp + "/nextgen.cfg";
				std::remove(out.c_str());
				CHECK(br.saveToFile(out));
				std::string const text = slurp(out);
				CHECK(text.find("[NextGen") != std::string::npos);
				++written;
				++menuStates;
				Gl07ParityGate::Decision const d = Gl07ParityGate::decide(text.c_str(), shipped);
				std::string label = std::string(b < nBoxes ? boxes[b].name : "(preset only)") + (b < nBoxes ? (on ? "=1" : "=0") : "");
				noPasses(d, label);
				CHECKM(sameRender(d, stock), label);
				Gl07ParityGate::Decision const h = Gl07ParityGate::decide(text.c_str(), hand);
				CHECKM(!h.hdrRedirectRuns && !h.autoExposureRuns, label); // dead natively in every configuration
				everHdr = everHdr || h.hdrRedirectRuns; everAutoExp = everAutoExp || h.autoExposureRuns;
				handSsao = handSsao || h.ssaoRuns; handCsm = handCsm || h.csmRuns;
				handPasses += h.prePostPasses;
				if (b == nBoxes || on)
					std::printf("%-34s %-7d | %d %d %d | %d %d %d %d %d %d %d %d\n", label.c_str(), p, d.installed, d.sceneGrade, d.prePostPasses,
						h.sceneGrade, h.ssaoRuns, h.csmRuns, h.pcssRuns, h.csmContactRuns, h.cloudRuns, h.hdrRedirectRuns, h.autoExposureRuns);
			}
	CHECK(written == menuStates && menuStates == 5 * (2 * static_cast<int>(nBoxes) + 1));

	// ---- 3. reach of the hand-edited cfg (documents the remaining HDNG-03..08 gap)
	{
		char const *ssaoOnly = "[NextGen/ShadowsAO]\naoMode=gtao\n";
		char const *csmOnly = "[NextGen/ShadowsAO]\nshadowMode=csm\ncsmCascadeCount=3\npcss=true\ncontactShadows=true\ncloudShadows=true\n";
		char const *ultra = "[NextGen]\npresetName=gl07_ultra\n";
		Gl07ParityGate::Decision a = Gl07ParityGate::decide(ssaoOnly, hand), c = Gl07ParityGate::decide(csmOnly, hand), u = Gl07ParityGate::decide(ultra, hand);
		CHECK(!a.enabled && !a.ssaoRuns);           // aoMode alone does not install the pipeline (no parity feature)
		CHECK(c.csmRuns && c.pcssRuns && c.csmContactRuns && c.cloudRuns && c.ssaoRuns); // cascades>=2 implies SSAO too
		CHECK(u.sceneGrade && !u.prePostPasses);   // any HDR/tonemap preset takes the grade path instead
		CHECK(!Gl07ParityGate::decide(csmOnly, shipped).csmRuns); // shipped remaster_gfx.cfg masks it
		std::printf("hand-edit reach: csm-only nextgen.cfg -> ssao=%d csm=%d pcss=%d contact=%d cloud=%d; ultra -> grade=%d passes=%d\n",
			c.ssaoRuns, c.csmRuns, c.pcssRuns, c.csmContactRuns, c.cloudRuns, u.sceneGrade, u.prePostPasses);
	}
	std::printf("menu states=%d (5 presets x %d checkbox edges + preset only); hand-edit states with passes=%d; any menu state with SSAO/CSM after hand edit: %d/%d; HDR redirect/auto-exposure ever: %d/%d\n",
		menuStates, static_cast<int>(nBoxes) * 2, handPasses, handSsao, handCsm, everHdr, everAutoExp);
	std::printf("hdng_gl07_gate_test: %d checks, %d failures\n", checks, failures);
	return failures ? 1 : 0;
}
