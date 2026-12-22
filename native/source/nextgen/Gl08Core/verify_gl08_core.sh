#!/usr/bin/env bash
set -euo pipefail

# ==========================================================================
# verify_gl08_core.sh
#
# Read-only CI verification check for Gl08Core artifacts:
#   1. build/gl08_core.dll exists, is PE32+ x86-64 DLL, exports ONLY
#      gl08_core_get_api, imports ONLY KERNEL32.dll + api-ms-win-crt-*.dll
#      (zero MinGW runtime / static Vulkan / delay-import DLL deps).
#   2. compiled_spv/ contains all 18/18 .spv files matching SHA-256 hashes
#      (and byte sizes) in compiled_spv/spv_manifest.json, with no missing
#      or unexpected .spv files.
#   3. Optional (--wine): runs ../Gl08SmokeTest/run_wine_smoke.sh against
#      build/gl08_core.dll (--skip-shim by default, or full shim test when
#      --shim-dll is provided) and asserts exit 0 + RESULT : PASS.
# ==========================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

DLL_PATH="${SCRIPT_DIR}/build/gl08_core.dll"
SPV_DIR="${SCRIPT_DIR}/compiled_spv"
MANIFEST_PATH="${SPV_DIR}/spv_manifest.json"
SMOKE_SCRIPT="${SCRIPT_DIR}/../Gl08SmokeTest/run_wine_smoke.sh"
EXPECTED_SPV_COUNT=18
EXPECTED_EXPORT="gl08_core_get_api"

RUN_WINE=0
SHIM_DLL=""
JSON_OUT=""

usage() {
	cat <<EOF
Usage: $(basename "$0") [options]

Options:
  --wine              Run ../Gl08SmokeTest/run_wine_smoke.sh after static checks
  --shim-dll <path>   Path to gl08_r.dll (implies full shim test when used with --wine)
  --dll <path>        Override path to gl08_core.dll (default: build/gl08_core.dll)
  --spv-dir <path>    Override path to compiled_spv/ (default: compiled_spv)
  --manifest <path>   Override path to spv_manifest.json (default: compiled_spv/spv_manifest.json)
  --json <path>       Write machine-readable JSON report to <path>
  --help, -h          Show this help text and exit 0
EOF
}

while [[ $# -gt 0 ]]; do
	case "$1" in
		--wine)
			RUN_WINE=1
			shift
			;;
		--shim-dll)
			if [[ $# -lt 2 ]]; then
				echo "ERROR: --shim-dll requires a path argument" >&2
				exit 1
			fi
			SHIM_DLL="$2"
			shift 2
			;;
		--dll)
			if [[ $# -lt 2 ]]; then
				echo "ERROR: --dll requires a path argument" >&2
				exit 1
			fi
			DLL_PATH="$2"
			shift 2
			;;
		--spv-dir)
			if [[ $# -lt 2 ]]; then
				echo "ERROR: --spv-dir requires a path argument" >&2
				exit 1
			fi
			SPV_DIR="$2"
			shift 2
			;;
		--manifest)
			if [[ $# -lt 2 ]]; then
				echo "ERROR: --manifest requires a path argument" >&2
				exit 1
			fi
			MANIFEST_PATH="$2"
			shift 2
			;;
		--json)
			if [[ $# -lt 2 ]]; then
				echo "ERROR: --json requires a path argument" >&2
				exit 1
			fi
			JSON_OUT="$2"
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

# Locate PE inspection tool
OBJDUMP_BIN=""
for candidate in x86_64-w64-mingw32-objdump objdump llvm-objdump; do
	if command -v "$candidate" >/dev/null 2>&1; then
		OBJDUMP_BIN="$(command -v "$candidate")"
		break
	fi
done

if [[ -z "$OBJDUMP_BIN" ]]; then
	echo "ERROR: No objdump tool found (tried x86_64-w64-mingw32-objdump, objdump, llvm-objdump)" >&2
	exit 1
fi

for req in file python3; do
	if ! command -v "$req" >/dev/null 2>&1; then
		echo "ERROR: Required tool '$req' not found in PATH" >&2
		exit 1
	fi
done

resolve_abs() {
	python3 -c 'import os, sys; print(os.path.abspath(sys.argv[1]))' "$1"
}

DLL_PATH="$(resolve_abs "$DLL_PATH")"
SPV_DIR="$(resolve_abs "$SPV_DIR")"
MANIFEST_PATH="$(resolve_abs "$MANIFEST_PATH")"
SMOKE_SCRIPT="$(resolve_abs "$SMOKE_SCRIPT")"
if [[ -n "$SHIM_DLL" ]]; then
	SHIM_DLL="$(resolve_abs "$SHIM_DLL")"
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

WINE_LOG=""
WINE_EXIT=""
WINE_SKIP_SHIM=1
if [[ -n "$SHIM_DLL" ]]; then
	WINE_SKIP_SHIM=0
fi

# Run Wine smoke test in bash if requested, capturing output + exit code
if [[ "$RUN_WINE" -eq 1 ]]; then
	WINE_LOG="${TMP_DIR}/wine_smoke.log"
	if [[ ! -x "$SMOKE_SCRIPT" ]]; then
		echo "ERROR: Smoke script not executable or missing: $SMOKE_SCRIPT" >"$WINE_LOG"
		WINE_EXIT=127
	elif [[ ! -f "$DLL_PATH" ]]; then
		echo "ERROR: DLL missing for Wine smoke test: $DLL_PATH" >"$WINE_LOG"
		WINE_EXIT=127
	elif [[ -n "$SHIM_DLL" && ! -f "$SHIM_DLL" ]]; then
		echo "ERROR: Shim DLL missing for Wine smoke test: $SHIM_DLL" >"$WINE_LOG"
		WINE_EXIT=127
	else
		SMOKE_ARGS=(--core-dll "$DLL_PATH")
		if [[ -n "$SHIM_DLL" ]]; then
			SMOKE_ARGS+=(--shim-dll "$SHIM_DLL")
		else
			SMOKE_ARGS+=(--skip-shim)
		fi
		echo "=== Check 3: Wine Smoke Test ==="
		echo "[RUN] ${SMOKE_SCRIPT} ${SMOKE_ARGS[*]}"
		set +e
		"$SMOKE_SCRIPT" "${SMOKE_ARGS[@]}" >"$WINE_LOG" 2>&1
		WINE_EXIT=$?
		set -e
		cat "$WINE_LOG"
		echo
	fi
fi

# Run static checks (1 & 2) + evaluate optional Check 3 via Python for exact parsing & JSON output
python3 - <<'PY' \
	"$DLL_PATH" \
	"$SPV_DIR" \
	"$MANIFEST_PATH" \
	"$EXPECTED_SPV_COUNT" \
	"$EXPECTED_EXPORT" \
	"$OBJDUMP_BIN" \
	"$RUN_WINE" \
	"$SMOKE_SCRIPT" \
	"$SHIM_DLL" \
	"$WINE_SKIP_SHIM" \
	"$WINE_EXIT" \
	"$WINE_LOG" \
	"$JSON_OUT"
import datetime
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys

(
    dll_path_s,
    spv_dir_s,
    manifest_path_s,
    expected_spv_count_s,
    expected_export,
    objdump_bin,
    run_wine_s,
    smoke_script_s,
    shim_dll_s,
    wine_skip_shim_s,
    wine_exit_s,
    wine_log_s,
    json_out_s,
) = sys.argv[1:14]

expected_spv_count = int(expected_spv_count_s)
run_wine = run_wine_s == "1"
wine_skip_shim = wine_skip_shim_s == "1"

dll_path = pathlib.Path(dll_path_s)
spv_dir = pathlib.Path(spv_dir_s)
manifest_path = pathlib.Path(manifest_path_s)
core_root = spv_dir.parent

errors = []
report = {
    "script": str(pathlib.Path(core_root / "verify_gl08_core.sh")),
    "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "checks": {},
}

# ---------------------------------------------------------------------------
# Check 1: PE32+ x86-64 DLL, exports, imports
# ---------------------------------------------------------------------------
print("=== Check 1: gl08_core.dll PE / Exports / Imports ===")
c1 = {
    "status": "FAIL",
    "dll_path": str(dll_path),
    "exists": False,
    "size_bytes": None,
    "sha256": None,
    "file_type": None,
    "is_pe32_plus_x86_64_dll": False,
    "objdump_bin": objdump_bin,
    "export_address_table_count": None,
    "exports": [],
    "exports_exact_match": False,
    "imports": [],
    "disallowed_imports": [],
    "has_kernel32": False,
    "delay_import_dir_size": None,
    "errors": [],
}

if not dll_path.is_file():
    c1["errors"].append(f"DLL not found: {dll_path}")
else:
    c1["exists"] = True
    data = dll_path.read_bytes()
    c1["size_bytes"] = len(data)
    c1["sha256"] = hashlib.sha256(data).hexdigest()
    if len(data) == 0:
        c1["errors"].append("DLL is empty (0 bytes)")

    file_proc = subprocess.run(["file", "-b", str(dll_path)], capture_output=True, text=True, check=False)
    file_out = file_proc.stdout.strip()
    c1["file_type"] = file_out
    is_pe32p = "PE32+" in file_out
    is_x64 = "x86-64" in file_out
    is_dll = "(DLL)" in file_out
    c1["is_pe32_plus_x86_64_dll"] = is_pe32p and is_x64 and is_dll
    if not c1["is_pe32_plus_x86_64_dll"]:
        c1["errors"].append(f"Unexpected file type (expected PE32+ x86-64 DLL): {file_out}")

    obj_proc = subprocess.run([objdump_bin, "-p", str(dll_path)], capture_output=True, text=True, check=False)
    if obj_proc.returncode != 0:
        c1["errors"].append(f"{objdump_bin} -p failed (rc={obj_proc.returncode}): {obj_proc.stderr.strip()}")
    else:
        out = obj_proc.stdout

        # Delay Import Directory check (Entry d)
        delay_m = re.search(r"Entry\s+d\s+[0-9a-fA-F]+\s+([0-9a-fA-F]+)\s+Delay Import Directory", out)
        if delay_m:
            delay_size = int(delay_m.group(1), 16)
            c1["delay_import_dir_size"] = delay_size
            if delay_size != 0:
                c1["errors"].append(f"Delay Import Directory is non-empty (size=0x{delay_size:x})")

        # Export Address Table count
        eat_m = re.search(r"Export Address Table\s+([0-9a-fA-F]{8})\s*$", out, re.MULTILINE)
        if eat_m:
            c1["export_address_table_count"] = int(eat_m.group(1), 16)

        # Named exports from [Ordinal/Name Pointer] table
        exports = []
        in_exp = False
        for line in out.splitlines():
            if "[Ordinal/Name Pointer]" in line:
                in_exp = True
                continue
            if in_exp:
                if not line.strip():
                    break
                if "Ordinal" in line and "Hint" in line and "Name" in line:
                    continue
                m = re.match(r"^\s*\[\s*\d+\]\s+\+base\[\s*\d+\]\s+[0-9a-fA-F]+\s+(\S+)\s*$", line)
                if m:
                    exports.append(m.group(1))
        c1["exports"] = exports

        if exports != [expected_export]:
            c1["errors"].append(f"Exports mismatch: expected [{expected_export}], got {exports}")
        if c1["export_address_table_count"] is not None and c1["export_address_table_count"] != 1:
            c1["errors"].append(
                f"Export Address Table count mismatch: expected 1, got {c1['export_address_table_count']}"
            )
        c1["exports_exact_match"] = (
            exports == [expected_export]
            and (c1["export_address_table_count"] in (None, 1))
        )

        # Imports
        imports = re.findall(r"^\s*DLL Name:\s*(\S+)\s*$", out, re.MULTILINE)
        c1["imports"] = imports
        allowed_re = re.compile(r"^(KERNEL32\.dll|api-ms-win-crt-[a-z0-9-]+\.dll)$", re.IGNORECASE)
        disallowed = [dll for dll in imports if not allowed_re.match(dll)]
        c1["disallowed_imports"] = disallowed
        c1["has_kernel32"] = any(dll.lower() == "kernel32.dll" for dll in imports)

        if not imports:
            c1["errors"].append("No imported DLLs parsed from objdump output")
        if not c1["has_kernel32"]:
            c1["errors"].append("Missing expected KERNEL32.dll import")
        if disallowed:
            c1["errors"].append(f"Disallowed imported DLL(s): {disallowed}")

if not c1["errors"]:
    c1["status"] = "PASS"
    print(f"  [PASS] DLL exists: {dll_path} ({c1['size_bytes']} bytes, sha256={c1['sha256']})")
    print(f"  [PASS] Format    : {c1['file_type']}")
    print(f"  [PASS] Exports   : {c1['exports']} (EAT count={c1['export_address_table_count']})")
    print(f"  [PASS] Imports   : {len(c1['imports'])} allowed DLLs (KERNEL32.dll + {len(c1['imports']) - 1} api-ms-win-crt-*.dll)")
    if c1["delay_import_dir_size"] == 0:
        print("  [PASS] Delay IAT : empty (0 bytes)")
else:
    for err in c1["errors"]:
        print(f"  [FAIL] {err}")
    errors.extend([f"check1: {e}" for e in c1["errors"]])

report["checks"]["pe_dll_check"] = c1
print()

# ---------------------------------------------------------------------------
# Check 2: compiled_spv/ 18/18 .spv files matching spv_manifest.json SHA-256
# ---------------------------------------------------------------------------
print("=== Check 2: compiled_spv/ Manifest & SHA-256 ===")
c2 = {
    "status": "FAIL",
    "spv_dir": str(spv_dir),
    "manifest_path": str(manifest_path),
    "expected_count": expected_spv_count,
    "manifest_count": 0,
    "actual_spv_count": 0,
    "matched": 0,
    "mismatched": [],
    "missing": [],
    "unexpected": [],
    "shaders": [],
    "errors": [],
}

if not spv_dir.is_dir():
    c2["errors"].append(f"compiled_spv directory not found: {spv_dir}")
if not manifest_path.is_file():
    c2["errors"].append(f"spv_manifest.json not found: {manifest_path}")

if not c2["errors"]:
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception as exc:
        c2["errors"].append(f"Failed to parse spv_manifest.json: {exc}")
        manifest = None

    if manifest is not None:
        shaders = manifest.get("shaders")
        if not isinstance(shaders, list):
            c2["errors"].append("spv_manifest.json missing 'shaders' array")
        else:
            c2["manifest_count"] = len(shaders)
            if len(shaders) != expected_spv_count:
                c2["errors"].append(
                    f"Manifest shader count mismatch: expected {expected_spv_count}, got {len(shaders)}"
                )

            actual_files = {
                str(p.relative_to(spv_dir)): p
                for p in sorted(spv_dir.rglob("*.spv"))
                if p.is_file()
            }
            c2["actual_spv_count"] = len(actual_files)
            expected_rels = set()

            for entry in shaders:
                name = entry.get("name", "<unnamed>")
                out_rel = entry.get("output_rel", "")
                exp_sha = entry.get("sha256", "").lower()
                exp_bytes = entry.get("optimized_bytes")

                # Resolve relative to spv_dir (strip leading compiled_spv/ if present)
                rel_path = pathlib.PurePosixPath(out_rel)
                if rel_path.parts and rel_path.parts[0] == spv_dir.name:
                    sub_rel = str(pathlib.PurePosixPath(*rel_path.parts[1:]))
                else:
                    sub_rel = out_rel

                expected_rels.add(sub_rel)
                spv_file = spv_dir / sub_rel

                item = {
                    "name": name,
                    "path": str(spv_file),
                    "rel_path": sub_rel,
                    "expected_sha256": exp_sha,
                    "actual_sha256": None,
                    "expected_bytes": exp_bytes,
                    "actual_bytes": None,
                    "status": "FAIL",
                }

                if not spv_file.is_file():
                    c2["missing"].append(sub_rel)
                    c2["errors"].append(f"Missing .spv file: {sub_rel}")
                else:
                    b = spv_file.read_bytes()
                    act_sha = hashlib.sha256(b).hexdigest().lower()
                    item["actual_sha256"] = act_sha
                    item["actual_bytes"] = len(b)
                    sha_ok = act_sha == exp_sha
                    bytes_ok = (exp_bytes is None) or (len(b) == exp_bytes)
                    if sha_ok and bytes_ok:
                        item["status"] = "PASS"
                        c2["matched"] += 1
                    else:
                        reasons = []
                        if not sha_ok:
                            reasons.append(f"sha256 expected {exp_sha}, got {act_sha}")
                        if not bytes_ok:
                            reasons.append(f"bytes expected {exp_bytes}, got {len(b)}")
                        detail = "; ".join(reasons)
                        c2["mismatched"].append({"rel_path": sub_rel, "detail": detail})
                        c2["errors"].append(f"Mismatch for {sub_rel}: {detail}")

                c2["shaders"].append(item)

            unexpected = sorted(set(actual_files.keys()) - expected_rels)
            c2["unexpected"] = unexpected
            if unexpected:
                c2["errors"].append(f"Unexpected .spv file(s) not in manifest: {unexpected}")

            if c2["actual_spv_count"] != expected_spv_count:
                c2["errors"].append(
                    f"Actual .spv count mismatch: expected {expected_spv_count}, got {c2['actual_spv_count']}"
                )

if not c2["errors"]:
    c2["status"] = "PASS"
    print(f"  [PASS] Manifest & directory match: {c2['matched']}/{c2['expected_count']} .spv files verified (SHA-256 + byte size)")
    for s in c2["shaders"]:
        print(f"    OK  {s['rel_path']:32s} {s['actual_bytes']:6d} B  {s['actual_sha256'][:16]}...")
else:
    for err in c2["errors"]:
        print(f"  [FAIL] {err}")
    errors.extend([f"check2: {e}" for e in c2["errors"]])

report["checks"]["spv_manifest_check"] = c2
print()

# ---------------------------------------------------------------------------
# Check 3: Optional Wine smoke test
# ---------------------------------------------------------------------------
c3 = {
    "status": "SKIPPED",
    "requested": run_wine,
    "smoke_script": smoke_script_s,
    "skip_shim": wine_skip_shim,
    "shim_dll": shim_dll_s or None,
    "exit_code": None,
    "result_pass_found": False,
    "errors": [],
}

if run_wine:
    print("=== Check 3 Summary: Wine Smoke Test ===")
    rc = int(wine_exit_s) if wine_exit_s != "" else -1
    c3["exit_code"] = rc
    log_text = ""
    if wine_log_s and os.path.isfile(wine_log_s):
        log_text = pathlib.Path(wine_log_s).read_text(encoding="utf-8", errors="replace")
    result_ok = re.search(r"RESULT\s*:\s*PASS\b", log_text) is not None
    c3["result_pass_found"] = result_ok

    if rc != 0:
        c3["errors"].append(f"run_wine_smoke.sh exited with code {rc} (expected 0)")
    if not result_ok:
        c3["errors"].append("Output did not contain 'RESULT : PASS'")

    if not c3["errors"]:
        c3["status"] = "PASS"
        print(f"  [PASS] run_wine_smoke.sh exited 0 and reported RESULT : PASS (skip_shim={wine_skip_shim})")
    else:
        c3["status"] = "FAIL"
        for err in c3["errors"]:
            print(f"  [FAIL] {err}")
        errors.extend([f"check3: {e}" for e in c3["errors"]])
else:
    print("=== Check 3: Wine Smoke Test (SKIPPED; pass --wine to enable) ===")

report["checks"]["wine_smoke_check"] = c3
report["status"] = "PASS" if not errors else "FAIL"
report["errors"] = errors

if json_out_s:
    out_path = pathlib.Path(json_out_s)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"\nWrote JSON report: {out_path}")

print()
print(f"OVERALL: {report['status']}")
sys.exit(0 if report["status"] == "PASS" else 1)
PY
