#!/usr/bin/env bash
set -euo pipefail

# Regenerate the optimized, validated Vulkan 1.3 / SPIR-V 1.6 shader bundle
# for Gl08Core (rt/shaders, features/shaders, and graphics/shaders) matching
# spv_manifest.json 1:1 (18 shaders: 7 rt, 7 features, 4 graphics).
#
# Optional arg: output directory (defaults to SCRIPT_DIR).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GL08_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
OUT_BASE="${1:-${SCRIPT_DIR}}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

for tool in glslc spirv-opt spirv-val glslangValidator; do
  if ! command -v "${tool}" >/dev/null 2>&1; then
    echo "ERROR: Required tool '${tool}' not found on PATH." >&2
    exit 1
  fi
done

EXTS=(comp vert frag mesh task rgen rchit rmiss)
COUNT=0
shopt -s nullglob

for subdir in rt features graphics; do
  SHADER_DIR="${GL08_ROOT}/${subdir}/shaders"
  OUT_DIR="${OUT_BASE}/${subdir}"
  mkdir -p "${OUT_DIR}"

  for ext in "${EXTS[@]}"; do
    for src in "${SHADER_DIR}"/*."${ext}"; do
      stem="$(basename "${src}" ."${ext}")"
      if [[ "${subdir}" == "graphics" ]]; then
        out_name="${stem}_${ext}.spv"
      else
        out_name="${stem}.spv"
      fi
      raw_spv="${TMP_DIR}/${subdir}_${out_name%.spv}.raw.spv"
      gv_spv="${TMP_DIR}/${subdir}_${out_name%.spv}.gv.spv"
      out_spv="${OUT_DIR}/${out_name}"

      if [[ "${subdir}" == "graphics" ]]; then
        # Match spv_manifest.json (W4-32): graphics shaders are compiled directly
        # with glslc -O without a standalone spirv-opt -O re-run, which preserves
        # byte-for-byte identity for swg_uber_pbr_frag.spv (and all 4 graphics .spv).
        echo "[glslc]            ${subdir}/${stem}.${ext}"
        glslc --target-env=vulkan1.3 --target-spv=spv1.6 -O -I "${SHADER_DIR}" "${src}" -o "${out_spv}"
      else
        echo "[glslc]            ${subdir}/${stem}.${ext}"
        glslc --target-env=vulkan1.3 --target-spv=spv1.6 -O -I "${SHADER_DIR}" "${src}" -o "${raw_spv}"

        echo "[spirv-opt]        ${subdir}/${out_name}"
        spirv-opt -O "${raw_spv}" -o "${out_spv}"
      fi

      echo "[spirv-val]        ${subdir}/${out_name}"
      spirv-val --target-env vulkan1.3 "${out_spv}"

      echo "[glslangValidator] ${subdir}/${stem}.${ext}"
      glslangValidator -V --target-env vulkan1.3 -I"${SHADER_DIR}" "${src}" -o "${gv_spv}"

      COUNT=$((COUNT + 1))
    done
  done
done

echo "Done: compiled, optimized, and validated ${COUNT} shaders into ${OUT_BASE}."
