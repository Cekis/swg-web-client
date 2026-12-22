#!/bin/bash
set -uo pipefail
umask 077
D=$(cd "$(dirname "$0")" && pwd)
exec 9>>"$D/lock"
flock -x 9 || exit 2
printf '%s\n' 'checking frozen inputs' >"$D/check.log" || exit 2
log=$(mktemp "$D/.rc.XXXXXX") || exit 2
rc=0
(LC_ALL=C python3 -IB "$D/binding.py" "$1" commander && LC_ALL=C python3 -IB "$D/check.py" "$@") >"$log" 2>&1 || rc=$?
mv -f "$log" "$D/check.log" || exit 2
tail -1 "$D/check.log"
exit "$rc"
