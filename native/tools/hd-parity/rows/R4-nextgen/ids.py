#!/usr/bin/env python3
import sys; sys.dont_write_bytecode = True
"""R4-nextgen: list ratchet row ids for this worker's scope, using ratchet.py's own make_id/normalize."""
import os, re, sys, importlib.util
H = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
spec = importlib.util.spec_from_file_location("ratchet", os.path.join(H, "ratchet.py")); R = importlib.util.module_from_spec(spec); spec.loader.exec_module(R)
SCOPE = re.compile(r"nextgen/GameFeelNextGen/(CameraDynamics|CosmeticHitStop|TraumaCameraShake|XInputHaptics)\.cpp$|nextgen/AnimationNextGen/SkeletonNextGenSolver\.cpp$|clientGraphics/src/Bink/|binkw32|libswgmovie|Movie_")
C = os.path.join(H, "compile"); seen = {}
paths = sorted(os.path.join(C, n) for n in os.listdir(C) if n.endswith(".tsv"))
for p in paths:
    rows = R.normalize(R.read_tsv(p)); table = os.path.splitext(os.path.basename(p))[0]
    if rows and not {"status", "owner"} <= set(rows[0]): continue
    for r in rows:
        r["category"] = r.get("category") or table
        rid = r.get("id") or R.make_id("compile", r, seen)
        if SCOPE.search(r.get("path", "")) and r["status"] not in R.CLOSED_BY_CENSUS:
            print("\t".join([rid, table, r["path"], r["status"], r.get("owner", ""), r.get("severity", "")]))
