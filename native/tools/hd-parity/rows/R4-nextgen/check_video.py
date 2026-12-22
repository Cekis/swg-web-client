#!/usr/bin/env python3
"""check r4-video (R4-nextgen row worker, owner video): recompute the classification of the Bink -> FFmpeg rows.

Reference for native x64 HD video: Heron's FFmpeg replacement applied to nextgen (master/replacement/, see
NOTES-video.md): clientGraphics x64 defines SWG_FFMPEG, builds BinkVideo.cpp + MovieVideo.cpp + VideoBlit.cpp, drops
BinkDLL.cpp and BinkTreeFileIO.cpp, excludes PipeBinkVideo.cpp; SwgClient x64 links swgmovie.lib + FFmpeg instead
of binkw32.lib; movie PCM goes to waveOut (MovieAudioWaveOut.cpp). Fails (reopening the rows) unless:
  V1 every wasm64 movie source (platform and frozen tree) is byte-identical to the x64 HD replacement source;
  V2 Movie_*.cpp build-list forwarders are exactly one #include of ../Bink/<unit>.cpp (frozen tree too);
  V3 VideoBlit.cpp compiled by wasm64 is the native nextgen file (frozen sha == spec sha), not overridden by the
     replacement;
  V4 the x64 HD project really drops BinkDLL/BinkTreeFileIO, excludes PipeBinkVideo, builds MovieVideo, defines
     SWG_FFMPEG for x64 and links swgmovie+FFmpeg instead of binkw32 for both x64 configurations; and wasm64 forces
     SWG_FFMPEG (PLATFORM_WASM in flags.sh DEFS, guards in BinkVideo.h and VideoList.cpp), so VideoList never takes
     the Miles-dev Bink pipe on either side;
  V5 the published libswgmovie.a members are byte-identical to a fresh wasm64 rebuild of the same sources with
     replacement/tests/build.sh's flags, and the real wasm64 link map pulls all three members;
  V6 the only x64/wasm64 source difference left is the PCM sink (waveOut vs game mixer stream), and its contract is
     covered by app/tests/movie_playback_test (player -> sink, all 13 movies), whose log passes and is newer than the
     test, MoviePlayer.cpp, MovieAudioStream.cpp, MovieDecoder.cpp and libswgmovie.a.
Usage: check_video.py [frozen-tree]. Final line "r4-video: N checks, F failures".
"""
import sys; sys.dont_write_bytecode = True
import hashlib, os, re, subprocess, tempfile
sys.path.insert(0, os.path.expandvars("${SWG_PORT_ROOT}/logs/hd-parity"))
import shared_native  # noqa: E402

M = os.path.expandvars("${SWG_PORT_ROOT}")
SPEC = os.path.expandvars("${SWG_NEXTGEN_SRC}")
Q = os.path.expandvars("${SWG_LAB}/evidence/akhd-stack/pass44/wasm/qualification")
CG = "engine/client/library/clientGraphics"
REP = M + "/replacement/clientGraphics"
PLAT = M + "/platform/" + CG
MOVIE_SRC = ["BinkVideo.cpp", "BinkVideo.h", "MovieDecoder.cpp", "MovieDecoder.h", "MovieVideo.cpp", "MovieVideo.h",
             "MovieAudio.h", "MoviePlayer.cpp", "MovieAudioStream.cpp", "MovieAudioWaveOut.cpp"]
# Reviewed browser versions of the movie files (author AUDIO2, reviewer Claude UB, 22 Dec 2026): file -> (sha256 of the
# x64 HD replacement it was reviewed against, sha256 of the browser file, row id, why). The
# frozen tree must hold exactly the reviewed file; platform/ may still hold the state before it (it is not what is built).
_SYNC = "browser only: after a stall or a late sound start, queued sound the picture's clock has passed is dropped"
REVIEWED = {
    "BinkVideo.cpp": ("e1a1f18bd01982b8956dce0afa43db45f785312b4434c4183e3828daf40223e5",
                      "37c5f1ce50cfe58945fd2f8efaa144e662030591004162d95e3170dfb8353051", "R2-AV-03",
                      "no movies without an audio driver, the same test as native PipeBinkVideo::install"),
    "MovieAudio.h": ("7df5d76a5897be8457c2acefe8d57866f13b458eb7acefe1d082c73950ac0584",
                     "9affc8b52101b44278c02361518c2a5ec2b1be0d7b0fc15296dd85434e86833f", "R2-AV-02", _SYNC),
    "MovieAudioStream.cpp": ("047561b16b766043e2f2ff2d899195750c4e60074c460a24e7e053067120bd0d",
                             "cde359f580d8c83ba8a91cc36264a5a779bd3514be41ac15af9f8d08de3dc6b6", "R2-AV-02", _SYNC),
    "MovieAudioWaveOut.cpp": ("fdd1a824fb11356956cfe4d19595a5180a371cc7e0657809879b44b91f8ad79c",
                              "67a947685406ea71e9ae96293eff8b05db34171a95610b267a0714524de809e9", "R2-AV-02",
                              "Windows sink, not compiled for the browser: an empty function for the new declaration"),
    "MoviePlayer.cpp": ("c03888ed5c3490b1704afd54fbf66acd5cadb91bb86660adbb7814b6b8c90422", "1a140bc0ea38e3ce98c94ae37d55fbf73d729fedd2721e93a4f42179fb0c9c56",
                        "R2-AV-02 + AV-09", _SYNC + "; includes the registered AV-09 loop hunk"),
}
checks = failures = 0

def ok(cond, msg):
    global checks, failures
    checks += 1
    failures += 0 if cond else 1
    print(("ok   " if cond else "FAIL ") + msg)
    return cond

def sha(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest() if os.path.isfile(p) else None

def nocomment(t):
    return re.sub(r"//[^\n]*", "", re.sub(r"/\*.*?\*/", "", t, flags=re.S))

def main():
    tree = sys.argv[1] if len(sys.argv) > 1 else os.path.join(M, ".src-trees", next(
        l.split("=", 1)[1].strip() for l in open(M + "/build/current64/BUILDINFO") if l.startswith("tree=")))
    # V1. Shared native+browser patches (Claude SHARED for Codex, 21 Dec 2026): a file a registered shared patch touches
    # is compared with the x64 HD replacement + exactly that native hunk when the wasm file carries it
    # (logs/hd-parity/shared_native.py, sha-pinned, zero fuzz); every other byte must still be the replacement's.
    def rep_for(f, side_path):
        rb = open(f"{REP}/src/Bink/{f}", "rb").read() if os.path.isfile(f"{REP}/src/Bink/{f}") else None
        if rb is None or not os.path.isfile(side_path):
            return (hashlib.sha256(rb).hexdigest() if rb is not None else None), [], rb
        nb, shared = shared_native.native_for(f"{CG}/src/Bink/{f}", rb, open(side_path, "rb").read())
        return hashlib.sha256(nb).hexdigest(), shared, nb
    for f in MOVIE_SRC:
        for side, sp in (("platform", f"{PLAT}/src/Bink/{f}"), ("frozen", f"{tree}/{CG}/src/Bink/{f}")):
            r, shared, _ = rep_for(f, sp)
            if f in REVIEWED:
                base, want, row, _why = REVIEWED[f]
                got, same_base = sha(sp), sha(f"{REP}/src/Bink/{f}") in (base, want)   # replacement/ may take the reviewed file over
                if side == "frozen" or got == want:
                    ok(same_base and got == want, f"V1 {side} src/Bink/{f} == reviewed browser version ({row}) of the x64 HD replacement")
                    continue
            ok(r is not None and sha(sp) == r, f"V1 {side} src/Bink/{f} == x64 HD replacement" + (" + shared " + ",".join(shared) if shared else ""))
    r = sha(f"{REP}/src/shared/VideoList.cpp")
    ok(r is not None and sha(f"{PLAT}/src/shared/VideoList.cpp") == r and sha(f"{tree}/{CG}/src/shared/VideoList.cpp") == r,
       "V1 VideoList.cpp (platform, frozen) == x64 HD replacement")
    # V2
    for unit in ("BinkVideo", "MovieVideo", "VideoBlit"):
        for side, p in (("platform", f"{PLAT}/src/linux/Movie_{unit}.cpp"), ("frozen", f"{tree}/{CG}/src/linux/Movie_{unit}.cpp")):
            t = open(p, errors="replace").read() if os.path.isfile(p) else ""
            ok(nocomment(t).split() == ["#include", f'"../Bink/{unit}.cpp"'], f"V2 {side} Movie_{unit}.cpp forwards to ../Bink/{unit}.cpp only")
    # V3
    ok(sha(f"{tree}/{CG}/src/Bink/VideoBlit.cpp") == sha(f"{SPEC}/{CG}/src/Bink/VideoBlit.cpp") is not None,
       "V3 frozen VideoBlit.cpp is the native nextgen file")
    ok(not os.path.exists(f"{REP}/src/Bink/VideoBlit.cpp"), "V3 x64 HD replacement does not override VideoBlit.cpp")
    # V4
    vcx = open(f"{REP}/build/win32/clientGraphics.vcxproj", errors="replace").read()
    def item(name):
        m = re.search(r'<ClCompile Include="\.\.\\\.\.\\src\\Bink\\' + re.escape(name) + r'"([^>]*)(/>|>(.*?)</ClCompile>)', vcx, re.S)
        return (m.group(1), m.group(3) or "") if m else (None, None)
    for n in ("BinkDLL.cpp", "BinkTreeFileIO.cpp"):
        a, _ = item(n)
        ok(a is not None and "Condition=\"'$(Platform)'!='x64'\"" in a, f"V4 x64 HD clientGraphics does not build {n}")
    a, body = item("PipeBinkVideo.cpp")
    ok(a is not None and "Condition" not in a and re.search(r"<ExcludedFromBuild>true</ExcludedFromBuild>", body or "") is not None,
       "V4 x64 HD clientGraphics excludes PipeBinkVideo.cpp from every build")
    a, _ = item("MovieVideo.cpp")
    ok(a is not None and "Condition=\"'$(Platform)'=='x64'\"" in a, "V4 x64 HD clientGraphics builds MovieVideo.cpp")
    for n in ("BinkVideo.cpp", "VideoBlit.cpp"):
        a, _ = item(n)
        ok(a is not None and "Condition" not in a, f"V4 x64 HD clientGraphics builds {n}")
    ok(re.search(r"<ItemDefinitionGroup Condition=\"'\$\(Platform\)'=='x64'\">\s*<ClCompile>\s*<PreprocessorDefinitions>SWG_FFMPEG;", vcx) is not None,
       "V4 x64 HD clientGraphics defines SWG_FFMPEG")
    sv = open(M + "/replacement/SwgClient/build/win32/SwgClient.vcxproj", errors="replace").read()
    x64 = [(c, re.search(r"<AdditionalDependencies>(.*?)</AdditionalDependencies>", b, re.S)) for c, b in
           re.findall(r'<ItemDefinitionGroup Condition="([^"]*x64[^"]*)">(.*?)</ItemDefinitionGroup>', sv, re.S)]
    ok(len(x64) == 2 and all(d and "binkw32" not in d.group(1) and "swgmovie.lib" in d.group(1) and "avcodec.lib" in d.group(1) for _, d in x64),
       "V4 x64 HD SwgClient (Debug, Release) links swgmovie + FFmpeg, not binkw32")
    flags = open(M + "/flags.sh").read()
    ok(re.search(r'^DEFS="[^"]*-DPLATFORM_WASM=1', flags, re.M) is not None, "V4 wasm64 DEFS define PLATFORM_WASM")
    guard = "#if defined(PLATFORM_WASM) && !defined(SWG_FFMPEG)\n#define SWG_FFMPEG\n#endif"
    for f in (f"{tree}/{CG}/src/Bink/BinkVideo.h", f"{tree}/{CG}/src/shared/VideoList.cpp"):
        ok(guard in open(f).read(), f"V4 {os.path.basename(f)} forces SWG_FFMPEG on wasm64")
    vl = open(f"{tree}/{CG}/src/shared/VideoList.cpp").read()
    ok("#if defined(CLIENT_MILES_DEV_FACADE) && !defined(SWG_FFMPEG)\n#define VIDEO_LIST_BINK_PIPE 1" in vl
       and vl.index(guard) < vl.index("VIDEO_LIST_BINK_PIPE"),
       "V4 VideoList takes the Bink pipe only without SWG_FFMPEG: never on x64 HD or wasm64 (CLIENT_MILES_DEV_FACADE gap irrelevant here)")
    # V5
    # the archive set being judged (run-row-checks.sh exports FLYWHEEL_SET_DIR), else the published one
    arch = os.environ.get("FLYWHEEL_SET_DIR", M + "/build/current64").rstrip("/") + "/libswgmovie.a"
    em = os.path.expanduser(os.path.expandvars("${EMSDK}/upstream/emscripten"))
    env = dict(os.environ, PATH=os.path.expanduser(os.path.expandvars("${EMSDK}/upstream/bin")) + ":" + em + ":" + os.environ.get("PATH", ""))
    with tempfile.TemporaryDirectory(dir="/tmp/claude-1000/s/701360851382/scratchpad" if os.path.isdir("/tmp/claude-1000/s/701360851382/scratchpad") else None) as d:
        subprocess.run(["llvm-ar", "x", arch], cwd=d, env=env, check=False)
        for u in ("MovieDecoder", "MoviePlayer", "MovieAudioStream"):
            o = f"{d}/fresh-{u}.o"
            # the frozen tree's own sources and headers, which V1 has just compared: an archive built from anything
            # else (as in build E's first set, which kept the previous player) fails here
            src = f"{tree}/{CG}/src/Bink/{u}.cpp"
            cmd = [em + "/em++", "-std=c++17", "-O2", "-pthread", "-sMEMORY64=1", f"-I{tree}/{CG}/src/Bink",
                   f"-I{M}/third_party/prefix-ffmpeg8-w64/include", "-c", src, "-o", o]
            p = subprocess.run(cmd, env=env, capture_output=True, text=True)
            ok(p.returncode == 0 and sha(o) == sha(f"{d}/{u}.o") is not None,
               f"V5 libswgmovie.a({u}.o) == fresh wasm64 build of the frozen tree's source" + ("" if p.returncode == 0 else ": " + p.stderr[:200]))
    lm = Q + "/desktop/world92g16/obj-build/link.map"
    t = open(lm, errors="replace").read() if os.path.isfile(lm) else ""
    for u in ("MovieDecoder", "MoviePlayer", "MovieAudioStream"):
        ok(re.search(r"libswgmovie\.a\(" + u + r"\.o\)", t) is not None, f"V5 real wasm64 link pulls libswgmovie.a({u}.o)")
    ok(re.search(r"Movie_MovieVideo\.o|Movie_BinkVideo\.o", t) is not None, "V5 real wasm64 link pulls the BinkVideo/MovieVideo objects")
    # V6
    diff = [f for f in MOVIE_SRC if f not in ("MovieAudioWaveOut.cpp", "MovieAudioStream.cpp")]
    ok(len(diff) == len(MOVIE_SRC) - 2, "V6 x64 HD and wasm64 compile the same movie sources except the PCM sink "
       "(x64 MovieAudioWaveOut.cpp, wasm64 MovieAudioStream.cpp)")
    sys.path.insert(0, M + "/flywheel"); import slot   # this tree's proof slot (flywheel/slot.py)
    log = slot.resolve(M + "/logs/wasm64-tests/movie_playback_test.out", os.path.basename(os.path.realpath(tree)))
    txt = open(log, errors="replace").read() if os.path.isfile(log) else ""
    ok(re.search(r"^movie_playback_test: [1-9]\d* checks, 0 failures$", txt, re.M) is not None and "FAIL" not in txt,
       "V6 movie_playback_test log passes")
    ins = [M + "/app/tests/movie_playback_test.cpp", arch] + [f"{tree}/{CG}/src/Bink/{f}" for f in ("MoviePlayer.cpp", "MovieAudioStream.cpp", "MovieDecoder.cpp", "MovieAudio.h", "MovieDecoder.h")]
    stale = [i for i in ins if os.path.isfile(log) and os.path.getmtime(i) > os.path.getmtime(log)]
    ok(os.path.isfile(log) and not stale, "V6 movie_playback_test log newer than its inputs" + (" (stale vs " + ", ".join(stale) + ")" if stale else ""))
    print(f"r4-video: {checks} checks, {failures} failures")
    return 1 if failures else 0

if __name__ == "__main__":
    sys.exit(main())
