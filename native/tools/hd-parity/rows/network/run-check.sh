#!/usr/bin/env bash
# run-check.sh <frozen tree> (network lane): rewrites check.log (read by checks.tsv net-* entries). Read-only, ~2 s.
exec python3 -I "$(dirname "$(readlink -f "$0")")/check.py" "$@"
