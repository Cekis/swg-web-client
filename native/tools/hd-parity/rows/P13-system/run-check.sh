#!/usr/bin/env bash
# P13-system row checks (run by master/run-row-checks.sh <tree>): rewrites check.log here.
H=$(cd "$(dirname "$0")" && pwd)
exec python3 -I "$H/p13check.py" "$@"
