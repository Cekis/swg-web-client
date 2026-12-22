# NextGenConfig — Unified Configuration, Preset Loader & ImGui Overlay Spec

Central, zero-dependency, strict VS2013 (`v120`) C++11 configuration module covering all 4 SWG Next-Gen waves.

## Files

- `NextGenConfig.h` / `NextGenConfig.cpp` — Typed `NextGenConfig` struct, INI parser (`NextGenConfigLoader`), validator/cross-field safety gatekeeper, diff bitmask calculator (`ConfigDirtyFlags`), serializer, and live-reload file watcher (`NextGenConfigWatcher`).
- `NextGenConfigOverlaySpec.h` — Declarative, ImGui-free metadata tables (tabs, widgets, ranges, wave tags, restart flags, hotkeys, telemetry metrics) for driving the runtime F10 debug overlay.
- `presets/nextgen_stock_safe.cfg` — Legacy-safe baseline (`gl07`, classic shadows, no AO/HDR/bloom/RT).
- `presets/nextgen_classic_parity.cfg` — Classic visual parity (`gl07`, `uiScalingFactor=2.25`, CSM, SSAO, HDR ACES, Bloom, SMAA, Cloud Shadows, 16x AF).
- `presets/nextgen_gl07_ultra.cfg` — Maxed D3D9Ex SM3.0 (`gl07`, PCSS, GTAO, Hi-Z SSR, Box-Projected Probes, Physical Sky, Volumetric Fog, God Rays, Gerstner Water/Caustics, OpenAL Soft/HRTF, Foot IK, Cloth, Game Feel).
- `presets/nextgen_gl08_rtx4080.cfg` — Vulkan 1.3 + Hardware RT (`gl08`, `VK_KHR_ray_query` RT Shadows/Reflections, DDGI, NRD, DLSS, FrameGen, Clustered Lighting, Volumetric Clouds, Froxel Fog, FFT Ocean).
- `tests/test_nextgen_config.cpp` — Standalone Linux unit test verifying defaults, parser edge cases, cross-field safety, round-trip serialization, live reload with dirty flags/callbacks, overlay spec coverage, and all 4 presets.

## SWG Interop & Section Aliases

The parser accepts:
- Canonical sections: `[NextGen]`, `[NextGen/Renderer]`, `[NextGen/PostProcessing]`, `[NextGen/ShadowsAO]`, `[NextGen/EnvironmentWater]`, `[NextGen/AudioAnimation]`, `[NextGen/GameFeel]`, `[NextGen/Gl08Vulkan]`
- Legacy SWG interop aliases: `[ClientGraphics/PostProcessing]`, `[ClientGraphics]`, `[ClientUserInterface]`, `[ClientAudio]`
- Flat key=value lines (assigned to `[NextGen]`)
- Case-insensitive keys with optional `_`/`-` separators (e.g. `enableAutoExposure` and `autoExposure`)

## Live Reload Contract

1. Attach `NextGenConfigWatcher` to an active `.cfg` file (never `user.cfg` directly unless explicitly opted in).
2. Register subsystem listeners (`ConfigReloadCallback`) for `DIRTY_RENDERER`, `DIRTY_POST_PROCESSING`, `DIRTY_SHADOWS_AO`, `DIRTY_ENV_WATER`, `DIRTY_AUDIO_ANIMATION`, `DIRTY_GAME_FEEL`, `DIRTY_GL08_VULKAN`, and `DIRTY_REQUIRES_RESTART`.
3. Call `watcher.poll(frameDt, 0.5f)` from the main loop. Checks mtime + size first, verifies FNV-1a 64-bit hash before parsing, stages into a temporary struct, validates/clamps, and commits atomically (preserving the previous valid config on IO or syntax errors).
4. In-memory edits from the ImGui overlay go through `watcher.applyInMemory(cfg)` and trigger the same diff/callback path.

## ImGui / Debug Overlay Spec

| Hotkey | Action |
|---|---|
| `F10` | Toggle Next-Gen ImGui configuration overlay |
| `Ctrl+Shift+R` | Force config reload from disk |
| `F11` | Toggle compact performance HUD (frame/GPU ms, draws, VRAM, cache hit %) |
| `Ctrl+F11` | Cycle debug visualization modes |
| `Ctrl+Shift+0` | Revert unsaved overlay edits to active preset |

Render tabs directly from `getOverlayControlSpecs()` and status readouts from `getOverlayTelemetryMetrics()`. Controls with `gl08Only == true` should be disabled/badged when `renderer.mode == RENDERER_GL07_D3D9EX`; controls with `requiresRestart == true` should display an inline restart indicator when changed relative to boot config.

## Build & Test (Linux)

```bash
g++ -std=c++11 -Wall -Wextra -Werror \
    NextGenConfig.cpp tests/test_nextgen_config.cpp \
    -o /tmp/test_nextgen_config && /tmp/test_nextgen_config
```
