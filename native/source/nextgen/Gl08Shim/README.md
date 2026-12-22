# `gl08_r.dll` — Thin VS2013 (`v120`) ABI-Firewall Shim

`Gl08Shim` implements the legacy SWG rasterizer DLL (`gl08_r.dll` / `gl08_o.dll` / `gl08_d.dll`) compiled with **VS2013 (`v120`, C++11)**. It sits between the legacy SWG engine (`clientGraphics`) and the modern C++20 Vulkan 1.3 backend (`gl08_core.dll`).

It includes **zero** Vulkan headers, **zero** Volk/VMA/Slang/NRD/Streamline SDKs, and **zero** C++14/17/20 features. The only shared contract is the pure-C POD ABI header [`../Gl08Abi/gl08_c_abi.h`](../Gl08Abi/gl08_c_abi.h) (`GL08_ABI_VERSION = 1`).

```text
SWG Client (VS2013 v120, clientGraphics/Graphics.cpp, rasterMajor = 8)
        │  LoadLibrary(".\\gl08_r.dll")
        │  GetProcAddress("GetApi") -> Gl_api
        ▼
gl08_r.dll  (src/nextgen/Gl08Shim/ — thin v120 C++11 shim)
        │  LoadLibraryA("gl08_core.dll")
        │  GetProcAddress("gl08_core_get_api")(GL08_ABI_VERSION, &Gl08CoreApi)
        ▼
gl08_c_abi.h  (pure C99 POD, #pragma pack(8), 64-bit opaque handles, ABI v1)
        │
        ▼
gl08_core.dll  (src/nextgen/Gl08Core/ — C++20 Vulkan 1.3 backend)
```

## Files

| File | Purpose |
| :--- | :--- |
| `Gl08Shim.h` / `Gl08Shim.cpp` | Exports `GetApi()`, loads `gl08_core.dll`, enforces the `GL08_ABI_VERSION` handshake, populates every `Gl_api` entry (core + `_DEBUG` + `PRODUCTION == 0` + all 10 NextGen extensions), marshals POD structs (`Gl08InstallDesc`, `Gl08CameraState`, `Gl08ObjectContext`, `Gl08FogState`, `Gl08LightDesc`, `Gl08DrawIndexedInstancedDesc`), and falls back/logs cleanly when `gl08_core.dll` is missing or mismatched. |
| `Gl08GraphicsData.h` / `Gl08GraphicsData.cpp` | Lightweight `*GraphicsData` wrapper subclasses (`StaticVertexBuffer`, `DynamicVertexBuffer`, `VertexBufferVector`, `StaticIndexBuffer`, `DynamicIndexBuffer`, `Texture`, `ShaderImplementation`, `VertexShader`, `PixelShaderProgram`, `StaticShader`) forwarding pure 64-bit POD handles into `gl08_core.dll`, plus `Gl08VertexDescriptorCache` and `Gl08HandleRegistry`. |

## Exact `.vcxproj` Settings (VS2013 `v120`)

Create `src/engine/client/application/Gl08/build/win32/Gl08.vcxproj` (mirroring `Direct3d9.vcxproj`) with the following settings:

### Project Configuration (`PropertyGroup`)

```xml
<PropertyGroup Label="Configuration">
  <ConfigurationType>DynamicLibrary</ConfigurationType>
  <PlatformToolset>v120</PlatformToolset>
  <CharacterSet>MultiByte</CharacterSet>
</PropertyGroup>
```

### Compiler (`ClCompile`)

| Setting | Value |
| :--- | :--- |
| `RuntimeLibrary` | `MultiThreaded` (Release) / `MultiThreadedDebug` (Debug & Optimized) |
| `PreprocessorDefinitions` | Release: `NDEBUG;DEBUG_LEVEL=0;WIN32;_WINDOWS;_USRDLL;GL08_SHIM_EXPORTS;COMPILE_DLL=1` <br> Optimized: `_DEBUG;DEBUG_LEVEL=1;WIN32;_WINDOWS;_USRDLL;GL08_SHIM_EXPORTS;COMPILE_DLL=1` <br> Debug: `_DEBUG;DEBUG_LEVEL=2;WIN32;_WINDOWS;_USRDLL;GL08_SHIM_EXPORTS;COMPILE_DLL=1` |
| `AdditionalIncludeDirectories` | `$(ProjectDir)..\..\..\..\..\..\nextgen\Gl08Abi;`<br>`$(ProjectDir)..\..\..\..\..\..\nextgen\Gl08Shim;`<br>`$(ProjectDir)..\..\..\..\library\clientGraphics\include\public;`<br>`$(ProjectDir)..\..\..\..\..\..\engine\shared\library\sharedFoundation\include\public;`<br>`$(ProjectDir)..\..\..\..\..\..\engine\shared\library\sharedMath\include\public;`<br>`$(ProjectDir)..\..\..\..\..\..\engine\shared\library\sharedObject\include\public;`<br>`$(ProjectDir)..\..\..\..\..\..\engine\shared\library\sharedDebug\include\public` |
| **Vulkan / modern SDK headers** | **None required.** Do *not* add `$(VULKAN_SDK)\Include`, Volk, VMA, NRD, or Streamline include paths to the shim project. |

### Linker (`Link`) & `DllExport.lib` Delay-Load

| Setting | Value |
| :--- | :--- |
| `OutputFile` | Release: `..\..\..\..\..\..\compile\win32\Gl08\Release\gl08_r.dll` (and `x64` mirror) <br> Optimized: `..\..\..\..\..\..\compile\win32\Gl08\Optimized\gl08_o.dll` <br> Debug: `..\..\..\..\..\..\compile\win32\Gl08\Debug\gl08_d.dll` |
| `AdditionalDependencies` | `delayimp.lib;winmm.lib;%(AdditionalDependencies)` (note: **no** `d3d9.lib`, **no** `d3dx9.lib`, **no** `vulkan-1.lib`) |
| `DelayLoadDLLs` | `DllExport.dll;%(DelayLoadDLLs)` |
| `ProjectReference` | `..\..\..\DllExport\build\win32\DllExport.vcxproj` (provides `DllExport.lib` import library) |

`clientGraphics/Graphics.cpp` already supports `ms_rasterMajor == 8` (`5 <= ms_rasterMajor <= 8`) and loads `.\gl08_r.dll` (Release), `.\gl08_o.dll` (Optimized), or `.\gl08_d.dll` (Debug) automatically via `GetProcAddress(ms_dll, "GetApi")`.

## ABI Handshake & Graceful Fallback

1. On `verify()` / `install()`, the shim calls `LoadLibraryA("gl08_core.dll")` and resolves `gl08_core_get_api`.
2. It requests `GL08_ABI_VERSION` (`1u`) and verifies:
   - Return code is `GL08_OK` (explicitly logs `GL08_ERR_ABI_VERSION_MISMATCH` if incompatible).
   - `out_api.abi_version == GL08_ABI_VERSION`.
   - `out_api.struct_size >= sizeof(Gl08CoreApi)`.
3. All diagnostics are written to both `OutputDebugStringA` and `gl08_shim.log`.
4. **Missing DLL / ABI mismatch behavior:**
   - Default (production-safe): `verify()` / `install()` return `false` cleanly with **no crash**, logging the exact Win32 error or ABI version mismatch so the client can fail gracefully or fall back to DX9 (`gl05_r.dll`).
   - Bring-up / CI mode: setting environment variable `GL08_SHIM_ALLOW_FALLBACK_NULL_CORE=1` allows the shim to operate in null-core no-op stub mode to validate `GetApi()` wiring without `gl08_core.dll` present.
5. Setting `GL08_VALIDATION=1` enables Vulkan validation layers in Release builds (always enabled in `_DEBUG`).

## NextGen `Gl_api` Extensions (All 10 Wired)

| `Gl_api` Extension | Current `gl08_c_abi.h` v1 Forwarding | Notes |
| :--- | :--- | :--- |
| `beginRenderPhase(Tag)` | `end_phase` (prior) + `begin_phase` (mapped `Gl08RenderPhase`) | Maps `CSMS`/`SHAD`, `DPTH`/`ZPRE`, `GBUF`, `TLAS`, `RTGI`, `NRD0`, `MAIN`, `SKY0`/`ENVR`, `WATR`, `ALPH`/`TRNS`, `VOLM`, `UPSC`, `POST`, `UI00`/`UI2D`, or raw `0..15`. |
| `setDepthOnlyTarget(tex, w, h)` | `set_render_targets(dev, 0, NULL, NULL, NULL, depthHandle)` + `set_viewport` | Resolves `Gl08TextureHandle` from `Gl08TextureData`. |
| `restorePrimaryRenderTarget()` | `set_render_targets(dev, 0, NULL, NULL, NULL, 0)` + `set_viewport` | Restores cached swapchain `backbufferWidth x backbufferHeight`. |
| `drawIndexedInstanced(count, data, stride)` | Uploads transient `data` to reusable `GL08_BUFFER_STORAGE` buffer, binds streams `[stream0, instanceStream]`, calls `draw_indexed_instanced` | Preserves stream 0 vertex buffer binding across instanced draws. |
| `setObjectContext(id, prevXform, prevScale, flags)` | `set_object_context(&Gl08ObjectContext)` | Merged with `setObjectToWorldTransformAndScale` and `setAlphaFadeOpacity`. |
| `setPreviousCameraTransform(prevView, prevProj)` | `set_camera(&Gl08CameraState)` | Overrides auto-tracked previous camera matrix for exact motion vectors / TAA / NRD. |
| `setDepthBias(bias, slopeScaleBias)` | Cached locally in shim | Pending `GL08_ABI_VERSION 2` slot `set_depth_bias`. |
| `setClipPlane(index, plane[4])` | Cached locally in shim (`[0..5]`) | Pending `GL08_ABI_VERSION 2` slot `set_clip_plane`. |
| `setClipPlaneEnable(mask)` | Cached locally in shim | Pending `GL08_ABI_VERSION 2` slot `set_clip_plane_enable`. |
| `getPrimaryDepthTexture()` | Returns cached `Texture *` (`NULL` until exposed) | Pending `GL08_ABI_VERSION 2` slot `get_primary_depth_texture`. |

## Optional Engine Integration Patches (Not Modified Here)

`Gl08Shim` compiles cleanly **without** modifying any existing engine headers, using `Gl08HandleRegistry` side-tables for buffer/shader/vector handle lookup. When wiring `gl08_r.dll` into the live SWG build, apply these optional one-line additions:

1. **`clientGraphics/Texture.h`** (lines 35 & 109): add `friend class Gl08TextureData;` to `TextureGraphicsData::LockData` and `Texture`, then define `GL08_SHIM_HAS_TEXTURE_FRIEND` in `Gl08.vcxproj` to enable direct CPU staging writes in `Texture::lock()`/`unlock()`.
2. **Future `GL08_ABI_VERSION 2` additions** in `gl08_c_abi.h`: `set_depth_bias`, `set_clip_plane`, `set_clip_plane_enable`, `copy_texture_region`, and `get_primary_depth_texture`.
