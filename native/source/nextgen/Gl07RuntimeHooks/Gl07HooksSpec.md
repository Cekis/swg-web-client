# GL07 Runtime Hooks Specification (`Gl07ParityPipeline`)

Standalone VS2013 (`v120`) C++11 adapter wiring `shaders_nextgen/gl07_parity/` SM 3.0 shaders into `gl07_r.dll` (`Direct3d9`).

## 1. Design Principles

- **Zero engine coupling**: `Gl07ParityPipeline.h/.cpp` depends only on `<windows.h>`, `<d3d9.h>`, and standard C headers (`<cmath>`, `<cstdio>`, `<cstring>`). It requires no `FirstDirect3d9.h`, `clientGraphics`, `sharedFoundation`, or `d3dx9.lib` linkage.
- **Precompiled-first, optional runtime compile fallback**: Each shader slot loads `<shaderDir>/<stem>.cso`, `.pso`/`.vso`, or `.bin` first (validating the SM 3.0 version token `0xFFFE0300` for VS / `0xFFFF0300` for PS). If no binary exists and `Config::allowRuntimeHlslCompile` is `true`, it dynamically resolves `d3dx9_43.dll!D3DXCompileShader` via `GetModuleHandleA`/`LoadLibraryA`. Callers using `Direct3d9_ShaderCache` can inject bytecode directly via `Gl07ParityPipeline::setShaderBytecode()`.
- **D3D9 & D3D9Ex safe**: All `D3DPOOL_DEFAULT` render targets and the fullscreen quad vertex buffer are released in `lostDevice()` and recreated lazily on demand. Compiled shaders survive `IDirect3DDevice9::Reset()` and are released only in `remove()`.
- **Pre-UI execution ordering**: `postSceneRender()` must run **after** 3D scene rendering and **before** `Graphics::drawOverlays()` / `CuiManager::render()` so UI remains crisp and un-tonemapped (matching `CuiIoWin.cpp:200-217`).
- **Non-intrusive state restoration**: Saves and restores RT0, depth-stencil, viewport, VS/PS, vertex decl, stream 0, 8 render states, 3 stage-0 texture-stage states, and 4 texture/sampler slots (defensively checking every `Get*` return value for pure-device safety). After `postSceneRender()`, `Direct3d9.cpp` should sync/invalidate `Direct3d9_StateCache` when `D3DCREATE_PUREDEVICE` is active.

## 2. Exact `Direct3d9.cpp` Hook Sites

Reference line numbers from `w2_10_vcxproj_and_statecache.json` (`src/engine/client/application/Direct3d9/src/win32/Direct3d9.cpp`):

| Lifecycle Event | `Direct3d9.cpp` Anchor | Call |
|---|---|---|
| Includes | lines 16–32 | `#include "../../../../../../src/nextgen/Gl07RuntimeHooks/Gl07ParityPipeline.h"` (or add `src/nextgen/Gl07RuntimeHooks` to `AdditionalIncludeDirectories` and `#include "Gl07ParityPipeline.h"`) |
| `install()` | after line 1617 (`Direct3d9_LightManager::install()`) | `Gl07ParityPipeline::install(ms_device, NULL);` |
| `remove()` | before line 1693 (`Direct3d9_RenderTarget::remove()`) | `Gl07ParityPipeline::remove();` |
| `lostDevice()` | before line 2132 (`Direct3d9_RenderTarget::lostDevice()`) | `Gl07ParityPipeline::lostDevice();` |
| `restoreDevice()` | after line 2146 (`Direct3d9_StateCache::restoreDevice()`) | `Gl07ParityPipeline::restoreDevice(ms_device);` |
| Pre-scene hook | `beginScene()` (line 2510, after `LightManager::beginFrame()` line 2522) or `PreSceneRender` `Gl_api` callback | `Gl07ParityPipeline::preSceneRender(frameParams);` |
| Post-scene hook | Before UI overlay draw / `endScene()` (line 2528) or `PostSceneRender` `Gl_api` callback | `Gl07ParityPipeline::postSceneRender(frameParams);` |

### Minimal `FrameParams` Wiring

```cpp
Gl07Parity::FrameParams frame;
Gl07Parity::initDefaultFrameParams(frame);
frame.elapsedTimeSec = elapsedSeconds;
frame.nearPlane      = nearPlane;
frame.farPlane       = farPlane;
frame.tanHalfFovX    = tanHalfFovX;
frame.tanHalfFovY    = tanHalfFovY;
frame.cameraPosWorld[0] = camX;
frame.cameraPosWorld[1] = camY;
frame.cameraPosWorld[2] = camZ;
frame.sunDirToSun[0]    = sunX;
frame.sunDirToSun[1]    = sunY;
frame.sunDirToSun[2]    = sunZ;
frame.sceneDepthTex     = Direct3d9_DepthBuffer::getPrimaryDepthTexture(); // INTZ _DPT
frame.sceneNormalTex    = sceneNormalTex;  // optional world-space normal RT
frame.shadowAtlasTex    = shadowAtlasTex;  // optional 2x2 CSM atlas (R32F/INTZ/D32)
frame.autoExposureTex   = autoExpTex;      // optional 1x1 adapted exposure
frame.bloomTex          = bloomTex;        // optional HDR bloom RT
```

Any `NULL` optional texture skips **only** the dependent pass cleanly without errors.

## 3. Shader Slot & Register Contract (`shaders_nextgen/gl07_parity/`)

All pixel shader user constants start at `PSCR_userConstant = c8` so legacy `c0..c7` ABI stays untouched.

| Slot | File | Profile / Entry | Constants | Samplers |
|---|---|---|---|---|
| `SS_FullscreenQuadVS` | `fullscreen_quad_vs30.hlsl` | `vs_3_0` / `main` | `c52`: `(invW, invH, halfTexelFlag, 0)` | — |
| `SS_SurfacePbrVS` | `surface_pbr_vs30.hlsl` | `vs_3_0` / `main` | `c0..c3`: `gWorldViewProj`, `c4..c7`: `gWorld` | — |
| `SS_CsmShadowAtlasPS` | `csm_shadow_atlas_ps30.hlsl` | `ps_3_0` / `main` | `c8..c23`: `gWorldToAtlas[4]`, `c24`: `gSplitFar`, `c25`: `gAtlasParams`, `c26`: `gBiasParams`, `c27`: `gLightSunDir`, `c28`: `gContactParams`, `c29`: `gCloudParams`, `c30`: `gMiscParams`, `c31..c34`: `gInvViewProj`, `c35..c38`: `gViewProj`, `c39`: `gCameraPos` | `s0`: atlas, `s1`: INTZ depth, `s2`: world normal |
| `SS_SsaoFastPS` | `ssao_fast_ps30.hlsl` | `ps_3_0` / `main` | `c8`: `gInvResNearFar`, `c9`: `gProjRadiusInt`, `c10`: `gContrastParams`, `c11`: `gFadeMode` | `s0`: INTZ depth |
| `SS_BoxCubemapPbrPS` | `box_cubemap_pbr_ps30.hlsl` | `ps_3_0` / `main` | `c8`: `gCameraPos`, `c9`: `gSunDir`, `c10`: `gSunColor`, `c11`: `gAmbientCol`, `c12`: `gBoxMinValid`, `c13`: `gBoxMaxFlags`, `c14`: `gProbeCenter`, `c15`: `gMaterial`, `c16`: `gDiffuseTint` | `s0`: albedo, `s1`: normal, `s2`: ORM, `s3`: cubemap |
| `SS_WaterClarityPS` | `water_clarity_ps30.hlsl` | `ps_3_0` / `main` | `c8`: `gShallowRefr`, `c9`: `gDeepRefl`, `c10`: `gAbsorptionFoam`, `c11`: `gFoamRippleTime`, `c12`: `gSunDirCaustics`, `c13`: `gSunColorSpec`, `c14`: `gCamPosWaterY`, `c15`: `gNearFarRainOut` | `s0`: refraction, `s1`: INTZ depth, `s2`: planar refl, `s3`: normal map, `s4`: foam |
| `SS_AcesColorGradePS` | `aces_colorgrade_ps30.hlsl` | `ps_3_0` / `main` | `c8`: `gInvRes`, `c9`: `gToneParams`, `c10`: `gColorGrade`, `c11`: `gCasOutput`, `c12`: `gLiftPivot` | `s0`: scene HDR, `s1`: auto-exposure, `s2`: bloom |

## 4. `postSceneRender()` Pass Sequence

1. **Source acquisition**:
   - If `Config::redirectSceneToHdrTarget` was active in `preSceneRender()`, scene geometry already rendered into `m_sceneColorTex` (`D3DFMT_A16B16G16R16F`, fallback `D3DFMT_A8R8G8B8`).
   - Otherwise, `StretchRect(destRt -> m_sceneColorSurf)`.
2. **SSAO pass** (`ssao_fast_ps30` → `m_aoTex`, half-res default): skipped if `frame.sceneDepthTex == NULL`.
3. **CSM evaluation pass** (`csm_shadow_atlas_ps30` → `m_csmMaskTex`): skipped if any of `shadowAtlasTex`, `sceneDepthTex`, or `sceneNormalTex` is `NULL`.
   - Output channels are `(finalShadow, contactShadow, cloudShadow, 1.0)`.
4. **Optional mask composite** (when `Config::compositeMasksOntoScene == true`):
   - Multiplies `m_aoTex` onto `m_sceneColorSurf` via `D3DBLEND_ZERO / D3DBLEND_SRCCOLOR` (safe because all 4 channels of `ssao_fast_ps30` hold `visibility`).
   - Broadcasts `m_csmMaskTex.r` (`finalShadow`) to RGB via the built-in 3-instruction `csmBroadcastPs` before multiplying, avoiding color-channel tinting from G (contact) and B (cloud).
   - Set `compositeMasksOntoScene = false` when deferred/forward PBR shaders read `getAoTexture()` and `getCsmMaskTexture()` directly.
5. **ACES Filmic + Color Grade + CAS + Vignette + Dither** (`aces_colorgrade_ps30` → `destRt`).
   - If ACES shader is unavailable and scene was redirected, falls back cleanly via `StretchRect(m_sceneColorSurf -> destRt)`.
6. **Cleanup**: Unbinds `s0..s2` to prevent SRV/RTV feedback hazards, restores saved D3D9 state, and restores `savedPreSceneRt0`.

## 5. Build Integration Notes

- Add `src/nextgen/Gl07RuntimeHooks/Gl07ParityPipeline.cpp` and `Gl07ParityPipeline.h` to `Direct3d9.vcxproj`, `Direct3d9_vsps.vcxproj`, and `Direct3d9_ffp.vcxproj` (disable PCH for `Gl07ParityPipeline.cpp`, or wrap with `#include "FirstDirect3d9.h"` only if moved inside `Direct3d9/src/win32/`).
- No extra `.lib` linkage is required (`d3d9.lib`, `kernel32.lib`, and `user32.lib` are already linked by `Direct3d9`).
- **Pre-compiling shaders for deployment**: compile `shaders_nextgen/gl07_parity/*.hlsl` with `fxc /T ps_3_0 /E main /Fo <stem>.cso` (and `/T vs_3_0` for `*_vs30.hlsl`) and ship alongside `SwgClient_r.exe` under `shaders_nextgen/gl07_parity/`.
