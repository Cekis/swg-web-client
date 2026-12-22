"""Verify the inactive mesh callback for the Memory64 build. Run from run-check.sh."""
from pathlib import Path as P
from hashlib import sha256,file_digest
import subprocess as sp,sys,os,re
ID='com-tu-diff-2e8b58b8238f'
MEMBER='RenderWorldCommander.o'
SOURCE='engine/client/library/clientGraphics/src/shared/RenderWorldCommander.cpp'
DIGEST='bc4ff637b07423fab05951200c7e2cbf389592981eaa02a81d4fca9b1fd2196b'
TOKEN=b'akhdOfenMesh44'
def need(flag,reason):
 if not flag:raise ValueError(reason)
def pin(path,want):
 with path.open('rb') as f:need(file_digest(f,'sha256').hexdigest()==want,'changed '+path.name)
def verify_scan(rows,unit):
 exp=[SOURCE.encode()+b':'+line for line in unit.splitlines() if TOKEN in line]
 need(len(exp)==2 and rows==exp,'unexpected callback reference or missing condition')
def negative(fn):
 try:fn()
 except ValueError:return
 raise ValueError('missed negative')
def check(tree):
 tree=tree.resolve(strict=True)
 need(tree.parent.name=='.src-trees' and re.fullmatch(r'wasm64-\d{8}-\d{6}',tree.name),'expected a wasm64 freeze')
 m=tree.parents[1]; hd=m/'.src-trees/hd-cut-f53d6ec7/src'
 h=m.parent/'qualification/desktop'; probe=h/'rc133/probe1';g=h/'memory64/production/live133'
 ledger=tree/'FROZEN.sha256'
 stamp=sha256(ledger.read_bytes()).hexdigest()
 paths=ledger.read_text().splitlines()
 need(len(paths)>0,'missing freeze members')
 for line in paths:
  want,path=line.split('  ',1)
  need(not P(path).is_absolute() and '..' not in P(path).parts,'invalid freeze file')
  pin(tree/path,want)
 cert=probe/'receipt.sha'
 pin(cert,'eea9cabef62342e5794eb4498e2bd9b2346673cc515970825a1800d8d933b7e6')
 for line in cert.read_text().splitlines():
  want,path=line.split('  ',1)
  pin(probe/path,want)
 src=(hd/SOURCE).read_bytes()
 need(src==(tree/SOURCE).read_bytes()==(probe/'stock/RenderWorldCommander.cpp').read_bytes(),'source drift')
 decl=b'void (*akhdOfenMesh44)(Camera const *, Object const *, Appearance const *)=0;'
 use=b'if (akhdOfenMesh44 && !akhdReflectingWater) akhdOfenMesh44(ms_camera,ourObject,ourAppearance);'
 need(src.count(TOKEN)==3 and src.count(decl)==1 and src.count(use)==1,'not null guarded')
 active=b''.join(line for line in src.splitlines(True) if TOKEN not in line)
 need(active==(g/'base1/graphics/shared/RenderWorldCommander.cpp').read_bytes()==(probe/'active/RenderWorldCommander.cpp').read_bytes(),'active cut differs')
 need(src.replace(decl,b'static '+decl)==(probe/'local/RenderWorldCommander.cpp').read_bytes(),'local control')
 # Recheck source additions in the selected freeze, including symlinked headers and JS.
 scan=['rg','--no-config','--hidden','-L','-j1','--no-ignore','--no-heading','--no-line-number','--with-filename','--color=never','-F',TOKEN.decode()]
 for ext in ['c','h','cpp','hxx','cxx','cc','inl','inc','hpp','js','mjs','S','ipp','tpp']:
  scan+=['-g','*.'+ext]
 rows=sp.check_output(scan+['engine','game','nextgen','external','wasm'],cwd=tree,timeout=60).splitlines()
 verify_scan(rows,src)
 negative(lambda:verify_scan(rows+[b'game/X.cpp:akhdOfenMesh44=cb;'],src))
 negative(lambda:verify_scan(rows[:-1],src))
 negative(lambda:verify_scan(rows,src.replace(decl,decl.replace(b'=0',b'=nonzero'))))
 pin(g/'set1/clientGraphics.a','d54e31f4d659fe6d5d16c2aa0c8a5af3ede8487c3c8c6e6af93f3b58fa7aa1d2')
 pin(g/'link1/app/SwgClient.wasm','9a8e9ef36d10b0e08be0a4791ba0ae2c26e5e3a3a52124a50b6c6dde1a1b3203')
 link=(g/'link1/obj-build/link.map').read_bytes()
 need(b'clientGraphics.a(RenderWorldCommander.o)' in link and TOKEN not in link,'original link missing or diagnostic still linked')
 ar=P.home()/'emsdk/upstream/bin/llvm-ar'
 obj=sp.check_output([ar,'p',g/'set1/clientGraphics.a',MEMBER],timeout=10)
 need(obj.startswith(b'\0asm\x01\0\0\0') and b'memory64' in obj and sha256(obj).hexdigest()==DIGEST,'object identity')
 need(obj==(probe/'linked.o').read_bytes()==(probe/'local'/MEMBER).read_bytes()==(probe/'active'/MEMBER).read_bytes(),'changed generated code')
 need(obj!=(probe/'stock'/MEMBER).read_bytes() and TOKEN not in obj,'negative control')
 pin(ledger,stamp)
 print('verified',tree.name,stamp,len(paths),'frozen files, 2 guarded observer lines, 3 negative controls')
 print('ok',ID,'exact-object RenderWorldCommander release-live133',DIGEST)
 print('commander_check: 1 checks, 0 failures')
if __name__=='__main__':
 try:
  need(len(sys.argv)==2,'one freeze required')
  check(P(sys.argv[1]))
 except Exception as e:
  print('failed closed',str(e)[:250])
  sys.exit(1)
