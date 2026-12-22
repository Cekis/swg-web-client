#!/usr/bin/env python3
"""Fixture test: a cfg file reached by .include from client.cfg is loaded (ConfigFile.cpp:370-391 follows includes);
a cfg file nothing includes is reported as not loaded. Guards census.py's dead-key label for user.cfg."""
import os, sys, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import census

def folder(files):
    d = tempfile.mkdtemp(prefix="cfgfix-")
    for n, t in files.items():
        open(os.path.join(d, n), "w").write(t)
    return d

fail = 0
def check(name, cond):
    global fail
    print(("ok   " if cond else "FAIL ") + name)
    fail += 0 if cond else 1

def unloaded(d, inst):
    f = getattr(census, "unloaded_extras", None)
    if f is None:  # pre-fix behaviour: census.py marks user.cfg unloaded unconditionally
        out = {}
        p = os.path.join(d, "user.cfg")
        if os.path.isfile(p): out.update(census.parse_plain_cfg(p))
        return out
    return f(d, inst, ("user.cfg",))

# (a) client.cfg includes user.cfg: its keys are loaded, nothing is "not loaded".
a = folder({"client.cfg": '.include "user.cfg"\n[ClientGame]\nskipIntro=0\n',
            "user.cfg": "[ClientGame]\nskipIntro=1\n[SwgClient]\nstaticNonCollidableFloraDistance=1024\n"})
inst = census.parse_cfg_chain(a, "client.cfg", [], [])
check("included user.cfg is not reported as unloaded", unloaded(a, inst) == {})
check("included user.cfg key is in the loaded chain", ("SwgClient", "staticNonCollidableFloraDistance") in inst)

# (b) nothing includes user.cfg: its keys stay reported as not loaded.
b = folder({"client.cfg": "[ClientGame]\nskipIntro=0\n", "user.cfg": "[ClientGame]\nskipIntro=1\n"})
inst = census.parse_cfg_chain(b, "client.cfg", [], [])
check("unincluded user.cfg is reported as unloaded", ("ClientGame", "skipIntro") in unloaded(b, inst))
print("%d failed" % fail)
sys.exit(1 if fail else 0)
