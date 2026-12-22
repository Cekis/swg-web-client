#!/usr/bin/env bash
# hdng_ledger_check.sh (wasm64 integrator, 21 Dec 2026): flywheel wrapper for the HD-NEXTGEN lane's ledger check
# (app/tests/hdng_ledger_check.py: the ngcfg config-census rows vs Direct3d9's own nextgen.cfg reader in native HD).
# Output: $OUT/hdng_ledger_check.out. Exit 0 = pass.
set -u
M=${SWG_PORT_ROOT}
OUT=${OUT:-$M/logs/wasm64-tests}; mkdir -p $OUT
python3 -I $M/app/tests/hdng_ledger_check.py > $OUT/hdng_ledger_check.out 2>&1; rc=$?
tail -1 $OUT/hdng_ledger_check.out; exit $rc
