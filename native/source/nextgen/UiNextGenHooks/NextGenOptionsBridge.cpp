// ======================================================================
//
// NextGenOptionsBridge.cpp
//
// Strict VS2013 (v120) / C++11 implementation of NextGenOptionsBridge.
// Zero external dependencies. Zero SWG engine headers required.
//
// ======================================================================

#include "NextGenOptionsBridge.h"

#include <cctype>
#include <cerrno>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <map>
#include <sstream>

#if defined(_WIN32)
#  ifndef WIN32_LEAN_AND_MEAN
#    define WIN32_LEAN_AND_MEAN
#  endif
#  ifndef NOMINMAX
#    define NOMINMAX
#  endif
#  include <windows.h>
#endif

namespace swg
{
namespace nextgen
{
namespace uihooks
{

// ======================================================================
// Exact INI section & key strings (matching W2-16 NextGenConfig verbatim)
// ======================================================================

const char* const NextGenIniKeys::kDefaultConfigFile        = "nextgen.cfg";

const char* const NextGenIniKeys::kSecMeta                  = "NextGen";
const char* const NextGenIniKeys::kSecRenderer              = "NextGen/Renderer";
const char* const NextGenIniKeys::kSecPostProcessing        = "NextGen/PostProcessing";
const char* const NextGenIniKeys::kSecShadowsAo             = "NextGen/ShadowsAO";
const char* const NextGenIniKeys::kSecEnvWater              = "NextGen/EnvironmentWater";
const char* const NextGenIniKeys::kSecAudioAnim             = "NextGen/AudioAnimation";
const char* const NextGenIniKeys::kSecGameFeel              = "NextGen/GameFeel";
const char* const NextGenIniKeys::kSecGl08Vulkan            = "NextGen/Gl08Vulkan";

const char* const NextGenIniKeys::kSchemaVersion            = "schemaVersion";
const char* const NextGenIniKeys::kPresetName               = "presetName";

const char* const NextGenIniKeys::kRendererMode             = "rendererMode";
const char* const NextGenIniKeys::kUiScalingFactor          = "uiScalingFactor";
const char* const NextGenIniKeys::kEnableHardwareInstancing = "enableHardwareInstancing";
const char* const NextGenIniKeys::kDynamicVertexBufferSizeMB = "dynamicVertexBufferSizeMB";
const char* const NextGenIniKeys::kAnisotropyLevel          = "anisotropyLevel";

const char* const NextGenIniKeys::kEnableHdr                = "enableHdr";
const char* const NextGenIniKeys::kTonemapOperator          = "tonemapOperator";
const char* const NextGenIniKeys::kExposureEV               = "exposureEV";
const char* const NextGenIniKeys::kAutoExposure             = "autoExposure";
const char* const NextGenIniKeys::kEnableBloom              = "enableBloom";
const char* const NextGenIniKeys::kBloomIntensity           = "bloomIntensity";
const char* const NextGenIniKeys::kBloomThreshold           = "bloomThreshold";
const char* const NextGenIniKeys::kBloomKnee                = "bloomKnee";
const char* const NextGenIniKeys::kAnamorphic               = "anamorphic";
const char* const NextGenIniKeys::kLutTexture               = "lutTexture";
const char* const NextGenIniKeys::kAaMode                   = "aaMode";
const char* const NextGenIniKeys::kEnableDof                = "enableDof";
const char* const NextGenIniKeys::kDofFocusDist             = "dofFocusDist";
const char* const NextGenIniKeys::kDofFStop                 = "dofFStop";
const char* const NextGenIniKeys::kEnableCas                = "enableCas";
const char* const NextGenIniKeys::kCasStrength              = "casStrength";
const char* const NextGenIniKeys::kVignetteStrength         = "vignetteStrength";
const char* const NextGenIniKeys::kWhiteBalanceKelvin       = "whiteBalanceKelvin";
const char* const NextGenIniKeys::kFilmGrain                = "filmGrain";
const char* const NextGenIniKeys::kChromaticAberration      = "chromaticAberration";

const char* const NextGenIniKeys::kShadowMode               = "shadowMode";
const char* const NextGenIniKeys::kShadowAtlasSize          = "shadowAtlasSize";
const char* const NextGenIniKeys::kCsmCascadeCount          = "csmCascadeCount";
const char* const NextGenIniKeys::kCsmMaxDistance           = "csmMaxDistance";
const char* const NextGenIniKeys::kPcss                     = "pcss";
const char* const NextGenIniKeys::kContactShadows           = "contactShadows";
const char* const NextGenIniKeys::kCloudShadows             = "cloudShadows";
const char* const NextGenIniKeys::kAoMode                   = "aoMode";
const char* const NextGenIniKeys::kAoIntensity              = "aoIntensity";
const char* const NextGenIniKeys::kAoRadius                 = "aoRadius";

const char* const NextGenIniKeys::kSsrMode                  = "ssrMode";
const char* const NextGenIniKeys::kBoxProjectedProbes       = "boxProjectedProbes";
const char* const NextGenIniKeys::kPlanarWaterReflections   = "planarWaterReflections";
const char* const NextGenIniKeys::kPhysicalSky              = "physicalSky";
const char* const NextGenIniKeys::kVolumetricFog            = "volumetricFog";
const char* const NextGenIniKeys::kGodRays                  = "godRays";
const char* const NextGenIniKeys::kGerstnerWaves            = "gerstnerWaves";
const char* const NextGenIniKeys::kWaterCaustics            = "waterCaustics";
const char* const NextGenIniKeys::kWaterRefraction          = "waterRefraction";
const char* const NextGenIniKeys::kWetness                  = "wetness";
const char* const NextGenIniKeys::kSnowAccumulation         = "snowAccumulation";
const char* const NextGenIniKeys::kEnableFoliageWind        = "enableFoliageWind";
const char* const NextGenIniKeys::kEnableProjectedDecals    = "enableProjectedDecals";

const char* const NextGenIniKeys::kAudioBackend             = "audioBackend";
const char* const NextGenIniKeys::kHrtf                     = "hrtf";
const char* const NextGenIniKeys::kConvolutionReverb        = "convolutionReverb";
const char* const NextGenIniKeys::kDoppler                  = "doppler";
const char* const NextGenIniKeys::kFootIk                   = "footIk";
const char* const NextGenIniKeys::kSecondaryMotion          = "secondaryMotion";
const char* const NextGenIniKeys::kCpuCloth                 = "cpuCloth";
const char* const NextGenIniKeys::kCosmeticRagdoll          = "cosmeticRagdoll";
const char* const NextGenIniKeys::kDynamicMorphs            = "dynamicMorphs";
const char* const NextGenIniKeys::kEyeSkinShaders           = "eyeSkinShaders";

const char* const NextGenIniKeys::kTraumaShake              = "traumaShake";
const char* const NextGenIniKeys::kTraumaShakeIntensity     = "traumaShakeIntensity";
const char* const NextGenIniKeys::kCameraLag                = "cameraLag";
const char* const NextGenIniKeys::kCameraLookAhead          = "cameraLookAhead";
const char* const NextGenIniKeys::kCosmeticHitStop          = "cosmeticHitStop";
const char* const NextGenIniKeys::kXInputRumble             = "xinputRumble";

const char* const NextGenIniKeys::kClusteredLighting        = "clusteredLighting";
const char* const NextGenIniKeys::kVolumetricClouds         = "volumetricClouds";
const char* const NextGenIniKeys::kFroxelFog                = "froxelFog";
const char* const NextGenIniKeys::kFftOcean                 = "fftOcean";
const char* const NextGenIniKeys::kRtShadows                = "rtShadows";
const char* const NextGenIniKeys::kRtReflections            = "rtReflections";
const char* const NextGenIniKeys::kDdgi                     = "ddgi";
const char* const NextGenIniKeys::kNrd                      = "nrd";
const char* const NextGenIniKeys::kFrameGen                 = "frameGen";

const float NextGenOptionsBridge::kUiScaleMin     = 1.0f;
const float NextGenOptionsBridge::kUiScaleMax     = 3.0f;
const float NextGenOptionsBridge::kUiScaleDefault = 1.0f;

// ======================================================================
// Anonymous internal helpers (VS2013 v120 safe)
// ======================================================================

namespace
{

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

std::string normalizeKeyName(const std::string& rawKey)
{
	std::string s = toLowerAscii(trimAscii(rawKey));
	std::string compact;
	compact.reserve(s.size());
	for (size_t i = 0; i < s.size(); ++i)
	{
		char c = s[i];
		if (c != '_' && c != '-' && c != ' ' && c != '(' && c != ')')
			compact.push_back(c);
	}
	return compact;
}

const char* boolStr(bool v)
{
	return v ? "true" : "false";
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
	char* endPtr = 0;
	long v = std::strtol(s.c_str(), &endPtr, 10);
	if (endPtr == s.c_str() || *endPtr != '\0')
		return false;
	out = static_cast<int>(v);
	return true;
}

void pushWarn(std::vector<BridgeDiagnostic>* diags,
              int line,
              const std::string& section,
              const std::string& key,
              const std::string& msg)
{
	if (diags)
		diags->push_back(BridgeDiagnostic(line, false, section, key, msg));
}

void pushErr(std::vector<BridgeDiagnostic>* diags,
             int line,
             const std::string& section,
             const std::string& key,
             const std::string& msg)
{
	if (diags)
		diags->push_back(BridgeDiagnostic(line, true, section, key, msg));
}

void clampFloatField(float& field,
                     float lo,
                     float hi,
                     const char* section,
                     const char* key,
                     std::vector<BridgeDiagnostic>* diags,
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
                   std::vector<BridgeDiagnostic>* diags,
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

SectionDomain classifySection(const std::string& rawSection)
{
	std::string s = toLowerAscii(trimAscii(rawSection));
	if (s.empty() || s == "nextgen" || s == "nextgen/meta")
		return SEC_ANY;
	if (s == "nextgen/renderer" || s == "clientgraphics" || s == "clientuserinterface")
		return SEC_RENDERER;
	if (s == "nextgen/postprocessing" || s == "clientgraphics/postprocessing")
		return SEC_POST;
	if (s == "nextgen/shadowsao" || s == "nextgen/shadows")
		return SEC_SHADOWS_AO;
	if (s == "nextgen/environmentwater" || s == "nextgen/envwater" || s == "nextgen/worldfx")
		return SEC_ENV_WATER;
	if (s == "nextgen/audioanimation" || s == "nextgen/audio" || s == "nextgen/animation" || s == "clientaudio")
		return SEC_AUDIO_ANIM;
	if (s == "nextgen/gamefeel")
		return SEC_GAME_FEEL;
	if (s == "nextgen/gl08vulkan" || s == "nextgen/gl08" || s == "nextgen/vulkan")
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
                  std::vector<BridgeDiagnostic>* diags)
{
	EnumT parsed = target;
	if (parseFn(val, parsed))
	{
		target = parsed;
		return true;
	}
	pushWarn(diags, line, section, key, "Invalid enum value '" + val + "'; keeping previous value.");
	return true;
}

bool applyBoolKey(bool& target,
                  const std::string& val,
                  int line,
                  const std::string& section,
                  const std::string& key,
                  std::vector<BridgeDiagnostic>* diags)
{
	bool parsed = target;
	if (parseBool(val, parsed))
	{
		target = parsed;
		return true;
	}
	pushWarn(diags, line, section, key, "Invalid boolean value '" + val + "'; keeping previous value.");
	return true;
}

bool applyFloatKey(float& target,
                   const std::string& val,
                   int line,
                   const std::string& section,
                   const std::string& key,
                   std::vector<BridgeDiagnostic>* diags)
{
	float parsed = target;
	if (parseFloatVal(val, parsed))
	{
		target = parsed;
		return true;
	}
	pushWarn(diags, line, section, key, "Invalid float value '" + val + "'; keeping previous value.");
	return true;
}

bool applyIntKey(int& target,
                 const std::string& val,
                 int line,
                 const std::string& section,
                 const std::string& key,
                 std::vector<BridgeDiagnostic>* diags)
{
	int parsed = target;
	if (parseIntVal(val, parsed))
	{
		target = parsed;
		return true;
	}
	pushWarn(diags, line, section, key, "Invalid integer value '" + val + "'; keeping previous value.");
	return true;
}

bool statesEqualIgnoringMeta(const NextGenOptionsState& a, const NextGenOptionsState& b)
{
	return (NextGenOptionsBridge::computeDiffFlags(a, b) == DIRTY_NONE);
}

bool dispatchKey(SectionDomain domain,
                 const std::string& rawSection,
                 const std::string& rawKey,
                 const std::string& normKey,
                 const std::string& rawVal,
                 int line,
                 NextGenOptionsState& st,
                 std::vector<BridgeDiagnostic>* diags)
{
	if (domain == SEC_ANY)
	{
		if (normKey == "presetname" || normKey == "preset")
		{
			st.presetName = stripQuotes(trimAscii(rawVal));
			return true;
		}
		if (normKey == "schemaversion")
		{
			int ver = static_cast<int>(st.schemaVersion);
			if (parseIntVal(rawVal, ver) && ver > 0)
				st.schemaVersion = static_cast<uint32_t>(ver);
			return true;
		}
	}

	if (domain == SEC_ANY || domain == SEC_RENDERER)
	{
		if (normKey == "renderermode" || normKey == "mode" || normKey == "renderer")
			return applyEnumKey(&parseRendererBackend, st.rendererMode, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "uiscalingfactor" || normKey == "uiscale")
			return applyFloatKey(st.uiScalingFactor, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "enablehardwareinstancing" || normKey == "hardwareinstancing")
			return applyBoolKey(st.enableHardwareInstancing, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "dynamicvertexbuffersizemb" || normKey == "dynamicvbmb")
			return applyIntKey(st.dynamicVertexBufferSizeMB, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "anisotropylevel" || normKey == "anisotropy" || normKey == "maxanisotropy")
			return applyIntKey(st.anisotropyLevel, rawVal, line, rawSection, rawKey, diags);
	}

	if (domain == SEC_ANY || domain == SEC_POST)
	{
		if (normKey == "enablehdr" || normKey == "hdr")
			return applyBoolKey(st.enableHdr, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "tonemapoperator" || normKey == "tonemap")
			return applyEnumKey(&parseTonemapOperator, st.tonemapOperator, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "exposureev" || normKey == "exposure")
			return applyFloatKey(st.exposureEV, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "autoexposure" || normKey == "enableautoexposure")
			return applyBoolKey(st.autoExposure, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "enablebloom" || normKey == "bloom")
			return applyBoolKey(st.enableBloom, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "bloomintensity")
			return applyFloatKey(st.bloomIntensity, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "bloomthreshold")
			return applyFloatKey(st.bloomThreshold, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "bloomknee")
			return applyFloatKey(st.bloomKnee, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "anamorphic" || normKey == "enableanamorphic")
			return applyBoolKey(st.anamorphic, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "luttexture" || normKey == "lut")
		{
			st.lutTexture = stripQuotes(trimAscii(rawVal));
			return true;
		}
		if (normKey == "aamode" || normKey == "antialiasing")
			return applyEnumKey(&parseAntiAliasingMode, st.aaMode, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "enabledof" || normKey == "dof")
			return applyBoolKey(st.enableDof, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "doffocusdist" || normKey == "doffocusdistance")
			return applyFloatKey(st.dofFocusDist, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "doffstop")
			return applyFloatKey(st.dofFStop, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "enablecas" || normKey == "cas")
			return applyBoolKey(st.enableCas, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "casstrength")
			return applyFloatKey(st.casStrength, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "vignettestrength" || normKey == "vignette")
			return applyFloatKey(st.vignetteStrength, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "whitebalancekelvin" || normKey == "whitebalance")
			return applyFloatKey(st.whiteBalanceKelvin, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "filmgrain")
			return applyFloatKey(st.filmGrain, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "chromaticaberration")
			return applyFloatKey(st.chromaticAberration, rawVal, line, rawSection, rawKey, diags);
	}

	if (domain == SEC_ANY || domain == SEC_SHADOWS_AO)
	{
		if (normKey == "shadowmode" || normKey == "shadows")
			return applyEnumKey(&parseShadowMode, st.shadowMode, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "shadowatlassize")
			return applyIntKey(st.shadowAtlasSize, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "csmcascadecount")
			return applyIntKey(st.csmCascadeCount, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "csmmaxdistance")
			return applyFloatKey(st.csmMaxDistance, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "pcss")
			return applyBoolKey(st.pcss, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "contactshadows")
			return applyBoolKey(st.contactShadows, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "cloudshadows")
			return applyBoolKey(st.cloudShadows, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "aomode" || normKey == "ao")
			return applyEnumKey(&parseAoMode, st.aoMode, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "aointensity")
			return applyFloatKey(st.aoIntensity, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "aoradius")
			return applyFloatKey(st.aoRadius, rawVal, line, rawSection, rawKey, diags);
	}

	if (domain == SEC_ANY || domain == SEC_ENV_WATER)
	{
		if (normKey == "ssrmode" || normKey == "ssr")
			return applyEnumKey(&parseSsrMode, st.ssrMode, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "boxprojectedprobes")
			return applyBoolKey(st.boxProjectedProbes, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "planarwaterreflections")
			return applyBoolKey(st.planarWaterReflections, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "physicalsky")
			return applyBoolKey(st.physicalSky, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "volumetricfog")
			return applyBoolKey(st.volumetricFog, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "godrays")
			return applyBoolKey(st.godRays, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "gerstnerwaves")
			return applyBoolKey(st.gerstnerWaves, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "watercaustics")
			return applyBoolKey(st.waterCaustics, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "waterrefraction")
			return applyBoolKey(st.waterRefraction, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "wetness")
			return applyBoolKey(st.wetness, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "snowaccumulation")
			return applyBoolKey(st.snowAccumulation, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "enablefoliagewind" || normKey == "foliagewind")
			return applyBoolKey(st.enableFoliageWind, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "enableprojecteddecals" || normKey == "projecteddecals")
			return applyBoolKey(st.enableProjectedDecals, rawVal, line, rawSection, rawKey, diags);
	}

	if (domain == SEC_ANY || domain == SEC_AUDIO_ANIM)
	{
		if (normKey == "audiobackend")
			return applyEnumKey(&parseAudioBackendMode, st.audioBackend, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "hrtf")
			return applyBoolKey(st.hrtf, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "convolutionreverb")
			return applyBoolKey(st.convolutionReverb, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "doppler")
			return applyBoolKey(st.doppler, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "footik")
			return applyBoolKey(st.footIk, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "secondarymotion")
			return applyBoolKey(st.secondaryMotion, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "cpucloth")
			return applyBoolKey(st.cpuCloth, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "cosmeticragdoll")
			return applyBoolKey(st.cosmeticRagdoll, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "dynamicmorphs")
			return applyBoolKey(st.dynamicMorphs, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "eyeskinshaders")
			return applyBoolKey(st.eyeSkinShaders, rawVal, line, rawSection, rawKey, diags);
	}

	if (domain == SEC_ANY || domain == SEC_GAME_FEEL)
	{
		if (normKey == "traumashake")
			return applyBoolKey(st.traumaShake, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "traumashakeintensity")
			return applyFloatKey(st.traumaShakeIntensity, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "cameralag")
			return applyBoolKey(st.cameraLag, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "cameralookahead")
			return applyBoolKey(st.cameraLookAhead, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "cosmetichitstop")
			return applyBoolKey(st.cosmeticHitStop, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "xinputrumble")
			return applyBoolKey(st.xinputRumble, rawVal, line, rawSection, rawKey, diags);
	}

	if (domain == SEC_ANY || domain == SEC_GL08_VULKAN)
	{
		if (normKey == "clusteredlighting")
			return applyBoolKey(st.clusteredLighting, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "volumetricclouds")
			return applyBoolKey(st.volumetricClouds, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "froxelfog")
			return applyBoolKey(st.froxelFog, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "fftocean")
			return applyBoolKey(st.fftOcean, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "rtshadows")
			return applyBoolKey(st.rtShadows, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "rtreflections")
			return applyBoolKey(st.rtReflections, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "ddgi")
			return applyBoolKey(st.ddgi, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "nrd")
			return applyBoolKey(st.nrd, rawVal, line, rawSection, rawKey, diags);
		if (normKey == "framegen")
			return applyEnumKey(&parseFrameGenMode, st.frameGen, rawVal, line, rawSection, rawKey, diags);
	}

	return false;
}

bool atomicWriteTextFile(const std::string& path, const std::string& content)
{
	if (path.empty())
		return false;

	std::string tmpPath = path + ".tmp";
	{
		std::ofstream ofs(tmpPath.c_str(), std::ios::out | std::ios::binary | std::ios::trunc);
		if (!ofs.is_open())
			return false;
		ofs.write(content.data(), static_cast<std::streamsize>(content.size()));
		ofs.flush();
		if (ofs.bad() || ofs.fail())
		{
			ofs.close();
			std::remove(tmpPath.c_str());
			return false;
		}
	}

#if defined(_WIN32)
	if (!MoveFileExA(tmpPath.c_str(), path.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH))
	{
		std::remove(tmpPath.c_str());
		return false;
	}
	return true;
#else
	if (std::rename(tmpPath.c_str(), path.c_str()) != 0)
	{
		std::remove(tmpPath.c_str());
		return false;
	}
	return true;
#endif
}

} // anonymous namespace

// ======================================================================
// Struct constructors
// ======================================================================

NextGenOptionsState::NextGenOptionsState()
	: schemaVersion(BRIDGE_SCHEMA_VERSION)
	, presetName(presetToKeyName(PRESET_CLASSIC_PARITY))
	, rendererMode(BACKEND_GL07_D3D9EX)
	, uiScalingFactor(1.0f)
	, enableHardwareInstancing(true)
	, dynamicVertexBufferSizeMB(64)
	, anisotropyLevel(16)
	, enableHdr(true)
	, tonemapOperator(TONEMAP_ACES)
	, exposureEV(0.0f)
	, autoExposure(true)
	, enableBloom(true)
	, bloomIntensity(0.35f)
	, bloomThreshold(1.0f)
	, bloomKnee(0.5f)
	, anamorphic(false)
	, lutTexture("")
	, aaMode(AA_SMAA)
	, enableDof(false)
	, dofFocusDist(20.0f)
	, dofFStop(2.8f)
	, enableCas(true)
	, casStrength(0.35f)
	, vignetteStrength(0.15f)
	, whiteBalanceKelvin(6500.0f)
	, filmGrain(0.0f)
	, chromaticAberration(0.0f)
	, shadowMode(SHADOW_CSM)
	, shadowAtlasSize(2048)
	, csmCascadeCount(3)
	, csmMaxDistance(180.0f)
	, pcss(false)
	, contactShadows(false)
	, cloudShadows(true)
	, aoMode(AO_SSAO)
	, aoIntensity(1.0f)
	, aoRadius(0.75f)
	, ssrMode(SSR_OFF)
	, boxProjectedProbes(false)
	, planarWaterReflections(true)
	, physicalSky(true)
	, volumetricFog(false)
	, godRays(false)
	, gerstnerWaves(false)
	, waterCaustics(false)
	, waterRefraction(false)
	, wetness(false)
	, snowAccumulation(false)
	, enableFoliageWind(false)
	, enableProjectedDecals(false)
	, audioBackend(AUDIO_LEGACY)
	, hrtf(false)
	, convolutionReverb(false)
	, doppler(false)
	, footIk(false)
	, secondaryMotion(false)
	, cpuCloth(false)
	, cosmeticRagdoll(false)
	, dynamicMorphs(false)
	, eyeSkinShaders(false)
	, traumaShake(false)
	, traumaShakeIntensity(1.0f)
	, cameraLag(false)
	, cameraLookAhead(false)
	, cosmeticHitStop(false)
	, xinputRumble(false)
	, clusteredLighting(false)
	, volumetricClouds(false)
	, froxelFog(false)
	, fftOcean(false)
	, rtShadows(false)
	, rtReflections(false)
	, ddgi(false)
	, nrd(false)
	, frameGen(FRAMEGEN_OFF)
{
}

BridgeDiagnostic::BridgeDiagnostic()
	: lineNumber(0)
	, isError(false)
{
}

BridgeDiagnostic::BridgeDiagnostic(int line, bool err, const std::string& sec, const std::string& k, const std::string& msg)
	: lineNumber(line)
	, isError(err)
	, section(sec)
	, key(k)
	, message(msg)
{
}

// ======================================================================
// Enum <-> String helpers
// ======================================================================

const char* presetToDisplayName(NextGenPreset preset)
{
	switch (preset)
	{
	case PRESET_VANILLA_PLUS:     return "Vanilla+";
	case PRESET_CLASSIC_PARITY:   return "Classic Parity";
	case PRESET_AKILLEEZ_ULTRA:   return "Akilleez Ultra";
	case PRESET_RTX_NEXTGEN_GL08: return "RTX NextGen (gl08)";
	default:                      return "Custom";
	}
}

const char* presetToKeyName(NextGenPreset preset)
{
	switch (preset)
	{
	case PRESET_VANILLA_PLUS:     return "vanilla_plus";
	case PRESET_CLASSIC_PARITY:   return "classic_parity";
	case PRESET_AKILLEEZ_ULTRA:   return "akilleez_ultra";
	case PRESET_RTX_NEXTGEN_GL08: return "rtx_nextgen_gl08";
	default:                      return "custom";
	}
}

bool parsePresetName(const std::string& s, NextGenPreset& out)
{
	std::string n = normalizeKeyName(stripQuotes(s));
	if (n == "vanillaplus" || n == "vanilla+" || n == "vanilla")
	{
		out = PRESET_VANILLA_PLUS;
		return true;
	}
	if (n == "classicparity" || n == "classic" || n == "default")
	{
		out = PRESET_CLASSIC_PARITY;
		return true;
	}
	if (n == "akilleezultra" || n == "ultra")
	{
		out = PRESET_AKILLEEZ_ULTRA;
		return true;
	}
	if (n == "rtxnextgengl08" || n == "rtxnextgen" || n == "rtx" || n == "gl08")
	{
		out = PRESET_RTX_NEXTGEN_GL08;
		return true;
	}
	if (n == "custom")
	{
		out = PRESET_CUSTOM;
		return true;
	}
	return false;
}

const char* rendererBackendToString(RendererBackend v)
{
	switch (v)
	{
	case BACKEND_GL07_D3D9EX: return "gl07";
	case BACKEND_GL08_VULKAN: return "gl08";
	default:                  return "gl07";
	}
}

bool parseRendererBackend(const std::string& s, RendererBackend& out)
{
	std::string n = normalizeKeyName(stripQuotes(s));
	if (n == "gl07" || n == "d3d9ex" || n == "d3d9" || n == "dx9")
	{
		out = BACKEND_GL07_D3D9EX;
		return true;
	}
	if (n == "gl08" || n == "vulkan" || n == "vk" || n == "vk13")
	{
		out = BACKEND_GL08_VULKAN;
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
	if (n == "none" || n == "linear" || n == "off") { out = TONEMAP_NONE;   return true; }
	if (n == "aces")                                { out = TONEMAP_ACES;   return true; }
	if (n == "filmic" || n == "uncharted2")         { out = TONEMAP_FILMIC; return true; }
	if (n == "agx")                                 { out = TONEMAP_AGX;    return true; }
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
	if (n == "off" || n == "none")     { out = SHADOW_OFF;     return true; }
	if (n == "classic")                { out = SHADOW_CLASSIC; return true; }
	if (n == "csm")                    { out = SHADOW_CSM;     return true; }
	if (n == "rt" || n == "raytraced") { out = SHADOW_RT;      return true; }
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
// NextGenOptionsBridge
// ======================================================================

NextGenOptionsBridge::NextGenOptionsBridge()
	: m_configPath(NextGenIniKeys::kDefaultConfigFile)
	, m_state(getDefaultState())
	, m_appliedState(m_state)
	, m_revertSnapshot(m_state)
	, m_listenerCount(0)
{
}

NextGenOptionsBridge& NextGenOptionsBridge::global()
{
	static NextGenOptionsBridge s_instance;
	return s_instance;
}

NextGenOptionsState NextGenOptionsBridge::buildPreset(NextGenPreset preset)
{
	NextGenOptionsState s;
	s.schemaVersion = BRIDGE_SCHEMA_VERSION;
	s.presetName = presetToKeyName(preset);

	switch (preset)
	{
	case PRESET_VANILLA_PLUS:
		s.rendererMode              = BACKEND_GL07_D3D9EX;
		s.uiScalingFactor           = 1.0f;
		s.enableHardwareInstancing  = true;
		s.dynamicVertexBufferSizeMB = 32;
		s.anisotropyLevel           = 8;
		s.enableHdr                 = false;
		s.tonemapOperator           = TONEMAP_NONE;
		s.exposureEV                = 0.0f;
		s.autoExposure              = false;
		s.enableBloom               = false;
		s.bloomIntensity            = 0.0f;
		s.anamorphic                = false;
		s.aaMode                    = AA_OFF;
		s.enableDof                 = false;
		s.enableCas                 = false;
		s.casStrength               = 0.0f;
		s.vignetteStrength          = 0.0f;
		s.shadowMode                = SHADOW_CLASSIC;
		s.shadowAtlasSize           = 1024;
		s.csmCascadeCount           = 1;
		s.csmMaxDistance            = 90.0f;
		s.pcss                      = false;
		s.contactShadows            = false;
		s.cloudShadows              = false;
		s.aoMode                    = AO_OFF;
		s.aoIntensity               = 0.0f;
		s.aoRadius                  = 0.5f;
		s.ssrMode                   = SSR_OFF;
		s.boxProjectedProbes        = false;
		s.planarWaterReflections    = false;
		s.physicalSky               = true;
		s.volumetricFog             = false;
		s.godRays                   = false;
		s.gerstnerWaves             = false;
		s.waterCaustics             = false;
		s.waterRefraction           = false;
		s.wetness                   = false;
		s.snowAccumulation          = false;
		s.enableFoliageWind         = false;
		s.enableProjectedDecals     = false;
		s.audioBackend              = AUDIO_LEGACY;
		s.hrtf                      = false;
		s.convolutionReverb         = false;
		s.doppler                   = false;
		s.footIk                    = false;
		s.secondaryMotion           = false;
		s.cpuCloth                  = false;
		s.cosmeticRagdoll           = false;
		s.dynamicMorphs             = false;
		s.eyeSkinShaders            = false;
		s.traumaShake               = false;
		s.traumaShakeIntensity      = 1.0f;
		s.cameraLag                 = false;
		s.cameraLookAhead           = false;
		s.cosmeticHitStop           = false;
		s.xinputRumble              = false;
		break;

	case PRESET_CLASSIC_PARITY:
		// Matches NextGenOptionsState default constructor (W2-16 parity)
		s = NextGenOptionsState();
		s.presetName = presetToKeyName(PRESET_CLASSIC_PARITY);
		break;

	case PRESET_AKILLEEZ_ULTRA:
		s.rendererMode              = BACKEND_GL07_D3D9EX;
		s.uiScalingFactor           = 1.0f;
		s.enableHardwareInstancing  = true;
		s.dynamicVertexBufferSizeMB = 128;
		s.anisotropyLevel           = 16;
		s.enableHdr                 = true;
		s.tonemapOperator           = TONEMAP_ACES;
		s.exposureEV                = 0.0f;
		s.autoExposure              = true;
		s.enableBloom               = true;
		s.bloomIntensity            = 0.40f;
		s.bloomThreshold            = 1.0f;
		s.bloomKnee                 = 0.5f;
		s.anamorphic                = true;
		s.aaMode                    = AA_SMAA;
		s.enableDof                 = false;
		s.enableCas                 = true;
		s.casStrength               = 0.40f;
		s.vignetteStrength          = 0.15f;
		s.whiteBalanceKelvin        = 6500.0f;
		s.shadowMode                = SHADOW_CSM;
		s.shadowAtlasSize           = 4096;
		s.csmCascadeCount           = 4;
		s.csmMaxDistance            = 320.0f;
		s.pcss                      = true;
		s.contactShadows            = true;
		s.cloudShadows              = true;
		s.aoMode                    = AO_GTAO;
		s.aoIntensity               = 1.1f;
		s.aoRadius                  = 0.85f;
		s.ssrMode                   = SSR_HIZ;
		s.boxProjectedProbes        = true;
		s.planarWaterReflections    = true;
		s.physicalSky               = true;
		s.volumetricFog             = true;
		s.godRays                   = true;
		s.gerstnerWaves             = true;
		s.waterCaustics             = true;
		s.waterRefraction           = true;
		s.wetness                   = true;
		s.snowAccumulation          = true;
		s.enableFoliageWind         = true;
		s.enableProjectedDecals     = true;
		s.audioBackend              = AUDIO_OPENAL_STEAM;
		s.hrtf                      = true;
		s.convolutionReverb         = true;
		s.doppler                   = true;
		s.footIk                    = true;
		s.secondaryMotion           = true;
		s.cpuCloth                  = true;
		s.cosmeticRagdoll           = true;
		s.dynamicMorphs             = true;
		s.eyeSkinShaders            = true;
		s.traumaShake               = true;
		s.traumaShakeIntensity      = 1.0f;
		s.cameraLag                 = true;
		s.cameraLookAhead           = true;
		s.cosmeticHitStop           = true;
		s.xinputRumble              = true;
		break;

	case PRESET_RTX_NEXTGEN_GL08:
		s = buildPreset(PRESET_AKILLEEZ_ULTRA);
		s.presetName        = presetToKeyName(PRESET_RTX_NEXTGEN_GL08);
		s.rendererMode      = BACKEND_GL08_VULKAN;
		s.aaMode            = AA_DLSS;
		s.shadowMode        = SHADOW_RT;
		s.aoMode            = AO_RTAO;
		s.ssrMode           = SSR_RT;
		s.clusteredLighting = true;
		s.volumetricClouds  = true;
		s.froxelFog         = true;
		s.fftOcean          = true;
		s.rtShadows         = true;
		s.rtReflections     = true;
		s.ddgi              = true;
		s.nrd               = true;
		s.frameGen          = FRAMEGEN_DLSS_FG;
		break;

	default:
		break;
	}

	return s;
}

NextGenOptionsState NextGenOptionsBridge::getDefaultState()
{
	return buildPreset(PRESET_CLASSIC_PARITY);
}

NextGenPreset NextGenOptionsBridge::detectMatchingPreset(const NextGenOptionsState& state)
{
	for (int i = 0; i < static_cast<int>(PRESET_COUNT); ++i)
	{
		NextGenPreset p = static_cast<NextGenPreset>(i);
		NextGenOptionsState ref = buildPreset(p);
		// Preserve user UI scale preference when checking preset match
		ref.uiScalingFactor = state.uiScalingFactor;
		if (statesEqualIgnoringMeta(state, ref))
			return p;
	}
	return PRESET_CUSTOM;
}

NextGenPreset NextGenOptionsBridge::getActivePreset() const
{
	return detectMatchingPreset(m_state);
}

void NextGenOptionsBridge::applyPreset(NextGenPreset preset)
{
	if (preset >= PRESET_COUNT)
		return;
	float keepUiScale = clampFloat(m_state.uiScalingFactor, kUiScaleMin, kUiScaleMax);
	m_state = buildPreset(preset);
	m_state.uiScalingFactor = keepUiScale;
}

void NextGenOptionsBridge::resetDefaults()
{
	m_state = getDefaultState();
}

const NextGenOptionsState& NextGenOptionsBridge::getState() const
{
	return m_state;
}

const NextGenOptionsState& NextGenOptionsBridge::getAppliedState() const
{
	return m_appliedState;
}

NextGenOptionsState& NextGenOptionsBridge::getMutableState()
{
	return m_state;
}

size_t NextGenOptionsBridge::validateAndClamp(NextGenOptionsState& st,
                                              std::vector<BridgeDiagnostic>* outDiagnostics)
{
	size_t clamped = 0;

	// UI Scale clamped to [1.0, 3.0] for UI controls (engine supports [0.5, 4.0])
	clampFloatField(st.uiScalingFactor, kUiScaleMin, kUiScaleMax,
	                NextGenIniKeys::kSecRenderer, NextGenIniKeys::kUiScalingFactor,
	                outDiagnostics, clamped);
	clampIntField(st.dynamicVertexBufferSizeMB, 8, 1024,
	              NextGenIniKeys::kSecRenderer, NextGenIniKeys::kDynamicVertexBufferSizeMB,
	              outDiagnostics, clamped);

	int snappedAf = snapPowerOfTwo(st.anisotropyLevel, 1, 16);
	if (snappedAf != st.anisotropyLevel)
	{
		st.anisotropyLevel = snappedAf;
		++clamped;
		pushWarn(outDiagnostics, 0, NextGenIniKeys::kSecRenderer, NextGenIniKeys::kAnisotropyLevel,
		         "Snapped to power of two in [1, 16].");
	}

	// Post-processing
	clampFloatField(st.exposureEV, -8.0f, 8.0f,
	                NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kExposureEV,
	                outDiagnostics, clamped);
	clampFloatField(st.bloomIntensity, 0.0f, 4.0f,
	                NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kBloomIntensity,
	                outDiagnostics, clamped);
	clampFloatField(st.bloomThreshold, 0.0f, 16.0f,
	                NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kBloomThreshold,
	                outDiagnostics, clamped);
	clampFloatField(st.bloomKnee, 0.0f, 1.0f,
	                NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kBloomKnee,
	                outDiagnostics, clamped);
	clampFloatField(st.dofFocusDist, 0.25f, 2000.0f,
	                NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kDofFocusDist,
	                outDiagnostics, clamped);
	clampFloatField(st.dofFStop, 0.95f, 22.0f,
	                NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kDofFStop,
	                outDiagnostics, clamped);
	clampFloatField(st.casStrength, 0.0f, 1.0f,
	                NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kCasStrength,
	                outDiagnostics, clamped);
	clampFloatField(st.vignetteStrength, 0.0f, 1.0f,
	                NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kVignetteStrength,
	                outDiagnostics, clamped);
	clampFloatField(st.whiteBalanceKelvin, 2000.0f, 12000.0f,
	                NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kWhiteBalanceKelvin,
	                outDiagnostics, clamped);
	clampFloatField(st.filmGrain, 0.0f, 1.0f,
	                NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kFilmGrain,
	                outDiagnostics, clamped);
	clampFloatField(st.chromaticAberration, 0.0f, 1.0f,
	                NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kChromaticAberration,
	                outDiagnostics, clamped);

	// Shadows & AO
	int snappedAtlas = snapPowerOfTwo(st.shadowAtlasSize, 512, 8192);
	if (snappedAtlas != st.shadowAtlasSize)
	{
		st.shadowAtlasSize = snappedAtlas;
		++clamped;
		pushWarn(outDiagnostics, 0, NextGenIniKeys::kSecShadowsAo, NextGenIniKeys::kShadowAtlasSize,
		         "Snapped to power of two in [512, 8192].");
	}
	clampIntField(st.csmCascadeCount, 1, 4,
	              NextGenIniKeys::kSecShadowsAo, NextGenIniKeys::kCsmCascadeCount,
	              outDiagnostics, clamped);
	clampFloatField(st.csmMaxDistance, 20.0f, 2000.0f,
	                NextGenIniKeys::kSecShadowsAo, NextGenIniKeys::kCsmMaxDistance,
	                outDiagnostics, clamped);
	clampFloatField(st.aoIntensity, 0.0f, 3.0f,
	                NextGenIniKeys::kSecShadowsAo, NextGenIniKeys::kAoIntensity,
	                outDiagnostics, clamped);
	clampFloatField(st.aoRadius, 0.05f, 10.0f,
	                NextGenIniKeys::kSecShadowsAo, NextGenIniKeys::kAoRadius,
	                outDiagnostics, clamped);

	// Game Feel
	clampFloatField(st.traumaShakeIntensity, 0.0f, 2.0f,
	                NextGenIniKeys::kSecGameFeel, NextGenIniKeys::kTraumaShakeIntensity,
	                outDiagnostics, clamped);

	// Cross-field safety: gl07 (D3D9Ex) cannot run Vulkan-only RT/Compute/Upscaler passes
	if (st.rendererMode == BACKEND_GL07_D3D9EX)
	{
		if (st.aaMode == AA_DLSS || st.aaMode == AA_FSR3 || st.aaMode == AA_XESS)
		{
			st.aaMode = AA_SMAA;
			++clamped;
			pushWarn(outDiagnostics, 0, NextGenIniKeys::kSecPostProcessing, NextGenIniKeys::kAaMode,
			         "DLSS/FSR3/XeSS require gl08 Vulkan; falling back to smaa.");
		}
		if (st.shadowMode == SHADOW_RT)
		{
			st.shadowMode = SHADOW_CSM;
			++clamped;
			pushWarn(outDiagnostics, 0, NextGenIniKeys::kSecShadowsAo, NextGenIniKeys::kShadowMode,
			         "RT shadows require gl08 Vulkan; falling back to csm.");
		}
		if (st.aoMode == AO_RTAO)
		{
			st.aoMode = AO_GTAO;
			++clamped;
			pushWarn(outDiagnostics, 0, NextGenIniKeys::kSecShadowsAo, NextGenIniKeys::kAoMode,
			         "RTAO requires gl08 Vulkan; falling back to gtao.");
		}
		if (st.ssrMode == SSR_RT)
		{
			st.ssrMode = SSR_HIZ;
			++clamped;
			pushWarn(outDiagnostics, 0, NextGenIniKeys::kSecEnvWater, NextGenIniKeys::kSsrMode,
			         "RT reflections require gl08 Vulkan; falling back to hiz.");
		}
		if (st.clusteredLighting || st.volumetricClouds || st.froxelFog ||
		    st.fftOcean || st.rtShadows || st.rtReflections ||
		    st.ddgi || st.nrd || st.frameGen != FRAMEGEN_OFF)
		{
			st.clusteredLighting = false;
			st.volumetricClouds  = false;
			st.froxelFog         = false;
			st.fftOcean          = false;
			st.rtShadows         = false;
			st.rtReflections     = false;
			st.ddgi              = false;
			st.nrd               = false;
			st.frameGen          = FRAMEGEN_OFF;
			++clamped;
			pushWarn(outDiagnostics, 0, NextGenIniKeys::kSecGl08Vulkan, "*",
			         "Vulkan gl08 features disabled while rendererMode=gl07.");
		}
	}

	// Cross-field safety: legacy audio cannot use OpenAL Soft / Steam Audio spatial features
	if (st.audioBackend == AUDIO_LEGACY &&
	    (st.hrtf || st.convolutionReverb || st.doppler))
	{
		st.hrtf              = false;
		st.convolutionReverb = false;
		st.doppler           = false;
		++clamped;
		pushWarn(outDiagnostics, 0, NextGenIniKeys::kSecAudioAnim, NextGenIniKeys::kAudioBackend,
		         "HRTF/reverb/doppler require audioBackend=openal_steam.");
	}

	return clamped;
}

uint32_t NextGenOptionsBridge::computeDiffFlags(const NextGenOptionsState& a,
                                                const NextGenOptionsState& b)
{
	uint32_t flags = DIRTY_NONE;

	if (a.rendererMode != b.rendererMode ||
	    a.enableHardwareInstancing != b.enableHardwareInstancing ||
	    a.dynamicVertexBufferSizeMB != b.dynamicVertexBufferSizeMB)
	{
		flags |= DIRTY_RENDERER | DIRTY_REQUIRES_RESTART;
	}
	else if (floatDifferent(a.uiScalingFactor, b.uiScalingFactor) ||
	         a.anisotropyLevel != b.anisotropyLevel)
	{
		flags |= DIRTY_RENDERER;
	}

	if (a.enableHdr != b.enableHdr ||
	    a.tonemapOperator != b.tonemapOperator ||
	    floatDifferent(a.exposureEV, b.exposureEV) ||
	    a.autoExposure != b.autoExposure ||
	    a.enableBloom != b.enableBloom ||
	    floatDifferent(a.bloomIntensity, b.bloomIntensity) ||
	    floatDifferent(a.bloomThreshold, b.bloomThreshold) ||
	    floatDifferent(a.bloomKnee, b.bloomKnee) ||
	    a.anamorphic != b.anamorphic ||
	    a.lutTexture != b.lutTexture ||
	    a.aaMode != b.aaMode ||
	    a.enableDof != b.enableDof ||
	    floatDifferent(a.dofFocusDist, b.dofFocusDist) ||
	    floatDifferent(a.dofFStop, b.dofFStop) ||
	    a.enableCas != b.enableCas ||
	    floatDifferent(a.casStrength, b.casStrength) ||
	    floatDifferent(a.vignetteStrength, b.vignetteStrength) ||
	    floatDifferent(a.whiteBalanceKelvin, b.whiteBalanceKelvin) ||
	    floatDifferent(a.filmGrain, b.filmGrain) ||
	    floatDifferent(a.chromaticAberration, b.chromaticAberration))
	{
		flags |= DIRTY_POST_PROCESSING;
	}

	if (a.shadowMode != b.shadowMode ||
	    a.shadowAtlasSize != b.shadowAtlasSize ||
	    a.csmCascadeCount != b.csmCascadeCount ||
	    floatDifferent(a.csmMaxDistance, b.csmMaxDistance) ||
	    a.pcss != b.pcss ||
	    a.contactShadows != b.contactShadows ||
	    a.cloudShadows != b.cloudShadows ||
	    a.aoMode != b.aoMode ||
	    floatDifferent(a.aoIntensity, b.aoIntensity) ||
	    floatDifferent(a.aoRadius, b.aoRadius))
	{
		flags |= DIRTY_SHADOWS_AO;
		if (a.shadowAtlasSize != b.shadowAtlasSize)
			flags |= DIRTY_REQUIRES_RESTART;
	}

	if (a.ssrMode != b.ssrMode ||
	    a.boxProjectedProbes != b.boxProjectedProbes ||
	    a.planarWaterReflections != b.planarWaterReflections ||
	    a.physicalSky != b.physicalSky ||
	    a.volumetricFog != b.volumetricFog ||
	    a.godRays != b.godRays ||
	    a.gerstnerWaves != b.gerstnerWaves ||
	    a.waterCaustics != b.waterCaustics ||
	    a.waterRefraction != b.waterRefraction ||
	    a.wetness != b.wetness ||
	    a.snowAccumulation != b.snowAccumulation ||
	    a.enableFoliageWind != b.enableFoliageWind ||
	    a.enableProjectedDecals != b.enableProjectedDecals)
	{
		flags |= DIRTY_ENV_WATER;
	}

	if (a.audioBackend != b.audioBackend)
	{
		flags |= DIRTY_AUDIO_ANIMATION | DIRTY_REQUIRES_RESTART;
	}
	else if (a.hrtf != b.hrtf ||
	         a.convolutionReverb != b.convolutionReverb ||
	         a.doppler != b.doppler ||
	         a.footIk != b.footIk ||
	         a.secondaryMotion != b.secondaryMotion ||
	         a.cpuCloth != b.cpuCloth ||
	         a.cosmeticRagdoll != b.cosmeticRagdoll ||
	         a.dynamicMorphs != b.dynamicMorphs ||
	         a.eyeSkinShaders != b.eyeSkinShaders)
	{
		flags |= DIRTY_AUDIO_ANIMATION;
	}

	if (a.traumaShake != b.traumaShake ||
	    floatDifferent(a.traumaShakeIntensity, b.traumaShakeIntensity) ||
	    a.cameraLag != b.cameraLag ||
	    a.cameraLookAhead != b.cameraLookAhead ||
	    a.cosmeticHitStop != b.cosmeticHitStop ||
	    a.xinputRumble != b.xinputRumble)
	{
		flags |= DIRTY_GAME_FEEL;
	}

	if (a.clusteredLighting != b.clusteredLighting ||
	    a.volumetricClouds != b.volumetricClouds ||
	    a.froxelFog != b.froxelFog ||
	    a.fftOcean != b.fftOcean ||
	    a.rtShadows != b.rtShadows ||
	    a.rtReflections != b.rtReflections ||
	    a.ddgi != b.ddgi ||
	    a.nrd != b.nrd ||
	    a.frameGen != b.frameGen)
	{
		flags |= DIRTY_GL08_VULKAN;
	}

	return flags;
}

void NextGenOptionsBridge::storeRevertSnapshot()
{
	m_revertSnapshot = m_state;
}

void NextGenOptionsBridge::revert()
{
	m_state = m_revertSnapshot;
	apply(0);
}

uint32_t NextGenOptionsBridge::getPendingDirtyFlags() const
{
	return computeDiffFlags(m_appliedState, m_state);
}

bool NextGenOptionsBridge::requiresRestart() const
{
	return (getPendingDirtyFlags() & DIRTY_REQUIRES_RESTART) != 0;
}

uint32_t NextGenOptionsBridge::apply(std::vector<BridgeDiagnostic>* outDiagnostics)
{
	validateAndClamp(m_state, outDiagnostics);
	refreshPresetLabel();
	uint32_t dirty = computeDiffFlags(m_appliedState, m_state);
	m_appliedState = m_state;
	if (dirty != DIRTY_NONE)
		notifyListeners(dirty);
	return dirty;
}

bool NextGenOptionsBridge::addApplyListener(OptionsApplyCallback fn, void* userData)
{
	if (!fn || m_listenerCount >= BRIDGE_MAX_LISTENERS)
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

void NextGenOptionsBridge::removeApplyListener(OptionsApplyCallback fn, void* userData)
{
	for (size_t i = 0; i < m_listenerCount; ++i)
	{
		if (m_listeners[i].fn == fn && m_listeners[i].userData == userData)
		{
			m_listeners[i] = m_listeners[m_listenerCount - 1];
			m_listeners[m_listenerCount - 1] = ListenerEntry();
			--m_listenerCount;
			return;
		}
	}
}

void NextGenOptionsBridge::clearApplyListeners()
{
	for (size_t i = 0; i < m_listenerCount; ++i)
		m_listeners[i] = ListenerEntry();
	m_listenerCount = 0;
}

void NextGenOptionsBridge::setConfigPath(const std::string& path)
{
	if (!path.empty())
		m_configPath = path;
}

const std::string& NextGenOptionsBridge::getConfigPath() const
{
	return m_configPath;
}

std::string NextGenOptionsBridge::serializeToIniString(const NextGenOptionsState& st)
{
	std::ostringstream oss;
	oss << "# SWG Next-Gen Unified Configuration (NextGenOptionsBridge)\n"
	    << "[" << NextGenIniKeys::kSecMeta << "]\n"
	    << NextGenIniKeys::kSchemaVersion << "=" << st.schemaVersion << "\n"
	    << NextGenIniKeys::kPresetName << "=" << st.presetName << "\n\n";

	oss << "[" << NextGenIniKeys::kSecRenderer << "]\n"
	    << NextGenIniKeys::kRendererMode << "=" << rendererBackendToString(st.rendererMode) << "\n"
	    << NextGenIniKeys::kUiScalingFactor << "=" << st.uiScalingFactor << "\n"
	    << NextGenIniKeys::kEnableHardwareInstancing << "=" << boolStr(st.enableHardwareInstancing) << "\n"
	    << NextGenIniKeys::kDynamicVertexBufferSizeMB << "=" << st.dynamicVertexBufferSizeMB << "\n"
	    << NextGenIniKeys::kAnisotropyLevel << "=" << st.anisotropyLevel << "\n\n";

	oss << "[" << NextGenIniKeys::kSecPostProcessing << "]\n"
	    << NextGenIniKeys::kEnableHdr << "=" << boolStr(st.enableHdr) << "\n"
	    << NextGenIniKeys::kTonemapOperator << "=" << tonemapOperatorToString(st.tonemapOperator) << "\n"
	    << NextGenIniKeys::kExposureEV << "=" << st.exposureEV << "\n"
	    << NextGenIniKeys::kAutoExposure << "=" << boolStr(st.autoExposure) << "\n"
	    << NextGenIniKeys::kEnableBloom << "=" << boolStr(st.enableBloom) << "\n"
	    << NextGenIniKeys::kBloomIntensity << "=" << st.bloomIntensity << "\n"
	    << NextGenIniKeys::kBloomThreshold << "=" << st.bloomThreshold << "\n"
	    << NextGenIniKeys::kBloomKnee << "=" << st.bloomKnee << "\n"
	    << NextGenIniKeys::kAnamorphic << "=" << boolStr(st.anamorphic) << "\n"
	    << NextGenIniKeys::kLutTexture << "=" << st.lutTexture << "\n"
	    << NextGenIniKeys::kAaMode << "=" << antiAliasingModeToString(st.aaMode) << "\n"
	    << NextGenIniKeys::kEnableDof << "=" << boolStr(st.enableDof) << "\n"
	    << NextGenIniKeys::kDofFocusDist << "=" << st.dofFocusDist << "\n"
	    << NextGenIniKeys::kDofFStop << "=" << st.dofFStop << "\n"
	    << NextGenIniKeys::kEnableCas << "=" << boolStr(st.enableCas) << "\n"
	    << NextGenIniKeys::kCasStrength << "=" << st.casStrength << "\n"
	    << NextGenIniKeys::kVignetteStrength << "=" << st.vignetteStrength << "\n"
	    << NextGenIniKeys::kWhiteBalanceKelvin << "=" << st.whiteBalanceKelvin << "\n"
	    << NextGenIniKeys::kFilmGrain << "=" << st.filmGrain << "\n"
	    << NextGenIniKeys::kChromaticAberration << "=" << st.chromaticAberration << "\n\n";

	oss << "[" << NextGenIniKeys::kSecShadowsAo << "]\n"
	    << NextGenIniKeys::kShadowMode << "=" << shadowModeToString(st.shadowMode) << "\n"
	    << NextGenIniKeys::kShadowAtlasSize << "=" << st.shadowAtlasSize << "\n"
	    << NextGenIniKeys::kCsmCascadeCount << "=" << st.csmCascadeCount << "\n"
	    << NextGenIniKeys::kCsmMaxDistance << "=" << st.csmMaxDistance << "\n"
	    << NextGenIniKeys::kPcss << "=" << boolStr(st.pcss) << "\n"
	    << NextGenIniKeys::kContactShadows << "=" << boolStr(st.contactShadows) << "\n"
	    << NextGenIniKeys::kCloudShadows << "=" << boolStr(st.cloudShadows) << "\n"
	    << NextGenIniKeys::kAoMode << "=" << aoModeToString(st.aoMode) << "\n"
	    << NextGenIniKeys::kAoIntensity << "=" << st.aoIntensity << "\n"
	    << NextGenIniKeys::kAoRadius << "=" << st.aoRadius << "\n\n";

	oss << "[" << NextGenIniKeys::kSecEnvWater << "]\n"
	    << NextGenIniKeys::kSsrMode << "=" << ssrModeToString(st.ssrMode) << "\n"
	    << NextGenIniKeys::kBoxProjectedProbes << "=" << boolStr(st.boxProjectedProbes) << "\n"
	    << NextGenIniKeys::kPlanarWaterReflections << "=" << boolStr(st.planarWaterReflections) << "\n"
	    << NextGenIniKeys::kPhysicalSky << "=" << boolStr(st.physicalSky) << "\n"
	    << NextGenIniKeys::kVolumetricFog << "=" << boolStr(st.volumetricFog) << "\n"
	    << NextGenIniKeys::kGodRays << "=" << boolStr(st.godRays) << "\n"
	    << NextGenIniKeys::kGerstnerWaves << "=" << boolStr(st.gerstnerWaves) << "\n"
	    << NextGenIniKeys::kWaterCaustics << "=" << boolStr(st.waterCaustics) << "\n"
	    << NextGenIniKeys::kWaterRefraction << "=" << boolStr(st.waterRefraction) << "\n"
	    << NextGenIniKeys::kWetness << "=" << boolStr(st.wetness) << "\n"
	    << NextGenIniKeys::kSnowAccumulation << "=" << boolStr(st.snowAccumulation) << "\n"
	    << NextGenIniKeys::kEnableFoliageWind << "=" << boolStr(st.enableFoliageWind) << "\n"
	    << NextGenIniKeys::kEnableProjectedDecals << "=" << boolStr(st.enableProjectedDecals) << "\n\n";

	oss << "[" << NextGenIniKeys::kSecAudioAnim << "]\n"
	    << NextGenIniKeys::kAudioBackend << "=" << audioBackendModeToString(st.audioBackend) << "\n"
	    << NextGenIniKeys::kHrtf << "=" << boolStr(st.hrtf) << "\n"
	    << NextGenIniKeys::kConvolutionReverb << "=" << boolStr(st.convolutionReverb) << "\n"
	    << NextGenIniKeys::kDoppler << "=" << boolStr(st.doppler) << "\n"
	    << NextGenIniKeys::kFootIk << "=" << boolStr(st.footIk) << "\n"
	    << NextGenIniKeys::kSecondaryMotion << "=" << boolStr(st.secondaryMotion) << "\n"
	    << NextGenIniKeys::kCpuCloth << "=" << boolStr(st.cpuCloth) << "\n"
	    << NextGenIniKeys::kCosmeticRagdoll << "=" << boolStr(st.cosmeticRagdoll) << "\n"
	    << NextGenIniKeys::kDynamicMorphs << "=" << boolStr(st.dynamicMorphs) << "\n"
	    << NextGenIniKeys::kEyeSkinShaders << "=" << boolStr(st.eyeSkinShaders) << "\n\n";

	oss << "[" << NextGenIniKeys::kSecGameFeel << "]\n"
	    << NextGenIniKeys::kTraumaShake << "=" << boolStr(st.traumaShake) << "\n"
	    << NextGenIniKeys::kTraumaShakeIntensity << "=" << st.traumaShakeIntensity << "\n"
	    << NextGenIniKeys::kCameraLag << "=" << boolStr(st.cameraLag) << "\n"
	    << NextGenIniKeys::kCameraLookAhead << "=" << boolStr(st.cameraLookAhead) << "\n"
	    << NextGenIniKeys::kCosmeticHitStop << "=" << boolStr(st.cosmeticHitStop) << "\n"
	    << NextGenIniKeys::kXInputRumble << "=" << boolStr(st.xinputRumble) << "\n\n";

	oss << "[" << NextGenIniKeys::kSecGl08Vulkan << "]\n"
	    << NextGenIniKeys::kClusteredLighting << "=" << boolStr(st.clusteredLighting) << "\n"
	    << NextGenIniKeys::kVolumetricClouds << "=" << boolStr(st.volumetricClouds) << "\n"
	    << NextGenIniKeys::kFroxelFog << "=" << boolStr(st.froxelFog) << "\n"
	    << NextGenIniKeys::kFftOcean << "=" << boolStr(st.fftOcean) << "\n"
	    << NextGenIniKeys::kRtShadows << "=" << boolStr(st.rtShadows) << "\n"
	    << NextGenIniKeys::kRtReflections << "=" << boolStr(st.rtReflections) << "\n"
	    << NextGenIniKeys::kDdgi << "=" << boolStr(st.ddgi) << "\n"
	    << NextGenIniKeys::kNrd << "=" << boolStr(st.nrd) << "\n"
	    << NextGenIniKeys::kFrameGen << "=" << frameGenModeToString(st.frameGen) << "\n";

	return oss.str();
}

namespace
{
// Other subsystems share nextgen.cfg. Keep their assignments in their original
// sections, using the same key/alias recognition as the regular loader.
typedef std::map<std::string, std::string> ExtraIniLines;

bool parseBridgeIni(const std::string& iniText, NextGenOptionsState& outState,
                    std::vector<BridgeDiagnostic>* outDiagnostics,
                    bool preserveExisting, ExtraIniLines* extras)
{
	NextGenOptionsState working = preserveExisting ? outState : NextGenOptionsBridge::getDefaultState();

	size_t pos = 0;
	if (iniText.size() >= 3 &&
	    static_cast<unsigned char>(iniText[0]) == 0xEF &&
	    static_cast<unsigned char>(iniText[1]) == 0xBB &&
	    static_cast<unsigned char>(iniText[2]) == 0xBF)
	{
		pos = 3;
	}

	std::string currentSectionRaw = NextGenIniKeys::kSecMeta;
	SectionDomain currentDomain = SEC_ANY;
	int lineNumber = 0;
	bool fatalError = false;

	while (pos < iniText.size())
	{
		size_t lineEnd = iniText.find('\n', pos);
		std::string line;
		if (lineEnd == std::string::npos)
		{
			line = iniText.substr(pos);
			pos = iniText.size();
		}
		else
		{
			line = iniText.substr(pos, lineEnd - pos);
			pos = lineEnd + 1;
		}
		if (!line.empty() && line[line.size() - 1] == '\r')
			line.erase(line.size() - 1);

		++lineNumber;
		std::string stripped = trimAscii(stripComment(line));
		if (stripped.empty())
			continue;

		if (stripped[0] == '[')
		{
			size_t closePos = stripped.find(']');
			if (closePos == std::string::npos)
			{
				pushErr(outDiagnostics, lineNumber, currentSectionRaw, "", "Malformed section header (missing ']').");
				fatalError = true;
				continue;
			}
			currentSectionRaw = trimAscii(stripped.substr(1, closePos - 1));
			currentDomain = classifySection(currentSectionRaw);
			if (currentDomain == SEC_UNKNOWN)
				pushWarn(outDiagnostics, lineNumber, currentSectionRaw, "", "Unknown section; keys inside ignored.");
			continue;
		}

		size_t eqPos = stripped.find('=');
		if (eqPos == std::string::npos)
		{
			pushWarn(outDiagnostics, lineNumber, currentSectionRaw, "", "Ignoring line without '=' delimiter.");
			continue;
		}

		std::string rawKey = trimAscii(stripped.substr(0, eqPos));
		std::string rawVal = trimAscii(stripped.substr(eqPos + 1));
		if (rawKey.empty())
		{
			pushWarn(outDiagnostics, lineNumber, currentSectionRaw, "", "Ignoring entry with empty key.");
			continue;
		}
		std::string normKey = normalizeKeyName(rawKey);
		if (currentDomain == SEC_UNKNOWN ||
		    !dispatchKey(currentDomain, currentSectionRaw, rawKey, normKey, rawVal, lineNumber, working, outDiagnostics))
		{
			if (extras)
				(*extras)[currentSectionRaw] += line + "\n";
			if (currentDomain != SEC_UNKNOWN)
				pushWarn(outDiagnostics, lineNumber, currentSectionRaw, rawKey, "Unknown key.");
		}
	}

	if (fatalError)
		return false;

	NextGenOptionsBridge::validateAndClamp(working, outDiagnostics);
	outState = working;
	return true;
}
}

bool NextGenOptionsBridge::loadFromIniString(const std::string& iniText,
                                             NextGenOptionsState& outState,
                                             std::vector<BridgeDiagnostic>* outDiagnostics,
                                             bool preserveExisting)
{
	return parseBridgeIni(iniText, outState, outDiagnostics, preserveExisting, 0);
}

bool NextGenOptionsBridge::loadFromFile(const std::string& path,
                                        std::vector<BridgeDiagnostic>* outDiagnostics)
{
	const std::string& targetPath = path.empty() ? m_configPath : path;
	std::ifstream ifs(targetPath.c_str(), std::ios::in | std::ios::binary);
	if (!ifs.is_open())
	{
		pushErr(outDiagnostics, 0, "", "", "Failed to open config file: " + targetPath);
		return false;
	}
	std::ostringstream oss;
	oss << ifs.rdbuf();
	if (ifs.bad())
	{
		pushErr(outDiagnostics, 0, "", "", "Failed to read config file: " + targetPath);
		return false;
	}

	NextGenOptionsState staging = m_state;
	if (!loadFromIniString(oss.str(), staging, outDiagnostics, false))
		return false;

	if (!path.empty())
		m_configPath = path;

	m_state = staging;
	// Preserve external preset labels (e.g. stock_safe) until an actual edit.
	// The combo box uses getActivePreset(), independently of this metadata.
	m_revertSnapshot = m_state;
	uint32_t dirty = computeDiffFlags(m_appliedState, m_state);
	m_appliedState = m_state;
	if (dirty != DIRTY_NONE)
		notifyListeners(dirty);
	return true;
}

bool NextGenOptionsBridge::saveToFile(const std::string& path) const
{
	const std::string& targetPath = path.empty() ? m_configPath : path;
	NextGenOptionsState snapshot = m_state;
	validateAndClamp(snapshot, 0);
	ExtraIniLines extras;
	{
		// Re-read at commit time to include changes made by other settings pages.
		errno = 0;
		std::ifstream file(targetPath.c_str(), std::ios::binary);
		if (file.is_open())
		{
			std::ostringstream text;
			text << file.rdbuf();
			NextGenOptionsState previous;
			if (file.bad() || !parseBridgeIni(text.str(), previous, 0, false, &extras))
				return false;
			if (!text.str().empty() && statesEqualIgnoringMeta(previous, snapshot))
				return true;
		}
		else if (errno != ENOENT)
			return false;
	}
	NextGenPreset matched = detectMatchingPreset(snapshot);
	snapshot.presetName = presetToKeyName(matched);
	std::string output = serializeToIniString(snapshot);
	for (ExtraIniLines::const_iterator it = extras.begin(); it != extras.end(); ++it)
	{
		const std::string heading = "[" + it->first + "]\n";
		const size_t pos = toLowerAscii(output).find("\n" + toLowerAscii(heading));
		if (pos == std::string::npos)
			output += "\n" + heading + it->second;
		else
			output.insert(pos + 1 + heading.size(), it->second);
	}
	return atomicWriteTextFile(targetPath, output);
}

// ======================================================================
// Instance convenience getters / setters
// ======================================================================

void NextGenOptionsBridge::setRendererBackend(RendererBackend backend)
{
	m_state.rendererMode = backend;
	if (backend == BACKEND_GL07_D3D9EX)
		validateAndClamp(m_state, 0);
}

RendererBackend NextGenOptionsBridge::getRendererBackend() const
{
	return m_state.rendererMode;
}

void NextGenOptionsBridge::setD3D9ExSm30Enabled(bool enabled)
{
	if (enabled)
	{
		m_state.rendererMode = BACKEND_GL07_D3D9EX;
		m_state.enableHardwareInstancing = true;
	}
	else
	{
		m_state.enableHardwareInstancing = false;
	}
}

bool NextGenOptionsBridge::getD3D9ExSm30Enabled() const
{
	return (m_state.rendererMode == BACKEND_GL07_D3D9EX) && m_state.enableHardwareInstancing;
}

void NextGenOptionsBridge::setHardwareInstancingEnabled(bool enabled) { m_state.enableHardwareInstancing = enabled; }
bool NextGenOptionsBridge::getHardwareInstancingEnabled() const        { return m_state.enableHardwareInstancing; }

void NextGenOptionsBridge::setAnisotropyLevel(int level) { m_state.anisotropyLevel = snapPowerOfTwo(level, 1, 16); }
int  NextGenOptionsBridge::getAnisotropyLevel() const   { return m_state.anisotropyLevel; }

void       NextGenOptionsBridge::setShadowMode(ShadowMode mode)  { m_state.shadowMode = mode; }
ShadowMode NextGenOptionsBridge::getShadowMode() const           { return m_state.shadowMode; }
void       NextGenOptionsBridge::setCsmShadowsEnabled(bool enabled)
{
	m_state.shadowMode = enabled ? SHADOW_CSM : SHADOW_CLASSIC;
}
bool       NextGenOptionsBridge::getCsmShadowsEnabled() const
{
	return (m_state.shadowMode == SHADOW_CSM || m_state.shadowMode == SHADOW_RT);
}
void       NextGenOptionsBridge::setShadowAtlasSize(int size)    { m_state.shadowAtlasSize = snapPowerOfTwo(size, 512, 8192); }
int        NextGenOptionsBridge::getShadowAtlasSize() const      { return m_state.shadowAtlasSize; }
void       NextGenOptionsBridge::setCsmCascadeCount(int count)   { m_state.csmCascadeCount = clampInt(count, 1, 4); }
int        NextGenOptionsBridge::getCsmCascadeCount() const      { return m_state.csmCascadeCount; }
void       NextGenOptionsBridge::setCsmMaxDistance(float dist)   { m_state.csmMaxDistance = clampFloat(dist, 20.0f, 2000.0f); }
float      NextGenOptionsBridge::getCsmMaxDistance() const       { return m_state.csmMaxDistance; }
void       NextGenOptionsBridge::setPcssEnabled(bool enabled)    { m_state.pcss = enabled; }
bool       NextGenOptionsBridge::getPcssEnabled() const          { return m_state.pcss; }
void       NextGenOptionsBridge::setContactShadowsEnabled(bool enabled) { m_state.contactShadows = enabled; }
bool       NextGenOptionsBridge::getContactShadowsEnabled() const       { return m_state.contactShadows; }
void       NextGenOptionsBridge::setCloudShadowsEnabled(bool enabled)   { m_state.cloudShadows = enabled; }
bool       NextGenOptionsBridge::getCloudShadowsEnabled() const         { return m_state.cloudShadows; }

void   NextGenOptionsBridge::setAoMode(AoMode mode)            { m_state.aoMode = mode; }
AoMode NextGenOptionsBridge::getAoMode() const                 { return m_state.aoMode; }
void   NextGenOptionsBridge::setSsaoGtaoEnabled(bool enabled)  { m_state.aoMode = enabled ? AO_GTAO : AO_OFF; }
bool   NextGenOptionsBridge::getSsaoGtaoEnabled() const        { return m_state.aoMode != AO_OFF; }
void   NextGenOptionsBridge::setAoIntensity(float intensity)   { m_state.aoIntensity = clampFloat(intensity, 0.0f, 3.0f); }
float  NextGenOptionsBridge::getAoIntensity() const            { return m_state.aoIntensity; }
void   NextGenOptionsBridge::setAoRadius(float radius)         { m_state.aoRadius = clampFloat(radius, 0.05f, 10.0f); }
float  NextGenOptionsBridge::getAoRadius() const               { return m_state.aoRadius; }

void            NextGenOptionsBridge::setHdrEnabled(bool enabled)        { m_state.enableHdr = enabled; }
bool            NextGenOptionsBridge::getHdrEnabled() const              { return m_state.enableHdr; }
void            NextGenOptionsBridge::setTonemapOperator(TonemapOperator op) { m_state.tonemapOperator = op; }
TonemapOperator NextGenOptionsBridge::getTonemapOperator() const         { return m_state.tonemapOperator; }
void            NextGenOptionsBridge::setHdrAcesEnabled(bool enabled)
{
	m_state.enableHdr = enabled;
	m_state.tonemapOperator = enabled ? TONEMAP_ACES : TONEMAP_NONE;
}
bool            NextGenOptionsBridge::getHdrAcesEnabled() const
{
	return m_state.enableHdr && (m_state.tonemapOperator != TONEMAP_NONE);
}
void            NextGenOptionsBridge::setExposureEV(float ev)            { m_state.exposureEV = clampFloat(ev, -8.0f, 8.0f); }
float           NextGenOptionsBridge::getExposureEV() const              { return m_state.exposureEV; }
void            NextGenOptionsBridge::setAutoExposureEnabled(bool enabled) { m_state.autoExposure = enabled; }
bool            NextGenOptionsBridge::getAutoExposureEnabled() const     { return m_state.autoExposure; }

void  NextGenOptionsBridge::setBloomEnabled(bool enabled)          { m_state.enableBloom = enabled; }
bool  NextGenOptionsBridge::getBloomEnabled() const                { return m_state.enableBloom; }
void  NextGenOptionsBridge::setBloomIntensity(float intensity)     { m_state.bloomIntensity = clampFloat(intensity, 0.0f, 4.0f); }
float NextGenOptionsBridge::getBloomIntensity() const              { return m_state.bloomIntensity; }
void  NextGenOptionsBridge::setBloomThreshold(float threshold)     { m_state.bloomThreshold = clampFloat(threshold, 0.0f, 16.0f); }
float NextGenOptionsBridge::getBloomThreshold() const              { return m_state.bloomThreshold; }
void  NextGenOptionsBridge::setBloomKnee(float knee)               { m_state.bloomKnee = clampFloat(knee, 0.0f, 1.0f); }
float NextGenOptionsBridge::getBloomKnee() const                   { return m_state.bloomKnee; }
void  NextGenOptionsBridge::setAnamorphicBloomEnabled(bool enabled) { m_state.anamorphic = enabled; }
bool  NextGenOptionsBridge::getAnamorphicBloomEnabled() const      { return m_state.anamorphic; }

void             NextGenOptionsBridge::setAaMode(AntiAliasingMode mode) { m_state.aaMode = mode; }
AntiAliasingMode NextGenOptionsBridge::getAaMode() const                { return m_state.aaMode; }
void             NextGenOptionsBridge::setFxaaSmaaEnabled(bool enabled) { m_state.aaMode = enabled ? AA_SMAA : AA_OFF; }
bool             NextGenOptionsBridge::getFxaaSmaaEnabled() const       { return m_state.aaMode != AA_OFF; }

void    NextGenOptionsBridge::setSsrMode(SsrMode mode) { m_state.ssrMode = mode; }
SsrMode NextGenOptionsBridge::getSsrMode() const       { return m_state.ssrMode; }
void    NextGenOptionsBridge::setSsrProbesEnabled(bool enabled)
{
	m_state.ssrMode = enabled ? ((m_state.rendererMode == BACKEND_GL08_VULKAN) ? SSR_RT : SSR_HIZ) : SSR_OFF;
	m_state.boxProjectedProbes = enabled;
}
bool    NextGenOptionsBridge::getSsrProbesEnabled() const
{
	return (m_state.ssrMode != SSR_OFF) || m_state.boxProjectedProbes;
}
void    NextGenOptionsBridge::setBoxProjectedProbesEnabled(bool enabled)     { m_state.boxProjectedProbes = enabled; }
bool    NextGenOptionsBridge::getBoxProjectedProbesEnabled() const           { return m_state.boxProjectedProbes; }
void    NextGenOptionsBridge::setPlanarWaterReflectionsEnabled(bool enabled) { m_state.planarWaterReflections = enabled; }
bool    NextGenOptionsBridge::getPlanarWaterReflectionsEnabled() const       { return m_state.planarWaterReflections; }

void NextGenOptionsBridge::setVolumetricAtmosphereEnabled(bool enabled)
{
	m_state.physicalSky   = true;
	m_state.volumetricFog = enabled;
	m_state.godRays       = enabled;
	if (m_state.rendererMode == BACKEND_GL08_VULKAN)
	{
		m_state.volumetricClouds = enabled;
		m_state.froxelFog        = enabled;
	}
}
bool NextGenOptionsBridge::getVolumetricAtmosphereEnabled() const
{
	return m_state.volumetricFog || m_state.godRays;
}
void NextGenOptionsBridge::setPhysicalSkyEnabled(bool enabled)   { m_state.physicalSky = enabled; }
bool NextGenOptionsBridge::getPhysicalSkyEnabled() const         { return m_state.physicalSky; }
void NextGenOptionsBridge::setVolumetricFogEnabled(bool enabled) { m_state.volumetricFog = enabled; }
bool NextGenOptionsBridge::getVolumetricFogEnabled() const       { return m_state.volumetricFog; }
void NextGenOptionsBridge::setGodRaysEnabled(bool enabled)       { m_state.godRays = enabled; }
bool NextGenOptionsBridge::getGodRaysEnabled() const             { return m_state.godRays; }

void NextGenOptionsBridge::setFoliageWindEnabled(bool enabled)     { m_state.enableFoliageWind = enabled; }
bool NextGenOptionsBridge::getFoliageWindEnabled() const           { return m_state.enableFoliageWind; }
void NextGenOptionsBridge::setProjectedDecalsEnabled(bool enabled) { m_state.enableProjectedDecals = enabled; }
bool NextGenOptionsBridge::getProjectedDecalsEnabled() const       { return m_state.enableProjectedDecals; }

void  NextGenOptionsBridge::setUiScale(float scale)
{
	if (!isFiniteFloat(scale))
		scale = kUiScaleDefault;
	m_state.uiScalingFactor = clampFloat(scale, kUiScaleMin, kUiScaleMax);
}
float NextGenOptionsBridge::getUiScale() const
{
	return m_state.uiScalingFactor;
}

void             NextGenOptionsBridge::setAudioBackend(AudioBackendMode backend)
{
	m_state.audioBackend = backend;
	if (backend == AUDIO_LEGACY)
	{
		m_state.hrtf              = false;
		m_state.convolutionReverb = false;
		m_state.doppler           = false;
	}
}
AudioBackendMode NextGenOptionsBridge::getAudioBackend() const { return m_state.audioBackend; }
void             NextGenOptionsBridge::setAudioEfxHrtfEnabled(bool enabled)
{
	m_state.audioBackend      = enabled ? AUDIO_OPENAL_STEAM : AUDIO_LEGACY;
	m_state.hrtf              = enabled;
	m_state.convolutionReverb = enabled;
	m_state.doppler           = enabled;
}
bool             NextGenOptionsBridge::getAudioEfxHrtfEnabled() const
{
	return (m_state.audioBackend == AUDIO_OPENAL_STEAM) && (m_state.hrtf || m_state.convolutionReverb);
}
void             NextGenOptionsBridge::setHrtfEnabled(bool enabled)
{
	if (enabled) m_state.audioBackend = AUDIO_OPENAL_STEAM;
	m_state.hrtf = enabled;
}
bool             NextGenOptionsBridge::getHrtfEnabled() const { return m_state.hrtf; }
void             NextGenOptionsBridge::setConvolutionReverbEnabled(bool enabled)
{
	if (enabled) m_state.audioBackend = AUDIO_OPENAL_STEAM;
	m_state.convolutionReverb = enabled;
}
bool             NextGenOptionsBridge::getConvolutionReverbEnabled() const { return m_state.convolutionReverb; }
void             NextGenOptionsBridge::setDopplerEnabled(bool enabled)
{
	if (enabled) m_state.audioBackend = AUDIO_OPENAL_STEAM;
	m_state.doppler = enabled;
}
bool             NextGenOptionsBridge::getDopplerEnabled() const { return m_state.doppler; }

void  NextGenOptionsBridge::setGameFeelCameraEnabled(bool enabled)
{
	m_state.traumaShake     = enabled;
	m_state.cameraLag       = enabled;
	m_state.cameraLookAhead = enabled;
	m_state.cosmeticHitStop = enabled;
}
bool  NextGenOptionsBridge::getGameFeelCameraEnabled() const
{
	return m_state.traumaShake || m_state.cameraLag || m_state.cameraLookAhead || m_state.cosmeticHitStop;
}
void  NextGenOptionsBridge::setGameFeelHapticsEnabled(bool enabled) { m_state.xinputRumble = enabled; }
bool  NextGenOptionsBridge::getGameFeelHapticsEnabled() const       { return m_state.xinputRumble; }
void  NextGenOptionsBridge::setTraumaShakeEnabled(bool enabled)     { m_state.traumaShake = enabled; }
bool  NextGenOptionsBridge::getTraumaShakeEnabled() const           { return m_state.traumaShake; }
void  NextGenOptionsBridge::setTraumaShakeIntensity(float val)      { m_state.traumaShakeIntensity = clampFloat(val, 0.0f, 2.0f); }
float NextGenOptionsBridge::getTraumaShakeIntensity() const         { return m_state.traumaShakeIntensity; }
void  NextGenOptionsBridge::setCameraLagEnabled(bool enabled)       { m_state.cameraLag = enabled; }
bool  NextGenOptionsBridge::getCameraLagEnabled() const             { return m_state.cameraLag; }
void  NextGenOptionsBridge::setCameraLookAheadEnabled(bool enabled) { m_state.cameraLookAhead = enabled; }
bool  NextGenOptionsBridge::getCameraLookAheadEnabled() const       { return m_state.cameraLookAhead; }
void  NextGenOptionsBridge::setCosmeticHitStopEnabled(bool enabled) { m_state.cosmeticHitStop = enabled; }
bool  NextGenOptionsBridge::getCosmeticHitStopEnabled() const       { return m_state.cosmeticHitStop; }
void  NextGenOptionsBridge::setXInputRumbleEnabled(bool enabled)    { m_state.xinputRumble = enabled; }
bool  NextGenOptionsBridge::getXInputRumbleEnabled() const          { return m_state.xinputRumble; }

// ======================================================================
// Static SwgCuiOptBase-compatible callback shims
// ======================================================================

void NextGenOptionsBridge::staticSetPresetIndex(int index)
{
	if (index >= 0 && index < static_cast<int>(PRESET_COUNT))
		global().applyPreset(static_cast<NextGenPreset>(index));
}
int  NextGenOptionsBridge::staticGetPresetIndex()        { return static_cast<int>(global().getActivePreset()); }
int  NextGenOptionsBridge::staticGetPresetIndexDefault() { return static_cast<int>(PRESET_CLASSIC_PARITY); }

void NextGenOptionsBridge::staticSetBackendGl08(bool enabled) { global().setRendererBackend(enabled ? BACKEND_GL08_VULKAN : BACKEND_GL07_D3D9EX); }
bool NextGenOptionsBridge::staticGetBackendGl08()             { return global().getRendererBackend() == BACKEND_GL08_VULKAN; }
bool NextGenOptionsBridge::staticGetBackendGl08Default()      { return false; }

void NextGenOptionsBridge::staticSetD3D9ExSm30(bool enabled) { global().setD3D9ExSm30Enabled(enabled); }
bool NextGenOptionsBridge::staticGetD3D9ExSm30()             { return global().getD3D9ExSm30Enabled(); }
bool NextGenOptionsBridge::staticGetD3D9ExSm30Default()      { return true; }

void NextGenOptionsBridge::staticSetCsmShadows(bool enabled) { global().setCsmShadowsEnabled(enabled); }
bool NextGenOptionsBridge::staticGetCsmShadows()             { return global().getCsmShadowsEnabled(); }
bool NextGenOptionsBridge::staticGetCsmShadowsDefault()      { return true; }

void NextGenOptionsBridge::staticSetSsaoGtao(bool enabled) { global().setSsaoGtaoEnabled(enabled); }
bool NextGenOptionsBridge::staticGetSsaoGtao()             { return global().getSsaoGtaoEnabled(); }
bool NextGenOptionsBridge::staticGetSsaoGtaoDefault()      { return true; }

void NextGenOptionsBridge::staticSetAoModeIndex(int index)
{
	if (index >= static_cast<int>(AO_OFF) && index <= static_cast<int>(AO_RTAO))
		global().setAoMode(static_cast<AoMode>(index));
}
int  NextGenOptionsBridge::staticGetAoModeIndex()        { return static_cast<int>(global().getAoMode()); }
int  NextGenOptionsBridge::staticGetAoModeIndexDefault() { return static_cast<int>(AO_SSAO); }

void NextGenOptionsBridge::staticSetHdrAces(bool enabled) { global().setHdrAcesEnabled(enabled); }
bool NextGenOptionsBridge::staticGetHdrAces()             { return global().getHdrAcesEnabled(); }
bool NextGenOptionsBridge::staticGetHdrAcesDefault()      { return true; }

void NextGenOptionsBridge::staticSetBloom(bool enabled) { global().setBloomEnabled(enabled); }
bool NextGenOptionsBridge::staticGetBloom()             { return global().getBloomEnabled(); }
bool NextGenOptionsBridge::staticGetBloomDefault()      { return true; }

void NextGenOptionsBridge::staticSetFxaaSmaa(bool enabled) { global().setFxaaSmaaEnabled(enabled); }
bool NextGenOptionsBridge::staticGetFxaaSmaa()             { return global().getFxaaSmaaEnabled(); }
bool NextGenOptionsBridge::staticGetFxaaSmaaDefault()      { return true; }

void NextGenOptionsBridge::staticSetAaModeIndex(int index)
{
	if (index >= static_cast<int>(AA_OFF) && index <= static_cast<int>(AA_XESS))
		global().setAaMode(static_cast<AntiAliasingMode>(index));
}
int  NextGenOptionsBridge::staticGetAaModeIndex()        { return static_cast<int>(global().getAaMode()); }
int  NextGenOptionsBridge::staticGetAaModeIndexDefault() { return static_cast<int>(AA_SMAA); }

void NextGenOptionsBridge::staticSetSsrProbes(bool enabled) { global().setSsrProbesEnabled(enabled); }
bool NextGenOptionsBridge::staticGetSsrProbes()             { return global().getSsrProbesEnabled(); }
bool NextGenOptionsBridge::staticGetSsrProbesDefault()      { return false; }

void NextGenOptionsBridge::staticSetVolumetricAtmosphere(bool enabled) { global().setVolumetricAtmosphereEnabled(enabled); }
bool NextGenOptionsBridge::staticGetVolumetricAtmosphere()             { return global().getVolumetricAtmosphereEnabled(); }
bool NextGenOptionsBridge::staticGetVolumetricAtmosphereDefault()      { return false; }

void NextGenOptionsBridge::staticSetFoliageWind(bool enabled) { global().setFoliageWindEnabled(enabled); }
bool NextGenOptionsBridge::staticGetFoliageWind()             { return global().getFoliageWindEnabled(); }
bool NextGenOptionsBridge::staticGetFoliageWindDefault()      { return false; }

void NextGenOptionsBridge::staticSetProjectedDecals(bool enabled) { global().setProjectedDecalsEnabled(enabled); }
bool NextGenOptionsBridge::staticGetProjectedDecals()             { return global().getProjectedDecalsEnabled(); }
bool NextGenOptionsBridge::staticGetProjectedDecalsDefault()      { return false; }

void  NextGenOptionsBridge::staticSetUiScale(float scale) { global().setUiScale(scale); }
float NextGenOptionsBridge::staticGetUiScale()            { return global().getUiScale(); }
float NextGenOptionsBridge::staticGetUiScaleDefault()     { return kUiScaleDefault; }

void NextGenOptionsBridge::staticSetAudioEfxHrtf(bool enabled) { global().setAudioEfxHrtfEnabled(enabled); }
bool NextGenOptionsBridge::staticGetAudioEfxHrtf()             { return global().getAudioEfxHrtfEnabled(); }
bool NextGenOptionsBridge::staticGetAudioEfxHrtfDefault()      { return false; }

void NextGenOptionsBridge::staticSetGameFeelCamera(bool enabled) { global().setGameFeelCameraEnabled(enabled); }
bool NextGenOptionsBridge::staticGetGameFeelCamera()             { return global().getGameFeelCameraEnabled(); }
bool NextGenOptionsBridge::staticGetGameFeelCameraDefault()      { return false; }

void NextGenOptionsBridge::staticSetGameFeelHaptics(bool enabled) { global().setGameFeelHapticsEnabled(enabled); }
bool NextGenOptionsBridge::staticGetGameFeelHaptics()             { return global().getGameFeelHapticsEnabled(); }
bool NextGenOptionsBridge::staticGetGameFeelHapticsDefault()      { return false; }

// ======================================================================
// Private helpers
// ======================================================================

void NextGenOptionsBridge::refreshPresetLabel()
{
	m_state.presetName = presetToKeyName(detectMatchingPreset(m_state));
}

void NextGenOptionsBridge::notifyListeners(uint32_t dirtyFlags)
{
	for (size_t i = 0; i < m_listenerCount; ++i)
	{
		if (m_listeners[i].fn)
			m_listeners[i].fn(m_appliedState, dirtyFlags, m_listeners[i].userData);
	}
}

} // namespace uihooks
} // namespace nextgen
} // namespace swg
