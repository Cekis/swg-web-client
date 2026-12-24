#!/bin/bash
# identity_test.sh: compiles and runs identity_test.cpp with the C++ compiler of this computer (CXX, default c++).
set -e; cd "$(dirname "$0")"; o=$(mktemp -d); trap 'rm -r "$o"' EXIT
${CXX:-c++} -std=gnu++14 -Wall -Wextra -O2 identity_test.cpp -o "$o/t"; "$o/t"
for n in 0 1 55 56 57 63 64 65 119 120 128 8992; do head -c $n /dev/urandom > "$o/f"
  [ "$("$o/t" "$o/f")" = "$(sha256sum < "$o/f" | cut -d' ' -f1)" ] || { echo "FAIL: $n bytes differ from sha256sum"; exit 1; }; done
echo "same sums as sha256sum for 12 lengths"
