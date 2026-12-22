// Build with NextGenOptionsBridge.cpp (C++11). Pass nextgen_stock_safe.cfg
// and a nonexistent scratch filename in an isolated test directory.
#include "../NextGenOptionsBridge.h"

#include <cstdio>
#include <fstream>
#include <sstream>

using namespace swg::nextgen::uihooks;

#define CHECK(expr) do { if (!(expr)) { std::fprintf(stderr, "line %d: %s\n", __LINE__, #expr); return 1; } } while (0)

static std::string readText(const char* path)
{
	std::ifstream in(path, std::ios::binary);
	std::ostringstream data;
	data << in.rdbuf();
	return data.str();
}

static bool writeText(const char* path, const std::string& data)
{
	std::ofstream out(path, std::ios::binary);
	out << data;
	out.close();
	return !out.fail();
}

static bool hasOnce(const std::string& text, const std::string& section, const std::string& line)
{
	const size_t start = text.find("[" + section + "]\n");
	if (start == std::string::npos)
		return false;
	const size_t pos = text.find("\n" + line + "\n", start);
	return pos != std::string::npos && pos < text.find("\n[", start) &&
	       text.find("\n" + line + "\n", pos + 1) == std::string::npos;
}

int main(int argc, char** argv)
{
	CHECK(argc == 3);
	const std::string stock = readText(argv[1]);
	const char* path = argv[2];
	CHECK(stock.find("presetName=stock_safe") != std::string::npos);
	CHECK(!std::ifstream(path).is_open());
	NextGenOptionsBridge bridge;
	CHECK(bridge.saveToFile(path));
	CHECK(writeText(path, stock));
	CHECK(bridge.loadFromFile(path));
	CHECK(bridge.getState().presetName == "stock_safe");
	CHECK(!bridge.getState().enableHdr && !bridge.getState().enableBloom);
	CHECK(bridge.getActivePreset() == PRESET_CUSTOM);
	bridge.storeRevertSnapshot();
	CHECK(bridge.apply() == DIRTY_NONE);
	CHECK(bridge.saveToFile() && readText(path) == stock);
	bridge.setBloomEnabled(true);
	bridge.revert();
	CHECK(bridge.saveToFile() && readText(path) == stock);

	// Include another writer's changes made after opening the options page.
	const std::string extra = "plug = \"a # b=c\" ; preserve";
	CHECK(writeText(path, stock + "\n[Plugin]\r\n" + extra +
	                "\r\n[NextGen/Renderer]\r\nextraRenderer=on\r\n"));
	bridge.setUiScale(1.5f);
	CHECK(bridge.apply() != DIRTY_NONE);
	CHECK(bridge.saveToFile());
	bridge.setUiScale(1.75f);
	CHECK(bridge.apply() != DIRTY_NONE);
	CHECK(bridge.saveToFile());
	const std::string edited = readText(path);
	CHECK(hasOnce(edited, "NextGen/Renderer", "enableFramePacingTelemetry=false"));
	CHECK(hasOnce(edited, "NextGen/Renderer", "targetFpsLimit=0"));
	CHECK(hasOnce(edited, "NextGen/PostProcessing", "enableHalation=false"));
	CHECK(hasOnce(edited, "NextGen/AudioAnimation", "audioLodEnabled=false"));
	CHECK(hasOnce(edited, "NextGen/AudioAnimation", "audioVariationEnabled=false"));
	CHECK(hasOnce(edited, "NextGen/GameFeel", "enableImpactFrames=false"));
	CHECK(hasOnce(edited, "NextGen/Renderer", "extraRenderer=on"));
	CHECK(hasOnce(edited, "Plugin", extra));
	CHECK(bridge.loadFromFile(path) && bridge.getUiScale() == 1.75f);
	CHECK(!bridge.getState().enableHdr && !bridge.getState().enableBloom);

	const std::string external = "[NextGen]\npresetName=third_party\n[NextGen/Renderer]\nuiScale=1.25\n";
	CHECK(writeText(path, external));
	CHECK(bridge.loadFromFile(path) && bridge.getState().presetName == "third_party");
	CHECK(bridge.getUiScale() == 1.25f && bridge.saveToFile());
	CHECK(readText(path) == external);
	const std::string broken = "[NextGen/Renderer\ncustom=keep\n";
	CHECK(writeText(path, broken));
	CHECK(!bridge.loadFromFile(path) && !bridge.saveToFile());
	CHECK(readText(path) == broken);
	CHECK(std::remove(path) == 0);
	std::puts("NextGen options persistence passed");
	return 0;
}
