#!/usr/bin/env bash
# R4-nextgen: rerun both classification checks against a frozen tree (default: the tree of build/current64) and write
# the logs registered in logs/hd-parity/checks.tsv. Rerun after every freeze and after rerunning run-tests.sh.
H=$(cd "$(dirname "$0")" && pwd)
python3 -I $H/check_nextgen.py "$@" > $H/check_nextgen.log 2>&1; a=$?
python3 -I $H/check_video.py "$@" > $H/check_video.log 2>&1; b=$?
tail -n1 $H/check_nextgen.log $H/check_video.log
exit $(( a | b ))
