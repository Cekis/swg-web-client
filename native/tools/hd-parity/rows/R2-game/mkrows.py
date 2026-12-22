#!/usr/bin/env python3
"""Build rows.tsv for R2-game from the P14 census (compile/tu-diff.tsv), with ratchet row ids.
Classification: hd_delta=absent -> hd-rebase (coordinator 2026-12-21: closes when the freeze is rebased on 7e1a2185);
PCH-only First*.cpp -> pch-only; otherwise portdiff.compare() decides identical / abi-only, and anything it
rejects is behaviour. The port-delta of hd-rebase rows is also classified (evidence column) so the rebase can keep it.
usage: mkrows.py [<frozen tree>]"""
import csv, glob, importlib.util, os, sys

H = os.path.dirname(os.path.abspath(__file__)); HP = os.path.dirname(os.path.dirname(H)); M = os.path.dirname(os.path.dirname(HP))
sys.path.insert(0, HP)
import ratchet  # noqa: E402  (make_id, read_tsv, normalize)
spec = importlib.util.spec_from_file_location("portdiff", os.path.join(H, "portdiff.py")); pd = importlib.util.module_from_spec(spec); spec.loader.exec_module(pd)

LIBS = """engine/client/library/clientGame engine/client/library/clientObject engine/client/library/clientAnimation
engine/client/library/clientSkeletalAnimation engine/client/library/clientParticle engine/client/library/clientTextureRenderer
engine/shared/library/sharedGame engine/shared/library/sharedObject engine/shared/library/sharedUtility
engine/shared/library/sharedTerrain game/shared/library/swgSharedUtility""".split()
R4 = ("CameraDynamics", "CosmeticHitStop", "TraumaCameraShake", "XInputHaptics", "SkeletonNextGenSolver")
OTHERS = {"material10", "terrain10", "critic10", "codex", "P2-audio"}
OPEN = {"patched", "replaced-by-platform", "excluded", "missing"}
BEHAVIOUR = {  # rows diffed by hand: why they are behaviour and what is done
    "engine/client/library/clientSkeletalAnimation/src/shared/appearance/SoftwareBlendSkeletalShaderPrimitive.cpp":
        ("wasm selects native's x64 SSE path (TRY_FOR_SSE/_M_X64 mapped to __EMSCRIPTEN__ = native values) but wasm has no "
         "MXCSR: fillHardX64 sets FTZ natively, so tiny mul/add results flush to +-0 on x64 and stay denormal on wasm "
         "(NOTES-client.md DIVERGENCE)",
         "ported: TU-scoped MXCSR.FTZ emulation (platform/wasm/include/SwgWasmMxcsr.h) for the x64 intrinsic block",
         "test:mxcsr_ftz_test"),
}


def main():
    tree = sys.argv[1] if len(sys.argv) > 1 else sorted(glob.glob(os.path.join(M, ".src-trees", "wasm64-*[0-9]")))[-1]
    data = ratchet.normalize(ratchet.read_tsv(os.path.join(HP, "compile", "tu-diff.tsv")))
    seen, out = {}, []
    for r in data:
        r["category"] = r.get("category") or "tu-diff"
        rid = r.get("id") or ratchet.make_id("compile", r, seen)
        rel = r["native_path"]
        if not any(rel.startswith(l + "/") for l in LIBS) or r["status"] not in OPEN:
            continue
        if r["owner"] in OTHERS or any(k in rel for k in R4):
            continue
        ev = r["evidence"]
        if r.get("hd_delta") == "absent":
            cls, action, proof = "hd-rebase", "none here: closes when the integrator rebases the freeze on the HD source", ""
            wp = os.path.join(tree, rel)
            if os.path.islink(wp):
                ev = "wasm TU is the upstream file (no port delta); native HD 7e1a2185 changes it"
            else:
                got, used, why = pd.compare(open(os.path.join(pd.NATIVE_SRC, rel), encoding="latin-1").read(),
                                            open(wp, encoding="latin-1").read(), rel)
                ev = ("port delta vs upstream: " + (("%s (rules %s)" % (got, ",".join(used))) if not why else "OTHER: " + why)
                      + "; keep the port delta when rebasing; native HD 7e1a2185 changes the file")
        elif r["status"] == "excluded":
            cls, action, proof = "pch-only", "close by check", "check:r2game-" + rid
            ev = "First*.cpp: only #include/#pragma lines (portdiff pch rule)"
        elif rel in BEHAVIOUR:
            why, action, proof = BEHAVIOUR[rel]
            cls, ev = "behaviour", why
        else:
            got, used, why = pd.compare(open(os.path.join(pd.NATIVE_SRC, rel), encoding="latin-1").read(),
                                        open(os.path.join(tree, rel), encoding="latin-1").read(), rel)
            if why:
                cls, action, proof, ev = "behaviour", "TODO", "", why
            else:
                cls, action, proof = got, "close by check", "check:r2game-" + rid
                ev = "portdiff rules %s; %s" % (",".join(used) or "-", "linked=N" if "linked=N" in r["evidence"] else "linked=Y")
        out.append([rid, rel, cls, ev.replace("\t", " "), action, proof])
    with open(os.path.join(H, "rows.tsv"), "w") as f:
        f.write("id\tnative_path\tclass\tevidence\taction\tproof\n")
        for o in out:
            f.write("\t".join(o) + "\n")
    from collections import Counter
    print(len(out), dict(Counter(o[2] for o in out)))


if __name__ == "__main__":
    main()
