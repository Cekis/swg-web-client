#!/usr/bin/env python3
"""hdng_ledger_check (Claude HD-NEXTGEN lane, 21 Dec 2026): every nextgen.cfg key that native hd-cut Direct3d9.cpp's
own reader (loadGl07ParityConfig) parses must not be described as "no consumer in native" in the P16 config ledger
(logs/hd-parity/config/keys.tsv) or the merged backlog (logs/hd-parity/backlog.tsv), and must cite its Direct3d9 line.
Usage: hdng_ledger_check.py [keys.tsv] [backlog.tsv]"""
import os, re, sys
M = os.path.expandvars("${SWG_PORT_ROOT}")
D3D = M + "/.src-trees/hd-cut-f53d6ec7/src/engine/client/application/Direct3d9/src/win32/Direct3d9.cpp"
keys = sys.argv[1] if len(sys.argv) > 1 else M + "/logs/hd-parity/config/keys.tsv"
backlog = sys.argv[2] if len(sys.argv) > 2 else M + "/logs/hd-parity/backlog.tsv"
ini, sec, inside = {}, None, False
for i, line in enumerate(open(D3D, encoding="latin-1").read().split("\n"), 1):
    if "static void loadGl07ParityConfig(" in line: inside = True
    if not inside: continue
    if "ConfigFile::getKey" in line: break
    m = re.search(r'_stricmp\(section, "([^"]+)"\)', line)
    if m: sec = m.group(1)
    for k in re.findall(r'_stricmp\(key, "(\w+)"\)', line):
        ini.setdefault("ngcfg-%s/%s" % (sec, k.lower()), i)
checks = fails = 0
def check(ok, msg):
    global checks, fails
    checks += 1
    if not ok:
        fails += 1; print("FAIL " + msg)
checks += 1
if len(ini) < 15: fails += 1; print("FAIL native reader scan found %d keys" % len(ini))
for path in (keys, backlog):
    rows = {l.split("\t")[0]: l for l in open(path, encoding="utf-8", errors="replace") if l.startswith("ngcfg-")}
    for rid, line in sorted(ini.items()):
        r = rows.get(rid)
        if r is None: continue   # key not in NextGenConfig's parser: no ledger row to be wrong
        check("no consumer in native" not in r, "%s %s says no consumer in native (Direct3d9.cpp:%d reads it)" % (os.path.basename(path), rid, line))
        check("Direct3d9.cpp:%d" % line in r or "; field " in r and " used by " in r, "%s %s does not cite Direct3d9.cpp:%d" % (os.path.basename(path), rid, line))
print("hdng_ledger_check: %d checks, %d failures" % (checks, fails))
sys.exit(1 if fails else 0)
