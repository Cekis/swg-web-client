#include "vk_pbr_materials.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <limits>
#include <queue>
#include <sstream>
#include <variant>

namespace swg::nextgen::gl08
{

namespace
{

// ---------------------------------------------------------------------------
// Minimal zero-external-dep RFC 8259 JSON parser
// ---------------------------------------------------------------------------

struct JsonValue
{
    using Object = std::vector<std::pair<std::string, JsonValue>>;
    using Array = std::vector<JsonValue>;
    using Storage = std::variant<std::nullptr_t, bool, double, std::string, Array, Object>;

    Storage data = nullptr;

    [[nodiscard]] bool isNull() const noexcept { return std::holds_alternative<std::nullptr_t>(data); }
    [[nodiscard]] bool isBool() const noexcept { return std::holds_alternative<bool>(data); }
    [[nodiscard]] bool isNumber() const noexcept { return std::holds_alternative<double>(data); }
    [[nodiscard]] bool isString() const noexcept { return std::holds_alternative<std::string>(data); }
    [[nodiscard]] bool isArray() const noexcept { return std::holds_alternative<Array>(data); }
    [[nodiscard]] bool isObject() const noexcept { return std::holds_alternative<Object>(data); }

    [[nodiscard]] bool asBool() const noexcept { return std::get<bool>(data); }
    [[nodiscard]] double asNumber() const noexcept { return std::get<double>(data); }
    [[nodiscard]] const std::string& asString() const noexcept { return std::get<std::string>(data); }
    [[nodiscard]] const Array& asArray() const noexcept { return std::get<Array>(data); }
    [[nodiscard]] const Object& asObject() const noexcept { return std::get<Object>(data); }

    [[nodiscard]] const JsonValue* find(std::string_view key) const noexcept
    {
        if (!isObject())
            return nullptr;
        for (const auto& [k, v] : asObject())
        {
            if (k == key)
                return &v;
        }
        return nullptr;
    }
};

class JsonParser
{
public:
    explicit JsonParser(std::string_view src) noexcept : m_src(src) {}

    bool parse(JsonValue& out, std::string& err)
    {
        skipWs();
        if (!parseValue(out, err, 0))
            return false;
        skipWs();
        if (m_pos != m_src.size())
        {
            err = "Unexpected trailing characters at byte " + std::to_string(m_pos);
            return false;
        }
        return true;
    }

private:
    static constexpr int kMaxDepth = 64;

    void skipWs() noexcept
    {
        while (m_pos < m_src.size())
        {
            const unsigned char c = static_cast<unsigned char>(m_src[m_pos]);
            if (c == ' ' || c == '\t' || c == '\r' || c == '\n')
                ++m_pos;
            else
                break;
        }
    }

    bool consume(char expected) noexcept
    {
        if (m_pos < m_src.size() && m_src[m_pos] == expected)
        {
            ++m_pos;
            return true;
        }
        return false;
    }

    bool parseValue(JsonValue& out, std::string& err, int depth)
    {
        if (depth > kMaxDepth)
        {
            err = "JSON nesting depth exceeded";
            return false;
        }
        skipWs();
        if (m_pos >= m_src.size())
        {
            err = "Unexpected end of JSON input";
            return false;
        }

        const char c = m_src[m_pos];
        if (c == '{')
            return parseObject(out, err, depth + 1);
        if (c == '[')
            return parseArray(out, err, depth + 1);
        if (c == '"')
        {
            std::string s;
            if (!parseString(s, err))
                return false;
            out.data = std::move(s);
            return true;
        }
        if (c == 't')
            return parseLiteral("true", true, out, err);
        if (c == 'f')
            return parseLiteral("false", false, out, err);
        if (c == 'n')
        {
            if (m_src.substr(m_pos, 4) == "null")
            {
                m_pos += 4;
                out.data = nullptr;
                return true;
            }
            err = "Invalid literal at byte " + std::to_string(m_pos);
            return false;
        }
        if (c == '-' || (c >= '0' && c <= '9'))
            return parseNumber(out, err);

        err = std::string("Unexpected token '") + c + "' at byte " + std::to_string(m_pos);
        return false;
    }

    bool parseLiteral(std::string_view lit, bool val, JsonValue& out, std::string& err)
    {
        if (m_src.substr(m_pos, lit.size()) == lit)
        {
            m_pos += lit.size();
            out.data = val;
            return true;
        }
        err = "Invalid literal at byte " + std::to_string(m_pos);
        return false;
    }

    static bool appendUtf8(std::string& dst, uint32_t cp)
    {
        if (cp <= 0x7Fu)
        {
            dst.push_back(static_cast<char>(cp));
        }
        else if (cp <= 0x7FFu)
        {
            dst.push_back(static_cast<char>(0xC0u | (cp >> 6)));
            dst.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
        }
        else if (cp <= 0xFFFFu)
        {
            dst.push_back(static_cast<char>(0xE0u | (cp >> 12)));
            dst.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3Fu)));
            dst.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
        }
        else if (cp <= 0x10FFFFu)
        {
            dst.push_back(static_cast<char>(0xF0u | (cp >> 18)));
            dst.push_back(static_cast<char>(0x80u | ((cp >> 12) & 0x3Fu)));
            dst.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3Fu)));
            dst.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
        }
        else
        {
            return false;
        }
        return true;
    }

    bool parseHex4(uint32_t& outVal) noexcept
    {
        if (m_pos + 4 > m_src.size())
            return false;
        uint32_t v = 0;
        for (std::size_t i = 0; i < 4; ++i)
        {
            const char c = m_src[m_pos + i];
            v <<= 4;
            if (c >= '0' && c <= '9')
                v |= static_cast<uint32_t>(c - '0');
            else if (c >= 'a' && c <= 'f')
                v |= static_cast<uint32_t>(10 + (c - 'a'));
            else if (c >= 'A' && c <= 'F')
                v |= static_cast<uint32_t>(10 + (c - 'A'));
            else
                return false;
        }
        m_pos += 4;
        outVal = v;
        return true;
    }

    bool parseString(std::string& out, std::string& err)
    {
        if (!consume('"'))
        {
            err = "Expected '\"' at byte " + std::to_string(m_pos);
            return false;
        }
        out.clear();
        while (m_pos < m_src.size())
        {
            const unsigned char uc = static_cast<unsigned char>(m_src[m_pos++]);
            if (uc == '"')
                return true;
            if (uc < 0x20u)
            {
                err = "Unescaped control character in string at byte " + std::to_string(m_pos - 1);
                return false;
            }
            if (uc != '\\')
            {
                out.push_back(static_cast<char>(uc));
                continue;
            }
            if (m_pos >= m_src.size())
            {
                err = "Unterminated escape sequence";
                return false;
            }
            const char esc = m_src[m_pos++];
            switch (esc)
            {
            case '"':  out.push_back('"'); break;
            case '\\': out.push_back('\\'); break;
            case '/':  out.push_back('/'); break;
            case 'b':  out.push_back('\b'); break;
            case 'f':  out.push_back('\f'); break;
            case 'n':  out.push_back('\n'); break;
            case 'r':  out.push_back('\r'); break;
            case 't':  out.push_back('\t'); break;
            case 'u':
            {
                uint32_t cp = 0;
                if (!parseHex4(cp))
                {
                    err = "Invalid \\u escape at byte " + std::to_string(m_pos);
                    return false;
                }
                if (cp >= 0xD800u && cp <= 0xDBFFu &&
                    m_pos + 2 <= m_src.size() && m_src[m_pos] == '\\' && m_src[m_pos + 1] == 'u')
                {
                    m_pos += 2;
                    uint32_t low = 0;
                    if (!parseHex4(low) || low < 0xDC00u || low > 0xDFFFu)
                    {
                        err = "Invalid UTF-16 surrogate pair";
                        return false;
                    }
                    cp = 0x10000u + (((cp - 0xD800u) << 10) | (low - 0xDC00u));
                }
                if (!appendUtf8(out, cp))
                {
                    err = "Invalid Unicode code point";
                    return false;
                }
                break;
            }
            default:
                err = std::string("Invalid escape '\\") + esc + "'";
                return false;
            }
        }
        err = "Unterminated string literal";
        return false;
    }

    bool parseNumber(JsonValue& out, std::string& err)
    {
        const std::size_t start = m_pos;
        if (m_pos < m_src.size() && m_src[m_pos] == '-')
            ++m_pos;

        if (m_pos >= m_src.size())
        {
            err = "Malformed number at byte " + std::to_string(start);
            return false;
        }
        if (m_src[m_pos] == '0')
        {
            ++m_pos;
        }
        else if (m_src[m_pos] >= '1' && m_src[m_pos] <= '9')
        {
            while (m_pos < m_src.size() && m_src[m_pos] >= '0' && m_src[m_pos] <= '9')
                ++m_pos;
        }
        else
        {
            err = "Malformed number at byte " + std::to_string(start);
            return false;
        }

        if (m_pos < m_src.size() && m_src[m_pos] == '.')
        {
            ++m_pos;
            const std::size_t fracStart = m_pos;
            while (m_pos < m_src.size() && m_src[m_pos] >= '0' && m_src[m_pos] <= '9')
                ++m_pos;
            if (m_pos == fracStart)
            {
                err = "Malformed fraction in number at byte " + std::to_string(start);
                return false;
            }
        }

        if (m_pos < m_src.size() && (m_src[m_pos] == 'e' || m_src[m_pos] == 'E'))
        {
            ++m_pos;
            if (m_pos < m_src.size() && (m_src[m_pos] == '+' || m_src[m_pos] == '-'))
                ++m_pos;
            const std::size_t expStart = m_pos;
            while (m_pos < m_src.size() && m_src[m_pos] >= '0' && m_src[m_pos] <= '9')
                ++m_pos;
            if (m_pos == expStart)
            {
                err = "Malformed exponent in number at byte " + std::to_string(start);
                return false;
            }
        }

        const std::string numStr(m_src.substr(start, m_pos - start));
        char* endPtr = nullptr;
        const double val = std::strtod(numStr.c_str(), &endPtr);
        if (endPtr != numStr.c_str() + numStr.size() || !std::isfinite(val))
        {
            err = "Non-finite or invalid number '" + numStr + "'";
            return false;
        }
        out.data = val;
        return true;
    }

    bool parseArray(JsonValue& out, std::string& err, int depth)
    {
        consume('[');
        skipWs();
        JsonValue::Array arr;
        if (consume(']'))
        {
            out.data = std::move(arr);
            return true;
        }
        while (true)
        {
            JsonValue elem;
            if (!parseValue(elem, err, depth))
                return false;
            arr.push_back(std::move(elem));
            skipWs();
            if (consume(']'))
                break;
            if (!consume(','))
            {
                err = "Expected ',' or ']' in array at byte " + std::to_string(m_pos);
                return false;
            }
        }
        out.data = std::move(arr);
        return true;
    }

    bool parseObject(JsonValue& out, std::string& err, int depth)
    {
        consume('{');
        skipWs();
        JsonValue::Object obj;
        if (consume('}'))
        {
            out.data = std::move(obj);
            return true;
        }
        while (true)
        {
            skipWs();
            std::string key;
            if (!parseString(key, err))
                return false;
            skipWs();
            if (!consume(':'))
            {
                err = "Expected ':' after object key at byte " + std::to_string(m_pos);
                return false;
            }
            JsonValue val;
            if (!parseValue(val, err, depth))
                return false;
            obj.emplace_back(std::move(key), std::move(val));
            skipWs();
            if (consume('}'))
                break;
            if (!consume(','))
            {
                err = "Expected ',' or '}' in object at byte " + std::to_string(m_pos);
                return false;
            }
        }
        out.data = std::move(obj);
        return true;
    }

    std::string_view m_src;
    std::size_t m_pos = 0;
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

void setError(std::string* outError, std::string_view msg)
{
    if (outError)
        *outError = std::string(msg);
}

std::string toLowerAscii(std::string_view s)
{
    std::string out;
    out.reserve(s.size());
    for (unsigned char c : s)
    {
        if (c >= 'A' && c <= 'Z')
            out.push_back(static_cast<char>(c - 'A' + 'a'));
        else
            out.push_back(static_cast<char>(c));
    }
    return out;
}

std::string toUpperAscii(std::string_view s)
{
    std::string out;
    out.reserve(s.size());
    for (unsigned char c : s)
    {
        if (c >= 'a' && c <= 'z')
            out.push_back(static_cast<char>(c - 'a' + 'A'));
        else
            out.push_back(static_cast<char>(c));
    }
    return out;
}

// Extract filename stem from normalized lowercase path (strip dir and extension).
std::string_view extractBaseStem(std::string_view lowerPath) noexcept
{
    const std::size_t slashPos = lowerPath.find_last_of("/\\");
    if (slashPos != std::string_view::npos)
        lowerPath.remove_prefix(slashPos + 1);
    const std::size_t dotPos = lowerPath.find_last_of('.');
    if (dotPos != std::string_view::npos && dotPos > 0)
        lowerPath = lowerPath.substr(0, dotPos);
    return lowerPath;
}

std::string_view trimTrailingDigits(std::string_view s) noexcept
{
    while (!s.empty() && s.back() >= '0' && s.back() <= '9')
        s.remove_suffix(1);
    return s;
}

bool isSeparator(char c) noexcept
{
    return c == '_' || c == '-' || c == '/' || c == '\\' || c == '.';
}

bool parseBlendMode(std::string_view s, PbrBlendMode& outMode) noexcept
{
    const std::string lower = toLowerAscii(s);
    if (lower == "opaque")
    {
        outMode = PbrBlendMode::Opaque;
        return true;
    }
    if (lower == "cutout" || lower == "punchout" || lower == "alphatest")
    {
        outMode = PbrBlendMode::Cutout;
        return true;
    }
    if (lower == "translucent" || lower == "transparent" || lower == "alpha")
    {
        outMode = PbrBlendMode::Translucent;
        return true;
    }
    if (lower == "additive" || lower == "add")
    {
        outMode = PbrBlendMode::Additive;
        return true;
    }
    return false;
}

bool readFloat(const JsonValue& obj, std::string_view key, float& out, bool required, std::string* err)
{
    const JsonValue* v = obj.find(key);
    if (!v)
    {
        if (required)
        {
            setError(err, std::string("Missing required float field '") + std::string(key) + "'");
            return false;
        }
        return true;
    }
    if (!v->isNumber())
    {
        setError(err, std::string("Field '") + std::string(key) + "' must be a number");
        return false;
    }
    const double d = v->asNumber();
    if (!std::isfinite(d))
    {
        setError(err, std::string("Field '") + std::string(key) + "' is non-finite");
        return false;
    }
    out = static_cast<float>(d);
    return true;
}

bool readOptFloat(const JsonValue& obj, std::string_view key, std::optional<float>& out, std::string* err)
{
    const JsonValue* v = obj.find(key);
    if (!v)
        return true;
    if (!v->isNumber())
    {
        setError(err, std::string("Field '") + std::string(key) + "' must be a number");
        return false;
    }
    const double d = v->asNumber();
    if (!std::isfinite(d))
    {
        setError(err, std::string("Field '") + std::string(key) + "' is non-finite");
        return false;
    }
    out = static_cast<float>(d);
    return true;
}

bool readBool(const JsonValue& obj, std::string_view key, bool& out, std::string* err)
{
    const JsonValue* v = obj.find(key);
    if (!v)
        return true;
    if (!v->isBool())
    {
        setError(err, std::string("Field '") + std::string(key) + "' must be a boolean");
        return false;
    }
    out = v->asBool();
    return true;
}

bool readOptBool(const JsonValue& obj, std::string_view key, std::optional<bool>& out, std::string* err)
{
    const JsonValue* v = obj.find(key);
    if (!v)
        return true;
    if (!v->isBool())
    {
        setError(err, std::string("Field '") + std::string(key) + "' must be a boolean");
        return false;
    }
    out = v->asBool();
    return true;
}

// Expand a literal token alternative that may contain `x?` optional single chars
// (such as `saber_?blade` -> {"saberblade", "saber_blade"}).
void expandOptionalChars(std::string_view alt, std::vector<std::string>& outTokens)
{
    std::vector<std::string> current;
    current.emplace_back();

    for (std::size_t i = 0; i < alt.size(); ++i)
    {
        if (alt[i] == '\\' && i + 1 < alt.size())
        {
            ++i;
            const char c = static_cast<char>(std::tolower(static_cast<unsigned char>(alt[i])));
            const bool opt = (i + 1 < alt.size() && alt[i + 1] == '?');
            if (opt)
            {
                ++i;
                const std::size_t n = current.size();
                for (std::size_t k = 0; k < n; ++k)
                {
                    std::string withChar = current[k];
                    withChar.push_back(c);
                    current.push_back(std::move(withChar));
                }
            }
            else
            {
                for (auto& s : current)
                    s.push_back(c);
            }
            continue;
        }

        const char c = static_cast<char>(std::tolower(static_cast<unsigned char>(alt[i])));
        const bool opt = (i + 1 < alt.size() && alt[i + 1] == '?');
        if (opt)
        {
            ++i;
            const std::size_t n = current.size();
            for (std::size_t k = 0; k < n; ++k)
            {
                std::string withChar = current[k];
                withChar.push_back(c);
                current.push_back(std::move(withChar));
            }
        }
        else
        {
            for (auto& s : current)
                s.push_back(c);
        }
    }

    for (auto& s : current)
    {
        if (!s.empty())
            outTokens.push_back(std::move(s));
    }
}

void splitTopLevelAlternations(std::string_view s, std::vector<std::string_view>& outParts)
{
    int depth = 0;
    bool inBracket = false;
    std::size_t start = 0;
    for (std::size_t i = 0; i < s.size(); ++i)
    {
        const char c = s[i];
        if (c == '\\')
        {
            ++i;
            continue;
        }
        if (c == '[')
            inBracket = true;
        else if (c == ']')
            inBracket = false;
        else if (!inBracket)
        {
            if (c == '(')
                ++depth;
            else if (c == ')' && depth > 0)
                --depth;
            else if (c == '|' && depth == 0)
            {
                outParts.push_back(s.substr(start, i - start));
                start = i + 1;
            }
        }
    }
    outParts.push_back(s.substr(start));
}

void stripAffixes(std::string_view& branch) noexcept
{
    constexpr std::string_view kPrefix = "(?:^|[_\\-/])";
    constexpr std::string_view kSuffix = "(?:$|[_\\-/\\.]|\\d)";
    if (branch.starts_with(kPrefix))
        branch.remove_prefix(kPrefix.size());
    if (branch.ends_with(kSuffix))
        branch.remove_suffix(kSuffix.size());
}

// ---------------------------------------------------------------------------
// Dynamic Vulkan buffer/memory dispatch (-DVK_NO_PROTOTYPES=1 safe)
// ---------------------------------------------------------------------------

struct SsboVulkanProcs
{
    PFN_vkCreateBuffer vkCreateBuffer = nullptr;
    PFN_vkDestroyBuffer vkDestroyBuffer = nullptr;
    PFN_vkGetBufferMemoryRequirements vkGetBufferMemoryRequirements = nullptr;
    PFN_vkBindBufferMemory vkBindBufferMemory = nullptr;
    PFN_vkAllocateMemory vkAllocateMemory = nullptr;
    PFN_vkFreeMemory vkFreeMemory = nullptr;
    PFN_vkMapMemory vkMapMemory = nullptr;
    PFN_vkUnmapMemory vkUnmapMemory = nullptr;
    PFN_vkFlushMappedMemoryRanges vkFlushMappedMemoryRanges = nullptr;

    void load(const VulkanDispatch& dispatch, VkDevice device) noexcept
    {
        if (!dispatch.vkGetDeviceProcAddr || device == VK_NULL_HANDLE)
            return;
        auto loadFn = [&](auto& outFn, const char* name) noexcept {
            using Fn = std::remove_reference_t<decltype(outFn)>;
            outFn = reinterpret_cast<Fn>(dispatch.vkGetDeviceProcAddr(device, name));
        };
        loadFn(vkCreateBuffer, "vkCreateBuffer");
        loadFn(vkDestroyBuffer, "vkDestroyBuffer");
        loadFn(vkGetBufferMemoryRequirements, "vkGetBufferMemoryRequirements");
        loadFn(vkBindBufferMemory, "vkBindBufferMemory");
        loadFn(vkAllocateMemory, "vkAllocateMemory");
        loadFn(vkFreeMemory, "vkFreeMemory");
        loadFn(vkMapMemory, "vkMapMemory");
        loadFn(vkUnmapMemory, "vkUnmapMemory");
        loadFn(vkFlushMappedMemoryRanges, "vkFlushMappedMemoryRanges");
    }

    [[nodiscard]] bool isComplete() const noexcept
    {
        return vkCreateBuffer && vkDestroyBuffer && vkGetBufferMemoryRequirements &&
               vkBindBufferMemory && vkAllocateMemory && vkFreeMemory &&
               vkMapMemory && vkUnmapMemory;
    }
};

uint32_t selectMemoryType(
    const VkPhysicalDeviceMemoryProperties& props,
    uint32_t typeBits,
    VkMemoryPropertyFlags requiredFlags) noexcept
{
    for (uint32_t i = 0; i < props.memoryTypeCount; ++i)
    {
        if ((typeBits & (1u << i)) != 0u &&
            (props.memoryTypes[i].propertyFlags & requiredFlags) == requiredFlags)
        {
            return i;
        }
    }
    return UINT32_MAX;
}

const PbrMaterialFamily& fallbackStaticFamily() noexcept
{
    static const PbrMaterialFamily kDefault{};
    return kDefault;
}

bool validateFamily(const PbrMaterialFamily& fam, std::string* outError)
{
    auto finiteCheck = [&](float v, const char* field) -> bool {
        if (!std::isfinite(v))
        {
            setError(outError, "Family '" + fam.name + "' has non-finite " + field);
            return false;
        }
        return true;
    };

    if (!finiteCheck(fam.roughness, "roughness") ||
        !finiteCheck(fam.roughnessMin, "roughness_range[0]") ||
        !finiteCheck(fam.roughnessMax, "roughness_range[1]") ||
        !finiteCheck(fam.metallic, "metallic") ||
        !finiteCheck(fam.f0, "F0") ||
        !finiteCheck(fam.sss, "sss") ||
        !finiteCheck(fam.sssRadiusRgb[0], "sss_radius_rgb[0]") ||
        !finiteCheck(fam.sssRadiusRgb[1], "sss_radius_rgb[1]") ||
        !finiteCheck(fam.sssRadiusRgb[2], "sss_radius_rgb[2]") ||
        !finiteCheck(fam.coat, "coat") ||
        !finiteCheck(fam.clearCoatRoughness, "clearCoatRoughness") ||
        !finiteCheck(fam.sheen, "sheen") ||
        !finiteCheck(fam.sheenRoughness, "sheenRoughness") ||
        !finiteCheck(fam.anisotropy, "anisotropy") ||
        !finiteCheck(fam.ior, "ior") ||
        !finiteCheck(fam.thinFilmWeight, "thinFilmWeight") ||
        !finiteCheck(fam.thinFilmThicknessNm, "thinFilmThicknessNm") ||
        !finiteCheck(fam.thinFilmIOR, "thinFilmIOR") ||
        !finiteCheck(fam.emissiveScale, "emissiveScale"))
    {
        return false;
    }

    if (fam.roughness < kPbrMinRoughness || fam.roughness > 1.0f)
    {
        setError(outError, "Family '" + fam.name + "' roughness out of [0.045, 1.0]");
        return false;
    }
    if (fam.roughnessMin < kPbrMinRoughness || fam.roughnessMax > 1.0f || fam.roughnessMin > fam.roughnessMax)
    {
        setError(outError, "Family '" + fam.name + "' invalid roughness_range");
        return false;
    }
    if (fam.metallic < 0.0f || fam.metallic > 1.0f)
    {
        setError(outError, "Family '" + fam.name + "' metallic out of [0.0, 1.0]");
        return false;
    }
    if (fam.f0 < 0.0f || fam.f0 > 1.0f)
    {
        setError(outError, "Family '" + fam.name + "' F0 out of [0.0, 1.0]");
        return false;
    }
    if (fam.sss < 0.0f || fam.sss > 1.0f ||
        fam.sssRadiusRgb[0] < 0.0f || fam.sssRadiusRgb[1] < 0.0f || fam.sssRadiusRgb[2] < 0.0f)
    {
        setError(outError, "Family '" + fam.name + "' invalid SSS parameters");
        return false;
    }
    if (fam.coat < 0.0f || fam.coat > 1.0f || fam.clearCoatRoughness < kPbrMinRoughness || fam.clearCoatRoughness > 1.0f)
    {
        setError(outError, "Family '" + fam.name + "' invalid clearCoat parameters");
        return false;
    }
    if (fam.sheen < 0.0f || fam.sheen > 1.0f || fam.sheenRoughness < kPbrMinSheenRoughness || fam.sheenRoughness > 1.0f)
    {
        setError(outError, "Family '" + fam.name + "' invalid sheen parameters");
        return false;
    }
    if (fam.anisotropy < -kPbrMaxAnisotropy || fam.anisotropy > kPbrMaxAnisotropy)
    {
        setError(outError, "Family '" + fam.name + "' anisotropy out of [-0.95, 0.95]");
        return false;
    }
    if (fam.ior < 1.0f || fam.thinFilmIOR < 1.0f || fam.thinFilmWeight < 0.0f || fam.thinFilmWeight > 1.0f ||
        fam.thinFilmThicknessNm < 0.0f || fam.emissiveScale < 0.0f)
    {
        setError(outError, "Family '" + fam.name + "' invalid IOR / thin-film / emissive parameters");
        return false;
    }

    return true;
}

} // namespace

// ---------------------------------------------------------------------------
// VkPbrMaterials implementation
// ---------------------------------------------------------------------------

void VkPbrMaterials::clear()
{
    m_loaded = false;
    m_schemaVersion = 0;
    m_defaultFamilyId = kPbrDefaultFamilyId;
    m_families.clear();
    m_familyNameToId.clear();
    m_curatedOverrides.clear();
    m_curatedExact.clear();
    m_curatedAc.clear();
    m_tokenIndex.clear();
    m_compoundRules.clear();
    m_tagHints.clear();
    m_pixelProgramRules.clear();
    clearClassificationCache();
}

bool VkPbrMaterials::loadFromFile(const std::filesystem::path& path, std::string* outError)
{
    std::ifstream in(path, std::ios::binary);
    if (!in)
    {
        setError(outError, "Failed to open PBR materials JSON: " + path.string());
        return false;
    }
    std::ostringstream ss;
    ss << in.rdbuf();
    if (!in.good() && !in.eof())
    {
        setError(outError, "Failed to read PBR materials JSON: " + path.string());
        return false;
    }
    return loadFromJson(ss.str(), outError);
}

bool VkPbrMaterials::loadFromJson(std::string_view jsonText, std::string* outError)
{
    JsonValue root;
    std::string parseErr;
    JsonParser parser(jsonText);
    if (!parser.parse(root, parseErr))
    {
        setError(outError, "JSON parse error: " + parseErr);
        return false;
    }
    if (!root.isObject())
    {
        setError(outError, "Root JSON value must be an object");
        return false;
    }

    uint32_t schemaVersion = 0;
    if (const JsonValue* sv = root.find("schema_version"); sv && sv->isNumber())
    {
        const double d = sv->asNumber();
        if (d < 0.0 || d > static_cast<double>(UINT32_MAX))
        {
            setError(outError, "Invalid schema_version");
            return false;
        }
        schemaVersion = static_cast<uint32_t>(d);
    }

    const JsonValue* familiesVal = root.find("families");
    if (!familiesVal || !familiesVal->isObject() || familiesVal->asObject().empty())
    {
        setError(outError, "Missing or empty 'families' object");
        return false;
    }

    // Parse families and map IDs contiguously
    std::vector<PbrMaterialFamily> parsedFamilies;
    std::unordered_map<std::string, uint32_t> nameToId;
    uint32_t maxId = 0;

    for (const auto& [famKey, famObj] : familiesVal->asObject())
    {
        if (!famObj.isObject())
        {
            setError(outError, "Family '" + famKey + "' must be an object");
            return false;
        }

        const JsonValue* idVal = famObj.find("id");
        if (!idVal || !idVal->isNumber())
        {
            setError(outError, "Family '" + famKey + "' missing numeric 'id'");
            return false;
        }
        const double idDouble = idVal->asNumber();
        if (idDouble < 0.0 || idDouble >= static_cast<double>(kPbrMaxFamilyCount) ||
            std::floor(idDouble) != idDouble)
        {
            setError(outError, "Family '" + famKey + "' id out of valid range [0, 255]");
            return false;
        }

        PbrMaterialFamily fam;
        fam.id = static_cast<uint32_t>(idDouble);
        fam.name = famKey;
        if (const JsonValue* dn = famObj.find("display_name"); dn && dn->isString())
            fam.displayName = dn->asString();
        else
            fam.displayName = famKey;

        if (!readFloat(famObj, "roughness", fam.roughness, true, outError))
            return false;

        if (const JsonValue* rr = famObj.find("roughness_range"))
        {
            if (!rr->isArray() || rr->asArray().size() != 2 ||
                !rr->asArray()[0].isNumber() || !rr->asArray()[1].isNumber())
            {
                setError(outError, "Family '" + famKey + "' roughness_range must be [min, max]");
                return false;
            }
            fam.roughnessMin = static_cast<float>(rr->asArray()[0].asNumber());
            fam.roughnessMax = static_cast<float>(rr->asArray()[1].asNumber());
        }
        else
        {
            fam.roughnessMin = fam.roughness;
            fam.roughnessMax = fam.roughness;
        }

        if (!readFloat(famObj, "metallic", fam.metallic, true, outError) ||
            !readFloat(famObj, "F0", fam.f0, true, outError) ||
            !readBool(famObj, "F0_from_albedo", fam.f0FromAlbedo, outError) ||
            !readFloat(famObj, "sss", fam.sss, false, outError) ||
            !readFloat(famObj, "coat", fam.coat, false, outError) ||
            !readFloat(famObj, "clearCoatRoughness", fam.clearCoatRoughness, false, outError) ||
            !readFloat(famObj, "sheen", fam.sheen, false, outError) ||
            !readFloat(famObj, "sheenRoughness", fam.sheenRoughness, false, outError) ||
            !readFloat(famObj, "anisotropy", fam.anisotropy, false, outError) ||
            !readFloat(famObj, "ior", fam.ior, false, outError) ||
            !readFloat(famObj, "thinFilmWeight", fam.thinFilmWeight, false, outError) ||
            !readFloat(famObj, "thinFilmThicknessNm", fam.thinFilmThicknessNm, false, outError) ||
            !readFloat(famObj, "thinFilmIOR", fam.thinFilmIOR, false, outError) ||
            !readFloat(famObj, "emissiveScale", fam.emissiveScale, false, outError) ||
            !readBool(famObj, "specMapInvertToRoughness", fam.specMapInvertToRoughness, outError) ||
            !readBool(famObj, "alphaCutout", fam.alphaCutout, outError))
        {
            return false;
        }

        if (const JsonValue* sr = famObj.find("sss_radius_rgb"))
        {
            if (!sr->isArray() || sr->asArray().size() != 3 ||
                !sr->asArray()[0].isNumber() || !sr->asArray()[1].isNumber() || !sr->asArray()[2].isNumber())
            {
                setError(outError, "Family '" + famKey + "' sss_radius_rgb must be [r, g, b]");
                return false;
            }
            fam.sssRadiusRgb[0] = static_cast<float>(sr->asArray()[0].asNumber());
            fam.sssRadiusRgb[1] = static_cast<float>(sr->asArray()[1].asNumber());
            fam.sssRadiusRgb[2] = static_cast<float>(sr->asArray()[2].asNumber());
        }

        if (const JsonValue* bm = famObj.find("blendModeHint"); bm && bm->isString())
        {
            if (!parseBlendMode(bm->asString(), fam.blendMode))
            {
                setError(outError, "Family '" + famKey + "' unknown blendModeHint '" + bm->asString() + "'");
                return false;
            }
        }
        if (const JsonValue* nt = famObj.find("notes"); nt && nt->isString())
            fam.notes = nt->asString();

        if (!validateFamily(fam, outError))
            return false;

        maxId = std::max(maxId, fam.id);
        parsedFamilies.push_back(std::move(fam));
    }

    std::vector<PbrMaterialFamily> orderedFamilies(static_cast<std::size_t>(maxId) + 1u);
    std::vector<bool> seenId(static_cast<std::size_t>(maxId) + 1u, false);
    for (auto& fam : parsedFamilies)
    {
        if (seenId[fam.id])
        {
            setError(outError, "Duplicate family id " + std::to_string(fam.id));
            return false;
        }
        seenId[fam.id] = true;
        nameToId[toLowerAscii(fam.name)] = fam.id;
        nameToId[toLowerAscii(fam.displayName)] = fam.id;
        orderedFamilies[fam.id] = std::move(fam);
    }
    for (std::size_t i = 0; i < seenId.size(); ++i)
    {
        if (!seenId[i])
        {
            setError(outError, "Non-contiguous family table: missing id " + std::to_string(i));
            return false;
        }
    }

    // Parse family_aliases
    if (const JsonValue* aliases = root.find("family_aliases"); aliases && aliases->isObject())
    {
        for (const auto& [aliasKey, targetVal] : aliases->asObject())
        {
            if (!targetVal.isString())
                continue;
            const auto it = nameToId.find(toLowerAscii(targetVal.asString()));
            if (it == nameToId.end())
            {
                setError(outError, "family_aliases entry '" + aliasKey + "' targets unknown family '" + targetVal.asString() + "'");
                return false;
            }
            nameToId[toLowerAscii(aliasKey)] = it->second;
        }
    }

    const auto defIt = nameToId.find("default_dielectric");
    if (defIt == nameToId.end())
    {
        setError(outError, "Missing required 'default_dielectric' family");
        return false;
    }
    const uint32_t defaultId = defIt->second;

    // Parse curated_overrides
    std::vector<PbrCuratedOverride> curated;
    std::unordered_map<std::string, std::size_t> curatedExact;
    if (const JsonValue* coVal = root.find("curated_overrides"); coVal && coVal->isObject())
    {
        curated.reserve(coVal->asObject().size());
        for (const auto& [stemKey, ovObj] : coVal->asObject())
        {
            if (!ovObj.isObject())
            {
                setError(outError, "curated_overrides['" + stemKey + "'] must be an object");
                return false;
            }
            PbrCuratedOverride ov;
            ov.key = toLowerAscii(stemKey);
            ov.familyId = defaultId;

            if (const JsonValue* famVal = ovObj.find("family"); famVal && famVal->isString())
            {
                const auto fit = nameToId.find(toLowerAscii(famVal->asString()));
                if (fit == nameToId.end())
                {
                    setError(outError, "curated_overrides['" + stemKey + "'] unknown family '" + famVal->asString() + "'");
                    return false;
                }
                ov.familyId = fit->second;
            }

            if (!readOptFloat(ovObj, "roughness", ov.roughness, outError) ||
                !readOptFloat(ovObj, "metallic", ov.metallic, outError) ||
                !readOptFloat(ovObj, "F0", ov.f0, outError) ||
                !readOptFloat(ovObj, "sss", ov.sss, outError) ||
                !readOptFloat(ovObj, "coat", ov.coat, outError) ||
                !readOptFloat(ovObj, "clearCoatRoughness", ov.clearCoatRoughness, outError) ||
                !readOptFloat(ovObj, "sheen", ov.sheen, outError) ||
                !readOptFloat(ovObj, "sheenRoughness", ov.sheenRoughness, outError) ||
                !readOptFloat(ovObj, "anisotropy", ov.anisotropy, outError) ||
                !readOptFloat(ovObj, "thinFilmWeight", ov.thinFilmWeight, outError) ||
                !readOptFloat(ovObj, "thinFilmThicknessNm", ov.thinFilmThicknessNm, outError) ||
                !readOptFloat(ovObj, "thinFilmIOR", ov.thinFilmIOR, outError) ||
                !readOptFloat(ovObj, "emissiveScale", ov.emissiveScale, outError) ||
                !readOptBool(ovObj, "alphaCutout", ov.alphaCutout, outError))
            {
                return false;
            }

            if (const JsonValue* bm = ovObj.find("blendModeHint"); bm && bm->isString())
            {
                PbrBlendMode parsedMode = PbrBlendMode::Opaque;
                if (!parseBlendMode(bm->asString(), parsedMode))
                {
                    setError(outError, "curated_overrides['" + stemKey + "'] invalid blendModeHint");
                    return false;
                }
                ov.blendMode = parsedMode;
            }

            const std::size_t idx = curated.size();
            curatedExact[ov.key] = idx;
            curated.push_back(std::move(ov));
        }
    }

    // Parse swg_shader_tag_hints
    std::unordered_map<std::string, PbrShaderTagHint> tagHints;
    if (const JsonValue* thVal = root.find("swg_shader_tag_hints"); thVal && thVal->isObject())
    {
        for (const auto& [tagKey, hintObj] : thVal->asObject())
        {
            if (!hintObj.isObject())
                continue;
            PbrShaderTagHint hint;
            hint.tag = toUpperAscii(tagKey);
            if (const JsonValue* r = hintObj.find("role"); r && r->isString())
                hint.role = r->asString();
            if (!readOptBool(hintObj, "linearize", hint.linearize, outError) ||
                !readOptBool(hintObj, "dxt5nm", hint.dxt5nm, outError) ||
                !readOptBool(hintObj, "roughness_from_inverted_luminance", hint.roughnessFromInvertedLuminance, outError) ||
                !readOptFloat(hintObj, "emissiveScale", hint.emissiveScale, outError) ||
                !readOptFloat(hintObj, "roughness_delta", hint.roughnessDelta, outError) ||
                !readOptFloat(hintObj, "coat_bias", hint.coatBias, outError) ||
                !readOptFloat(hintObj, "thinFilmWeight", hint.thinFilmWeight, outError))
            {
                return false;
            }
            if (const JsonValue* fb = hintObj.find("family_bias"); fb && fb->isString())
            {
                const auto fit = nameToId.find(toLowerAscii(fb->asString()));
                if (fit != nameToId.end())
                    hint.familyBiasId = fit->second;
            }
            tagHints[hint.tag] = std::move(hint);
        }
    }

    // Parse pixel_program_rules
    std::vector<PbrPixelProgramRule> pprogRules;
    if (const JsonValue* ppVal = root.find("pixel_program_rules"); ppVal && ppVal->isArray())
    {
        for (const auto& ruleObj : ppVal->asArray())
        {
            if (!ruleObj.isObject())
                continue;
            const JsonValue* c = ruleObj.find("contains");
            if (!c || !c->isString() || c->asString().empty())
                continue;

            PbrPixelProgramRule rule;
            rule.contains = toLowerAscii(c->asString());
            if (!readOptFloat(ruleObj, "emissiveScale", rule.emissiveScale, outError) ||
                !readOptBool(ruleObj, "bloom", rule.bloom, outError) ||
                !readOptFloat(ruleObj, "roughness_delta", rule.roughnessDelta, outError) ||
                !readOptFloat(ruleObj, "coat_bias", rule.coatBias, outError) ||
                !readOptFloat(ruleObj, "anisotropy_bias", rule.anisotropyBias, outError) ||
                !readOptBool(ruleObj, "use_spec_map_roughness", rule.useSpecMapRoughness, outError) ||
                !readOptBool(ruleObj, "alphaCutout", rule.alphaCutout, outError))
            {
                return false;
            }
            if (const JsonValue* bm = ruleObj.find("blendModeHint"); bm && bm->isString())
            {
                PbrBlendMode parsedMode = PbrBlendMode::Opaque;
                if (parseBlendMode(bm->asString(), parsedMode))
                    rule.blendMode = parsedMode;
            }
            pprogRules.push_back(std::move(rule));
        }
    }

    // Commit parsed state before compiling lookup indices
    clear();
    m_schemaVersion = schemaVersion;
    m_defaultFamilyId = defaultId;
    m_families = std::move(orderedFamilies);
    m_familyNameToId = std::move(nameToId);
    m_curatedOverrides = std::move(curated);
    m_curatedExact = std::move(curatedExact);
    m_tagHints = std::move(tagHints);
    m_pixelProgramRules = std::move(pprogRules);

    buildCuratedAutomaton();

    // Parse & index pattern_rules into O(1) token hash table + compound rules
    if (const JsonValue* prVal = root.find("pattern_rules"); prVal && prVal->isArray())
    {
        struct RawRule
        {
            int32_t priority = 0;
            uint32_t familyId = 0;
            std::string regex;
            std::size_t order = 0;
        };
        std::vector<RawRule> rawRules;
        rawRules.reserve(prVal->asArray().size());

        std::size_t order = 0;
        for (const auto& ruleObj : prVal->asArray())
        {
            if (!ruleObj.isObject())
                continue;
            const JsonValue* prioVal = ruleObj.find("priority");
            const JsonValue* famVal = ruleObj.find("family");
            const JsonValue* rxVal = ruleObj.find("regex");
            if (!prioVal || !prioVal->isNumber() || !famVal || !famVal->isString() || !rxVal || !rxVal->isString())
            {
                clear();
                setError(outError, "Invalid entry in pattern_rules");
                return false;
            }
            const auto fit = m_familyNameToId.find(toLowerAscii(famVal->asString()));
            if (fit == m_familyNameToId.end())
            {
                clear();
                setError(outError, "pattern_rules references unknown family '" + famVal->asString() + "'");
                return false;
            }
            rawRules.push_back(RawRule{
                static_cast<int32_t>(prioVal->asNumber()),
                fit->second,
                rxVal->asString(),
                order++});
        }

        std::stable_sort(rawRules.begin(), rawRules.end(), [](const RawRule& a, const RawRule& b) {
            return a.priority != b.priority ? (a.priority < b.priority) : (a.order < b.order);
        });

        for (const auto& rr : rawRules)
        {
            std::vector<std::string_view> branches;
            splitTopLevelAlternations(rr.regex, branches);

            for (std::string_view branch : branches)
            {
                stripAffixes(branch);

                // Handle compound species body pattern:
                // (?:hum|twi|...)[a-z0-9_]*_body
                constexpr std::string_view kWildcardMid = ")[a-z0-9_]*_";
                const std::size_t midPos = branch.find(kWildcardMid);
                if (branch.starts_with("(?:") && midPos != std::string_view::npos)
                {
                    const std::string_view prefixGroup = branch.substr(3, midPos - 3);
                    const std::string_view suffixPart = branch.substr(midPos + kWildcardMid.size());
                    CompoundBodyRule comp;
                    comp.priority = rr.priority;
                    comp.familyId = rr.familyId;
                    comp.suffix = toLowerAscii(suffixPart);

                    std::vector<std::string_view> alts;
                    splitTopLevelAlternations(prefixGroup, alts);
                    comp.prefixes.reserve(alts.size());
                    for (std::string_view alt : alts)
                    {
                        std::string p = toLowerAscii(alt);
                        if (!p.empty())
                            comp.prefixes.push_back(std::move(p));
                    }
                    if (!comp.prefixes.empty() && !comp.suffix.empty())
                        m_compoundRules.push_back(std::move(comp));
                    continue;
                }

                // Handle standard token group: (tok1|tok2|...)
                if (branch.starts_with("(?:") && branch.ends_with(")"))
                    branch = branch.substr(3, branch.size() - 4);
                else if (branch.starts_with("(") && branch.ends_with(")"))
                    branch = branch.substr(1, branch.size() - 2);

                std::vector<std::string_view> alts;
                splitTopLevelAlternations(branch, alts);
                std::vector<std::string> expanded;
                for (std::string_view alt : alts)
                {
                    expanded.clear();
                    expandOptionalChars(alt, expanded);
                    for (const std::string& tok : expanded)
                        registerPatternToken(rr.priority, rr.familyId, tok);
                }
            }
        }
    }

    m_loaded = true;
    return true;
}

void VkPbrMaterials::registerPatternToken(int32_t priority, uint32_t familyId, const std::string& token)
{
    auto it = m_tokenIndex.find(token);
    if (it == m_tokenIndex.end() || priority < it->second.priority)
    {
        m_tokenIndex[token] = TokenRuleEntry{priority, familyId, token};
    }
}

void VkPbrMaterials::buildCuratedAutomaton()
{
    m_curatedAc.clear();
    m_curatedAc.emplace_back(); // root node 0

    for (std::size_t ovIdx = 0; ovIdx < m_curatedOverrides.size(); ++ovIdx)
    {
        const std::string& key = m_curatedOverrides[ovIdx].key;
        if (key.empty())
            continue;
        int32_t state = 0;
        for (unsigned char c : key)
        {
            if (c >= 128u)
                continue;
            if (m_curatedAc[static_cast<std::size_t>(state)].next[c] == -1)
            {
                const int32_t newIdx = static_cast<int32_t>(m_curatedAc.size());
                m_curatedAc[static_cast<std::size_t>(state)].next[c] = newIdx;
                m_curatedAc.emplace_back();
            }
            state = m_curatedAc[static_cast<std::size_t>(state)].next[c];
        }
        auto& endNode = m_curatedAc[static_cast<std::size_t>(state)];
        if (endNode.bestOverrideIdx == -1 || key.size() > endNode.bestOverrideLen)
        {
            endNode.bestOverrideIdx = static_cast<int32_t>(ovIdx);
            endNode.bestOverrideLen = key.size();
        }
    }

    // BFS to build failure links & propagate longest match
    std::queue<int32_t> q;
    for (std::size_t c = 0; c < 128u; ++c)
    {
        const int32_t nxt = m_curatedAc[0].next[c];
        if (nxt != -1)
        {
            m_curatedAc[static_cast<std::size_t>(nxt)].fail = 0;
            q.push(nxt);
        }
        else
        {
            m_curatedAc[0].next[c] = 0;
        }
    }

    while (!q.empty())
    {
        const int32_t u = q.front();
        q.pop();

        for (std::size_t c = 0; c < 128u; ++c)
        {
            const int32_t v = m_curatedAc[static_cast<std::size_t>(u)].next[c];
            if (v != -1)
            {
                const int32_t f = m_curatedAc[static_cast<std::size_t>(m_curatedAc[static_cast<std::size_t>(u)].fail)].next[c];
                m_curatedAc[static_cast<std::size_t>(v)].fail = f;
                const auto& failNode = m_curatedAc[static_cast<std::size_t>(f)];
                auto& vNode = m_curatedAc[static_cast<std::size_t>(v)];
                if (failNode.bestOverrideIdx != -1 &&
                    (vNode.bestOverrideIdx == -1 || failNode.bestOverrideLen > vNode.bestOverrideLen))
                {
                    vNode.bestOverrideIdx = failNode.bestOverrideIdx;
                    vNode.bestOverrideLen = failNode.bestOverrideLen;
                }
                q.push(v);
            }
            else
            {
                m_curatedAc[static_cast<std::size_t>(u)].next[c] =
                    m_curatedAc[static_cast<std::size_t>(m_curatedAc[static_cast<std::size_t>(u)].fail)].next[c];
            }
        }
    }
}

const PbrMaterialFamily& VkPbrMaterials::family(uint32_t id) const noexcept
{
    if (m_families.empty())
        return fallbackStaticFamily();
    if (id < m_families.size())
        return m_families[id];
    if (m_defaultFamilyId < m_families.size())
        return m_families[m_defaultFamilyId];
    return m_families[0];
}

const PbrMaterialFamily* VkPbrMaterials::findFamily(std::string_view nameOrAlias) const noexcept
{
    if (m_families.empty())
        return nullptr;
    const auto it = m_familyNameToId.find(toLowerAscii(nameOrAlias));
    if (it == m_familyNameToId.end() || it->second >= m_families.size())
        return nullptr;
    return &m_families[it->second];
}

uint32_t VkPbrMaterials::familyIdOrDefault(std::string_view nameOrAlias) const noexcept
{
    const PbrMaterialFamily* fam = findFamily(nameOrAlias);
    return fam ? fam->id : m_defaultFamilyId;
}

const PbrShaderTagHint* VkPbrMaterials::findShaderTagHint(std::string_view tag) const noexcept
{
    const auto it = m_tagHints.find(toUpperAscii(tag));
    return (it != m_tagHints.end()) ? &it->second : nullptr;
}

VkPbrMaterials::CachedStemClassification VkPbrMaterials::computeStemBase(
    std::string_view rawLower,
    std::string_view baseStem) const
{
    CachedStemClassification res;
    res.familyId = m_defaultFamilyId;
    res.method = PbrMatchMethod::Fallback;
    res.matchedRulePriority = -1;
    res.overrideIndex = -1;
    if (m_defaultFamilyId < m_families.size())
        res.matchedKey = m_families[m_defaultFamilyId].name;

    // 1a. Curated exact override match (O(1) hash lookup)
    if (const auto exactIt = m_curatedExact.find(std::string(baseStem)); exactIt != m_curatedExact.end())
    {
        const auto& ov = m_curatedOverrides[exactIt->second];
        res.familyId = ov.familyId;
        res.method = PbrMatchMethod::CuratedExact;
        res.matchedRulePriority = 0;
        res.overrideIndex = static_cast<int32_t>(exactIt->second);
        res.matchedKey = ov.key;
        return res;
    }

    // 1b. Curated substring override match (O(len) Aho-Corasick, longest match wins)
    if (!m_curatedAc.empty() && !m_curatedOverrides.empty())
    {
        int32_t state = 0;
        int32_t bestIdx = -1;
        std::size_t bestLen = 0;
        for (unsigned char c : baseStem)
        {
            if (c >= 128u)
            {
                state = 0;
                continue;
            }
            state = m_curatedAc[static_cast<std::size_t>(state)].next[c];
            const auto& node = m_curatedAc[static_cast<std::size_t>(state)];
            if (node.bestOverrideIdx != -1)
            {
                if (bestIdx == -1 || node.bestOverrideLen > bestLen ||
                    (node.bestOverrideLen == bestLen && node.bestOverrideIdx < bestIdx))
                {
                    bestIdx = node.bestOverrideIdx;
                    bestLen = node.bestOverrideLen;
                }
            }
        }
        if (bestIdx != -1)
        {
            const auto& ov = m_curatedOverrides[static_cast<std::size_t>(bestIdx)];
            res.familyId = ov.familyId;
            res.method = PbrMatchMethod::CuratedSubstring;
            res.matchedRulePriority = 0;
            res.overrideIndex = bestIdx;
            res.matchedKey = ov.key;
            return res;
        }
    }

    // 3. Tokenized pattern rules (O(tokens in stem), lowest priority number wins)
    std::vector<std::string_view> segments;
    segments.reserve(12);
    std::size_t start = 0;
    for (std::size_t i = 0; i <= rawLower.size(); ++i)
    {
        if (i == rawLower.size() || isSeparator(rawLower[i]))
        {
            if (i > start)
                segments.push_back(rawLower.substr(start, i - start));
            start = i + 1;
        }
    }

    int32_t bestPriority = std::numeric_limits<int32_t>::max();
    const TokenRuleEntry* bestTokenHit = nullptr;
    uint32_t bestFamilyId = m_defaultFamilyId;
    std::string_view bestCompKey;

    auto probeToken = [&](std::string_view tok) {
        if (tok.empty())
            return;
        const auto it = m_tokenIndex.find(std::string(tok));
        if (it != m_tokenIndex.end() && it->second.priority < bestPriority)
        {
            bestPriority = it->second.priority;
            bestTokenHit = &it->second;
            bestFamilyId = it->second.familyId;
            bestCompKey = it->second.token;
        }
    };

    std::string pairBuf;
    pairBuf.reserve(64);

    for (std::size_t i = 0; i < segments.size(); ++i)
    {
        const std::string_view seg = segments[i];
        probeToken(seg);

        const std::string_view trimmed = trimTrailingDigits(seg);
        if (trimmed.size() != seg.size())
            probeToken(trimmed);

        if (i + 1 < segments.size())
        {
            const std::string_view nextSeg = segments[i + 1];
            pairBuf.assign(seg);
            pairBuf.push_back('_');
            pairBuf.append(nextSeg);
            probeToken(pairBuf);

            const std::string_view nextTrimmed = trimTrailingDigits(nextSeg);
            if (nextTrimmed.size() != nextSeg.size())
            {
                pairBuf.assign(seg);
                pairBuf.push_back('_');
                pairBuf.append(nextTrimmed);
                probeToken(pairBuf);
            }
        }
    }

    // Check compound species _body rules (e.g. abyssin_body -> skin)
    for (const auto& comp : m_compoundRules)
    {
        if (comp.priority >= bestPriority)
            continue;
        for (std::size_t i = 1; i < segments.size(); ++i)
        {
            const std::string_view seg = segments[i];
            const std::string_view trimmed = trimTrailingDigits(seg);
            if (seg != comp.suffix && trimmed != comp.suffix)
                continue;
            bool matchedPrefix = false;
            for (std::size_t j = 0; j < i && !matchedPrefix; ++j)
            {
                for (const std::string& pfx : comp.prefixes)
                {
                    if (segments[j].starts_with(pfx))
                    {
                        matchedPrefix = true;
                        break;
                    }
                }
            }
            if (matchedPrefix)
            {
                bestPriority = comp.priority;
                bestTokenHit = nullptr;
                bestFamilyId = comp.familyId;
                bestCompKey = comp.suffix;
                break;
            }
        }
    }

    if (bestPriority != std::numeric_limits<int32_t>::max())
    {
        res.familyId = bestFamilyId;
        res.method = PbrMatchMethod::Pattern;
        res.matchedRulePriority = bestPriority;
        res.matchedKey = bestTokenHit ? std::string_view(bestTokenHit->token) : bestCompKey;
    }

    return res;
}

VkPbrMaterials::CachedStemClassification VkPbrMaterials::classifyStemBase(std::string_view stem) const
{
    const std::string rawLower = toLowerAscii(stem);
    {
        std::lock_guard<std::mutex> lock(m_cacheMutex);
        if (const auto it = m_stemCache.find(rawLower); it != m_stemCache.end())
            return it->second;
    }

    const std::string_view baseStem = extractBaseStem(rawLower);
    const CachedStemClassification computed = computeStemBase(rawLower, baseStem);

    {
        std::lock_guard<std::mutex> lock(m_cacheMutex);
        if (m_stemCache.size() >= kPbrDefaultStemCacheCapacity)
            m_stemCache.clear();
        m_stemCache.emplace(rawLower, computed);
    }

    return computed;
}

uint32_t VkPbrMaterials::classifyFamilyId(std::string_view stem) const
{
    if (!m_loaded || m_families.empty())
        return kPbrDefaultFamilyId;
    return classifyStemBase(stem).familyId;
}

void VkPbrMaterials::applyCuratedOverride(PbrMaterialGpuEntry& entry, const PbrCuratedOverride& ov) const noexcept
{
    uint32_t flags = entry.flags() | kPbrFlagIsOverride;
    PbrBlendMode blendMode = entry.blendMode();

    if (ov.roughness.has_value())
    {
        entry.roughness = std::clamp(*ov.roughness, kPbrMinRoughness, 1.0f);
        entry.roughnessMin = std::min(entry.roughnessMin, entry.roughness);
        entry.roughnessMax = std::max(entry.roughnessMax, entry.roughness);
    }
    if (ov.metallic.has_value())
        entry.metallic = std::clamp(*ov.metallic, 0.0f, 1.0f);
    if (ov.f0.has_value())
        entry.specularDielectric = std::clamp(*ov.f0, 0.0f, 1.0f);
    if (ov.sss.has_value())
    {
        entry.sss = std::clamp(*ov.sss, 0.0f, 1.0f);
        if (entry.sss > 0.0f)
            flags |= kPbrFlagHasSss;
        else
            flags &= ~kPbrFlagHasSss;
    }
    if (ov.coat.has_value())
        entry.clearCoat = std::clamp(*ov.coat, 0.0f, 1.0f);
    if (ov.clearCoatRoughness.has_value())
        entry.clearCoatRoughness = std::clamp(*ov.clearCoatRoughness, kPbrMinRoughness, 1.0f);
    if (ov.sheen.has_value())
        entry.sheen = std::clamp(*ov.sheen, 0.0f, 1.0f);
    if (ov.sheenRoughness.has_value())
        entry.sheenRoughness = std::clamp(*ov.sheenRoughness, kPbrMinSheenRoughness, 1.0f);
    if (ov.anisotropy.has_value())
        entry.anisotropy = std::clamp(*ov.anisotropy, -kPbrMaxAnisotropy, kPbrMaxAnisotropy);
    if (ov.thinFilmWeight.has_value())
    {
        entry.thinFilmWeight = std::clamp(*ov.thinFilmWeight, 0.0f, 1.0f);
        if (entry.thinFilmWeight > 0.0f && entry.thinFilmThicknessNm <= 0.0f)
            entry.thinFilmThicknessNm = kPbrDefaultThinFilmThicknessNm;
    }
    if (ov.thinFilmThicknessNm.has_value())
        entry.thinFilmThicknessNm = std::max(*ov.thinFilmThicknessNm, 0.0f);
    if (ov.thinFilmIOR.has_value())
        entry.thinFilmIOR = std::max(*ov.thinFilmIOR, 1.0f);
    if (ov.emissiveScale.has_value())
        entry.emissiveScale = std::max(*ov.emissiveScale, 0.0f);
    if (ov.alphaCutout.has_value())
    {
        if (*ov.alphaCutout)
            flags |= kPbrFlagAlphaCutout;
        else
            flags &= ~kPbrFlagAlphaCutout;
    }
    if (ov.blendMode.has_value())
        blendMode = *ov.blendMode;

    entry.packedMeta = PbrMaterialGpuEntry::packMeta(ov.familyId, flags, blendMode);
}

void VkPbrMaterials::applyShaderModifiers(
    PbrMaterialGpuEntry& entry,
    uint32_t& inOutFamilyId,
    PbrMatchMethod baseMethod,
    std::span<const std::string_view> shaderTags,
    std::string_view pixelProgram) const
{
    uint32_t flags = entry.flags();
    PbrBlendMode blendMode = entry.blendMode();

    // Apply SWG shader tag hints (e.g. EMIS, GLOW, DIRT, ENVM, IRID)
    // Pass 1: resolve fallback family_bias before applying numeric modifiers so tag order never drops earlier hints.
    if (baseMethod == PbrMatchMethod::Fallback)
    {
        for (std::string_view rawTag : shaderTags)
        {
            const auto it = m_tagHints.find(toUpperAscii(rawTag));
            if (it != m_tagHints.end() && it->second.familyBiasId.has_value())
            {
                inOutFamilyId = *it->second.familyBiasId;
                entry = toGpuEntry(family(inOutFamilyId));
                flags = entry.flags();
                blendMode = entry.blendMode();
                baseMethod = PbrMatchMethod::Pattern;
                break;
            }
        }
    }

    // Pass 2: apply additive/override shader tag modifiers.
    for (std::string_view rawTag : shaderTags)
    {
        const auto it = m_tagHints.find(toUpperAscii(rawTag));
        if (it == m_tagHints.end())
            continue;
        const PbrShaderTagHint& hint = it->second;
        if (hint.emissiveScale.has_value())
            entry.emissiveScale = std::max(entry.emissiveScale, std::max(*hint.emissiveScale, 0.0f));
        if (hint.roughnessDelta.has_value())
        {
            entry.roughness = std::clamp(entry.roughness + *hint.roughnessDelta, kPbrMinRoughness, 1.0f);
            entry.roughnessMin = std::min(entry.roughnessMin, entry.roughness);
            entry.roughnessMax = std::max(entry.roughnessMax, entry.roughness);
        }
        if (hint.coatBias.has_value())
            entry.clearCoat = std::clamp(entry.clearCoat + *hint.coatBias, 0.0f, 1.0f);
        if (hint.thinFilmWeight.has_value())
        {
            entry.thinFilmWeight = std::max(entry.thinFilmWeight, std::clamp(*hint.thinFilmWeight, 0.0f, 1.0f));
            if (entry.thinFilmWeight > 0.0f && entry.thinFilmThicknessNm <= 0.0f)
                entry.thinFilmThicknessNm = kPbrDefaultThinFilmThicknessNm;
        }
    }

    // Apply pixel_program_rules (ordered most-specific first; skip substrings of already-matched rules)
    if (!pixelProgram.empty())
    {
        const std::string pprogLower = toLowerAscii(pixelProgram);
        std::vector<std::string_view> matchedContains;
        for (const auto& rule : m_pixelProgramRules)
        {
            if (pprogLower.find(rule.contains) == std::string::npos)
                continue;
            bool subsumed = false;
            for (std::string_view prev : matchedContains)
            {
                if (prev.find(rule.contains) != std::string_view::npos)
                {
                    subsumed = true;
                    break;
                }
            }
            if (subsumed)
                continue;
            matchedContains.push_back(rule.contains);

            if (rule.emissiveScale.has_value())
                entry.emissiveScale = std::max(entry.emissiveScale, std::max(*rule.emissiveScale, 0.0f));
            if (rule.roughnessDelta.has_value())
            {
                entry.roughness = std::clamp(entry.roughness + *rule.roughnessDelta, kPbrMinRoughness, 1.0f);
                entry.roughnessMin = std::min(entry.roughnessMin, entry.roughness);
                entry.roughnessMax = std::max(entry.roughnessMax, entry.roughness);
            }
            if (rule.coatBias.has_value())
                entry.clearCoat = std::clamp(entry.clearCoat + *rule.coatBias, 0.0f, 1.0f);
            if (rule.anisotropyBias.has_value())
                entry.anisotropy = std::clamp(entry.anisotropy + *rule.anisotropyBias, -kPbrMaxAnisotropy, kPbrMaxAnisotropy);
            if (rule.useSpecMapRoughness.has_value())
            {
                if (*rule.useSpecMapRoughness)
                    flags |= kPbrFlagSpecMapInvertToRoughness;
                else
                    flags &= ~kPbrFlagSpecMapInvertToRoughness;
            }
            if (rule.alphaCutout.has_value())
            {
                if (*rule.alphaCutout)
                    flags |= kPbrFlagAlphaCutout;
                else
                    flags &= ~kPbrFlagAlphaCutout;
            }
            if (rule.blendMode.has_value())
                blendMode = *rule.blendMode;
        }
    }

    entry.packedMeta = PbrMaterialGpuEntry::packMeta(inOutFamilyId, flags, blendMode);
}

PbrClassifyResult VkPbrMaterials::classifyStem(
    std::string_view stem,
    std::span<const std::string_view> shaderTags,
    std::string_view pixelProgram) const
{
    PbrClassifyResult result;
    if (!m_loaded || m_families.empty())
    {
        result.resolvedEntry = toGpuEntry(fallbackStaticFamily());
        return result;
    }

    const CachedStemClassification base = classifyStemBase(stem);
    result.familyId = base.familyId;
    result.method = base.method;
    result.matchedRulePriority = base.matchedRulePriority;
    result.matchedKey = base.matchedKey;
    result.resolvedEntry = toGpuEntry(family(base.familyId));

    if (base.overrideIndex >= 0 && static_cast<std::size_t>(base.overrideIndex) < m_curatedOverrides.size())
    {
        applyCuratedOverride(result.resolvedEntry, m_curatedOverrides[static_cast<std::size_t>(base.overrideIndex)]);
    }

    if (!shaderTags.empty() || !pixelProgram.empty())
    {
        applyShaderModifiers(result.resolvedEntry, result.familyId, result.method, shaderTags, pixelProgram);
    }

    return result;
}

PbrMaterialGpuEntry VkPbrMaterials::resolveEntry(
    std::string_view stem,
    std::span<const std::string_view> shaderTags,
    std::string_view pixelProgram) const
{
    return classifyStem(stem, shaderTags, pixelProgram).resolvedEntry;
}

void VkPbrMaterials::clearClassificationCache() const
{
    std::lock_guard<std::mutex> lock(m_cacheMutex);
    m_stemCache.clear();
}

std::size_t VkPbrMaterials::classificationCacheSize() const
{
    std::lock_guard<std::mutex> lock(m_cacheMutex);
    return m_stemCache.size();
}

PbrMaterialGpuEntry VkPbrMaterials::toGpuEntry(const PbrMaterialFamily& fam, uint32_t extraFlags) noexcept
{
    PbrMaterialGpuEntry e;
    e.roughness = std::clamp(fam.roughness, kPbrMinRoughness, 1.0f);
    e.metallic = std::clamp(fam.metallic, 0.0f, 1.0f);
    e.specularDielectric = std::clamp(fam.f0, 0.0f, 1.0f);
    e.anisotropy = std::clamp(fam.anisotropy, -kPbrMaxAnisotropy, kPbrMaxAnisotropy);

    e.clearCoat = std::clamp(fam.coat, 0.0f, 1.0f);
    e.clearCoatRoughness = std::clamp(fam.clearCoatRoughness, kPbrMinRoughness, 1.0f);
    e.sheen = std::clamp(fam.sheen, 0.0f, 1.0f);
    e.sheenRoughness = std::clamp(fam.sheenRoughness, kPbrMinSheenRoughness, 1.0f);

    e.thinFilmWeight = std::clamp(fam.thinFilmWeight, 0.0f, 1.0f);
    e.thinFilmThicknessNm = std::max(fam.thinFilmThicknessNm, 0.0f);
    e.thinFilmIOR = std::max(fam.thinFilmIOR, 1.0f);
    e.emissiveScale = std::max(fam.emissiveScale, 0.0f);

    e.sss = std::clamp(fam.sss, 0.0f, 1.0f);
    e.roughnessMin = std::clamp(fam.roughnessMin, kPbrMinRoughness, 1.0f);
    e.roughnessMax = std::clamp(std::max(fam.roughnessMax, e.roughnessMin), kPbrMinRoughness, 1.0f);

    uint32_t flags = extraFlags & kPbrMetaFlagsMask;
    if (fam.f0FromAlbedo)
        flags |= kPbrFlagF0FromAlbedo;
    if (fam.specMapInvertToRoughness)
        flags |= kPbrFlagSpecMapInvertToRoughness;
    if (fam.alphaCutout)
        flags |= kPbrFlagAlphaCutout;
    if (e.sss > 0.0f)
        flags |= kPbrFlagHasSss;

    e.packedMeta = PbrMaterialGpuEntry::packMeta(fam.id, flags, fam.blendMode);
    return e;
}

std::vector<PbrMaterialGpuEntry> VkPbrMaterials::buildGpuTable() const
{
    std::vector<PbrMaterialGpuEntry> table;
    buildGpuTable(table);
    return table;
}

bool VkPbrMaterials::buildGpuTable(std::vector<PbrMaterialGpuEntry>& outTable) const
{
    outTable.clear();
    if (!m_loaded || m_families.empty())
        return false;
    outTable.reserve(m_families.size());
    for (const auto& fam : m_families)
        outTable.push_back(toGpuEntry(fam));
    return true;
}

bool VkPbrMaterials::validateGpuEntry(const PbrMaterialGpuEntry& entry, std::string* outError) noexcept
{
    const auto isFinite = [](float v) noexcept { return std::isfinite(v); };

    if (!isFinite(entry.roughness) || !isFinite(entry.metallic) ||
        !isFinite(entry.specularDielectric) || !isFinite(entry.anisotropy) ||
        !isFinite(entry.clearCoat) || !isFinite(entry.clearCoatRoughness) ||
        !isFinite(entry.sheen) || !isFinite(entry.sheenRoughness) ||
        !isFinite(entry.thinFilmWeight) || !isFinite(entry.thinFilmThicknessNm) ||
        !isFinite(entry.thinFilmIOR) || !isFinite(entry.emissiveScale) ||
        !isFinite(entry.sss) || !isFinite(entry.roughnessMin) || !isFinite(entry.roughnessMax))
    {
        setError(outError, "PbrMaterialGpuEntry contains NaN or Inf");
        return false;
    }

    if (entry.roughness < kPbrMinRoughness || entry.roughness > 1.0f ||
        entry.roughnessMin < kPbrMinRoughness || entry.roughnessMax > 1.0f ||
        entry.roughnessMin > entry.roughnessMax)
    {
        setError(outError, "PbrMaterialGpuEntry roughness out of valid range");
        return false;
    }
    if (entry.metallic < 0.0f || entry.metallic > 1.0f)
    {
        setError(outError, "PbrMaterialGpuEntry metallic out of [0, 1]");
        return false;
    }
    if (entry.specularDielectric < 0.0f || entry.specularDielectric > 1.0f)
    {
        setError(outError, "PbrMaterialGpuEntry specularDielectric (F0) out of [0, 1]");
        return false;
    }
    if (entry.anisotropy < -kPbrMaxAnisotropy || entry.anisotropy > kPbrMaxAnisotropy)
    {
        setError(outError, "PbrMaterialGpuEntry anisotropy out of [-0.95, 0.95]");
        return false;
    }
    if (entry.clearCoat < 0.0f || entry.clearCoat > 1.0f ||
        entry.clearCoatRoughness < kPbrMinRoughness || entry.clearCoatRoughness > 1.0f)
    {
        setError(outError, "PbrMaterialGpuEntry clearCoat out of valid range");
        return false;
    }
    if (entry.sheen < 0.0f || entry.sheen > 1.0f ||
        entry.sheenRoughness < kPbrMinSheenRoughness || entry.sheenRoughness > 1.0f)
    {
        setError(outError, "PbrMaterialGpuEntry sheen out of valid range");
        return false;
    }
    if (entry.thinFilmWeight < 0.0f || entry.thinFilmWeight > 1.0f ||
        entry.thinFilmThicknessNm < 0.0f || entry.thinFilmIOR < 1.0f)
    {
        setError(outError, "PbrMaterialGpuEntry thin-film out of valid range");
        return false;
    }
    if (entry.emissiveScale < 0.0f || entry.sss < 0.0f || entry.sss > 1.0f)
    {
        setError(outError, "PbrMaterialGpuEntry emissiveScale or sss out of valid range");
        return false;
    }

    return true;
}

bool VkPbrMaterials::validateGpuTable(std::span<const PbrMaterialGpuEntry> table, std::string* outError)
{
    if (table.empty())
    {
        setError(outError, "GPU material table is empty");
        return false;
    }
    for (std::size_t i = 0; i < table.size(); ++i)
    {
        std::string entryErr;
        if (!validateGpuEntry(table[i], &entryErr))
        {
            setError(outError, "Entry[" + std::to_string(i) + "]: " + entryErr);
            return false;
        }
        if (table[i].familyId() != static_cast<uint32_t>(i))
        {
            setError(outError, "Entry[" + std::to_string(i) + "]: familyId mismatch (" +
                                   std::to_string(table[i].familyId()) + ")");
            return false;
        }
    }
    return true;
}

bool VkPbrMaterials::uploadToSsbo(
    const VulkanDispatch& dispatch,
    VkPhysicalDevice physicalDevice,
    VkDevice device,
    PbrSsboBuffer& outSsbo,
    std::string* outError) const
{
    std::vector<PbrMaterialGpuEntry> table;
    if (!buildGpuTable(table))
    {
        setError(outError, "Cannot upload SSBO: PBR material table not loaded");
        return false;
    }
    return uploadToSsbo(dispatch, physicalDevice, device, table, outSsbo, outError);
}

bool VkPbrMaterials::uploadToSsbo(
    const VulkanDispatch& dispatch,
    VkPhysicalDevice physicalDevice,
    VkDevice device,
    std::span<const PbrMaterialGpuEntry> entries,
    PbrSsboBuffer& outSsbo,
    std::string* outError)
{
    outSsbo = {};

    if (physicalDevice == VK_NULL_HANDLE || device == VK_NULL_HANDLE)
    {
        setError(outError, "uploadToSsbo: invalid Vulkan device handles");
        return false;
    }
    if (!validateGpuTable(entries, outError))
        return false;
    if (!dispatch.vkGetPhysicalDeviceMemoryProperties)
    {
        setError(outError, "uploadToSsbo: vkGetPhysicalDeviceMemoryProperties missing on VulkanDispatch");
        return false;
    }

    SsboVulkanProcs procs;
    procs.load(dispatch, device);
    if (!procs.isComplete())
    {
        setError(outError, "uploadToSsbo: failed to resolve buffer/memory procs via vkGetDeviceProcAddr");
        return false;
    }

    const VkDeviceSize byteSize = static_cast<VkDeviceSize>(entries.size() * sizeof(PbrMaterialGpuEntry));

    VkBufferCreateInfo bci{};
    bci.sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO;
    bci.size = byteSize;
    bci.usage = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT | VK_BUFFER_USAGE_TRANSFER_DST_BIT;
    bci.sharingMode = VK_SHARING_MODE_EXCLUSIVE;

    VkBuffer buffer = VK_NULL_HANDLE;
    if (procs.vkCreateBuffer(device, &bci, nullptr, &buffer) != VK_SUCCESS)
    {
        setError(outError, "uploadToSsbo: vkCreateBuffer failed");
        return false;
    }

    VkMemoryRequirements req{};
    procs.vkGetBufferMemoryRequirements(device, buffer, &req);

    VkPhysicalDeviceMemoryProperties memProps{};
    dispatch.vkGetPhysicalDeviceMemoryProperties(physicalDevice, &memProps);

    bool hostCoherent = true;
    uint32_t memType = selectMemoryType(
        memProps,
        req.memoryTypeBits,
        VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT);
    if (memType == UINT32_MAX)
    {
        hostCoherent = false;
        memType = selectMemoryType(memProps, req.memoryTypeBits, VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT);
    }
    if (memType == UINT32_MAX)
    {
        procs.vkDestroyBuffer(device, buffer, nullptr);
        setError(outError, "uploadToSsbo: no host-visible memory type available");
        return false;
    }

    VkMemoryAllocateInfo mai{};
    mai.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO;
    mai.allocationSize = req.size;
    mai.memoryTypeIndex = memType;

    VkDeviceMemory memory = VK_NULL_HANDLE;
    if (procs.vkAllocateMemory(device, &mai, nullptr, &memory) != VK_SUCCESS)
    {
        procs.vkDestroyBuffer(device, buffer, nullptr);
        setError(outError, "uploadToSsbo: vkAllocateMemory failed");
        return false;
    }

    if (procs.vkBindBufferMemory(device, buffer, memory, 0) != VK_SUCCESS)
    {
        procs.vkDestroyBuffer(device, buffer, nullptr);
        procs.vkFreeMemory(device, memory, nullptr);
        setError(outError, "uploadToSsbo: vkBindBufferMemory failed");
        return false;
    }

    void* mapped = nullptr;
    if (procs.vkMapMemory(device, memory, 0, byteSize, 0, &mapped) != VK_SUCCESS || !mapped)
    {
        procs.vkDestroyBuffer(device, buffer, nullptr);
        procs.vkFreeMemory(device, memory, nullptr);
        setError(outError, "uploadToSsbo: vkMapMemory failed");
        return false;
    }

    std::memcpy(mapped, entries.data(), static_cast<std::size_t>(byteSize));

    if (!hostCoherent && procs.vkFlushMappedMemoryRanges)
    {
        VkMappedMemoryRange range{};
        range.sType = VK_STRUCTURE_TYPE_MAPPED_MEMORY_RANGE;
        range.memory = memory;
        range.offset = 0;
        range.size = VK_WHOLE_SIZE;
        if (procs.vkFlushMappedMemoryRanges(device, 1, &range) != VK_SUCCESS)
        {
            procs.vkUnmapMemory(device, memory);
            procs.vkDestroyBuffer(device, buffer, nullptr);
            procs.vkFreeMemory(device, memory, nullptr);
            setError(outError, "uploadToSsbo: vkFlushMappedMemoryRanges failed");
            return false;
        }
    }

    procs.vkUnmapMemory(device, memory);

    outSsbo.buffer = buffer;
    outSsbo.memory = memory;
    outSsbo.sizeBytes = byteSize;
    outSsbo.entryCount = static_cast<uint32_t>(entries.size());
    outSsbo.hostCoherent = hostCoherent;
    return true;
}

void VkPbrMaterials::destroySsbo(
    const VulkanDispatch& dispatch,
    VkDevice device,
    PbrSsboBuffer& ssbo) noexcept
{
    if (device != VK_NULL_HANDLE && (ssbo.buffer != VK_NULL_HANDLE || ssbo.memory != VK_NULL_HANDLE))
    {
        SsboVulkanProcs procs;
        procs.load(dispatch, device);
        if (ssbo.buffer != VK_NULL_HANDLE && procs.vkDestroyBuffer)
            procs.vkDestroyBuffer(device, ssbo.buffer, nullptr);
        if (ssbo.memory != VK_NULL_HANDLE && procs.vkFreeMemory)
            procs.vkFreeMemory(device, ssbo.memory, nullptr);
    }
    ssbo = {};
}

} // namespace swg::nextgen::gl08
