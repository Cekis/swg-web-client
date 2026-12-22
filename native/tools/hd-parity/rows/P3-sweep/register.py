#!/usr/bin/env python3
"""Append one checks.tsv entry (p3s-<id>) and one proof.tsv line per `ok` row of rows/P3-sweep/check.log.
Idempotent: skips names/ids already present. `open`/`FAIL` rows are never registered. Owners unchanged."""
import os, re, sys
H = os.path.dirname(os.path.abspath(__file__))
HP = os.path.dirname(os.path.dirname(H))
LOG = "logs/hd-parity/rows/P3-sweep/check.log"
chk = open(os.path.join(HP, "checks.tsv")).read()
prf = open(os.path.join(HP, "proof.tsv")).read()
have_chk = set(l.split("\t")[0] for l in chk.splitlines())
have_prf = set(l.split("\t")[0] for l in prf.splitlines())
add_c, add_p = [], []
for line in open(os.path.join(H, "check.log")):
    m = re.match(r"^ok (\S+) (\S+): (.*)$", line.rstrip("\n"))
    if not m: continue
    rid, cls, why = m.groups()
    name = "p3s-" + rid.replace("/", "-").replace("?", "").replace("(", "").replace(")", "").replace(".", "-")
    if name not in have_chk:
        add_c.append(f"{name}\t{LOG}\t^ok {re.escape(rid)} \tP3 sweep: {rid} is {cls} (rows/P3-sweep/run-check.sh: " +
                     why.replace("\t", " ")[:240] + ")")
    if rid not in have_prf:
        add_p.append(f"{rid}\tcheck:{name}\tP3 sweep (Claude)\t2026-12-21\t{cls}: " + why.replace("\t", " ")[:200])
if "--dry" not in sys.argv:
    with open(os.path.join(HP, "checks.tsv"), "a") as f:
        for l in add_c: f.write(l + "\n")
    with open(os.path.join(HP, "proof.tsv"), "a") as f:
        for l in add_p: f.write(l + "\n")
print(f"register: {len(add_c)} checks, {len(add_p)} proofs{' (dry)' if '--dry' in sys.argv else ''}")
