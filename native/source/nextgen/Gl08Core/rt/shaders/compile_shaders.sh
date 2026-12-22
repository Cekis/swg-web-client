#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="${1:-${SCRIPT_DIR}/spv}"
mkdir -p "${OUT_DIR}"

SHADERS=(
  rt_shadows.comp
  rt_reflections.comp
  rt_rtao.comp
  rt_ddgi_trace.comp
  rt_ddgi_update.comp
  svgf_temporal.comp
  svgf_atrous.comp
)

if command -v glslc >/dev/null 2>&1; then
  for s in "${SHADERS[@]}"; do
    echo "[glslc] ${s} -> ${OUT_DIR}/${s}.spv"
    glslc --target-env=vulkan1.3 --target-spv=spv1.6 -O -I"${SCRIPT_DIR}" \
      "${SCRIPT_DIR}/${s}" -o "${OUT_DIR}/${s}.spv"
  done
elif command -v glslangValidator >/dev/null 2>&1; then
  for s in "${SHADERS[@]}"; do
    echo "[glslangValidator] ${s} -> ${OUT_DIR}/${s}.spv"
    glslangValidator -V --target-env vulkan1.3 -I"${SCRIPT_DIR}" \
      "${SCRIPT_DIR}/${s}" -o "${OUT_DIR}/${s}.spv"
  done
else
  echo "ERROR: Neither glslc nor glslangValidator found on PATH." >&2
  exit 1
fi
