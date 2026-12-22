// ======================================================================
//
// NextGenConfig.cpp
//
// Strict VS2013 (v120) / C++11 implementation of NextGenConfigLoader
// and NextGenConfigWatcher. Zero external dependencies.
//
// ======================================================================

#include "NextGenConfig.h"

#include <cctype>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <errno.h>
#include <fstream>
#include <limits.h>
#include <sstream>
#include <stdio.h>

#if defined(_WIN32)
#  ifndef WIN32_LEAN_AND_MEAN
#    define WIN32_LEAN_AND_MEAN
#  endif
#  ifndef NOMINMAX
#    define NOMINMAX
#  endif
#  include <windows.h>
#else
#  include <sys/stat.h>
#endif

namespace swg
{
namespace nextgen
{
namespace config
{

namespace
{

// ----------------------------------------------------------------------
// VS2013-safe portable helpers
// ----------------------------------------------------------------------

static const size_t kMaxConfigFileBytes = 4u * 1024u * 1024u;
static const size_t kMaxDiagnostics     = 256u;
static const size_t kMaxStringFieldLen  = 128u;

float clampFloat(float v, float lo, float hi)
{
	if (v < lo) return lo;
	if (v > hi) return hi;
	return v;
}

int clampInt(int v, int lo, int hi)
{
	if (v < lo) return lo;
	if (v > hi) return hi;
	return v;
}

bool floatDifferent(float a, float b)
{
	return std::fabs(a - b) > 1e-5f;
}

bool isFiniteFloat(float v)
{
	return (v == v) && (std::fabs(v) <= 1.0e30f);
}

std::string toLowerAscii(const std::string& s)
{
	std::string out;
	out.resize(s.size());
	for (size_t i = 0; i < s.size(); ++i)
	{
		unsigned char c = static_cast<unsigned char>(s[i]);
		out[i] = static_cast<char>(std::tolower(c));
	}
	return out;
}

std::string trimAscii(const std::string& s)
{
	size_t start = 0;
	while (start < s.size() && std::isspace(static_cast<unsigned char>(s[start])))
		++start;
	size_t end = s.size();
	while (end > start && std::isspace(static_cast<unsigned char>(s[end - 1])))
		--end;
	return s.substr(start, end - start);
}

std::string stripQuotes(const std::string& s)
{
	if (s.size() >= 2)
	{
		char first = s[0];
		char last = s[s.size() - 1];
		if ((first == '"' && last == '"') || (first == '\'' && last == '\''))
			return s.substr(1, s.size() - 2);
	}
	return s;
}

// Strips comments starting with ';' or '#' outside quotes.
// Inline comments require preceding whitespace so values like "#ff00ff" stay intact.
std::string stripComment(const std::string& line)
{
	bool inSingle = false;
	bool inDouble = false;
	for (size_t i = 0; i < line.size(); ++i)
	{
		char c = line[i];
		if (c == '"' && !inSingle)
		{
			inDouble = !inDouble;
			continue;
		}
		if (c == '\'' && !inDouble)
		{
			inSingle = !inSingle;
			continue;
		}
		if (!inSingle && !inDouble && (c == ';' || c == '#'))
		{
			if (i == 0 || std::isspace(static_cast<unsigned char>(line[i - 1])))
				return line.substr(0, i);
		}
	}
	return line;
}

bool parseBool(const std::string& raw, bool& out)
{
	std::string s = toLowerAscii(stripQuotes(trimAscii(raw)));
	if (s == "1" || s == "true" || s == "yes" || s == "on")
	{
		out = true;
		return true;
	}
	if (s == "0" || s == "false" || s == "no" || s == "off")
	{
		out = false;
		return true;
	}
	return false;
}

bool parseFloatVal(const std::string& raw, float& out)
{
	std::string s = stripQuotes(trimAscii(raw));
	if (s.empty())
		return false;
	char* endPtr = 0;
	double d = std::strtod(s.c_str(), &endPtr);
	if (endPtr == s.c_str() || *endPtr != '\0')
		return false;
	float f = static_cast<float>(d);
	if (!isFiniteFloat(f))
		return false;
	out = f;
	return true;
}

bool parseIntVal(const std::string& raw, int& out)
{
	std::string s = stripQuotes(trimAscii(raw));
	if (s.empty())
		return false;
	if (std::strlen(s.c_str()) != s.size())
		return false;
	char* endPtr = 0;
	errno = 0;
	long v = std::strtol(s.c_str(), &endPtr, 10);
	if (endPtr == s.c_str() || *endPtr != '\0' || errno == ERANGE || v < INT_MIN || v > INT_MAX)
		return false;
	out = static_cast<int>(v);
	return true;
}

int snapPowerOfTwo(int value, int minPow2, int maxPow2)
{
	int clamped = clampInt(value, minPow2, maxPow2);
	int best = minPow2;
	int bestDist = clamped > minPow2 ? (clamped - minPow2) : (minPow2 - clamped);
	for (int p = minPow2; p <= maxPow2; p *= 2)
	{
		int dist = clamped > p ? (clamped - p) : (p - clamped);
		if (dist < bestDist)
		{
			bestDist = dist;
			best = p;
		}
		if (p > maxPow2 / 2)
			break;
	}
	return best;
}

std::string normalizeSectionName(const std::string& rawSection)
{
	return toLowerAscii(trimAscii(rawSection));
}

std::string normalizeKeyName(const std::string& rawKey)
{
	std::string s = toLowerAscii(trimAscii(rawKey));
	std::string compact;
	compact.reserve(s.size());
	for (size_t i = 0; i < s.size(); ++i)
	{
		char c = s[i];
		if (c != '_' && c != '-')
			compact.push_back(c);
	}
	return compact;
}

bool readAllTextFile(const std::string& path, std::string& outText)
{
	if (path.empty())
		return false;

#if defined(_WIN32)
	WIN32_FILE_ATTRIBUTE_DATA data;
	if (!GetFileAttributesExA(path.c_str(), GetFileExInfoStandard, &data))
		return false;
	if ((data.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0)
		return false;
	uint64_t fileSize = (static_cast<uint64_t>(data.nFileSizeHigh) << 32)
	                  | static_cast<uint64_t>(data.nFileSizeLow);
	if (fileSize > static_cast<uint64_t>(kMaxConfigFileBytes))
		return false;
#else
	struct stat st;
	if (stat(path.c_str(), &st) != 0)
		return false;
	if (!S_ISREG(st.st_mode))
		return false;
	if (st.st_size < 0 || static_cast<uint64_t>(st.st_size) > static_cast<uint64_t>(kMaxConfigFileBytes))
		return false;
#endif

	std::ifstream ifs(path.c_str(), std::ios::in | std::ios::binary);
	if (!ifs.is_open())
		return false;

	std::string result;
	char buf[8192];
	while (ifs)
	{
		ifs.read(buf, static_cast<std::streamsize>(sizeof(buf)));
		std::streamsize got = ifs.gcount();
		if (got > 0)
		{
			if (static_cast<size_t>(got) > kMaxConfigFileBytes - result.size())
				return false;
			result.append(buf, static_cast<size_t>(got));
		}
	}
	if (ifs.bad())
		return false;

	outText.swap(result);
	return true;
}

std::string sanitizeIniValue(const std::string& s)
{
	std::string out;
	out.reserve(s.size());
	for (size_t i = 0; i < s.size(); ++i)
	{
		char c = s[i];
		if (c != '\r' && c != '\n' && c != '\0')
			out.push_back(c);
	}
	return out;
}

void pushWarn(std::vector<ConfigDiagnostic>& diags,
              int line,
              const std::string& section,
              const std::string& key,
              const std::string& msg)
{
	if (diags.size() >= kMaxDiagnostics)
		return;
	diags.push_back(ConfigDiagnostic(line, false, section, key, msg));
}

void pushErr(std::vector<ConfigDiagnostic>& diags,
             int line,
             const std::string& section,
             const std::string& key,
             const std::string& msg)
{
	if (diags.size() >= kMaxDiagnostics)
		return;
	diags.push_back(ConfigDiagnostic(line, true, section, key, msg));
}

void capStringField(std::string& field,
                    const char* section,
                    const char* key,
                    int line,
                    std::vector<ConfigDiagnostic>& diags,
                    size_t* clampCount)
{
	if (field.size() > kMaxStringFieldLen)
	{
		field.erase(kMaxStringFieldLen);
		if (clampCount)
			++(*clampCount);
		pushWarn(diags, line, section, key, "String value truncated to maximum length.");
	}
}

void clampFloatField(float& field,
                     float lo,
                     float hi,
                     const char* section,
                     const char* key,
                     std::vector<ConfigDiagnostic>& diags,
                     size_t& clampCount)
{
	if (!isFiniteFloat(field))
	{
		field = lo;
		++clampCount;
		pushWarn(diags, 0, section, key, "Non-finite value reset to minimum.");
		return;
	}
	float c = clampFloat(field, lo, hi);
	if (floatDifferent(c, field))
	{
		field = c;
		++clampCount;
		std::ostringstream oss;
		oss << "Clamped to [" << lo << ", " << hi << "].";
		pushWarn(diags, 0, section, key, oss.str());
	}
}

void clampIntField(int& field,
                   int lo,
                   int hi,
                   const char* section,
                   const char* key,
                   std::vector<ConfigDiagnostic>& diags,
                   size_t& clampCount)
{
	int c = clampInt(field, lo, hi);
	if (c != field)
	{
		field = c;
		++clampCount;
		std::ostringstream oss;
		oss << "Clamped to [" << lo << ", " << hi << "].";
		pushWarn(diags, 0, section, key, oss.str());
	}
}

enum SectionDomain
{
	SEC_ANY = 0,
	SEC_RENDERER,
	SEC_POST,
	SEC_SHADOWS_AO,
	SEC_ENV_WATER,
	SEC_AUDIO_ANIM,
	SEC_GAME_FEEL,
	SEC_GL08_VULKAN,
	SEC_UNKNOWN
};

SectionDomain classifySection(const std::string& normSection)
{
	if (normSection.empty() || normSection == "nextgen" || normSection == "nextgen/meta")
		return SEC_ANY;
	if (normSection == "nextgen/renderer" || normSection == "clientgraphics" || normSection == "clientuserinterface")
		return SEC_RENDERER;
	if (normSection == "nextgen/postprocessing" || normSection == "clientgraphics/postprocessing")
		return SEC_POST;
	if (normSection == "nextgen/shadowsao" || normSection == "nextgen/shadows")
		return SEC_SHADOWS_AO;
	if (normSection == "nextgen/environmentwater" || normSection == "nextgen/envwater" || normSection == "nextgen/worldfx")
		return SEC_ENV_WATER;
	if (normSection == "nextgen/audioanimation" || normSection == "nextgen/audio" || normSection == "nextgen/animation" || normSection == "clientaudio")
		return SEC_AUDIO_ANIM;
	if (normSection == "nextgen/gamefeel")
		return SEC_GAME_FEEL;
	if (normSection == "nextgen/gl08vulkan" || normSection == "nextgen/gl08" || normSection == "nextgen/vulkan")
		return SEC_GL08_VULKAN;
	return SEC_UNKNOWN;
}

template <typename EnumT>
bool applyEnumKey(bool (*parseFn)(const std::string&, EnumT&),
                  EnumT& target,
                  const std::string& val,
                  int line,
                  const std::string& section,
                  const std::string& key,
                  LoadReport& report)
{
	EnumT parsed = target;
	if (parseFn(val, parsed))
	{
		target = parsed;
		++report.keysApplied;
		return true;
	}
	pushWarn(report.diagnostics, line, section, key, "Invalid enum value '" + val + "'; keeping previous value.");
	return true;
}

bool applyBoolKey(bool& target,
                  const std::string& val,
                  int line,
                  const std::string& section,
                  const std::string& key,
                  LoadReport& report)
{
	bool parsed = target;
	if (parseBool(val, parsed))
	{
		target = parsed;
		++report.keysApplied;
		return true;
	}
	pushWarn(report.diagnostics, line, section, key, "Invalid boolean value '" + val + "'; keeping previous value.");
	return true;
}

bool applyFloatKey(float& target,
                   const std::string& val,
                   int line,
                   const std::string& section,
                   const std::string& key,
                   LoadReport& report)
{
	float parsed = target;
	if (parseFloatVal(val, parsed))
	{
		target = parsed;
		++report.keysApplied;
		return true;
	}
	pushWarn(report.diagnostics, line, section, key, "Invalid float value '" + val + "'; keeping previous value.");
	return true;
}

bool applyIntKey(int& target,
                 const std::string& val,
                 int line,
                 const std::string& section,
                 const std::string& key,
                 LoadReport& report)
{
	int parsed = target;
	if (parseIntVal(val, parsed))
	{
		target = parsed;
		++report.keysApplied;
		return true;
	}
	pushWarn(report.diagnostics, line, section, key, "Invalid integer value '" + val + "'; keeping previous value.");
	return true;
}

bool dispatchKey(SectionDomain domain,
                 const std::string& rawSection,
                 const std::string& rawKey,
                 const std::string& normKey,
                 const std::string& rawVal,
                 int line,
                 NextGenConfig& cfg,
                 LoadReport& report)
{
	// Meta keys allowed in [NextGen] / flat
	if (domain == SEC_ANY)
	{
		if (normKey == "presetname" || normKey == "preset")
		{
			cfg.presetName = stripQuotes(trimAscii(rawVal));
			capStringField(cfg.presetName, rawSection.c_str(), rawKey.c_str(), line, report.diagnostics, 0);
			++report.keysApplied;
			return true;
		}
		if (normKey == "schemaversion")
		{
			int ver = static_cast<int>(cfg.schemaVersion);
			if (parseIntVal(rawVal, ver) && ver > 0)
				cfg.schemaVersion = static_cast<uint32_t>(ver);
			++report.keysApplied;
			return true;
		}
	}

	// Renderer
	if (domain == SEC_ANY || domain == SEC_RENDERER)
	{
		if (normKey == "renderermode" || normKey == "mode" || normKey == "renderer")
			return applyEnumKey(&parseRendererMode, cfg.renderer.mode, rawVal, line, rawSection, rawKey, report);
		if (normKey == "uiscalingfactor" || normKey == "uiscale")
			return applyFloatKey(cfg.renderer.uiScalingFactor, rawVal, line, rawSection, rawKey, report);
		if (normKey == "enablehardwareinstancing" || normKey == "hardwareinstancing")
			return applyBoolKey(cfg.renderer.enableHardwareInstancing, rawVal, line, rawSection, rawKey, report);
		if (normKey == "dynamicvertexbuffersizemb" || normKey == "dynamicvbmb")
			return applyIntKey(cfg.renderer.dynamicVertexBufferSizeMB, rawVal, line, rawSection, rawKey, report);
		if (normKey == "anisotropylevel" || normKey == "anisotropy" || normKey == "maxanisotropy")
			return applyIntKey(cfg.renderer.anisotropyLevel, rawVal, line, rawSection, rawKey, report);
		if (normKey == "enableframepacingtelemetry" || normKey == "framepacingtelemetry")
			return applyBoolKey(cfg.renderer.enableFramePacingTelemetry, rawVal, line, rawSection, rawKey, report);
		if (normKey == "targetfpslimit" || normKey == "fpslimit")
			return applyIntKey(cfg.renderer.targetFpsLimit, rawVal, line, rawSection, rawKey, report);
	}

	// Post-processing / HDR / Tonemap
	if (domain == SEC_ANY || domain == SEC_POST)
	{
		if (normKey == "enablehdr" || normKey == "hdr")
			return applyBoolKey(cfg.post.enableHdr, rawVal, line, rawSection, rawKey, report);
		if (normKey == "tonemapoperator" || normKey == "tonemap")
			return applyEnumKey(&parseTonemapOperator, cfg.post.tonemapOperator, rawVal, line, rawSection, rawKey, report);
		if (normKey == "exposureev" || normKey == "exposure")
			return applyFloatKey(cfg.post.exposureEV, rawVal, line, rawSection, rawKey, report);
		if (normKey == "autoexposure" || normKey == "enableautoexposure")
			return applyBoolKey(cfg.post.autoExposure, rawVal, line, rawSection, rawKey, report);
		if (normKey == "enablebloom" || normKey == "bloom")
			return applyBoolKey(cfg.post.enableBloom, rawVal, line, rawSection, rawKey, report);
		if (normKey == "bloomintensity")
			return applyFloatKey(cfg.post.bloomIntensity, rawVal, line, rawSection, rawKey, report);
		if (normKey == "bloomthreshold")
			return applyFloatKey(cfg.post.bloomThreshold, rawVal, line, rawSection, rawKey, report);
		if (normKey == "bloomknee")
			return applyFloatKey(cfg.post.bloomKnee, rawVal, line, rawSection, rawKey, report);
		if (normKey == "anamorphic" || normKey == "enableanamorphic")
			return applyBoolKey(cfg.post.anamorphic, rawVal, line, rawSection, rawKey, report);
		if (normKey == "luttexture" || normKey == "lut")
		{
			cfg.post.lutTexture = stripQuotes(trimAscii(rawVal));
			capStringField(cfg.post.lutTexture, rawSection.c_str(), rawKey.c_str(), line, report.diagnostics, 0);
			++report.keysApplied;
			return true;
		}
		if (normKey == "aamode" || normKey == "antialiasing")
			return applyEnumKey(&parseAntiAliasingMode, cfg.post.aaMode, rawVal, line, rawSection, rawKey, report);
		if (normKey == "enabledof" || normKey == "dof")
			return applyBoolKey(cfg.post.enableDof, rawVal, line, rawSection, rawKey, report);
		if (normKey == "doffocusdist" || normKey == "doffocusdistance")
			return applyFloatKey(cfg.post.dofFocusDist, rawVal, line, rawSection, rawKey, report);
		if (normKey == "doffstop")
			return applyFloatKey(cfg.post.dofFStop, rawVal, line, rawSection, rawKey, report);
		if (normKey == "enablecas" || normKey == "cas")
			return applyBoolKey(cfg.post.enableCas, rawVal, line, rawSection, rawKey, report);
		if (normKey == "casstrength")
			return applyFloatKey(cfg.post.casStrength, rawVal, line, rawSection, rawKey, report);
		if (normKey == "vignettestrength" || normKey == "vignette")
			return applyFloatKey(cfg.post.vignetteStrength, rawVal, line, rawSection, rawKey, report);
		if (normKey == "whitebalancekelvin" || normKey == "whitebalance")
			return applyFloatKey(cfg.post.whiteBalanceKelvin, rawVal, line, rawSection, rawKey, report);
		if (normKey == "filmgrain")
			return applyFloatKey(cfg.post.filmGrain, rawVal, line, rawSection, rawKey, report);
		if (normKey == "chromaticaberration")
			return applyFloatKey(cfg.post.chromaticAberration, rawVal, line, rawSection, rawKey, report);
		if (normKey == "enablehalation" || normKey == "halation")
			return applyBoolKey(cfg.post.enableHalation, rawVal, line, rawSection, rawKey, report);
	}

	// Shadows & AO
	if (domain == SEC_ANY || domain == SEC_SHADOWS_AO)
	{
		if (normKey == "shadowmode" || normKey == "shadows")
			return applyEnumKey(&parseShadowMode, cfg.shadowsAo.shadowMode, rawVal, line, rawSection, rawKey, report);
		if (normKey == "shadowatlassize")
			return applyIntKey(cfg.shadowsAo.shadowAtlasSize, rawVal, line, rawSection, rawKey, report);
		if (normKey == "csmcascadecount")
			return applyIntKey(cfg.shadowsAo.csmCascadeCount, rawVal, line, rawSection, rawKey, report);
		if (normKey == "csmmaxdistance")
			return applyFloatKey(cfg.shadowsAo.csmMaxDistance, rawVal, line, rawSection, rawKey, report);
		if (normKey == "pcss")
			return applyBoolKey(cfg.shadowsAo.pcss, rawVal, line, rawSection, rawKey, report);
		if (normKey == "contactshadows")
			return applyBoolKey(cfg.shadowsAo.contactShadows, rawVal, line, rawSection, rawKey, report);
		if (normKey == "cloudshadows")
			return applyBoolKey(cfg.shadowsAo.cloudShadows, rawVal, line, rawSection, rawKey, report);
		if (normKey == "aomode" || normKey == "ao")
			return applyEnumKey(&parseAoMode, cfg.shadowsAo.aoMode, rawVal, line, rawSection, rawKey, report);
		if (normKey == "aointensity")
			return applyFloatKey(cfg.shadowsAo.aoIntensity, rawVal, line, rawSection, rawKey, report);
		if (normKey == "aoradius")
			return applyFloatKey(cfg.shadowsAo.aoRadius, rawVal, line, rawSection, rawKey, report);
	}

	// Reflections, Sky & Water
	if (domain == SEC_ANY || domain == SEC_ENV_WATER)
	{
		if (normKey == "ssrmode" || normKey == "ssr")
			return applyEnumKey(&parseSsrMode, cfg.envWater.ssrMode, rawVal, line, rawSection, rawKey, report);
		if (normKey == "boxprojectedprobes")
			return applyBoolKey(cfg.envWater.boxProjectedProbes, rawVal, line, rawSection, rawKey, report);
		if (normKey == "planarwaterreflections")
			return applyBoolKey(cfg.envWater.planarWaterReflections, rawVal, line, rawSection, rawKey, report);
		if (normKey == "physicalsky")
			return applyBoolKey(cfg.envWater.physicalSky, rawVal, line, rawSection, rawKey, report);
		if (normKey == "volumetricfog")
			return applyBoolKey(cfg.envWater.volumetricFog, rawVal, line, rawSection, rawKey, report);
		if (normKey == "godrays")
			return applyBoolKey(cfg.envWater.godRays, rawVal, line, rawSection, rawKey, report);
		if (normKey == "gerstnerwaves")
			return applyBoolKey(cfg.envWater.gerstnerWaves, rawVal, line, rawSection, rawKey, report);
		if (normKey == "watercaustics")
			return applyBoolKey(cfg.envWater.waterCaustics, rawVal, line, rawSection, rawKey, report);
		if (normKey == "waterrefraction")
			return applyBoolKey(cfg.envWater.waterRefraction, rawVal, line, rawSection, rawKey, report);
		if (normKey == "wetness")
			return applyBoolKey(cfg.envWater.wetness, rawVal, line, rawSection, rawKey, report);
		if (normKey == "snowaccumulation")
			return applyBoolKey(cfg.envWater.snowAccumulation, rawVal, line, rawSection, rawKey, report);
		if (normKey == "enablefoliagewind" || normKey == "foliagewind")
			return applyBoolKey(cfg.envWater.enableFoliageWind, rawVal, line, rawSection, rawKey, report);
		if (normKey == "enableprojecteddecals" || normKey == "projecteddecals")
			return applyBoolKey(cfg.envWater.enableProjectedDecals, rawVal, line, rawSection, rawKey, report);
	}

	// Audio & Animation
	if (domain == SEC_ANY || domain == SEC_AUDIO_ANIM)
	{
		if (normKey == "audiobackend")
			return applyEnumKey(&parseAudioBackendMode, cfg.audioAnim.audioBackend, rawVal, line, rawSection, rawKey, report);
		if (normKey == "hrtf")
			return applyBoolKey(cfg.audioAnim.hrtf, rawVal, line, rawSection, rawKey, report);
		if (normKey == "convolutionreverb")
			return applyBoolKey(cfg.audioAnim.convolutionReverb, rawVal, line, rawSection, rawKey, report);
		if (normKey == "doppler")
			return applyBoolKey(cfg.audioAnim.doppler, rawVal, line, rawSection, rawKey, report);
		if (normKey == "footik")
			return applyBoolKey(cfg.audioAnim.footIk, rawVal, line, rawSection, rawKey, report);
		if (normKey == "secondarymotion")
			return applyBoolKey(cfg.audioAnim.secondaryMotion, rawVal, line, rawSection, rawKey, report);
		if (normKey == "cpucloth")
			return applyBoolKey(cfg.audioAnim.cpuCloth, rawVal, line, rawSection, rawKey, report);
		if (normKey == "cosmeticragdoll")
			return applyBoolKey(cfg.audioAnim.cosmeticRagdoll, rawVal, line, rawSection, rawKey, report);
		if (normKey == "dynamicmorphs")
			return applyBoolKey(cfg.audioAnim.dynamicMorphs, rawVal, line, rawSection, rawKey, report);
		if (normKey == "eyeskinshaders")
			return applyBoolKey(cfg.audioAnim.eyeSkinShaders, rawVal, line, rawSection, rawKey, report);
		if (normKey == "audiolodenabled" || normKey == "audiolod")
			return applyBoolKey(cfg.audioAnim.audioLodEnabled, rawVal, line, rawSection, rawKey, report);
		if (normKey == "audiovariationenabled" || normKey == "audiovariation")
			return applyBoolKey(cfg.audioAnim.audioVariationEnabled, rawVal, line, rawSection, rawKey, report);
	}

	// Game Feel
	if (domain == SEC_ANY || domain == SEC_GAME_FEEL)
	{
		if (normKey == "traumashake")
			return applyBoolKey(cfg.gameFeel.traumaShake, rawVal, line, rawSection, rawKey, report);
		if (normKey == "traumashakeintensity")
			return applyFloatKey(cfg.gameFeel.traumaShakeIntensity, rawVal, line, rawSection, rawKey, report);
		if (normKey == "cameralag")
			return applyBoolKey(cfg.gameFeel.cameraLag, rawVal, line, rawSection, rawKey, report);
		if (normKey == "cameralookahead")
			return applyBoolKey(cfg.gameFeel.cameraLookAhead, rawVal, line, rawSection, rawKey, report);
		if (normKey == "cosmetichitstop")
			return applyBoolKey(cfg.gameFeel.cosmeticHitStop, rawVal, line, rawSection, rawKey, report);
		if (normKey == "xinputrumble")
			return applyBoolKey(cfg.gameFeel.xinputRumble, rawVal, line, rawSection, rawKey, report);
		if (normKey == "enableimpactframes" || normKey == "impactframes")
			return applyBoolKey(cfg.gameFeel.enableImpactFrames, rawVal, line, rawSection, rawKey, report);
	}

	// Vulkan gl08 RT/Compute
	if (domain == SEC_ANY || domain == SEC_GL08_VULKAN)
	{
		if (normKey == "clusteredlighting")
			return applyBoolKey(cfg.gl08.clusteredLighting, rawVal, line, rawSection, rawKey, report);
		if (normKey == "volumetricclouds")
			return applyBoolKey(cfg.gl08.volumetricClouds, rawVal, line, rawSection, rawKey, report);
		if (normKey == "froxelfog")
			return applyBoolKey(cfg.gl08.froxelFog, rawVal, line, rawSection, rawKey, report);
		if (normKey == "fftocean")
			return applyBoolKey(cfg.gl08.fftOcean, rawVal, line, rawSection, rawKey, report);
		if (normKey == "rtshadows")
			return applyBoolKey(cfg.gl08.rtShadows, rawVal, line, rawSection, rawKey, report);
		if (normKey == "rtreflections")
			return applyBoolKey(cfg.gl08.rtReflections, rawVal, line, rawSection, rawKey, report);
		if (normKey == "ddgi")
			return applyBoolKey(cfg.gl08.ddgi, rawVal, line, rawSection, rawKey, report);
		if (normKey == "nrd")
			return applyBoolKey(cfg.gl08.nrd, rawVal, line, rawSection, rawKey, report);
		if (normKey == "framegen")
			return applyEnumKey(&parseFrameGenMode, cfg.gl08.frameGen, rawVal, line, rawSection, rawKey, report);
	}

	return false;
}

const char* boolStr(bool v)
{
	return v ? "true" : "false";
}

} // anonymous namespace

// ======================================================================
// Enum <-> String helpers
// ======================================================================

const char* rendererModeToString(RendererMode v)
{
	switch (v)
	{
	case RENDERER_GL07_D3D9EX: return "gl07";
	case RENDERER_GL08_VULKAN: return "gl08";
	default:                   return "gl07";
	}
}

bool parseRendererMode(const std::string& s, RendererMode& out)
{
	std::string n = normalizeKeyName(stripQuotes(s));
	if (n == "gl07" || n == "d3d9ex" || n == "d3d9" || n == "dx9")
	{
		out = RENDERER_GL07_D3D9EX;
		return true;
	}
	if (n == "gl08" || n == "vulkan" || n == "vk" || n == "vk13")
	{
		out = RENDERER_GL08_VULKAN;
		return true;
	}
	return false;
}

const char* tonemapOperatorToString(TonemapOperator v)
{
	switch (v)
	{
	case TONEMAP_NONE:   return "none";
	case TONEMAP_ACES:   return "aces";
	case TONEMAP_FILMIC: return "filmic";
	case TONEMAP_AGX:    return "agx";
	default:             return "aces";
	}
}

bool parseTonemapOperator(const std::string& s, TonemapOperator& out)
{
	std::string n = normalizeKeyName(stripQuotes(s));
	if (n == "none" || n == "linear" || n == "off") { out = TONEMAP_NONE; return true; }
	if (n == "aces")                                { out = TONEMAP_ACES; return true; }
	if (n == "filmic" || n == "uncharted2")         { out = TONEMAP_FILMIC; return true; }
	if (n == "agx")                                 { out = TONEMAP_AGX; return true; }
	return false;
}

const char* antiAliasingModeToString(AntiAliasingMode v)
{
	switch (v)
	{
	case AA_OFF:  return "off";
	case AA_FXAA: return "fxaa";
	case AA_SMAA: return "smaa";
	case AA_TAA:  return "taa";
	case AA_DLSS: return "dlss";
	case AA_FSR3: return "fsr3";
	case AA_XESS: return "xess";
	default:      return "smaa";
	}
}

bool parseAntiAliasingMode(const std::string& s, AntiAliasingMode& out)
{
	std::string n = normalizeKeyName(stripQuotes(s));
	if (n == "off" || n == "none") { out = AA_OFF;  return true; }
	if (n == "fxaa")               { out = AA_FXAA; return true; }
	if (n == "smaa")               { out = AA_SMAA; return true; }
	if (n == "taa")                { out = AA_TAA;  return true; }
	if (n == "dlss")               { out = AA_DLSS; return true; }
	if (n == "fsr3" || n == "fsr") { out = AA_FSR3; return true; }
	if (n == "xess")               { out = AA_XESS; return true; }
	return false;
}

const char* shadowModeToString(ShadowMode v)
{
	switch (v)
	{
	case SHADOW_OFF:     return "off";
	case SHADOW_CLASSIC: return "classic";
	case SHADOW_CSM:     return "csm";
	case SHADOW_RT:      return "rt";
	default:             return "csm";
	}
}

bool parseShadowMode(const std::string& s, ShadowMode& out)
{
	std::string n = normalizeKeyName(stripQuotes(s));
	if (n == "off" || n == "none") { out = SHADOW_OFF;     return true; }
	if (n == "classic")            { out = SHADOW_CLASSIC; return true; }
	if (n == "csm")                { out = SHADOW_CSM;     return true; }
	if (n == "rt" || n == "raytraced") { out = SHADOW_RT;  return true; }
	return false;
}

const char* aoModeToString(AoMode v)
{
	switch (v)
	{
	case AO_OFF:  return "off";
	case AO_SSAO: return "ssao";
	case AO_GTAO: return "gtao";
	case AO_RTAO: return "rtao";
	default:      return "ssao";
	}
}

bool parseAoMode(const std::string& s, AoMode& out)
{
	std::string n = normalizeKeyName(stripQuotes(s));
	if (n == "off" || n == "none") { out = AO_OFF;  return true; }
	if (n == "ssao")               { out = AO_SSAO; return true; }
	if (n == "gtao")               { out = AO_GTAO; return true; }
	if (n == "rtao")               { out = AO_RTAO; return true; }
	return false;
}

const char* ssrModeToString(SsrMode v)
{
	switch (v)
	{
	case SSR_OFF:   return "off";
	case SSR_BASIC: return "basic";
	case SSR_HIZ:   return "hiz";
	case SSR_RT:    return "rt";
	default:        return "off";
	}
}

bool parseSsrMode(const std::string& s, SsrMode& out)
{
	std::string n = normalizeKeyName(stripQuotes(s));
	if (n == "off" || n == "none")         { out = SSR_OFF;   return true; }
	if (n == "basic" || n == "linear")     { out = SSR_BASIC; return true; }
	if (n == "hiz" || n == "hierarchical") { out = SSR_HIZ;   return true; }
	if (n == "rt" || n == "raytraced")     { out = SSR_RT;    return true; }
	return false;
}

const char* audioBackendModeToString(AudioBackendMode v)
{
	switch (v)
	{
	case AUDIO_LEGACY:       return "legacy";
	case AUDIO_OPENAL_STEAM: return "openal_steam";
	default:                 return "legacy";
	}
}

bool parseAudioBackendMode(const std::string& s, AudioBackendMode& out)
{
	std::string n = normalizeKeyName(stripQuotes(s));
	if (n == "legacy" || n == "miles" || n == "mss")
	{
		out = AUDIO_LEGACY;
		return true;
	}
	if (n == "openalsteam" || n == "openal" || n == "steamaudio")
	{
		out = AUDIO_OPENAL_STEAM;
		return true;
	}
	return false;
}

const char* frameGenModeToString(FrameGenMode v)
{
	switch (v)
	{
	case FRAMEGEN_OFF:     return "off";
	case FRAMEGEN_DLSS_FG: return "dlss";
	case FRAMEGEN_FSR3_FG: return "fsr3";
	default:               return "off";
	}
}

bool parseFrameGenMode(const std::string& s, FrameGenMode& out)
{
	std::string n = normalizeKeyName(stripQuotes(s));
	if (n == "off" || n == "none" || n == "false" || n == "0")
	{
		out = FRAMEGEN_OFF;
		return true;
	}
	if (n == "dlss" || n == "dlssfg" || n == "dlss3")
	{
		out = FRAMEGEN_DLSS_FG;
		return true;
	}
	if (n == "fsr3" || n == "fsr3fg" || n == "fsr" || n == "true" || n == "1")
	{
		out = FRAMEGEN_FSR3_FG;
		return true;
	}
	return false;
}

// ======================================================================
// NextGenConfigLoader
// ======================================================================

void NextGenConfigLoader::setDefaults(NextGenConfig& outConfig)
{
	outConfig = NextGenConfig();
}

uint64_t NextGenConfigLoader::computeFnv1a64(const char* data, size_t length)
{
	uint64_t hash = 14695981039346656037ULL;
	for (size_t i = 0; i < length; ++i)
	{
		hash ^= static_cast<uint64_t>(static_cast<unsigned char>(data[i]));
		hash *= 1099511628211ULL;
	}
	return hash;
}

bool NextGenConfigLoader::loadFromString(const std::string& iniText,
                                         NextGenConfig& outConfig,
                                         LoadReport& outReport,
                                         bool preserveExisting)
{
	outReport = LoadReport();
	outReport.contentHash = computeFnv1a64(iniText.data(), iniText.size());

	NextGenConfig working;
	if (preserveExisting)
		working = outConfig;
	else
		setDefaults(working);

	size_t pos = 0;
	// Skip UTF-8 BOM if present
	if (iniText.size() >= 3 &&
	    static_cast<unsigned char>(iniText[0]) == 0xEF &&
	    static_cast<unsigned char>(iniText[1]) == 0xBB &&
	    static_cast<unsigned char>(iniText[2]) == 0xBF)
	{
		pos = 3;
	}

	std::string currentSectionRaw = "NextGen";
	SectionDomain currentDomain = SEC_ANY;
	int lineNumber = 0;
	bool fatalError = false;

	while (pos < iniText.size())
	{
		size_t lineEnd = pos;
		while (lineEnd < iniText.size() && iniText[lineEnd] != '\n' && iniText[lineEnd] != '\r')
			++lineEnd;

		std::string line = iniText.substr(pos, lineEnd - pos);
		pos = lineEnd;
		if (pos < iniText.size())
		{
			if (iniText[pos] == '\r' && (pos + 1) < iniText.size() && iniText[pos + 1] == '\n')
				pos += 2;
			else
				pos += 1;
		}

		++lineNumber;
		std::string stripped = trimAscii(stripComment(line));
		if (stripped.empty())
			continue;

		// Section header [Section]
		if (stripped[0] == '[')
		{
			size_t closePos = stripped.find(']');
			if (closePos == std::string::npos)
			{
				pushErr(outReport.diagnostics, lineNumber, currentSectionRaw, "", "Malformed section header (missing ']').");
				fatalError = true;
				continue;
			}
			currentSectionRaw = trimAscii(stripped.substr(1, closePos - 1));
			currentDomain = classifySection(normalizeSectionName(currentSectionRaw));
			if (currentDomain == SEC_UNKNOWN)
			{
				pushWarn(outReport.diagnostics, lineNumber, currentSectionRaw, "", "Unknown section; keys inside will be ignored.");
			}
			continue;
		}

		// key=value
		size_t eqPos = stripped.find('=');
		if (eqPos == std::string::npos)
		{
			pushWarn(outReport.diagnostics, lineNumber, currentSectionRaw, "", "Ignoring line without '=' delimiter.");
			continue;
		}

		std::string rawKey = trimAscii(stripped.substr(0, eqPos));
		std::string rawVal = trimAscii(stripped.substr(eqPos + 1));
		if (rawKey.empty())
		{
			pushWarn(outReport.diagnostics, lineNumber, currentSectionRaw, "", "Ignoring entry with empty key.");
			continue;
		}

		if (currentDomain == SEC_UNKNOWN)
		{
			++outReport.keysUnknown;
			continue;
		}

		std::string normKey = normalizeKeyName(rawKey);
		if (!dispatchKey(currentDomain, currentSectionRaw, rawKey, normKey, rawVal, lineNumber, working, outReport))
		{
			++outReport.keysUnknown;
			pushWarn(outReport.diagnostics, lineNumber, currentSectionRaw, rawKey, "Unknown key.");
		}
	}

	if (fatalError)
	{
		outReport.ok = false;
		return false;
	}

	outReport.valuesClamped = validateAndClamp(working, outReport.diagnostics);
	outConfig = working;
	outReport.ok = true;
	return true;
}

bool NextGenConfigLoader::loadFromFile(const std::string& filePath,
                                       NextGenConfig& outConfig,
                                       LoadReport& outReport,
                                       bool preserveExisting)
{
	std::string text;
	if (!readAllTextFile(filePath, text))
	{
		outReport = LoadReport();
		outReport.ok = false;
		pushErr(outReport.diagnostics, 0, "", "", "Failed to read config file: " + filePath);
		return false;
	}
	return loadFromString(text, outConfig, outReport, preserveExisting);
}

size_t NextGenConfigLoader::validateAndClamp(NextGenConfig& cfg,
                                             std::vector<ConfigDiagnostic>& diags)
{
	size_t clamped = 0;

	// Meta strings
	capStringField(cfg.presetName, "NextGen", "presetName", 0, diags, &clamped);
	capStringField(cfg.post.lutTexture, "NextGen/PostProcessing", "lutTexture", 0, diags, &clamped);

	// Renderer
	clampFloatField(cfg.renderer.uiScalingFactor, 0.5f, 4.0f, "NextGen/Renderer", "uiScalingFactor", diags, clamped);
	clampIntField(cfg.renderer.dynamicVertexBufferSizeMB, 8, 1024, "NextGen/Renderer", "dynamicVertexBufferSizeMB", diags, clamped);
	int snappedAf = snapPowerOfTwo(cfg.renderer.anisotropyLevel, 1, 16);
	if (snappedAf != cfg.renderer.anisotropyLevel)
	{
		cfg.renderer.anisotropyLevel = snappedAf;
		++clamped;
		pushWarn(diags, 0, "NextGen/Renderer", "anisotropyLevel", "Snapped to power of two in [1, 16].");
	}
	clampIntField(cfg.renderer.targetFpsLimit, 0, 1000, "NextGen/Renderer", "targetFpsLimit", diags, clamped);

	// Post-processing
	clampFloatField(cfg.post.exposureEV, -8.0f, 8.0f, "NextGen/PostProcessing", "exposureEV", diags, clamped);
	clampFloatField(cfg.post.bloomIntensity, 0.0f, 4.0f, "NextGen/PostProcessing", "bloomIntensity", diags, clamped);
	clampFloatField(cfg.post.bloomThreshold, 0.0f, 16.0f, "NextGen/PostProcessing", "bloomThreshold", diags, clamped);
	clampFloatField(cfg.post.bloomKnee, 0.0f, 1.0f, "NextGen/PostProcessing", "bloomKnee", diags, clamped);
	clampFloatField(cfg.post.dofFocusDist, 0.25f, 2000.0f, "NextGen/PostProcessing", "dofFocusDist", diags, clamped);
	clampFloatField(cfg.post.dofFStop, 0.95f, 22.0f, "NextGen/PostProcessing", "dofFStop", diags, clamped);
	clampFloatField(cfg.post.casStrength, 0.0f, 1.0f, "NextGen/PostProcessing", "casStrength", diags, clamped);
	clampFloatField(cfg.post.vignetteStrength, 0.0f, 1.0f, "NextGen/PostProcessing", "vignetteStrength", diags, clamped);
	clampFloatField(cfg.post.whiteBalanceKelvin, 2000.0f, 12000.0f, "NextGen/PostProcessing", "whiteBalanceKelvin", diags, clamped);
	clampFloatField(cfg.post.filmGrain, 0.0f, 1.0f, "NextGen/PostProcessing", "filmGrain", diags, clamped);
	clampFloatField(cfg.post.chromaticAberration, 0.0f, 1.0f, "NextGen/PostProcessing", "chromaticAberration", diags, clamped);

	// Shadows & AO
	int snappedAtlas = snapPowerOfTwo(cfg.shadowsAo.shadowAtlasSize, 512, 8192);
	if (snappedAtlas != cfg.shadowsAo.shadowAtlasSize)
	{
		cfg.shadowsAo.shadowAtlasSize = snappedAtlas;
		++clamped;
		pushWarn(diags, 0, "NextGen/ShadowsAO", "shadowAtlasSize", "Snapped to power of two in [512, 8192].");
	}
	clampIntField(cfg.shadowsAo.csmCascadeCount, 1, 4, "NextGen/ShadowsAO", "csmCascadeCount", diags, clamped);
	clampFloatField(cfg.shadowsAo.csmMaxDistance, 20.0f, 2000.0f, "NextGen/ShadowsAO", "csmMaxDistance", diags, clamped);
	clampFloatField(cfg.shadowsAo.aoIntensity, 0.0f, 3.0f, "NextGen/ShadowsAO", "aoIntensity", diags, clamped);
	clampFloatField(cfg.shadowsAo.aoRadius, 0.05f, 10.0f, "NextGen/ShadowsAO", "aoRadius", diags, clamped);

	// Game Feel
	clampFloatField(cfg.gameFeel.traumaShakeIntensity, 0.0f, 2.0f, "NextGen/GameFeel", "traumaShakeIntensity", diags, clamped);

	// Cross-field safety: gl07 (D3D9Ex) cannot run Vulkan-only RT/Compute/Upscaler passes
	if (cfg.renderer.mode == RENDERER_GL07_D3D9EX)
	{
		if (cfg.post.aaMode == AA_DLSS || cfg.post.aaMode == AA_FSR3 || cfg.post.aaMode == AA_XESS)
		{
			cfg.post.aaMode = AA_SMAA;
			++clamped;
			pushWarn(diags, 0, "NextGen/PostProcessing", "aaMode", "DLSS/FSR3/XeSS require gl08 Vulkan; falling back to smaa.");
		}
		if (cfg.shadowsAo.shadowMode == SHADOW_RT)
		{
			cfg.shadowsAo.shadowMode = SHADOW_CSM;
			++clamped;
			pushWarn(diags, 0, "NextGen/ShadowsAO", "shadowMode", "RT shadows require gl08 Vulkan; falling back to csm.");
		}
		if (cfg.shadowsAo.aoMode == AO_RTAO)
		{
			cfg.shadowsAo.aoMode = AO_GTAO;
			++clamped;
			pushWarn(diags, 0, "NextGen/ShadowsAO", "aoMode", "RTAO requires gl08 Vulkan; falling back to gtao.");
		}
		if (cfg.envWater.ssrMode == SSR_RT)
		{
			cfg.envWater.ssrMode = SSR_HIZ;
			++clamped;
			pushWarn(diags, 0, "NextGen/EnvironmentWater", "ssrMode", "RT reflections require gl08 Vulkan; falling back to hiz.");
		}
		if (cfg.gl08.clusteredLighting || cfg.gl08.volumetricClouds || cfg.gl08.froxelFog ||
		    cfg.gl08.fftOcean || cfg.gl08.rtShadows || cfg.gl08.rtReflections ||
		    cfg.gl08.ddgi || cfg.gl08.nrd || cfg.gl08.frameGen != FRAMEGEN_OFF)
		{
			cfg.gl08 = Gl08VulkanConfig();
			++clamped;
			pushWarn(diags, 0, "NextGen/Gl08Vulkan", "*", "Vulkan gl08 features disabled while rendererMode=gl07.");
		}
	}

	// Cross-field safety: legacy audio cannot use OpenAL Soft / Steam Audio spatial features
	if (cfg.audioAnim.audioBackend == AUDIO_LEGACY &&
	    (cfg.audioAnim.hrtf || cfg.audioAnim.convolutionReverb || cfg.audioAnim.doppler))
	{
		cfg.audioAnim.hrtf = false;
		cfg.audioAnim.convolutionReverb = false;
		cfg.audioAnim.doppler = false;
		++clamped;
		pushWarn(diags, 0, "NextGen/AudioAnimation", "audioBackend", "HRTF/reverb/doppler require audioBackend=openal_steam.");
	}

	return clamped;
}

uint32_t NextGenConfigLoader::computeDiffFlags(const NextGenConfig& a,
                                               const NextGenConfig& b)
{
	uint32_t flags = DIRTY_NONE;

	if (a.renderer.mode != b.renderer.mode ||
	    a.renderer.enableHardwareInstancing != b.renderer.enableHardwareInstancing ||
	    a.renderer.dynamicVertexBufferSizeMB != b.renderer.dynamicVertexBufferSizeMB)
	{
		flags |= DIRTY_RENDERER | DIRTY_REQUIRES_RESTART;
	}
	else if (floatDifferent(a.renderer.uiScalingFactor, b.renderer.uiScalingFactor) ||
	         a.renderer.anisotropyLevel != b.renderer.anisotropyLevel ||
	         a.renderer.enableFramePacingTelemetry != b.renderer.enableFramePacingTelemetry ||
	         a.renderer.targetFpsLimit != b.renderer.targetFpsLimit)
	{
		flags |= DIRTY_RENDERER;
	}

	if (a.post.enableHdr != b.post.enableHdr ||
	    a.post.tonemapOperator != b.post.tonemapOperator ||
	    floatDifferent(a.post.exposureEV, b.post.exposureEV) ||
	    a.post.autoExposure != b.post.autoExposure ||
	    a.post.enableBloom != b.post.enableBloom ||
	    floatDifferent(a.post.bloomIntensity, b.post.bloomIntensity) ||
	    floatDifferent(a.post.bloomThreshold, b.post.bloomThreshold) ||
	    floatDifferent(a.post.bloomKnee, b.post.bloomKnee) ||
	    a.post.anamorphic != b.post.anamorphic ||
	    a.post.lutTexture != b.post.lutTexture ||
	    a.post.aaMode != b.post.aaMode ||
	    a.post.enableDof != b.post.enableDof ||
	    floatDifferent(a.post.dofFocusDist, b.post.dofFocusDist) ||
	    floatDifferent(a.post.dofFStop, b.post.dofFStop) ||
	    a.post.enableCas != b.post.enableCas ||
	    floatDifferent(a.post.casStrength, b.post.casStrength) ||
	    floatDifferent(a.post.vignetteStrength, b.post.vignetteStrength) ||
	    floatDifferent(a.post.whiteBalanceKelvin, b.post.whiteBalanceKelvin) ||
	    floatDifferent(a.post.filmGrain, b.post.filmGrain) ||
	    floatDifferent(a.post.chromaticAberration, b.post.chromaticAberration) ||
	    a.post.enableHalation != b.post.enableHalation)
	{
		flags |= DIRTY_POST_PROCESSING;
	}

	if (a.shadowsAo.shadowMode != b.shadowsAo.shadowMode ||
	    a.shadowsAo.shadowAtlasSize != b.shadowsAo.shadowAtlasSize ||
	    a.shadowsAo.csmCascadeCount != b.shadowsAo.csmCascadeCount ||
	    floatDifferent(a.shadowsAo.csmMaxDistance, b.shadowsAo.csmMaxDistance) ||
	    a.shadowsAo.pcss != b.shadowsAo.pcss ||
	    a.shadowsAo.contactShadows != b.shadowsAo.contactShadows ||
	    a.shadowsAo.cloudShadows != b.shadowsAo.cloudShadows ||
	    a.shadowsAo.aoMode != b.shadowsAo.aoMode ||
	    floatDifferent(a.shadowsAo.aoIntensity, b.shadowsAo.aoIntensity) ||
	    floatDifferent(a.shadowsAo.aoRadius, b.shadowsAo.aoRadius))
	{
		flags |= DIRTY_SHADOWS_AO;
		if (a.shadowsAo.shadowAtlasSize != b.shadowsAo.shadowAtlasSize)
			flags |= DIRTY_REQUIRES_RESTART;
	}

	if (a.envWater.ssrMode != b.envWater.ssrMode ||
	    a.envWater.boxProjectedProbes != b.envWater.boxProjectedProbes ||
	    a.envWater.planarWaterReflections != b.envWater.planarWaterReflections ||
	    a.envWater.physicalSky != b.envWater.physicalSky ||
	    a.envWater.volumetricFog != b.envWater.volumetricFog ||
	    a.envWater.godRays != b.envWater.godRays ||
	    a.envWater.gerstnerWaves != b.envWater.gerstnerWaves ||
	    a.envWater.waterCaustics != b.envWater.waterCaustics ||
	    a.envWater.waterRefraction != b.envWater.waterRefraction ||
	    a.envWater.wetness != b.envWater.wetness ||
	    a.envWater.snowAccumulation != b.envWater.snowAccumulation ||
	    a.envWater.enableFoliageWind != b.envWater.enableFoliageWind ||
	    a.envWater.enableProjectedDecals != b.envWater.enableProjectedDecals)
	{
		flags |= DIRTY_ENV_WATER;
	}

	if (a.audioAnim.audioBackend != b.audioAnim.audioBackend)
	{
		flags |= DIRTY_AUDIO_ANIMATION | DIRTY_REQUIRES_RESTART;
	}
	else if (a.audioAnim.hrtf != b.audioAnim.hrtf ||
	         a.audioAnim.convolutionReverb != b.audioAnim.convolutionReverb ||
	         a.audioAnim.doppler != b.audioAnim.doppler ||
	         a.audioAnim.footIk != b.audioAnim.footIk ||
	         a.audioAnim.secondaryMotion != b.audioAnim.secondaryMotion ||
	         a.audioAnim.cpuCloth != b.audioAnim.cpuCloth ||
	         a.audioAnim.cosmeticRagdoll != b.audioAnim.cosmeticRagdoll ||
	         a.audioAnim.dynamicMorphs != b.audioAnim.dynamicMorphs ||
	         a.audioAnim.eyeSkinShaders != b.audioAnim.eyeSkinShaders ||
	         a.audioAnim.audioLodEnabled != b.audioAnim.audioLodEnabled ||
	         a.audioAnim.audioVariationEnabled != b.audioAnim.audioVariationEnabled)
	{
		flags |= DIRTY_AUDIO_ANIMATION;
	}

	if (a.gameFeel.traumaShake != b.gameFeel.traumaShake ||
	    floatDifferent(a.gameFeel.traumaShakeIntensity, b.gameFeel.traumaShakeIntensity) ||
	    a.gameFeel.cameraLag != b.gameFeel.cameraLag ||
	    a.gameFeel.cameraLookAhead != b.gameFeel.cameraLookAhead ||
	    a.gameFeel.cosmeticHitStop != b.gameFeel.cosmeticHitStop ||
	    a.gameFeel.xinputRumble != b.gameFeel.xinputRumble ||
	    a.gameFeel.enableImpactFrames != b.gameFeel.enableImpactFrames)
	{
		flags |= DIRTY_GAME_FEEL;
	}

	if (a.gl08.clusteredLighting != b.gl08.clusteredLighting ||
	    a.gl08.volumetricClouds != b.gl08.volumetricClouds ||
	    a.gl08.froxelFog != b.gl08.froxelFog ||
	    a.gl08.fftOcean != b.gl08.fftOcean ||
	    a.gl08.rtShadows != b.gl08.rtShadows ||
	    a.gl08.rtReflections != b.gl08.rtReflections ||
	    a.gl08.ddgi != b.gl08.ddgi ||
	    a.gl08.nrd != b.gl08.nrd ||
	    a.gl08.frameGen != b.gl08.frameGen)
	{
		flags |= DIRTY_GL08_VULKAN;
	}

	return flags;
}

std::string NextGenConfigLoader::serializeToString(const NextGenConfig& cfg)
{
	std::ostringstream oss;
	oss << "# SWG Next-Gen Unified Configuration\n"
	    << "[NextGen]\n"
	    << "schemaVersion=" << cfg.schemaVersion << "\n"
	    << "presetName=" << sanitizeIniValue(cfg.presetName) << "\n\n";

	oss << "[NextGen/Renderer]\n"
	    << "rendererMode=" << rendererModeToString(cfg.renderer.mode) << "\n"
	    << "uiScalingFactor=" << cfg.renderer.uiScalingFactor << "\n"
	    << "enableHardwareInstancing=" << boolStr(cfg.renderer.enableHardwareInstancing) << "\n"
	    << "dynamicVertexBufferSizeMB=" << cfg.renderer.dynamicVertexBufferSizeMB << "\n"
	    << "anisotropyLevel=" << cfg.renderer.anisotropyLevel << "\n"
	    << "enableFramePacingTelemetry=" << boolStr(cfg.renderer.enableFramePacingTelemetry) << "\n"
	    << "targetFpsLimit=" << cfg.renderer.targetFpsLimit << "\n\n";

	oss << "[NextGen/PostProcessing]\n"
	    << "enableHdr=" << boolStr(cfg.post.enableHdr) << "\n"
	    << "tonemapOperator=" << tonemapOperatorToString(cfg.post.tonemapOperator) << "\n"
	    << "exposureEV=" << cfg.post.exposureEV << "\n"
	    << "autoExposure=" << boolStr(cfg.post.autoExposure) << "\n"
	    << "enableBloom=" << boolStr(cfg.post.enableBloom) << "\n"
	    << "bloomIntensity=" << cfg.post.bloomIntensity << "\n"
	    << "bloomThreshold=" << cfg.post.bloomThreshold << "\n"
	    << "bloomKnee=" << cfg.post.bloomKnee << "\n"
	    << "anamorphic=" << boolStr(cfg.post.anamorphic) << "\n"
	    << "lutTexture=" << sanitizeIniValue(cfg.post.lutTexture) << "\n"
	    << "aaMode=" << antiAliasingModeToString(cfg.post.aaMode) << "\n"
	    << "enableDof=" << boolStr(cfg.post.enableDof) << "\n"
	    << "dofFocusDist=" << cfg.post.dofFocusDist << "\n"
	    << "dofFStop=" << cfg.post.dofFStop << "\n"
	    << "enableCas=" << boolStr(cfg.post.enableCas) << "\n"
	    << "casStrength=" << cfg.post.casStrength << "\n"
	    << "vignetteStrength=" << cfg.post.vignetteStrength << "\n"
	    << "whiteBalanceKelvin=" << cfg.post.whiteBalanceKelvin << "\n"
	    << "filmGrain=" << cfg.post.filmGrain << "\n"
	    << "chromaticAberration=" << cfg.post.chromaticAberration << "\n"
	    << "enableHalation=" << boolStr(cfg.post.enableHalation) << "\n\n";

	oss << "[NextGen/ShadowsAO]\n"
	    << "shadowMode=" << shadowModeToString(cfg.shadowsAo.shadowMode) << "\n"
	    << "shadowAtlasSize=" << cfg.shadowsAo.shadowAtlasSize << "\n"
	    << "csmCascadeCount=" << cfg.shadowsAo.csmCascadeCount << "\n"
	    << "csmMaxDistance=" << cfg.shadowsAo.csmMaxDistance << "\n"
	    << "pcss=" << boolStr(cfg.shadowsAo.pcss) << "\n"
	    << "contactShadows=" << boolStr(cfg.shadowsAo.contactShadows) << "\n"
	    << "cloudShadows=" << boolStr(cfg.shadowsAo.cloudShadows) << "\n"
	    << "aoMode=" << aoModeToString(cfg.shadowsAo.aoMode) << "\n"
	    << "aoIntensity=" << cfg.shadowsAo.aoIntensity << "\n"
	    << "aoRadius=" << cfg.shadowsAo.aoRadius << "\n\n";

	oss << "[NextGen/EnvironmentWater]\n"
	    << "ssrMode=" << ssrModeToString(cfg.envWater.ssrMode) << "\n"
	    << "boxProjectedProbes=" << boolStr(cfg.envWater.boxProjectedProbes) << "\n"
	    << "planarWaterReflections=" << boolStr(cfg.envWater.planarWaterReflections) << "\n"
	    << "physicalSky=" << boolStr(cfg.envWater.physicalSky) << "\n"
	    << "volumetricFog=" << boolStr(cfg.envWater.volumetricFog) << "\n"
	    << "godRays=" << boolStr(cfg.envWater.godRays) << "\n"
	    << "gerstnerWaves=" << boolStr(cfg.envWater.gerstnerWaves) << "\n"
	    << "waterCaustics=" << boolStr(cfg.envWater.waterCaustics) << "\n"
	    << "waterRefraction=" << boolStr(cfg.envWater.waterRefraction) << "\n"
	    << "wetness=" << boolStr(cfg.envWater.wetness) << "\n"
	    << "snowAccumulation=" << boolStr(cfg.envWater.snowAccumulation) << "\n"
	    << "enableFoliageWind=" << boolStr(cfg.envWater.enableFoliageWind) << "\n"
	    << "enableProjectedDecals=" << boolStr(cfg.envWater.enableProjectedDecals) << "\n\n";

	oss << "[NextGen/AudioAnimation]\n"
	    << "audioBackend=" << audioBackendModeToString(cfg.audioAnim.audioBackend) << "\n"
	    << "hrtf=" << boolStr(cfg.audioAnim.hrtf) << "\n"
	    << "convolutionReverb=" << boolStr(cfg.audioAnim.convolutionReverb) << "\n"
	    << "doppler=" << boolStr(cfg.audioAnim.doppler) << "\n"
	    << "footIk=" << boolStr(cfg.audioAnim.footIk) << "\n"
	    << "secondaryMotion=" << boolStr(cfg.audioAnim.secondaryMotion) << "\n"
	    << "cpuCloth=" << boolStr(cfg.audioAnim.cpuCloth) << "\n"
	    << "cosmeticRagdoll=" << boolStr(cfg.audioAnim.cosmeticRagdoll) << "\n"
	    << "dynamicMorphs=" << boolStr(cfg.audioAnim.dynamicMorphs) << "\n"
	    << "eyeSkinShaders=" << boolStr(cfg.audioAnim.eyeSkinShaders) << "\n"
	    << "audioLodEnabled=" << boolStr(cfg.audioAnim.audioLodEnabled) << "\n"
	    << "audioVariationEnabled=" << boolStr(cfg.audioAnim.audioVariationEnabled) << "\n\n";

	oss << "[NextGen/GameFeel]\n"
	    << "traumaShake=" << boolStr(cfg.gameFeel.traumaShake) << "\n"
	    << "traumaShakeIntensity=" << cfg.gameFeel.traumaShakeIntensity << "\n"
	    << "cameraLag=" << boolStr(cfg.gameFeel.cameraLag) << "\n"
	    << "cameraLookAhead=" << boolStr(cfg.gameFeel.cameraLookAhead) << "\n"
	    << "cosmeticHitStop=" << boolStr(cfg.gameFeel.cosmeticHitStop) << "\n"
	    << "xinputRumble=" << boolStr(cfg.gameFeel.xinputRumble) << "\n"
	    << "enableImpactFrames=" << boolStr(cfg.gameFeel.enableImpactFrames) << "\n\n";

	oss << "[NextGen/Gl08Vulkan]\n"
	    << "clusteredLighting=" << boolStr(cfg.gl08.clusteredLighting) << "\n"
	    << "volumetricClouds=" << boolStr(cfg.gl08.volumetricClouds) << "\n"
	    << "froxelFog=" << boolStr(cfg.gl08.froxelFog) << "\n"
	    << "fftOcean=" << boolStr(cfg.gl08.fftOcean) << "\n"
	    << "rtShadows=" << boolStr(cfg.gl08.rtShadows) << "\n"
	    << "rtReflections=" << boolStr(cfg.gl08.rtReflections) << "\n"
	    << "ddgi=" << boolStr(cfg.gl08.ddgi) << "\n"
	    << "nrd=" << boolStr(cfg.gl08.nrd) << "\n"
	    << "frameGen=" << frameGenModeToString(cfg.gl08.frameGen) << "\n";

	return oss.str();
}

bool NextGenConfigLoader::saveToFile(const std::string& filePath,
                                     const NextGenConfig& config)
{
	if (filePath.empty())
		return false;

	const std::string tmpPath = filePath + ".tmp";
	std::string text = serializeToString(config);

	{
		std::ofstream ofs(tmpPath.c_str(), std::ios::out | std::ios::binary | std::ios::trunc);
		if (!ofs.is_open())
			return false;
		ofs.write(text.data(), static_cast<std::streamsize>(text.size()));
		ofs.flush();
		bool writeOk = !ofs.bad() && !ofs.fail();
		ofs.close();
		if (!writeOk || ofs.bad() || ofs.fail())
		{
			remove(tmpPath.c_str());
			return false;
		}
	}

#if defined(_WIN32)
	if (!MoveFileExA(tmpPath.c_str(), filePath.c_str(), MOVEFILE_REPLACE_EXISTING))
	{
		remove(tmpPath.c_str());
		return false;
	}
	return true;
#else
	if (rename(tmpPath.c_str(), filePath.c_str()) != 0)
	{
		remove(tmpPath.c_str());
		return false;
	}
	return true;
#endif
}

// ======================================================================
// NextGenConfigWatcher
// ======================================================================

NextGenConfigWatcher::NextGenConfigWatcher()
	: m_attached(false)
	, m_lastHash(0)
	, m_pollAccum(0.0f)
	, m_lastDirtyFlags(DIRTY_NONE)
	, m_reloadCount(0)
	, m_listenerCount(0)
{
}

bool NextGenConfigWatcher::queryFileStamp(const std::string& path, FileStamp& outStamp)
{
	outStamp = FileStamp();
	if (path.empty())
		return false;

#if defined(_WIN32)
	WIN32_FILE_ATTRIBUTE_DATA data;
	if (!GetFileAttributesExA(path.c_str(), GetFileExInfoStandard, &data))
		return false;
	outStamp.exists = true;
	outStamp.mtime = (static_cast<uint64_t>(data.ftLastWriteTime.dwHighDateTime) << 32)
	               | static_cast<uint64_t>(data.ftLastWriteTime.dwLowDateTime);
	outStamp.size  = (static_cast<uint64_t>(data.nFileSizeHigh) << 32)
	               | static_cast<uint64_t>(data.nFileSizeLow);
	return true;
#else
	struct stat st;
	if (stat(path.c_str(), &st) != 0)
		return false;
	outStamp.exists = true;
	outStamp.mtime = static_cast<uint64_t>(st.st_mtime);
	outStamp.size  = static_cast<uint64_t>(st.st_size);
	return true;
#endif
}

bool NextGenConfigWatcher::attach(const std::string& filePath, LoadReport* outInitialReport)
{
	m_filePath = filePath;
	m_attached = true;
	m_pollAccum = 0.0f;
	m_lastStamp = FileStamp();
	m_lastHash = 0;

	LoadReport localReport;
	LoadReport* rep = outInitialReport ? outInitialReport : &localReport;
	NextGenConfig staging;
	if (!NextGenConfigLoader::loadFromFile(m_filePath, staging, *rep, false))
	{
		return false;
	}

	uint32_t dirty = NextGenConfigLoader::computeDiffFlags(m_config, staging);
	if (m_reloadCount == 0)
		dirty = DIRTY_ALL;

	m_config = staging;
	m_lastHash = rep->contentHash;
	m_lastDirtyFlags = dirty;
	queryFileStamp(m_filePath, m_lastStamp);
	++m_reloadCount;
	notifyListeners(dirty);
	return true;
}

void NextGenConfigWatcher::detach()
{
	m_attached = false;
	m_filePath.clear();
	m_lastStamp = FileStamp();
	m_pollAccum = 0.0f;
}

bool NextGenConfigWatcher::isAttached() const
{
	return m_attached;
}

const std::string& NextGenConfigWatcher::getFilePath() const
{
	return m_filePath;
}

const NextGenConfig& NextGenConfigWatcher::getConfig() const
{
	return m_config;
}

NextGenConfig& NextGenConfigWatcher::getMutableConfig()
{
	return m_config;
}

uint32_t NextGenConfigWatcher::getLastDirtyFlags() const
{
	return m_lastDirtyFlags;
}

uint32_t NextGenConfigWatcher::getReloadCount() const
{
	return m_reloadCount;
}

uint64_t NextGenConfigWatcher::getLastContentHash() const
{
	return m_lastHash;
}

bool NextGenConfigWatcher::poll(float dt, float pollIntervalSeconds, LoadReport* outReport)
{
	if (!m_attached)
		return false;

	if (dt > 0.0f)
		m_pollAccum += dt;
	if (pollIntervalSeconds > 0.0f && m_pollAccum < pollIntervalSeconds)
		return false;
	m_pollAccum = 0.0f;

	FileStamp stamp;
	if (!queryFileStamp(m_filePath, stamp))
		return false;

	// Fast skip when both mtime and size are unchanged
	if (m_lastStamp.exists &&
	    stamp.mtime == m_lastStamp.mtime &&
	    stamp.size == m_lastStamp.size)
	{
		return false;
	}

	std::string text;
	if (!readAllTextFile(m_filePath, text))
		return false;

	uint64_t hash = NextGenConfigLoader::computeFnv1a64(text.data(), text.size());
	m_lastStamp = stamp;
	if (hash == m_lastHash && m_reloadCount > 0)
		return false;

	LoadReport localReport;
	LoadReport* rep = outReport ? outReport : &localReport;
	NextGenConfig staging;
	if (!NextGenConfigLoader::loadFromString(text, staging, *rep, false))
		return false;

	uint32_t dirty = NextGenConfigLoader::computeDiffFlags(m_config, staging);
	m_config = staging;
	m_lastHash = hash;
	m_lastDirtyFlags = dirty;
	++m_reloadCount;
	if (dirty != DIRTY_NONE)
		notifyListeners(dirty);
	return true;
}

bool NextGenConfigWatcher::forceReload(LoadReport* outReport)
{
	if (!m_attached)
		return false;

	std::string text;
	if (!readAllTextFile(m_filePath, text))
	{
		if (outReport)
		{
			*outReport = LoadReport();
			outReport->ok = false;
			pushErr(outReport->diagnostics, 0, "", "", "Failed to read config file: " + m_filePath);
		}
		return false;
	}

	LoadReport localReport;
	LoadReport* rep = outReport ? outReport : &localReport;
	NextGenConfig staging;
	if (!NextGenConfigLoader::loadFromString(text, staging, *rep, false))
		return false;

	uint32_t dirty = NextGenConfigLoader::computeDiffFlags(m_config, staging);
	m_config = staging;
	m_lastHash = rep->contentHash;
	m_lastDirtyFlags = dirty;
	queryFileStamp(m_filePath, m_lastStamp);
	++m_reloadCount;
	notifyListeners(dirty);
	return true;
}

uint32_t NextGenConfigWatcher::applyInMemory(const NextGenConfig& nextConfig,
                                             std::vector<ConfigDiagnostic>* outDiagnostics)
{
	NextGenConfig staging = nextConfig;
	std::vector<ConfigDiagnostic> localDiags;
	std::vector<ConfigDiagnostic>* diags = outDiagnostics ? outDiagnostics : &localDiags;
	NextGenConfigLoader::validateAndClamp(staging, *diags);

	uint32_t dirty = NextGenConfigLoader::computeDiffFlags(m_config, staging);
	m_config = staging;
	m_lastDirtyFlags = dirty;
	if (dirty != DIRTY_NONE)
		notifyListeners(dirty);
	return dirty;
}

bool NextGenConfigWatcher::addListener(ConfigReloadCallback fn, void* userData)
{
	if (!fn || m_listenerCount >= NEXTGEN_CONFIG_MAX_CALLBACKS)
		return false;
	for (size_t i = 0; i < m_listenerCount; ++i)
	{
		if (m_listeners[i].fn == fn && m_listeners[i].userData == userData)
			return true;
	}
	m_listeners[m_listenerCount].fn = fn;
	m_listeners[m_listenerCount].userData = userData;
	++m_listenerCount;
	return true;
}

void NextGenConfigWatcher::removeListener(ConfigReloadCallback fn, void* userData)
{
	for (size_t i = 0; i < m_listenerCount; ++i)
	{
		if (m_listeners[i].fn == fn && m_listeners[i].userData == userData)
		{
			m_listeners[i] = m_listeners[m_listenerCount - 1];
			m_listeners[m_listenerCount - 1] = CallbackEntry();
			--m_listenerCount;
			return;
		}
	}
}

void NextGenConfigWatcher::clearListeners()
{
	for (size_t i = 0; i < m_listenerCount; ++i)
		m_listeners[i] = CallbackEntry();
	m_listenerCount = 0;
}

void NextGenConfigWatcher::notifyListeners(uint32_t dirtyFlags)
{
	for (size_t i = 0; i < m_listenerCount; ++i)
	{
		if (m_listeners[i].fn)
			m_listeners[i].fn(m_config, dirtyFlags, m_listeners[i].userData);
	}
}

} // namespace config
} // namespace nextgen
} // namespace swg
