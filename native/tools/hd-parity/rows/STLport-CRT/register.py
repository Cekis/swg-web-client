#!/usr/bin/env python3
"""Append checks.tsv / proof.tsv lines for every `ok` row in check.log (idempotent; skips ids already registered).
Rows whose reason cites a test get that test as proof (test:stlport_mt_test / test:mathoverload_test) as well as
being covered by their stlcrt-<id> check; proof.tsv takes the test where one is named."""
import os, re, datetime
H = os.path.expandvars("${SWG_PORT_ROOT}/logs/hd-parity")
W = os.path.join(H, "rows", "STLport-CRT")
LOG = "logs/hd-parity/rows/STLport-CRT/check.log"
checks = open(os.path.join(H, "checks.tsv")).read()
proofs = open(os.path.join(H, "proof.tsv")).read()
today = datetime.date.today().isoformat()
add_c, add_p = [], []
for line in open(os.path.join(W, "check.log")):
    m = re.match(r"^ok (\S+) (\S+) (.*)$", line.rstrip("\n"))
    if not m:
        continue
    i, cls, why = m.groups()
    name = "stlcrt-" + i
    if ("\n" + name + "\t") not in checks:
        desc = f"STLport/CRT: {i} is {cls} (rows/STLport-CRT/run.sh: liveness of both builds' preprocessed STLport, nextgen identity, hand.py)"
        add_c.append(f"{name}\t{LOG}\t^ok {re.escape(i)} {cls} \t{desc}")
    proof = "check:" + name
    if "test:stlport_mt_test" in why:
        proof = "test:stlport_mt_test"
    elif "test:mathoverload_test" in why:
        proof = "test:mathoverload_test"
    if ("\n" + i + "\t") not in proofs:
        add_p.append(f"{i}\t{proof}\tSTLport/CRT (Claude)\t{today}\t{cls}: {why[:160]}")
with open(os.path.join(H, "checks.tsv"), "a") as f:
    f.writelines(l + "\n" for l in add_c)
with open(os.path.join(H, "proof.tsv"), "a") as f:
    f.writelines(l + "\n" for l in add_p)
print(f"checks +{len(add_c)}, proofs +{len(add_p)}")
