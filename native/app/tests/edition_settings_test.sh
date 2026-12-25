#!/usr/bin/env bash
# edition_settings_test.sh: the settings of Classic and HD in one run of the game, with the real ConfigFile.cpp and OptionManager.cpp,
# then the same with planted faults, each of which has to be found. Needs only g++. SWG_SRC_TREE = the source tree (default: this
# repository's native/source). Exit 0 = pass.
set -u
D=$(cd "$(dirname "$0")" && pwd); T=$(readlink -f "${SWG_SRC_TREE:-$D/../../source}")/engine/shared/library
O=$(mktemp -d) || exit 2; trap 'rm -rf -- "${O:?}"' EXIT
N=0; bad=0
one() { # name, sed on ConfigFile.cpp, sed on OptionManager.cpp
  N=$((N+1)); S=$O/$N; mkdir -p "$S/run" "$S/s/real" "$S/s/sharedFoundation" "$S/s/sharedUtility" "$S/s/sharedFile"
  sed "$2" "$T/sharedFoundation/src/shared/ConfigFile.cpp" > "$S/s/ConfigFile.cpp"
  # the remembered names move out of the function, so that the test can begin anew
  sed "$3" "$T/sharedUtility/src/shared/OptionManager.cpp" | sed '/^		static Named namedInEdition \[2\];/d; s/^	bool ms_optionManagersEnabled = true;/&\n	std::map<std::string, bool> namedInEdition [2];/' > "$S/s/OptionManager.cpp"
  echo 'static void namedReset () { namedInEdition [0].clear (); namedInEdition [1].clear (); }' >> "$S/s/OptionManager.cpp"
  sed '/Tag.h"/d' "$T/sharedFoundation/src/shared/ConfigFile.h" > "$S/s/real/ConfigFile.h"
  cp "$T/sharedFoundation/src/shared/ConfigFileEdition.h" "$S/s/sharedFoundation/"
  cp "$T/sharedUtility/src/shared/OptionManager.h" "$S/s/sharedUtility/"; cp "$T/sharedFile/src/shared/FileEdition.h" "$S/s/sharedFile/"
  g++ -std=c++17 -g -w -fsanitize=address,undefined -I"$S/s" -I"$D/edition_settings_stub" "$D/edition_settings_test.cpp" -o "$S/t" 2> "$S/log" ||
    { echo "$1: does not compile"; grep -m8 error "$S/log"; exit 2; }
  ASAN_OPTIONS=detect_leaks=0 "$S/t" "$S/run" > "$S/out" 2>&1; R=$?
}
plant() {
  one "$1" "$2" "$3"
  if cmp -s "$S/s/ConfigFile.cpp" "$O/1/s/ConfigFile.cpp" && cmp -s "$S/s/OptionManager.cpp" "$O/1/s/OptionManager.cpp"; then echo "NOT PLANTED: $1"; bad=1
  elif [ $R != 0 ]; then echo "planted, found: $1"; else echo "PLANTED, NOT FOUND: $1"; bad=1; fi
}
one real '' ''; tail -12 "$S/out"; [ $R = 0 ] || exit 1
plant "HD files also for Classic" 's/onlyHd = true;/onlyHd = false;/' ''
plant "later files only for HD" 's/if (ms_original && !ms_filling)/if (false)/' ''
plant "one set answers for both" 's/return ms_original && ConfigFileEdition::isOriginal() ? ms_original : all;/return all;/' ''
plant "names remembered for both editions together" '' 's/\[ConfigFileEdition::isOriginal () ? 1 : 0\]/[0]/'
plant "the player's choice is lost" '' 's/iter->m_chosen  = findSaved (option) != 0;/iter->m_chosen = false;/'
plant "shipped values become choices" '' 's/return value == option.m_found ? option.m_chosen : value != option.m_shipped;/return true;/'
plant "Classic values are saved for HD" '' 's/if (ConfigFileEdition::hasBoth () && option.getType () <= Option::T_int/if (false/'
plant "registered twice" '' 's/if (!ConfigFileEdition::isReadingAgain ())/if (true)/'
plant "an option without a reader keeps its value" '' 's/if (!iter->m_readAgain && !iter->m_rests)/if (false)/'
plant "a value of the other edition stays as default" '' 's/case Option::T_int:   \*back->m_int .*/case Option::T_int: break;/'
plant "a line of the last time stays" '' 's/lines->removeKey (iter->m_name);/{}/'
exit $bad
