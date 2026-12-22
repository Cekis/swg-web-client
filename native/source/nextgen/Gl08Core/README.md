# `gl08_core` — C++20 Vulkan 1.3 Rendering Backend

`gl08_core.dll` (or `libgl08_core.so` during native Linux development) is the modern C++20 Vulkan 1.3 renderer core for SWG Next-Gen.

It sits strictly behind the pure-C ABI firewall defined in [`../Gl08Abi/gl08_c_abi.h`](../Gl08Abi/gl08_c_abi.h) (`GL08_ABI_VERSION = 1`), completely isolating the legacy VS2013 (`v120`) SWG client and thin `gl08_r.dll` shim from modern C++20 toolchains, Vulkan headers, shader compilers, and GPU SDKs.

## Architecture Boundary

```text
SWG Client (VS2013 v120, C++11)
        │
        ▼
  gl08_r.dll (thin v120 shim)
        │  LoadLibraryA("gl08_core.dll")
        │  GetProcAddress("gl08_core_get_api")
        ▼
  gl08_c_abi.h (Pure C99 POD, #pragma pack(8), static_assert sizes, ABI v1)
        │
        ▼
  gl08_core.dll (C++20, clang-cl / v143, Vulkan 1.3 + Volk + VMA)
        │  vulkan-1.dll -> Proton winevulkan
        ▼
  Host NVIDIA Vulkan 1.3 Driver (RTX 4080: Ray Query, OMM, NRD, DLSS/Reflex)
```

## Build Dependencies

| Dependency | Purpose |
| :--- | :--- |
| **Toolchain** | Visual Studio 2022 (`v143`) or `clang-cl` + Ninja (C++20) |
| **Vulkan SDK** | 1.3.268+ (headers, validation layers, `spirv-val`) |
| **Volk** | Dynamic Vulkan entry-point loader (`VK_NO_PROTOTYPES=1`) |
| **VMA** | Vulkan Memory Allocator (`GPUOpen-LibrariesAndSDKs/VulkanMemoryAllocator`) |
| **Slang / DXC** | `slangc` (preferred) or `dxc` compiling HLSL/Slang shaders to SPIR-V 1.6 |
| **NRD** *(optional)* | NVIDIA Real-Time Denoisers (REBLUR / RELAX / SIGMA) |
| **Streamline** *(optional)* | DLSS SR / Ray Reconstruction / Frame Generation + Reflex |
| **FSR3 / XeSS** *(optional)* | Cross-vendor temporal upscalers |

## Configure & Build

### Windows (`clang-cl` + Ninja)
```powershell
cmake -S . -B build -G Ninja `
  -DCMAKE_C_COMPILER=clang-cl `
  -DCMAKE_CXX_COMPILER=clang-cl `
  -DCMAKE_BUILD_TYPE=RelWithDebInfo `
  -DGL08_CORE_ENABLE_RAY_QUERY=ON `
  -DGL08_CORE_ENABLE_OPACITY_MICROMAP=ON `
  -DGL08_CORE_FETCH_DEPS=ON
cmake --build build --config RelWithDebInfo
```

### Windows (MSVC `v143`)
```powershell
cmake -S . -B build -G "Visual Studio 17 2022" -A x64 `
  -DGL08_CORE_FETCH_DEPS=ON
cmake --build build --config RelWithDebInfo
```

## Linux / Proton (`winevulkan`) Notes

- **Direct Vulkan passthrough:** `gl08_core.dll` loads `vulkan-1.dll` through Volk without hard-linking ICDs. Under Proton/Wine, `vulkan-1.dll` routes straight through `winevulkan` to the host NVIDIA Vulkan 1.3 driver on the RTX 4080 — bypassing DXVK/D3D8 translation overhead entirely.
- **Required RTX 4080 Extensions (auto-probed at `install()`):**
  - `VK_KHR_dynamic_rendering` & `VK_KHR_synchronization2` (Vulkan 1.3 core)
  - `VK_KHR_acceleration_structure` & `VK_KHR_ray_query` (inline RT shadows/GI/reflections)
  - `VK_EXT_opacity_micromap` (hardware alpha-tested foliage/grate culling in BVH)
  - `VK_KHR_buffer_device_address` & `VK_EXT_descriptor_indexing` (bindless textures/materials)
  - `VK_EXT_calibrated_timestamps` / timestamp query pools (GPU pass profiling)
- **Telemetry:** `gl08_core.dll` reports `running_under_wine_proton` in `Gl08DeviceCaps` and detects missing extensions gracefully (disabling optional RT/OMM/NRD/DLSS passes instead of failing device creation).
- **Important ABI rule:** Never pass `std::string`, `std::vector`, SWG `Transform`, exceptions, or C++ `bool` across the `gl08_c_abi.h` boundary. Use only fixed-width POD types and `Gl08Bool` (`uint32_t`).

## Wave Roadmap

- **Wave 1 (current):** Pure-C ABI firewall (`gl08_c_abi.h`) + starter CMake/README.
- **Wave 2:** Thin `v120` `gl08_r.dll` shim forwarding legacy `Gl_api` calls to `gl08_core.dll`.
- **Wave 3:** Vulkan 1.3 device, swapchain, bindless buffers/textures, Render Graph, CSM, G-Buffer, PBR/CSHD materials, and GPU timestamp profiling.
- **Wave 4:** BLAS/TLAS streaming, `VK_KHR_ray_query`, `VK_EXT_opacity_micromap`, NRD denoiser, DLSS/FSR3/XeSS, and Reflex integration.
