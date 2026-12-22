#!/usr/bin/env bash
set -euo pipefail

# ==========================================================================
# run_wine_smoke.sh
#
# Runs gl08_smoke_test.exe under Proton Experimental (preferred) or system
# Wine against the live host Vulkan driver (RTX 4080 via winevulkan.dll).
#
# Uses an isolated WINEPREFIX by default so the live SWG game prefix and
# user.cfg are never touched.
# ==========================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXE_PATH="${SCRIPT_DIR}/gl08_smoke_test.exe"

CORE_DLL=""
SHIM_DLL=""
HEADLESS=0
SKIP_SHIM=0
WINE_BIN="${WINE:-}"
PROTON_DIR="${PROTON_DIR:-${HOME}/.steam/steam/steamapps/common/Proton - Experimental}"
PREFIX_DIR="${WINEPREFIX:-/tmp/gl08-smoke-wineprefix}"
EXTRA_ARGS=()

usage() {
	cat <<EOF
Usage: $(basename "$0") [options]

Options:
  --core-dll <path>   Path to gl08_core.dll (POSIX or Windows path)
  --shim-dll <path>   Path to gl08_r.dll (POSIX or Windows path)
  --headless          Run without creating a hidden Win32 window
  --skip-shim         Skip gl08_r.dll GetApi() verification
  --wine <bin>        Explicit wine binary (overrides Proton/auto-detect)
  --proton <dir>      Proton installation directory (default: Proton - Experimental)
  --prefix <dir>      WINEPREFIX directory (default: /tmp/gl08-smoke-wineprefix)
  --exe <path>        Override path to gl08_smoke_test.exe
  --help, -h          Show this help text and exit 0

Environment:
  WINEDEBUG           Default: -all
  VK_ICD_FILENAMES    Passed through if set
  NVIDIA_DRIVER_CAPABILITIES  Defaults to graphics,compute,utility if unset
EOF
}

while [[ $# -gt 0 ]]; do
	case "$1" in
		--core-dll)
			CORE_DLL="$2"
			shift 2
			;;
		--shim-dll)
			SHIM_DLL="$2"
			shift 2
			;;
		--headless)
			HEADLESS=1
			shift
			;;
		--skip-shim)
			SKIP_SHIM=1
			shift
			;;
		--wine)
			WINE_BIN="$2"
			shift 2
			;;
		--proton)
			PROTON_DIR="$2"
			shift 2
			;;
		--prefix)
			PREFIX_DIR="$2"
			shift 2
			;;
		--exe)
			EXE_PATH="$2"
			shift 2
			;;
		--help|-h)
			usage
			exit 0
			;;
		*)
			echo "Unknown option: $1" >&2
			usage >&2
			exit 1
			;;
	esac
done

if [[ ! -f "$EXE_PATH" ]]; then
	echo "ERROR: gl08_smoke_test.exe not found at: $EXE_PATH" >&2
	echo "Compile it first with:" >&2
	echo "  x86_64-w64-mingw32-gcc -std=c11 -O2 -Wall -Wextra -Werror -I../Gl08Abi -static-libgcc gl08_smoke_test.c -o gl08_smoke_test.exe -lkernel32 -luser32" >&2
	exit 1
fi

# Resolve Wine / Proton binary
RUNTIME_LABEL="custom"
if [[ -z "$WINE_BIN" ]]; then
	if [[ -x "${PROTON_DIR}/files/bin/wine" ]]; then
		WINE_BIN="${PROTON_DIR}/files/bin/wine"
		RUNTIME_LABEL="Proton ($(basename "$PROTON_DIR"))"
	elif command -v wine64 >/dev/null 2>&1; then
		WINE_BIN="$(command -v wine64)"
		RUNTIME_LABEL="system wine64"
	elif command -v wine >/dev/null 2>&1; then
		WINE_BIN="$(command -v wine)"
		RUNTIME_LABEL="system wine"
	else
		echo "ERROR: No Proton or Wine binary found." >&2
		exit 1
	fi
fi

mkdir -p "$PREFIX_DIR"

# Convert POSIX path to Wine Z:\ path if needed
to_win_path() {
	local p="$1"
	if [[ "$p" == /* ]]; then
		local abs
		abs="$(readlink -f "$p" 2>/dev/null || echo "$p")"
		echo "Z:${abs//\//\\}"
	else
		echo "$p"
	fi
}

if [[ -n "$CORE_DLL" ]]; then
	EXTRA_ARGS+=(--core-dll "$(to_win_path "$CORE_DLL")")
fi
if [[ -n "$SHIM_DLL" ]]; then
	EXTRA_ARGS+=(--shim-dll "$(to_win_path "$SHIM_DLL")")
fi
if [[ "$HEADLESS" -eq 1 ]]; then
	EXTRA_ARGS+=(--headless)
fi
if [[ "$SKIP_SHIM" -eq 1 ]]; then
	EXTRA_ARGS+=(--skip-shim)
fi

export WINEPREFIX="$PREFIX_DIR"
export WINEDEBUG="${WINEDEBUG:--all}"
export WINEARCH="${WINEARCH:-win64}"
export NVIDIA_DRIVER_CAPABILITIES="${NVIDIA_DRIVER_CAPABILITIES:-graphics,compute,utility}"

# Ensure winevulkan loads natively through Wine/Proton and never gets disabled
export WINEDLLOVERRIDES="${WINEDLLOVERRIDES:-vulkan-1=n,b}"

# If Proton wine is used, add Proton lib directories cleanly
if [[ -d "${PROTON_DIR}/files/lib" && "$WINE_BIN" == "${PROTON_DIR}"* ]]; then
	export LD_LIBRARY_PATH="${PROTON_DIR}/files/lib:${PROTON_DIR}/files/lib64${LD_LIBRARY_PATH:+:${LD_LIBRARY_PATH}}"
fi

EXE_WIN="$(to_win_path "$EXE_PATH")"

echo "[run_wine_smoke] runtime : ${RUNTIME_LABEL} (${WINE_BIN})"
echo "[run_wine_smoke] version : $("$WINE_BIN" --version 2>&1 || true)"
echo "[run_wine_smoke] prefix  : ${WINEPREFIX}"
echo "[run_wine_smoke] exe     : ${EXE_PATH}"
echo "[run_wine_smoke] args    : ${EXTRA_ARGS[*]:-(default)}"
echo

set +e
"$WINE_BIN" "$EXE_WIN" "${EXTRA_ARGS[@]}"
RC=$?
set -e

echo
echo "[run_wine_smoke] exit code: ${RC}"
exit "$RC"
