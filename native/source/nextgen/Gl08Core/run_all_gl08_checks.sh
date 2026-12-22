#!/usr/bin/env bash
set -euo pipefail

# ==========================================================================
# run_all_gl08_checks.sh
#
# Chains all 3 Wave 4 gl08 verification suites in a single command:
#   1. ./verify_gl08_core.sh --wine --shim-dll <gl08_r.dll>
#      (PE32+ DLL checks, 18/18 SPV manifest/SHA-256, live Wine smoke)
#   2. ../Gl08SmokeTest/run_wine_smoke.sh --exe ../Gl08SmokeTest/gl08_gpu_regression.exe
#      (8/8 live RTX 4080 RGB draws + textures + VB/IB + BLAS + shim)
#   3. ../Gl08SmokeTest/run_wine_smoke.sh --exe ../Gl08SmokeTest/gl08_abi_v2_probe.exe --headless --skip-shim
#      (15/15 ABI v1+v2 canary checks)
# ==========================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

CORE_DLL="build/gl08_core.dll"
CORE_DLL_OVERRIDDEN=0
SHIM_DLL="${SWG_LAB}/game/client-x64/nextgen_stage/gl08_r.dll"

usage() {
	cat <<EOF
Usage: $(basename "$0") [options]

Options:
  --core-dll <path>   Override path to gl08_core.dll (default: build/gl08_core.dll)
  --shim-dll <path>   Override path to gl08_r.dll (default: ${SHIM_DLL})
  --help, -h          Show this help text and exit 0
EOF
}

while [[ $# -gt 0 ]]; do
	case "$1" in
		--core-dll)
			if [[ $# -lt 2 ]]; then
				echo "ERROR: --core-dll requires a path argument" >&2
				exit 1
			fi
			CORE_DLL="$(readlink -f "$2" 2>/dev/null || echo "$2")"
			CORE_DLL_OVERRIDDEN=1
			shift 2
			;;
		--shim-dll)
			if [[ $# -lt 2 ]]; then
				echo "ERROR: --shim-dll requires a path argument" >&2
				exit 1
			fi
			SHIM_DLL="$(readlink -f "$2" 2>/dev/null || echo "$2")"
			shift 2
			;;
		--help|-h)
			usage
			exit 0
			;;
		*)
			echo "ERROR: Unknown option: $1" >&2
			usage >&2
			exit 1
			;;
	esac
done

cd "$SCRIPT_DIR"

VERIFY_ARGS=(--wine --shim-dll "${SHIM_DLL}")
if [[ "${CORE_DLL_OVERRIDDEN}" -eq 1 ]]; then
	VERIFY_ARGS+=(--dll "${CORE_DLL}")
fi

echo "=== [1/3] verify_gl08_core.sh (PE32+, 18/18 SPVs, live smoke + shim) ==="
./verify_gl08_core.sh "${VERIFY_ARGS[@]}"

echo
echo "=== [2/3] gl08_gpu_regression.exe (8/8 RTX 4080 RGB draws + textures + VB/IB + BLAS + shim) ==="
../Gl08SmokeTest/run_wine_smoke.sh \
	--exe ../Gl08SmokeTest/gl08_gpu_regression.exe \
	--core-dll "${CORE_DLL}" \
	--shim-dll "${SHIM_DLL}"

echo
echo "=== [3/3] gl08_abi_v2_probe.exe (15/15 ABI v1+v2 canary checks, headless) ==="
../Gl08SmokeTest/run_wine_smoke.sh \
	--exe ../Gl08SmokeTest/gl08_abi_v2_probe.exe \
	--core-dll "${CORE_DLL}" \
	--headless \
	--skip-shim

echo
echo "=== ALL 3/3 GL08 VERIFICATION SUITES PASSED ==="
