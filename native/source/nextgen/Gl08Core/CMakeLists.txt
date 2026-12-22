# ==============================================================================
# gl08_core — Modern C++20 Vulkan 1.3 Renderer Core for SWG Next-Gen
#
# Built separately from the legacy VS2013 (v120) SWG client and loaded at
# runtime by the thin gl08_r.dll shim across the pure-C firewall:
#   ../Gl08Abi/gl08_c_abi.h (GL08_ABI_VERSION = 1)
#
# Recommended toolchains:
#   - Windows x86/x64: Visual Studio 2022 (v143) or clang-cl + Ninja
#   - Linux dev check: clang++ / g++ (C++20) + Vulkan SDK
#   - Runtime target:  Linux / Proton (winevulkan -> NVIDIA RTX 4080)
# ==============================================================================

cmake_minimum_required(VERSION 3.24)

project(gl08_core
    VERSION 0.1.0
    DESCRIPTION "SWG Next-Gen C++20 Vulkan 1.3 rendering backend (gl08_core.dll)"
    LANGUAGES C CXX
)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# ------------------------------------------------------------------------------
# Build Options
# ------------------------------------------------------------------------------

option(GL08_CORE_ENABLE_VALIDATION       "Enable VK_LAYER_KHRONOS_validation in Debug/RelWithDebInfo" ON)
option(GL08_CORE_ENABLE_RAY_QUERY        "Enable VK_KHR_ray_query & VK_KHR_acceleration_structure" ON)
option(GL08_CORE_ENABLE_OPACITY_MICROMAP "Enable VK_EXT_opacity_micromap (foliage/grate alpha RT)" ON)
option(GL08_CORE_ENABLE_NRD              "Enable NVIDIA Real-Time Denoisers (NRD) integration" OFF)
option(GL08_CORE_ENABLE_STREAMLINE       "Enable NVIDIA Streamline (DLSS SR/RR/FG + Reflex)" OFF)
option(GL08_CORE_ENABLE_FSR3             "Enable AMD FidelityFX FSR 3 integration" OFF)
option(GL08_CORE_ENABLE_XESS             "Enable Intel XeSS integration" OFF)
option(GL08_CORE_ENABLE_SLANG            "Prefer Slang shader compiler over DXC" ON)
option(GL08_CORE_FETCH_DEPS              "Allow CMake FetchContent for Volk and VMA if not installed" OFF)

# ------------------------------------------------------------------------------
# Dependencies: Vulkan SDK, Volk, Vulkan Memory Allocator (VMA), Slang / DXC
# ------------------------------------------------------------------------------

set(GL08_VENDORED_VK_HEADERS "${CMAKE_CURRENT_SOURCE_DIR}/third_party/Vulkan-Headers/include")
if(EXISTS "${GL08_VENDORED_VK_HEADERS}/vulkan/vulkan.h")
    message(STATUS "gl08_core: using vendored Vulkan-Headers (${GL08_VENDORED_VK_HEADERS})")
    if(NOT TARGET Vulkan::Headers)
        add_library(Vulkan::Headers INTERFACE IMPORTED)
        set_target_properties(Vulkan::Headers PROPERTIES
            INTERFACE_INCLUDE_DIRECTORIES "${GL08_VENDORED_VK_HEADERS}"
        )
    endif()
else()
    find_package(Vulkan REQUIRED)
endif()

# Volk (meta-loader; avoids static link against vulkan-1.dll import symbols)
find_package(volk CONFIG QUIET)
# Vulkan Memory Allocator (header-only GPU memory allocator)
find_package(VulkanMemoryAllocator CONFIG QUIET)

if(GL08_CORE_FETCH_DEPS)
    include(FetchContent)
    if(NOT volk_FOUND)
        FetchContent_Declare(volk
            GIT_REPOSITORY https://github.com/zeux/volk.git
            GIT_TAG        vulkan-sdk-1.3.296.0
        )
        FetchContent_MakeAvailable(volk)
    endif()
    if(NOT VulkanMemoryAllocator_FOUND)
        FetchContent_Declare(VulkanMemoryAllocator
            GIT_REPOSITORY https://github.com/GPUOpen-LibrariesAndSDKs/VulkanMemoryAllocator.git
            GIT_TAG        v3.1.0
        )
        FetchContent_MakeAvailable(VulkanMemoryAllocator)
    endif()
endif()

# Shader compiler discovery (Slang preferred for cross-target DXIL/SPIR-V, DXC fallback)
if(GL08_CORE_ENABLE_SLANG)
    find_program(GL08_SLANGC NAMES slangc HINTS "$ENV{VULKAN_SDK}/Bin" "$ENV{VULKAN_SDK}/bin")
endif()
find_program(GL08_DXC NAMES dxc HINTS "$ENV{VULKAN_SDK}/Bin" "$ENV{VULKAN_SDK}/bin")

if(GL08_SLANGC)
    message(STATUS "gl08_core shader compiler: Slang (${GL08_SLANGC})")
elseif(GL08_DXC)
    message(STATUS "gl08_core shader compiler: DXC (${GL08_DXC})")
else()
    message(WARNING "gl08_core: neither slangc nor dxc found; SPIR-V build rules will be skipped.")
endif()

# ------------------------------------------------------------------------------
# ABI Firewall Interface Target
# ------------------------------------------------------------------------------

add_library(gl08_c_abi INTERFACE)
target_include_directories(gl08_c_abi INTERFACE
    "${CMAKE_CURRENT_SOURCE_DIR}/../Gl08Abi"
)

# ------------------------------------------------------------------------------
# Core Shared Library Target (gl08_core.dll / libgl08_core.so)
# Wave 3 populates src/*.cpp (Device, Swapchain, RenderGraph, RT, NRD, etc.)
# ------------------------------------------------------------------------------

file(GLOB_RECURSE GL08_CORE_SOURCES CONFIGURE_DEPENDS
    "${CMAKE_CURRENT_SOURCE_DIR}/src/*.cpp"
    "${CMAKE_CURRENT_SOURCE_DIR}/src/*.c"
    "${CMAKE_CURRENT_SOURCE_DIR}/rt/*.cpp"
    "${CMAKE_CURRENT_SOURCE_DIR}/rt/*.c"
    "${CMAKE_CURRENT_SOURCE_DIR}/features/*.cpp"
    "${CMAKE_CURRENT_SOURCE_DIR}/features/*.c"
)

if(GL08_CORE_SOURCES)
    add_library(gl08_core SHARED ${GL08_CORE_SOURCES})
    target_include_directories(gl08_core PRIVATE
        "${CMAKE_CURRENT_SOURCE_DIR}/src"
        "${CMAKE_CURRENT_SOURCE_DIR}/rt"
        "${CMAKE_CURRENT_SOURCE_DIR}/features"
        "${GL08_VENDORED_VK_HEADERS}"
    )
    target_link_libraries(gl08_core
        PUBLIC  gl08_c_abi
        PRIVATE Vulkan::Headers
    )

    if(TARGET volk::volk)
        target_link_libraries(gl08_core PRIVATE volk::volk)
    elseif(TARGET volk)
        target_link_libraries(gl08_core PRIVATE volk)
    endif()

    if(TARGET GPUOpen::VulkanMemoryAllocator)
        target_link_libraries(gl08_core PRIVATE GPUOpen::VulkanMemoryAllocator)
    elseif(TARGET VulkanMemoryAllocator)
        target_link_libraries(gl08_core PRIVATE VulkanMemoryAllocator)
    endif()

    target_compile_definitions(gl08_core PRIVATE
        GL08_CORE_BUILDING_DLL=1
        VK_NO_PROTOTYPES=1
        $<$<BOOL:${GL08_CORE_ENABLE_VALIDATION}>:GL08_ENABLE_VALIDATION=1>
        $<$<BOOL:${GL08_CORE_ENABLE_RAY_QUERY}>:GL08_ENABLE_RAY_QUERY=1>
        $<$<BOOL:${GL08_CORE_ENABLE_OPACITY_MICROMAP}>:GL08_ENABLE_OPACITY_MICROMAP=1>
        $<$<BOOL:${GL08_CORE_ENABLE_NRD}>:GL08_ENABLE_NRD=1>
        $<$<BOOL:${GL08_CORE_ENABLE_STREAMLINE}>:GL08_ENABLE_STREAMLINE=1>
        $<$<BOOL:${GL08_CORE_ENABLE_FSR3}>:GL08_ENABLE_FSR3=1>
        $<$<BOOL:${GL08_CORE_ENABLE_XESS}>:GL08_ENABLE_XESS=1>
    )

    if(MSVC)
        target_compile_options(gl08_core PRIVATE /W4 /permissive- /Zc:__cplusplus /MP)
    else()
        target_compile_options(gl08_core PRIVATE -Wall -Wextra -Wpedantic)
    endif()

    # Keep clean output name (gl08_core.dll on Windows)
    set_target_properties(gl08_core PROPERTIES
        PREFIX "$<IF:$<PLATFORM_ID:Windows>,,lib>"
        OUTPUT_NAME "gl08_core"
        CXX_VISIBILITY_PRESET hidden
        VISIBILITY_INLINES_HIDDEN YES
    )

    # Note on Proton / winevulkan:
    # Do NOT hard-link vk_icd or nvidia-specific Linux libraries. Volk resolves
    # vulkan-1.dll dynamically at runtime, which Proton/Wine maps straight to
    # native winevulkan -> host NVIDIA Vulkan 1.3 driver (RTX 4080).
else()
    message(STATUS "gl08_core starter configured (no src/*.cpp yet — Wave 3 will populate src/).")
endif()
