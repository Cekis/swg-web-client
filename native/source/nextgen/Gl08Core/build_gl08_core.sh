#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}"

CXX="${CXX:-x86_64-w64-mingw32-g++}"
BUILD_DIR="${BUILD_DIR:-build}"
OBJ_DIR="${BUILD_DIR}/obj"
OUT_DLL="${BUILD_DIR}/gl08_core.dll"

if ! command -v "${CXX}" >/dev/null 2>&1; then
    echo "ERROR: compiler '${CXX}' not found" >&2
    exit 1
fi

VK_INC="third_party/Vulkan-Headers/include"
if [[ ! -f "${VK_INC}/vulkan/vulkan.h" || ! -f "${VK_INC}/vulkan/vulkan_core.h" ]]; then
    echo "ERROR: vendored Vulkan-Headers missing at ${VK_INC}" >&2
    exit 1
fi

mkdir -p "${OBJ_DIR}"

COMMON_FLAGS=(
    -std=c++20
    -O2
    -DVK_NO_PROTOTYPES=1
    -DGL08_CORE_BUILDING_DLL=1
    -I../Gl08Abi
    -I"${VK_INC}"
    -Isrc
    -Irt
    -Ifeatures
)

shopt -s nullglob
SOURCES=(src/*.cpp rt/*.cpp features/*.cpp)
shopt -u nullglob

if [[ "${#SOURCES[@]}" -eq 0 ]]; then
    echo "ERROR: no C++ sources found under src/, rt/, features/" >&2
    exit 1
fi

OBJECTS=()
echo "=== Compiling ${#SOURCES[@]} translation units with ${CXX} ==="
for src in "${SOURCES[@]}"; do
    obj="${OBJ_DIR}/${src//\//_}.o"
    echo "  [CXX] ${src} -> ${obj}"
    "${CXX}" "${COMMON_FLAGS[@]}" -c "${src}" -o "${obj}"
    OBJECTS+=("${obj}")
done

if [[ "${1:-}" == "--objects-only" ]]; then
    echo "=== Objects-only build succeeded (${#OBJECTS[@]} objects) ==="
    exit 0
fi

echo "=== Linking ${OUT_DLL} ==="
"${CXX}" \
    -shared \
    -static \
    -static-libgcc \
    -static-libstdc++ \
    -o "${OUT_DLL}" \
    "${OBJECTS[@]}"

echo "=== Build succeeded: ${OUT_DLL} ==="
if command -v file >/dev/null 2>&1; then
    file "${OUT_DLL}"
fi
