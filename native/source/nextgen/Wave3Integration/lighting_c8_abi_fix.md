# Lighting `c0..c7` -> `c8+` Constant-Register ABI Fix Plan (W4-16)

Status: **READY TO APPLY ATOMICALLY AFTER `W4-14` COMPLETES**  
Unified diff: [lighting_c8_abi.diff](file://${SWG_NEXTGEN_SRC}/nextgen/Wave3Integration/lighting_c8_abi.diff) (12 files, 612 lines)  
Source audit: `w3_48_hlsl_register_abi_audit.json` (`ABI-02`, `ABI-03`, `ABI-04`, `ABI-05` + `physical_sky_ps30` + `water_nextgen_ps30`)  
Build safety: **Zero edits** were made to `clientGraphics/` or `shaders_nextgen/lighting/*.hlsl` while `W4-14` compiles on `winbuild`.

---

## 1. Root Cause Summary

SWG's D3D9 pixel shader ABI (`Direct3d9_PixelShaderConstantRegisters.h`) reserves `c0..c7` for engine-fixed registers (`c5 = PSCR_textureFactor`, etc.) and maps `Graphics::setPixelShaderUserConstants(constants, count)` directly to `Direct3d9_StateCache::setPixelShaderConstants(PSCR_userConstant /*=8*/, constants, count)` (`Direct3d9.cpp:3598`).

The 6 audited `shaders_nextgen/lighting/*.hlsl` pixel shaders all declared uniforms starting at `c0` instead of `c8`, causing:
1. Direct collisions with SWG fixed `c0..c7` (5 of the 6 hit `c5 = PSCR_textureFactor`: `csm_composite`, `ao_ssao`, `height_volumetric_fog`, `physical_sky`, `water_nextgen`).
2. A **-8 register shift** against existing `setPixelShaderUserConstants()` callers (`CascadedShadowMapManager::uploadCompositePixelConstants()` and `AmbientOcclusionManager::uploadAOPixelConstants()`).
3. **Missing camera uploads**:
   - `CascadedShadowMapManager::fillCompositePixelConstants()` uploaded only 23 registers (`c8..c30`), omitting `gInvViewProj` (4), `gViewProj` (4), and `gCameraPos` (1) -> 9 missing registers (`c31..c39`).
   - `AtmosphereWaterManager::fillFogPixelConstants()` uploaded only 5 registers (`c8..c12`), omitting `gInvViewProj` (4) -> 4 missing registers (`c13..c16`).
4. **Matrix packing catch (verified by `fxc.exe` SM 3.0 disassembly)**:
   - Default HLSL `float4x4` packing is `column_major`, so `mul(v, M)` emits four `dp4` instructions dotting `v` with the four consecutive registers `c[base+0..base+3]`.
   - SWG's `Camera::getProjectionMatrix()` and `Transform` use **column-vector** convention (`clip = P * V * v_col`). Uploading **row `r`** of `P * V` and `V^-1 * P^-1` into `c[base+r]` makes default `column_major` `mul(v, M)` **exact** (verified mathematically to `1.11e-16` / `2.45e-13` round-trip error).
   - `CascadedShadowMapManager::updateCascades()` builds `worldToAtlasUv` in **row-vector** D3D9 layout (translation in `m.matrix[3][0..2]`). Uploading it row-by-row caused `mul(float4(worldPos, 1.0), gWorldToAtlas[c])` to multiply by `M^T`. The diff **transposes `worldToAtlasUv` on upload** in `fillCompositePixelConstants()`, making both `lighting/csm_composite_ps30.hlsl` and `gl07_parity/csm_shadow_atlas_ps30.hlsl` exact.

---

## 2. Complete Register Mapping (`c0..c7` -> `c8+`)

| Shader | Old Registers | New Registers (`c8+`) | C++ Manager / Method | Constant Count |
|---|---|---|---|---|
| `lighting/csm_composite_ps30.hlsl` | `c0..c31` (hits `c5`, `-8` shift, missing `c23..c31`) | `c8..c39` (matches `gl07_parity/csm_shadow_atlas_ps30.hlsl`) | `CascadedShadowMapManager::fillCompositePixelConstants()` / `uploadCompositePixelConstants()` | `23 -> 32` |
| `lighting/ao_ssao_ps30.hlsl` | `c0..c3`, `c5..c20` (hits `c5`, `-8` shift) | `c8..c11`, `c13..c28` (`c12` reserved for blur params) | `AmbientOcclusionManager::fillAOPixelConstants()` / `uploadAOPixelConstants()` | `21` (unchanged; comments fixed) |
| `lighting/ao_gtao_ps30.hlsl` | `c0..c3` (`-8` shift) | `c8..c11` | `AmbientOcclusionManager::fillAOPixelConstants()` / `uploadAOPixelConstants()` | `21` (shared; comments fixed) |
| `lighting/height_volumetric_fog_ps30.hlsl` | `c0..c8` (hits `c5`, missing `gInvViewProj`) | `c8..c16` (`c8..c12` + `gInvViewProj` `c13..c16`) | `AtmosphereWaterManager::fillFogPixelConstants()` | `5 -> 9` |
| `lighting/physical_sky_ps30.hlsl` | `c0..c6` (hits `c5`) | `c8..c14` | `AtmosphereWaterManager::fillSkyPixelConstants()` | `7` (unchanged; docs fixed) |
| `lighting/water_nextgen_ps30.hlsl` | `c0..c6` (hits `c5`) | `c8..c14` | `AtmosphereWaterManager::fillWaterPixelConstants()` | `7` (unchanged; docs fixed) |

### Detailed `csm_composite_ps30.hlsl` Slot Layout (identical to `gl07_parity/csm_shadow_atlas_ps30.hlsl`)
- `c8..c23`: `gWorldToAtlas[4]` (4 cascades × 4 transposed columns of row-vector `worldToAtlasUv`)
- `c24`: `gSplitFar` (`splitFar[0..3]`)
- `c25`: `gAtlasParams` (`invAtlas, invAtlas, cascadeBlendFrac, shadowStrength`)
- `c26`: `gBiasParams` (`depthBias, slopeBias, normalBias, lightSizeWorld`)
- `c27`: `gLightDirSun` (`lightDirToSun.xyz, pcssEnabled`)
- `c28`: `gContactParams` (`contactShadowLength, contactShadowSteps, contactShadowsEnabled, 0.5`)
- `c29`: `gCloudParams` (`cloudShadowScale, cloudShadowSpeedX, cloudShadowSpeedZ, cloudShadowsEnabled`)
- `c30`: `gMiscParams` (`cloudShadowStrength, timeSeconds, cascadeCount, quality`)
- `c31..c34`: `gInvViewProj` (`V^-1 * P^-1`, column-vector rows)
- `c35..c38`: `gViewProj` (`P * V`, column-vector rows)
- `c39`: `gCameraPos` (`cameraPosWorld.xyz, 0.12f`)

### Detailed `height_volumetric_fog_ps30.hlsl` Slot Layout
- `c8`: `gFogColorDensity`
- `c9`: `gHeightParams`
- `c10`: `gVolParams`
- `c11`: `gSunDirG`
- `c12`: `gCamPosTime`
- `c13..c16`: `gInvViewProj` (`V^-1 * P^-1`, column-vector rows)

---

## 3. Native Verification Performed (Pre-Apply, Zero Repo Edits)

### 3.1 Diff Applicability & C++ v120 Safety
- `git -C ${SWG_NEXTGEN} apply --check src/nextgen/Wave3Integration/lighting_c8_abi.diff` -> **PASS (`GIT_APPLY_CHECK_OK`)**
- Brace/paren/bracket balance across all 6 patched `.h`/`.cpp` files -> **PASS (`0/0/0` delta on every file)**
- `verify_source64_nextgen.scan_cpp_file_v120` across all 6 patched `.h`/`.cpp` files -> **PASS (0 errors, 0 warnings)**
- Python camera matrix math check (`Camera.cpp:151-219` `PM_Perspective` & `PM_Parallel`):
  - Perspective `P * P^-1` max error: `1.11e-16`
  - Parallel `P * P^-1` max error: `0.00e+00`
  - `world -> clip -> ndc -> world` round-trip via HLSL default `column_major` `mul(v, M)` with row-uploaded matrices: `2.45e-13`

### 3.2 Native MS `fxc.exe` (`Windows Kits 8.1 x64`, `/T ps_3_0 /E main /O3`) in `C:\build\fxc_audit\lighting_c8_abi\`
All 6 patched shaders compiled with **`EXIT=0`**, **0 errors**, **0 warnings**:

| Shader | Exit | Uniform Register Table | SM 3.0 Instruction Slots | Matrix `dp4` Check |
|---|---|---|---|---|
| `csm_composite_ps30.hlsl` | `0` | `c8..c39` (zero uniforms in `c0..c7`) | 449 (10 tex, 439 arith) | `dp4 r4.{x,y,z}/r1.x, r3, c31..c34`; `gWorldToAtlas` `c8..c23` |
| `ao_ssao_ps30.hlsl` | `0` | `c8..c11`, `c13..c28` (zero uniforms in `c0..c7`) | 236 (11 tex, 225 arith) | N/A |
| `ao_gtao_ps30.hlsl` | `0` | `c8..c11` (zero uniforms in `c0..c7`) | 390 (13 tex, 377 arith) | N/A |
| `height_volumetric_fog_ps30.hlsl` | `0` | `c8..c16` (zero uniforms in `c0..c7`) | 156 (1 tex, 155 arith) | `dp4 r2.{x,y,z}/r1.x, r0, c13..c16` |
| `physical_sky_ps30.hlsl` | `0` | `c8..c14` (zero uniforms in `c0..c7`) | 242 | N/A |
| `water_nextgen_ps30.hlsl` | `0` | `c8..c14` (zero uniforms in `c0..c7`) | 222 (9 tex, 213 arith) | N/A |

Note on `c0..c7` in `.asm` disassembly: Every `c0..c7` reference in the compiled `.asm` files is a compiler-emitted `def c0..c7, ...` embedded literal constant inside the shader bytecode, **not** an external uniform register. None of these 6 shaders read SWG's `PSCR_dot3Light*`, `PSCR_textureFactor`, or `PSCR_materialSpecularColor` registers.

---

## 4. Atomic Apply & Post-`W4-14` Verification Plan

Run only **after** `W4-14` finishes compiling `clientGraphics` on `winbuild`:

1. **Apply diff atomically**:
   ```bash
   cd ${SWG_NEXTGEN}
   git apply --check src/nextgen/Wave3Integration/lighting_c8_abi.diff
   git apply src/nextgen/Wave3Integration/lighting_c8_abi.diff
   ```
2. **Verify no remaining `c0..c7` declarations in the 6 shaders**:
   ```bash
   grep -En "register\(c[0-7]\b\)" shaders_nextgen/lighting/{csm_composite,ao_ssao,ao_gtao,height_volumetric_fog,physical_sky,water_nextgen}_ps30.hlsl
   # Expected: exit code 1 (no matches)
   ```
3. **Verify v120 source rules**:
   Run `python3 ${HOME}/Games/SWGClassic/remaster/w5/verify_source64_nextgen.py` (confirm `v120_errors_engine_game == 0`).
4. **Rebuild `clientGraphics` / `SwgClient` on `winbuild`**:
   Confirm `CascadedShadowMapManager.cpp`, `AmbientOcclusionManager.cpp`, and `AtmosphereWaterManager.cpp` compile with 0 errors under MSVC v120 Release|x64.
5. **Recompile packaged `.psh` shaders** if `shaders_nextgen/gl07_wire_wrappers/` assets are regenerated for TRE packing (all 6 compile cleanly under `fxc.exe /T ps_3_0 /E main /O3`).
6. **Follow-up items intentionally left out of this focused ABI diff**:
   - Unused samplers optimized out by `fxc.exe` (keep `wrapper_manifest.json` in sync if removed): `csm_composite_ps30.hlsl` `s3` (`gSceneColor`), `height_volumetric_fog_ps30.hlsl` `s1` (`gShadowAtlas`).
   - Remaining non-requested `lighting/*.hlsl` `c0..c7` pixel shaders (no live uploader wired yet): `ao_bilateral_blur_ps30`, `csm_shadow_ps30`, `god_rays_ps30`, `ssr_hiz_ps30`, `underwater_fog_ps30`, `water_caustics_ps30`.
   - When wiring `Gl07ParityPipeline.cpp` callers, verify `frame.csmWorldToAtlas` matches the transposed column-major packing expected by `mul(float4(worldPos, 1.0), gWorldToAtlas[i])`.
   - Note: `CascadedShadowMapManager::fillCompositePixelConstants()` now requires `maxCount >= 32` (was `23`), and `AtmosphereWaterManager::fillFogPixelConstants()` now requires `maxCount >= 9` (was `5`). Both had zero external callers in the repo.
