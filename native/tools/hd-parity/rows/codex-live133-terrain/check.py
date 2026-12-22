"""Compare the currently pinned edited live133 objects with the native HD observer cut.
This is NOT a binary comparison of Memory64 to a Windows executable or a runtime performance claim.
"""
from pathlib import Path
import sys, hashlib, os, subprocess as sp, json, time, re
IDS = {
 'ClientProceduralTerrainAppearance':'ddc17998b153',
 'ClientProceduralTerrainAppearance_ClientChunk':'658b70ce4b4a',
 'ClientProceduralTerrainAppearance_ShaderSet':'2cfee961c6c1',
 'ClientDynamicRadialFloraManager':'eadd40c05da2',
 'ClientStaticRadialFloraManager':'0a4aa574ccae',
}
def need(cond, why):
 if not cond: raise ValueError(why)
def digest(p):
 with p.open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
def pin(p,expected):
 need(digest(p)==expected,'digest '+p.name)
 return p
def checksum(b):return hashlib.sha256(b).hexdigest()
def hashtext(s):return checksum(s.encode())
def canon(s):
 # Number the compiler's private string labels by definition order.
 # Any change to literal content, order or a reference still fails.
 tags=re.findall(r'^(\.L\.str(?:\.\d+)?):$',s,re.M)
 assert tags and len(tags)==len(set(tags))
 labels={key:f'STR{x}' for x,key in enumerate(tags)}
 def sub(m):return labels[m[0]]
 # Comments have the same original label as the definition, without .L.
 s=re.sub(r'[ \t]+# @\.str(?:\.\d+)?\s*$', '',s,flags=re.M)
 s=re.sub(r'\.L\.str(?:\.\d+)?\b', sub,s)
 # Only declarations before the first function are independent of order.
 lines=s.splitlines();i=next(i for i,l in enumerate(lines) if '\t.section\t.text' in l)
 ids=[j for j,l in enumerate(lines[:i]) if l.startswith('\t.functype\t')]
 assert ids
 decl=sorted([lines[j] for j in ids])
 for j,l in zip(ids,decl): lines[j]=l
 return '\n'.join(lines)+'\n'
def scan(tree):
 # Single-threaded read only. Include frozen symlinks and new external callers.
 pat=r'akhd(Forest|PodRoot|LayerPacket|Horizon|Ofen|Radial)\w*44|Ofen[A-Za-z0-9_]*44|s_farTreeLab|s_farTreeDefault|s_trees\.(active|begin|flush)|roriTerrainSample|roriHDHeroPods'
 args=['rg','--no-ignore','-j1','--no-heading','--color=never','--no-config','-n','-L',pat]
 for ext in ['c','h','cpp','cxx','inl','inc','cc','hpp','hxx','js','mjs','S']:args+=['-g','*.'+ext]
 args+=['engine','game','nextgen','external','wasm']
 rows=sp.check_output(args,cwd=tree,timeout=65).splitlines()
 # Ignore ONLY the two exact baseline lines of a separately-owned RenderWorldCommander callback.
 return b''.join(x+b'\n' for x in sorted(rows) if not (
   x.startswith(b'engine/client/library/clientGraphics/src/shared/RenderWorldCommander.cpp:') and
   x.split(b':',2)[2].strip() in (
    b'void (*akhdOfenMesh44)(Camera const *, Object const *, Appearance const *)=0;',
    b'if (akhdOfenMesh44 && !akhdReflectingWater) akhdOfenMesh44(ms_camera,ourObject,ourAppearance);')))
def scanok(rows):
 need(checksum(rows)=='2fddcb808de6cba8c10e437bffd596660133567924f8f8013a351214cef5c2c7','unreviewed observer hit or missing probe')
def check(tree):
 start=time.monotonic()
 need(not sys.flags.optimize,'requires normal assertions')
 tree=tree.resolve(strict=True)
 need(tree.parent.name=='.src-trees' and re.fullmatch('wasm64-[0-9]{8}-[0-9]{6}',tree.name),'frozen wasm64 tree required')
 root=tree.parents[1];W=root.parent;GA=W/'qualification'
 master=root/'logs/hd-parity'; terrain=GA/'naboo/terrain64'
 hd=terrain/'range133/hd5'; clean=terrain/'frozen132927/clean';prod=GA/'desktop/memory64/production/live133'
 active=master/'compile/work/live133-set1-70a7598d/units'
 hdref=root/'rebase/hd-cut-f53d6ec7/src'
 ledger=pin(root/'rebase/hd-cut.sha','14268371efa24e31895ba7818a4acf216061ea8d91e2a853e4651c62804cb5a0').read_text().splitlines()
 seal=tree/'FROZEN.sha256'; h=digest(seal)
 frozen={p.removeprefix('./'):q for q,p in (line.split('  ',1) for line in seal.read_text().splitlines())}
 need(frozen,'empty freeze')
 for p,q in frozen.items():
  need(not p.startswith('/') and '..' not in Path(p).parts,'invalid freeze key');pin(tree/p,q)
 pin(hd/'proof.sha','445fc52ef3fb6bf92d5053d2206e033f68c949098a368689f927aa1f529162e2')
 for line in (hd/'proof.sha').read_text().splitlines():
  q,p=line.split('  ',1);pin(hd/p,q)
 data=json.loads((hd/'report.json').read_bytes())
 results=json.loads((hd/'objects.json').read_bytes())
 need(set(data['units'])==set(results)==set(IDS) and data['observerSymbols']==[] and data['productionArchives']==73,'qualified census')
 pin(prod/'set1/MANIFEST.sha256',data['set1'])
 archive=pin(prod/'set1/clientTerrain.a',data['clientTerrain'])
 pin(clean/'clientTerrain.a',data['clientTerrain'])
 pin(prod/'link1/app/SwgClient.wasm',data['application'])
 linkmap=pin(prod/'link1/obj-build/link.map','12955569ace869ed7c975a25cd76d3b6cfe231124aa05ce579e26d67f624598d').read_bytes()
 plan=pin(clean/'source.plan','5b9607759b0b8d93d2954fd4cefb43adca6c2c0877310eda46a6e586d80837d1')
 hits=scan(tree);scanok(hits)
 ar=Path.home()/'emsdk/upstream/bin/llvm-ar'
 found={}
 for line in plan.read_text().splitlines():
  q,p,_=line.split()
  b=Path(p).stem;r=data['units'][b];proof=results[b]['proof']
  need(b not in found and b in IDS and q==r['active'],'release override mismatch')
  ref=r['HD']
  need(ref+'  src/'+p in ledger,'no HD ledger match '+b)
  pin(hdref/p,ref);pin(tree/p,ref);pin(clean/'src'/p,q);pin(active/(b+'.cpp'),q)
  pin(hd/'live/src'/p,q)
  obj=b+'.o';mem=sp.check_output([ar,'p',archive,obj],timeout=10)
  need(mem.startswith(b'\0asm\x01\0\0\0') and b'memory64' in mem and checksum(mem)==r['activeSHA'],'active archive member changed')
  need(('clientTerrain.a('+obj+')').encode() in linkmap,'not linked '+b)
  pin(hd/'live/obj'/obj,r['activeSHA']);pin(hd/'closed/obj'/obj,r['closedSHA'])
  if r['exact']:
   need(proof==r['closedSHA']==r['activeSHA'],'object drift')
   kind='exact-object'
  else:
   trace=b=='ClientStaticRadialFloraManager'
   left,right=('hold','native-trace') if trace else ('live/obj','closed/obj')
   for folder in [left,right]:
    emitted=canon((hd/folder/(b+'.s')).read_text())
    need(hashtext(emitted)==proof,'compiler output drift '+b)
   kind='code-equal-after-restoring-only-peak-log' if trace else 'exact-code'
   if trace:
    need(b'marsh-understory placed=' in (hd/'hold'/obj).read_bytes() and b'marsh-understory placed=' not in mem,'diagnostic delta changed')
    need('materialTrace' not in (clean/'src'/p).read_text(),'trace ambiguity')
  found[b]=kind
 pin(seal,h)
 need(set(found)==set(IDS),'incomplete row coverage')
 print('verified',tree.name,'frozen',h,'entries',len(frozen),'observer hits',len(hits.splitlines()),'set1',data['set1'],'seconds',round(time.monotonic()-start,3))
 for b,s in IDS.items():print('ok com-tu-diff-'+s,found[b],b,'release-live133',data['units'][b]['activeSHA'])
 print('hd5_check: 5 checks, 0 failures')
if __name__=='__main__':
 try:
  need(len(sys.argv)==2,'usage: run-check.sh <frozen-wasm64-tree>')
  check(Path(sys.argv[1]))
 except Exception as err:
  print('FAIL hd5_check',str(err)[:250]);print('hd5_check: 5 checks, 5 failures');sys.exit(1)
