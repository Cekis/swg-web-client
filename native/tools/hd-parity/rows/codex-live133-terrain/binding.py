"""Deny equivalence if the compile inventory has moved to an unknown graphics source or set."""
from pathlib import Path
import sys,os,re,hashlib
def must(ok,reason):
 if not ok:raise ValueError(reason)
def digest(p):
 with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def check(t,scope):
 m=t.resolve(strict=True).parents[1]; q=m.parent/'qualification';h=q/'desktop'; d=m/'logs/hd-parity/compile'
 if scope=='commander':
  kinds={'RenderWorldCommander'};lib='clientGraphics'
  bases=['desktop/memory64/production/live133/base1/graphics/shared/RenderWorldCommander.cpp']
 elif scope=='terrain':
  lib='clientTerrain'
  bases=['naboo/terrain64/frozen132927/clean/src/'+r.split()[1] for r in (q/'naboo/terrain64/frozen132927/clean/source.plan').read_text().splitlines()]
  kinds={Path(f).stem for f in bases}
  must(len(kinds)==5,'changed terrain inventory')
 else:raise ValueError('check scope')
 base={Path(s).stem:s for s in bases}
 manifest={'set1':(h/'memory64/production/live133/set1','70a7598d883a88e5f2522eb08aef4c1deb84dd4568347e6e693ab063cae9df5a'),
           'set3':(h/'freeze44/p11/set3','7e4498992678ff34b533d8cdc70760bb403b97cc71273ab2cbbf7ecd1c180167'),
           'set4':(h/'texture185/set4','5cf421b72f6187b11f934be053009dcf667fdc047aed5907a6f3eb846e552c51'),
           # set5 (Claude GFX-RENDER, 22 Dec): set4 with screen1/libswg_webgl.a replaced; clientGraphics/clientTerrain identical to set4.
           'set5':(Path(os.path.expandvars('${SWG_PORT_ROOT}/graphics/gfx-claude-render/sets/set5')),'d04c9611e176084643a9c7ea023206244f9e2ff1eeae65f5a33b2b69516fc019'),
           # set6 (Claude GFX-RENDER, 22 Dec): set5 with screen1/libswg_webgl.a replaced (slice 2).
           'set6':(Path(os.path.expandvars('${SWG_PORT_ROOT}/graphics/gfx-claude-render/sets/set6')),'03f0be8626c17832ed2d6f58fd6b6ca1e920810c5592b25166b9ebaafc107fd8'),
           # gfxset-set6pb (integrator, 22 Dec, builds C/D; coordinator review standing in for Codex): set6 with screen1/libswg_webgl.a
           # replaced (GFX-PRESENT 05, aaa8e4fb); clientGraphics/clientTerrain identical to set6. Label as tu_diff writes it (folder name).
           'gfxset-set6pb':(Path(os.path.expandvars('${SWG_PORT_ROOT}/logs/integrator-staged/buildC/gfxset-set6pb')),'af67171aa5da617ba37c628e1d2505f43d9f9f4accfb469d33b63098e7df9eb9'),
           # gfxset-set6pb2 (integrator, 22 Dec, next build; same review): set6 with screen1/libswg_webgl.a replaced (GFX-PRESENT 05+06,
           # 24acf120); clientGraphics/clientTerrain identical to set6.
           'gfxset-set6pb2':(Path(os.path.expandvars('${SWG_PORT_ROOT}/logs/integrator-staged/buildE/gfxset-set6pb2')),'cf1ad113039e942b6ecdce505bc0682ad759664391179362fc752474ed12c95b'),
           # gfxset-set6e4 (integrator, 22 Dec, build E; coordinator review standing in for Codex): set6pb2 with screen1/libswg_webgl.a
           # (1d5ed6b2) and shader1/libswg_shader.a (4507ad06) rebuilt with PERF-CPU 01-04; clientGraphics/clientTerrain identical to set6.
           'gfxset-set6e4':(Path(os.path.expandvars('${SWG_PORT_ROOT}/logs/integrator-staged/buildE/gfxset-set6e4')),'ea706719a74a49bb97a81a087c8562e01becdd4536abd7fabd6fa973cc1ff00a')}
 seen=set();sets=set()
 for line in (d/'tu-diff.tsv').read_text().splitlines():
  row=line.split('\t')
  if len(row)<5 or row[1]!=lib or Path(row[0]).stem not in kinds: continue
  key=Path(row[0]).stem
  must(key not in seen,'ambiguous source '+key)
  match=re.match(r'^gfx:(set1|set3|set4|set5|set6|gfxset-set6pb|gfxset-set6pb2|gfxset-set6e4)/'+lib+r'\.a\('+re.escape(key)+r'\.o\) linked=Y; qualification override unit ([^;]+);',row[4])
  must(match and row[2]=='patched','unreviewed binding '+key)
  grp,unit=match.groups()
  must(unit==base[key],'unreviewed override '+key)
  seen.add(key);sets.add(grp)
 must(kinds==seen and len(sets)==1,'incomplete release inventory')
 tag=sets.pop()
 path,seal=manifest[tag]
 if os.getenv('GFX'):must(Path(os.environ['GFX']).resolve()==path.resolve(),'unexpected override set')
 must(digest(path/'MANIFEST.sha256')==seal,'release manifest drift')
 entries={p:s for s,p in (l.split('  ',1) for l in (path/'MANIFEST.sha256').read_text().splitlines())}
 must(digest(path/(lib+'.a'))==entries[lib+'.a'],'archive drift')
 if tag in ('set3','set4','set5','set6','gfxset-set6pb','gfxset-set6pb2','gfxset-set6e4'):
  # Set3 changed Graphics, set4 changed Texture and TextureList. Compare every claimed member with the sealed original.
  original,refseal=manifest['set1']
  must(digest(original/'MANIFEST.sha256')==refseal,'reference manifest drift')
  refentries={p:s for s,p in (l.split('  ',1) for l in (original/'MANIFEST.sha256').read_text().splitlines())}
  must(digest(original/(lib+'.a'))==refentries[lib+'.a'],'reference drift')
  import subprocess as sp
  ar=Path.home()/'emsdk/upstream/bin/llvm-ar'
  for key in kinds:
   def obj(where):
    return sp.check_output([ar,'p',where/(lib+'.a'),key+'.o'],timeout=10)
   data=obj(path)
   must(data.startswith(b'\0asm') and obj(original)==data,'new object '+key)
 print('compile inventory',lib,tag,seal,'members',len(seen))
if __name__=='__main__':
 check(Path(sys.argv[1]),sys.argv[2])
