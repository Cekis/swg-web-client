#!/usr/bin/env bash
# fixture generator: prints its TSV path as the last stdout line
test -d "$1" || exit 9
echo "$(dirname "$0")/../../f2/divergence.tsv"
