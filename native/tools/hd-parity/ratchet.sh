#!/usr/bin/env bash
# P17 parity ratchet. Usage: ratchet.sh <frozen-tree> [install]
# Runs compile/, divergence/ and config/ run.sh (or RATCHET_TSV_{COMPILE,DIVERGENCE,CONFIG}=<tsv> overrides),
# merges into backlog.tsv + counts.json + STATUS.md + history.jsonl here, and snapshots runs/<freeze>/.
# Exit 0 ratchet holds, 1 ratchet broken, 2 generator missing/failed (state untouched), 3 usage.
# Env: RATCHET_STATE=<dir> (ledger dir, default here), RATCHET_GEN_ROOT=<dir> (generator root, default here),
#      RATCHET_FREEZE=<name> (default basename of tree), RATCHET_ACCEPT='<reason>' (accept a baseline rise).
set -uo pipefail
H=$(cd "$(dirname "$0")" && pwd)
exec 8>"$H/.ratchet.lock"; flock 8
exec python3 -I "$H/ratchet.py" "$@"
