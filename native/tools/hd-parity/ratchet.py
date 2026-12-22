#!/usr/bin/env python3
"""P17 parity ratchet: merge the compile / divergence / config censuses into one backlog, verify proofs,
compare with the last passing freeze, render STATUS.md. Called by ratchet.sh; see README section in STATUS.md
and the board post for the row/claim/proof rules.

Exit codes: 0 ratchet holds; 1 ratchet broken (player-visible open rows up, an owner lost, a bad owner tag);
2 a census generator is missing/failed/unreadable (state is NOT updated, so a broken generator can never look
like progress); 3 usage error.
"""
import csv, datetime, hashlib, io, json, os, re, subprocess, sys, time

H = os.path.dirname(os.path.abspath(__file__))                       # .../master/logs/hd-parity
M = os.path.dirname(os.path.dirname(H))                              # .../master
G = os.path.abspath(os.environ.get("RATCHET_GEN_ROOT", H))          # where <census>/run.sh live
S = os.path.abspath(os.environ.get("RATCHET_STATE", H))             # ledger/state dir (fixtures use their own)
TESTS_SRC = os.environ.get("RATCHET_TESTS_SRC", os.path.join(M, "app", "tests"))
TESTS_LOG = os.environ.get("RATCHET_TESTS_LOG", os.path.join(M, "logs", "wasm64-tests"))
CENSUSES = ["compile", "divergence", "config", "runtime"]           # P14, P15, P16, runtime parity (logs/runtime-census)
# Optional censuses: skipped (no rows, no failure) when the generator root has no <census>/run.sh and no
# RATCHET_TSV_<CENSUS> is set (fixtures, older generator roots). runtime = live-server browser-vs-native galaxy census.
OPTIONAL_CENSUSES = {"runtime"}
OWNERS = {"material10", "terrain10", "critic10", "codex", "P2-audio", "P3-wasm64", "P6P7-load-camera",
          "P11-input-window", "P12-files", "P13-system", "video", "network", "gateway", "unowned"}
CANON = {o.lower(): o for o in OWNERS}
# P15 spells owners in words; map them onto the vocabulary. "new" = needs a new worker = unowned (counted, must reach 0).
OWNER_ALIAS = {"p2 audio": "P2-audio", "p3 wasm64": "P3-wasm64", "p11 input/window": "P11-input-window",
               "p12 files": "P12-files", "p13 kernel/system": "P13-system", "p13 system": "P13-system",
               "p6p7 load/camera": "P6P7-load-camera", "new": "unowned"}
# Censuses whose rows are divergent by construction and carry no status column (P15: equal/non-divergent sites are
# `drop` in its overrides.tsv and never appear). Their rows are status=open until proof.tsv closes them.
STATUSLESS_OPEN = {"divergence"}
# Censuses whose generator `id` is a sequence number (P15-00001), not stable across freezes: derive ours instead.
SEQUENTIAL_IDS = {"divergence"}
# Severity buckets: pv (player-visible), latent, cosmetic, unknown (untriaged).
SEV_BUCKET = {"player-visible": "pv", "player": "pv", "pv": "pv", "latent": "latent", "internal": "latent",
              "cosmetic-log": "cosmetic", "cosmetic": "cosmetic", "debug": "cosmetic", "dev": "cosmetic", "log": "cosmetic"}
CLOSED_BY_CENSUS = {"match", "same", "identical", "parity", "honoured", "honored", "compiled", "archive-present"}        # generator itself proved no divergence
PASS_RE = re.compile(r"passed \(0 failures\)|\b\d+ checks, 0 failures|^\S+: ok\s*$|^\S+: PASS\s*$|^\S+ passed\s*$", re.M)
FAIL_RE = re.compile(r"\bFAIL(ED|URE)?\b|\b[1-9]\d* failures?\b|\bAborted\b|RuntimeError", re.M)
# Flywheel (2026-12-21): a test:<name> log must carry the flywheel/prove.sh stamp naming the tree being ratcheted
# (first line `# flywheel-proof tree=<tree basename> set=<set id> ...`), so a log from an older tree or an ad-hoc
# LIBDIR cannot close a row. RATCHET_SET=<set id> also pins the set. RATCHET_REQUIRE_STAMP=0 turns the check off
# (recorded in counts.json and STATUS.md; never for a gated publish).
REQUIRE_STAMP = os.environ.get("RATCHET_REQUIRE_STAMP", "1") != "0"
STAMP_RE = re.compile(r"^# flywheel-proof ((?:\S+=\S*\s*)+)$")
# Proof slots (21 Dec 2026): flywheel/prove.sh writes each freeze+set's stamped logs to its own slot
# (logs/wasm64-tests/by-tree/<tree>/<setid>/, flywheel/slot.py); the flat logs are only the latest prove of any tree.
# A tree that has a slot is verified from that slot alone (RATCHET_SET picks the set), so proving another freeze never
# changes this tree's verdicts. Fixtures that set RATCHET_TESTS_LOG keep the flat layout.
sys.path.insert(0, os.path.join(M, "flywheel"))
try:
    import slot as _slot
except ImportError:
    _slot = None
try:
    import stamp as _stamp   # test-source sha (staleness by sha, integrator 21 Dec 2026)
except ImportError:
    _stamp = None
SLOTS = _slot is not None and "RATCHET_TESTS_LOG" not in os.environ


def tests_log_for(tree_name):
    if SLOTS and tree_name:
        d = _slot.slot_dir(tree_name)
        if d:
            return d
    return TESTS_LOG
COLS = ["id", "census", "feature", "status", "owner", "severity", "evidence", "proof", "category", "path"]


def die(code, msg):
    print("ratchet: " + msg, file=sys.stderr)
    sys.exit(code)


def read_tsv(path):
    with open(path, newline="", encoding="utf-8", errors="replace") as f:
        lines = [l for l in f if l.strip() and not l.startswith("#")]
    if not lines:
        return []
    r = csv.DictReader(io.StringIO("".join(lines)), delimiter="\t", quoting=csv.QUOTE_NONE)
    r.fieldnames = [c.strip().lower() for c in r.fieldnames]
    return [{k: (v or "").strip() for k, v in row.items() if k} for row in r]


def normalize(rows):
    """Map census-specific headers onto the ratchet's: *status -> status, *owner -> owner, *_path/key/symbol -> path."""
    if not rows:
        return rows
    cols = list(rows[0])
    def pick(want, pred):
        if want in cols:
            return None
        return next((c for c in cols if pred(c)), None)
    alias = {"status": pick("status", lambda c: c.endswith("status")),
             "owner": pick("owner", lambda c: c.endswith("owner")),
             "path": pick("path", lambda c: c.endswith("_path") or c in ("key", "symbol", "native_lib", "file"))}
    for r in rows:
        for want, src in alias.items():
            if src:
                r[want] = r.get(src, "")
    return rows


def bucket(sev):
    s = (sev or "").strip().lower()
    return SEV_BUCKET.get(s) or ("pv" if s.startswith("player") else "unknown")


def is_player(sev):
    return sev == "pv"


def has_cols(census, cols):
    return "owner" in cols and ("status" in cols or census in STATUSLESS_OPEN)


def census_tsv(census, tree, install, workdir):
    """Return the census TSV path: env override, else run <census>/run.sh <tree> [install]."""
    env = os.environ.get("RATCHET_TSV_" + census.upper())
    if env:
        if not os.path.isfile(env):
            die(2, f"{census}: RATCHET_TSV_{census.upper()}={env} does not exist")
        return [env]
    gen = os.path.join(G, census, "run.sh")
    if not os.path.isfile(gen):
        if census in OPTIONAL_CENSUSES:
            return []
        die(2, f"{census}: generator {gen} missing")
    args = ["bash", gen, tree] + ([install] if census == "config" and install else [])
    start = time.time() - 1
    p = subprocess.run(args, capture_output=True, text=True)
    with open(os.path.join(workdir, census + ".gen.log"), "w") as f:
        f.write(f"$ {' '.join(args)}\nexit {p.returncode}\n--- stderr\n{p.stderr}")
    if p.returncode != 0:
        die(2, f"{census}: generator exited {p.returncode} (log {workdir}/{census}.gen.log)")
    out = p.stdout.strip().splitlines()
    if out and os.path.isfile(out[-1].strip()):                      # generator printed its output path
        return [out[-1].strip()]
    if out and "status" in out[0].lower().split("\t") and "owner" in out[0].lower().split("\t"):
        path = os.path.join(workdir, census + ".stdout.tsv")         # generator wrote the TSV to stdout
        with open(path, "w") as f:
            f.write(p.stdout)
        return [path]
    fresh = [os.path.join(dp, n) for dp, _, ns in os.walk(os.path.join(G, census)) for n in ns
             if n.endswith(".tsv") and n != "overrides.tsv" and os.path.getmtime(os.path.join(dp, n)) >= start]
    fresh = [f for f in sorted(fresh) if has_cols(census, set((normalize(read_tsv(f)[:1]) or [{}])[0]))]
    if fresh:
        return fresh                                                 # every fresh TSV with status+owner columns
    die(2, f"{census}: generator wrote no TSV with status and owner columns (or print its path as the last stdout line)")


def make_id(census, row, seen):
    cat = row.get("category") or census
    path = re.sub(r":\d+(:\d+)?$", "", row.get("path", ""))         # line numbers must not move an id
    key = row.get("key", "") if row.get("key", "") != row.get("path", "") else ""   # P15 snippet hash
    snip = row.get("snippet") or key or row.get("feature") or ""
    snip = re.sub(r"\s+", " ", snip).strip()
    h = hashlib.sha1(f"{census}\0{cat}\0{path}\0{snip}".encode()).hexdigest()[:12]
    base = f"{census[:3]}-{re.sub(r'[^A-Za-z0-9_.-]+', '_', cat)[:24]}-{h}"
    seen[base] = seen.get(base, 0) + 1
    return base if seen[base] == 1 else f"{base}~{seen[base]}"


def newest(paths):
    return max((os.path.getmtime(p) for p in paths), default=0)


def read_stamp(path):
    try:
        with open(path, errors="replace") as f:
            m = STAMP_RE.match(f.readline().rstrip("\n"))
    except OSError:
        return None
    return dict(kv.split("=", 1) for kv in m.group(1).split()) if m else None


def verify_proof(proof, checks, tree_name=None):
    """Return (ok, reason). Proof forms: test:<name> | check:<name>."""
    kind, _, name = proof.partition(":")
    name = name.strip()
    if kind == "test":
        if not re.fullmatch(r"[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*", name):
            return False, f"bad test name {name!r}"
        src = [os.path.join(TESTS_SRC, n) for n in os.listdir(TESTS_SRC)
               if n == name or n.startswith(name + ".") or n.startswith(name + "_test.")] \
            if os.path.isdir(TESTS_SRC) else []
        if os.path.isdir(os.path.join(TESTS_SRC, name)):
            src += [os.path.join(dp, n) for dp, _, ns in os.walk(os.path.join(TESTS_SRC, name)) for n in ns]
        if not src:
            return False, f"no test source app/tests/{name}*"
        logs = []
        for TL_ in dict.fromkeys((tests_log_for(tree_name), TESTS_LOG)):   # the tree's slot first; flat (still stamp-checked) after
            logs = [os.path.join(TL_, name + s) for s in (".out", ".log")]
            logs = [l for l in logs if os.path.isfile(l)]
            if not logs and os.path.isdir(os.path.join(TL_, name)):
                d = os.path.join(TL_, name)
                logs = [os.path.join(d, n) for n in os.listdir(d) if n.endswith((".out", ".log"))]
            if logs:
                break
        if not logs:
            return False, f"no run log logs/wasm64-tests/{name}.out|.log"
        log = max(logs, key=os.path.getmtime)
        text = open(log, errors="replace").read()
        if not PASS_RE.search(text):
            return False, f"{os.path.basename(log)} has no pass line"
        if FAIL_RE.search(text):
            return False, f"{os.path.basename(log)} reports a failure"
        # Staleness (integrator, 21 Dec 2026): a log stamped src=<sha> is the proof of the test source this freeze ran;
        # a later edit of app/tests does not make it stale (it applies when the freeze is proven again). Only a log
        # without src= falls back to the old rule (older than the test source = stale).
        ran = (read_stamp(log) or {}).get("src")
        srcnote = ""
        if ran:
            cur = _stamp.src_sha(name, TESTS_SRC) if _stamp else None
            srcnote = f", test source {ran}" + ("" if cur == ran else f" (since edited to {cur})")
        elif os.path.getmtime(log) < newest(src):
            return False, f"{os.path.basename(log)} is older than the test source (stale run)"
        if REQUIRE_STAMP and tree_name:
            st = read_stamp(log)
            if st is None:
                return False, f"{os.path.basename(log)} has no flywheel stamp (stale: not produced by flywheel/prove.sh for this tree)"
            if st.get("tree") != tree_name:
                return False, f"{os.path.basename(log)} was produced against tree {st.get('tree')}, not {tree_name} (stale)"
            want_set = os.environ.get("RATCHET_SET", "").strip()
            if want_set and st.get("set") != want_set:
                return False, f"{os.path.basename(log)} was produced against set {st.get('set')}, not {want_set} (stale)"
            return True, f"{os.path.basename(log)} passed (tree {st.get('tree')}, set {st.get('set')}{srcnote})"
        return True, f"{os.path.basename(log)} passed"
    if kind == "check":
        c = checks.get(name)
        if not c:
            return False, f"check {name!r} not registered in checks.tsv"
        log = c.get("log", "")
        log = log if os.path.isabs(log) else os.path.join(M, log)
        if SLOTS and tree_name:
            log = _slot.resolve(log, tree_name)   # a prove-harvested log: this tree's slot copy
        if not os.path.isfile(log):
            return False, f"check log {log} missing"
        try:
            ok_re = re.compile(c.get("pass_regex") or PASS_RE.pattern, re.M)
        except re.error as e:
            return False, f"bad pass_regex: {e}"
        text = open(log, errors="replace").read()
        if not ok_re.search(text):
            return False, f"check log has no pass match"
        if FAIL_RE.search(text) and not c.get("pass_regex"):
            return False, "check log reports a failure"
        return True, f"{os.path.basename(log)} passed"
    return False, f"unknown proof kind {kind!r} (use test:<name> or check:<name>)"


def load_map(path, key, val):
    out = {}
    if os.path.isfile(path):
        for r in read_tsv(path):
            if r.get(key) and r.get(val):
                out[r[key]] = r[val]                                 # later lines win
    return out


def main():
    if len(sys.argv) < 2:
        die(3, "usage: ratchet.sh <frozen-tree> [install]")
    tree = os.path.abspath(sys.argv[1]); install = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else ""
    if not os.path.isdir(tree):
        die(3, f"frozen tree {tree} is not a directory")
    freeze = os.environ.get("RATCHET_FREEZE") or os.path.basename(tree.rstrip("/"))
    now = datetime.datetime.now().astimezone().isoformat(timespec="seconds")
    run = os.path.join(S, "runs", freeze); os.makedirs(run, exist_ok=True)

    rows = []
    for census in CENSUSES:
        overrides = load_map(os.path.join(G, census, "overrides.tsv"), "id", "owner")
        seen = {}
        for path in census_tsv(census, tree, install, run):
            try:
                data = normalize(read_tsv(path))
            except Exception as e:
                die(2, f"{census}: cannot read {path}: {e}")
            if data and not has_cols(census, set(data[0])):
                die(2, f"{census}: {path} lacks a status or owner column")
            table = os.path.splitext(os.path.basename(path))[0]
            for r in data:
                cat = r.get("category") or (census if table == census else table)
                r["category"] = cat
                rid = (census not in SEQUENTIAL_IDS and r.get("id")) or make_id(census, r, seen)
                status = r.get("status") or ("open" if census in STATUSLESS_OPEN and "status" not in r else "")
                rows.append({"id": rid, "census": census,
                             "feature": r.get("feature") or r.get("snippet") or r.get("description") or r.get("path", ""),
                             "status": status, "owner": overrides.get(rid, r.get("owner", "")),
                             "severity": bucket(r.get("severity")), "evidence": r.get("evidence", ""),
                             "proof": "", "category": cat, "path": r.get("path", "")})

    claims = load_map(os.path.join(S, "claims.tsv"), "id", "owner")
    checks = {r["name"]: r for r in read_tsv(os.path.join(S, "checks.tsv"))} if os.path.isfile(os.path.join(S, "checks.tsv")) else {}
    proofs = load_map(os.path.join(S, "proof.tsv"), "id", "proof")
    ids = {r["id"] for r in rows}
    problems, bad_owner, rejected = [], [], []
    for r in rows:
        if r["id"] in claims:
            r["owner"] = claims[r["id"]]
        o = r["owner"].strip().lower()
        r["owner"] = CANON.get(o) or OWNER_ALIAS.get(o) or r["owner"]
        if r["owner"] == "unowned":
            r["owner"] = ""
        if r["owner"] and r["owner"] not in OWNERS:
            bad_owner.append((r["id"], r["owner"])); r["evidence"] = (r["evidence"] + f" | rejected owner tag {r['owner']!r}").strip(" |")
            r["owner"] = ""
        if r["status"].lower() in CLOSED_BY_CENSUS:
            r["proof"] = f"census:{r['census']}:{r['status'].lower()}"
        elif r["id"] in proofs:
            ok, why = verify_proof(proofs[r["id"]], checks, os.path.basename(tree.rstrip("/")))
            if ok:
                r["proof"] = proofs[r["id"]]
            else:
                rejected.append((r["id"], proofs[r["id"]], why))
                r["evidence"] = (r["evidence"] + f" | proof rejected: {proofs[r['id']]} ({why})").strip(" |")
    stray = sorted(set(proofs) - ids)

    hist_path = os.path.join(S, "history.jsonl")
    history = [json.loads(l) for l in open(hist_path)] if os.path.isfile(hist_path) else []
    # Baseline = the last passing freeze BEFORE this one (freeze names sort by time). Re-measuring an older freeze
    # (flywheel turn.sh --fast on the published set while a newer freeze exists) must not compare it with a later one.
    older = [h for h in history if h["freeze"] < freeze] if any(h["freeze"] > freeze for h in history) else \
            [h for h in history if h["freeze"] != freeze]
    base = next((h for h in reversed(older) if h.get("gate_ok")), None)
    prev_rows = {}
    if base and os.path.isfile(os.path.join(S, "runs", base["freeze"], "backlog.tsv")):
        prev_rows = {r["id"]: r for r in read_tsv(os.path.join(S, "runs", base["freeze"], "backlog.tsv"))}

    open_rows = [r for r in rows if not r["proof"]]
    def tally(key, sel=open_rows):
        d = {}
        for r in sel:
            k = key(r) or "unowned"; d[k] = d.get(k, 0) + 1
        return dict(sorted(d.items()))
    counts = {
        "freeze": freeze, "tree": tree, "install": install, "generated": now,
        "baseline": base["freeze"] if base else None,
        "stamp_required": REQUIRE_STAMP, "set": os.environ.get("RATCHET_SET") or None,
        "totals": {"rows": len(rows), "open": len(open_rows), "closed": len(rows) - len(open_rows),
                   "open_player": sum(is_player(r["severity"]) for r in open_rows),
                   "open_unowned": sum(not r["owner"] for r in open_rows),
                   "open_unknown_severity": sum(r["severity"] == "unknown" for r in open_rows)},
        "open_by_owner": tally(lambda r: r["owner"]),
        "open_by_severity": tally(lambda r: r["severity"]),
        "open_by_census": tally(lambda r: r["census"]),
        "open_player_by_census": tally(lambda r: r["census"], [r for r in open_rows if is_player(r["severity"])]),
        "open_unknown_by_census": tally(lambda r: r["census"], [r for r in open_rows if r["severity"] == "unknown"]),
        "open_player_by_owner": tally(lambda r: r["owner"], [r for r in open_rows if is_player(r["severity"])]),
    }

    # --- ratchet gate against the last passing freeze
    reasons = []
    pb = (base or {}).get("open_player_by_census", {})
    known = [c for c in CENSUSES if base and c in base.get("censuses", [])]
    now_p = sum(counts["open_player_by_census"].get(c, 0) for c in known)
    was_p = sum(pb.get(c, 0) for c in known)
    if base and now_p > was_p:
        reasons.append(f"open player-visible rows rose {was_p} -> {now_p} (censuses {','.join(known)}) vs {base['freeze']}")
    ub = (base or {}).get("open_unknown_by_census", {})
    now_u = sum(counts["open_unknown_by_census"].get(c, 0) for c in known)
    was_u = sum(ub.get(c, 0) for c in known)
    if base and now_u > was_u:
        reasons.append(f"open rows without a severity rose {was_u} -> {now_u} (an untriaged row could hide a player-visible one)")
    lost = [r for r in rows if not r["owner"] and r["id"] not in claims
            and prev_rows.get(r["id"], {}).get("owner", "") not in ("", "unowned")]
    if lost:
        reasons.append(f"{len(lost)} row(s) lost their owner: " + ", ".join(r["id"] for r in lost[:10]))
    open_ids = {r["id"] for r in open_rows}
    bad_owner = [(i, t) for i, t in bad_owner if i in open_ids]          # closed rows need no owner
    if bad_owner:
        reasons.append(f"{len(bad_owner)} open row(s) carry an owner tag outside the vocabulary: " +
                       ", ".join(sorted({t for _, t in bad_owner})))
    # flywheel: claims.tsv is authoritative, so a lane label there ("P11 worker (Claude)") is refused outright, with the
    # line to fix, instead of silently dropping the owner.
    bad_claims = sorted({(i, o) for i, o in claims.items()
                         if not (CANON.get(o.strip().lower()) or OWNER_ALIAS.get(o.strip().lower()))})
    if bad_claims:
        reasons.append(f"claims.tsv has {len(bad_claims)} owner tag(s) outside the vocabulary ("
                       + ", ".join(sorted({repr(o) for _, o in bad_claims})) + "; e.g. " + ", ".join(i for i, _ in bad_claims[:3])
                       + "): use one of " + ", ".join(sorted(OWNERS)))
    accept = os.environ.get("RATCHET_ACCEPT", "").strip()
    gate_ok = not reasons or bool(accept)
    prev_open = {i for i, r in prev_rows.items() if not r.get("proof")}
    cur_open = {r["id"] for r in open_rows}
    diff = {"new_open": sorted(cur_open - set(prev_rows)), "closed_since": sorted(i for i in prev_open if i in ids and i not in cur_open),
            "reopened": sorted(i for i, r in prev_rows.items() if r.get("proof") and i in cur_open),
            "vanished_without_proof": sorted(prev_open - ids)}
    counts["delta"] = {k: (counts["totals"][k] - base["totals"][k]) if base else None for k in counts["totals"]}
    counts["diff_vs_baseline"] = {k: len(v) for k, v in diff.items()}
    counts["gate"] = {"ok": gate_ok, "reasons": reasons, "accepted": accept or None}
    counts["proofs"] = {"rejected": [{"id": i, "proof": p, "why": w} for i, p, w in rejected], "stray_ids": stray}

    # --- write state
    rows.sort(key=lambda r: (bool(r["proof"]), not is_player(r["severity"]), r["census"], r["id"]))
    def write_backlog(p):
        with open(p, "w", newline="") as f:
            w = csv.writer(f, delimiter="\t", lineterminator="\n", quoting=csv.QUOTE_NONE, escapechar="\\")
            w.writerow(COLS)
            for r in rows:
                w.writerow([re.sub(r"[\t\r\n]+", " ", r[c]) for c in COLS])
    for d in (run, S):
        write_backlog(os.path.join(d, "backlog.tsv"))
        json.dump(counts, open(os.path.join(d, "counts.json"), "w"), indent=1)
    json.dump(diff, open(os.path.join(run, "diff.json"), "w"), indent=1)
    entry = {"freeze": freeze, "generated": now, "gate_ok": gate_ok, "accepted": accept or None, "reasons": reasons,
             "censuses": sorted({r["census"] for r in rows}), "totals": counts["totals"], "open_player_by_census": counts["open_player_by_census"],
             "open_unknown_by_census": counts["open_unknown_by_census"],
             "open_by_owner": counts["open_by_owner"], "open_player_by_owner": counts["open_player_by_owner"],
             "stamp_required": REQUIRE_STAMP, "set": counts.get("set")}
    history = [h for h in history if h["freeze"] != freeze] + [entry]
    if any(h["freeze"] > freeze for h in history[:-1]):                 # a re-measured older freeze keeps its place
        history.sort(key=lambda h: h["freeze"])
    with open(hist_path + ".tmp", "w") as f:
        f.writelines(json.dumps(h) + "\n" for h in history)
    os.replace(hist_path + ".tmp", hist_path)
    status_md(counts, rows, history, diff, rejected, stray)

    t = counts["totals"]
    line = (f"parity ratchet {freeze}: rows={t['rows']} open={t['open']} open_player={t['open_player']} "
            f"unowned={t['open_unowned']} closed={t['closed']} baseline={counts['baseline']} gate={'ok' if gate_ok else 'FAIL'}")
    print(line)
    open(os.path.join(S, "LAST"), "w").write(line + "\n")
    for r in reasons:
        print("  " + ("accepted: " if accept else "FAIL: ") + r, file=sys.stderr)
    sys.exit(0 if gate_ok else 1)


def status_md(c, rows, history, diff, rejected, stray):
    t = c["totals"]; L = []
    L += [f"# HD Remaster parity status (wasm64)", "",
          f"Generated {c['generated']} by `logs/hd-parity/ratchet.sh` from freeze `{c['freeze']}`. "
          f"Baseline: `{c['baseline']}`. Test-log stamps: {'required' if c.get('stamp_required') else '**not required**'}"
          + (f" (set `{c['set']}`)" if c.get('set') else "") + f". Gate: **{'OK' if c['gate']['ok'] else 'FAIL'}**"
          + (f" (accepted: {c['gate']['accepted']})" if c['gate']['accepted'] else "") + ".", ""]
    for r in c["gate"]["reasons"]:
        L.append(f"- {r}")
    d = c["delta"]
    byid = {r["id"]: r for r in rows}
    fmt = lambda k: f"{t[k]}" + (f" ({d[k]:+d})" if d.get(k) is not None else "")
    # Prose only, never counted or gated: known gaps whose rows are held until they land with their fix.
    kf = os.path.join(os.path.dirname(os.path.abspath(__file__)), "known-uncounted.txt")
    known = [l.strip() for l in open(kf) if l.strip() and not l.startswith("#")] if os.path.isfile(kf) else []
    known = [f"{t['open_player']} open player-visible rows in the ratchet, plus {len(known)} known and not yet counted: " + "; ".join(known), ""] if known else []
    L += ["", "## Totals", "", "| rows | open | open player-visible | open unowned | open unknown severity | closed (proof) |",
          "|---:|---:|---:|---:|---:|---:|",
          f"| {fmt('rows')} | {fmt('open')} | {fmt('open_player')} | {fmt('open_unowned')} | {fmt('open_unknown_severity')} | {fmt('closed')} |", "",
          f"Since baseline: {len(diff['new_open'])} new open, {len(diff['closed_since'])} closed, "
          f"{len(diff['reopened'])} reopened (proof no longer passes), {len(diff['vanished_without_proof'])} vanished without proof.", "",
          # integrator 22 Dec (coordinator): name the rows, not only the numbers (owner, severity, path).
          *[f"- {k}: `{i}` owner={(byid.get(i) or {}).get('owner') or 'unowned'} severity={(byid.get(i) or {}).get('severity') or '?'} {(byid.get(i) or {}).get('path','')}"
            for k in ('new_open', 'reopened', 'vanished_without_proof') for i in diff[k][:50]],
          *([""] if any(diff[k] for k in ('new_open', 'reopened', 'vanished_without_proof')) else []), *known,
          "## Per owner", "", "| owner | open | open player-visible | closed |", "|---|---:|---:|---:|"]
    owners = sorted({r["owner"] or "unowned" for r in rows})
    for o in owners:
        mine = [r for r in rows if (r["owner"] or "unowned") == o]
        op = [r for r in mine if not r["proof"]]
        L.append(f"| {o} | {len(op)} | {sum(is_player(r['severity']) for r in op)} | {len(mine) - len(op)} |")
    L += ["", "## Per census", "", "| census | open | open player-visible |", "|---|---:|---:|"]
    for k in CENSUSES:
        L.append(f"| {k} | {c['open_by_census'].get(k, 0)} | {c['open_player_by_census'].get(k, 0)} |")
    top = [r for r in rows if not r["proof"] and is_player(r["severity"])][:30]
    L += ["", f"## Top open player-visible rows ({len(top)} shown of {t['open_player']})", "",
          "| id | owner | status | feature | evidence |", "|---|---|---|---|---|"]
    esc = lambda s, n=90: (s[:n] + ("…" if len(s) > n else "")).replace("|", "\\|")
    for r in top:
        L.append(f"| `{r['id']}` | {r['owner'] or '**unowned**'} | {r['status']} | {esc(r['feature'])} | {esc(r['evidence'], 70)} |")
    if rejected or stray:
        L += ["", "## Proof problems", ""]
        L += [f"- `{i}` proof `{p}` rejected: {w}" for i, p, w in rejected]
        L += [f"- proof.tsv names unknown id `{i}`" for i in stray]
    L += ["", "## Trend (last 20 freezes)", "", "| freeze | generated | open | open player | unowned | closed | gate |",
          "|---|---|---:|---:|---:|---:|---|"]
    for h in history[-20:]:
        ht = h["totals"]
        L.append(f"| {h['freeze']} | {h['generated'][:16]} | {ht['open']} | {ht['open_player']} | {ht['open_unowned']} | "
                 f"{ht['closed']} | {'ok' if h['gate_ok'] else 'FAIL'}{' (accepted)' if h.get('accepted') else ''} |")
    L += ["", "## Rules", "",
          "- A row is open while its `proof` is blank. Rows close only via `proof.tsv` (`id<TAB>proof<TAB>by<TAB>date`) naming "
          "`test:<name>` (app/tests/<name>* exists; logs/wasm64-tests/<name>.out|.log passes, has no failure and is newer than the test source) "
          "or `check:<name>` registered in `checks.tsv` (`name<TAB>log<TAB>pass_regex<TAB>description`). A census status of "
          "match/same/identical/parity/honoured/compiled/archive-present is the census's own automated check.",
          "- Divergence (P15) rows have no status column: each is divergent by construction (equal sites are `drop` in P15's "
          "overrides.tsv), so it is `open` until proof.tsv closes it. P15's P15-NNNNN ids are sequence numbers that shift between "
          "freezes; the ratchet derives stable `div-` ids from category + file + snippet key. Use those in claims and proofs.",
          "- Severity buckets: pv (player-visible), latent (latent, internal), cosmetic (cosmetic-log, debug), unknown (blank).",
          "- claims.tsv is authoritative for owners. A row explicitly claimed (even as `unowned`) never counts as having lost its owner.",
          "- Claim a row by appending `id<TAB>owner<TAB>date` to `claims.tsv`. Owners: " + ", ".join(sorted(OWNERS)) + ".",
          "- The gate fails if open pv rows (severity player-visible) or open rows without a severity rise versus the last passing freeze, a row loses its owner, or an owner tag is "
          "outside the vocabulary. `RATCHET_ACCEPT='<reason>'` records a deliberate baseline reset (e.g. a census found more rows).", ""]
    open(os.path.join(S, "STATUS.md"), "w").write("\n".join(L))


if __name__ == "__main__":
    main()
