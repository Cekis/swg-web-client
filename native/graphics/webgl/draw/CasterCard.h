#ifndef AKHD_CASTER_CARD_H
#define AKHD_CASTER_CARD_H
// Browser build only: optional entry points of the WebGL renderer for the sun shadow map.
// The same file is copied into the renderer's draw/ folder. Missing functions stay null.
#if defined(__EMSCRIPTEN__)
class HardwareVertexBuffer;
class HardwareIndexBuffer;
class StaticShader;
namespace AkShadow {
struct CardCaster {
    HardwareVertexBuffer const *vertices;
    HardwareIndexBuffer const *indices;
    float rows[12]; // model space to map u,v,depth in 0..1, one row of four per axis
    int first=0,count=0; // indices; count 0: the whole buffer as a list
    bool strip=false;
    StaticShader const *cut=nullptr; // leaves, fences: the picture's own holes let the sun through
    bool blended=false; // cut: also pictures drawn with soft edges
};
}
extern "C" {
// 1 = full strength of the sun shadow, 0 = none. Back to 1 at every new frame.
void DirectionalShadowWeightV1(float weight) __attribute__((weak));
// Draws the map from buffers that are already on the card. False: nothing published, fill it in software.
bool DrawDirectionalShadowV1(AkShadow::CardCaster const *casters,unsigned count,
                             float const *viewRows,unsigned size) __attribute__((weak));
}
#endif
#endif
