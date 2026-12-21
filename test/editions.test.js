import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { Assets } from '../lib/assets.js';
import { GameFiles } from '../lib/game-files.js';
import { gateway } from '../server.js';

// All paths are inside a disposable fixture. No installed client or game network is needed.
const cat = (...items) => Buffer.concat(items.map(x => Buffer.isBuffer(x) ? x : Buffer.from(x)));
function u32(...values) {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((v,i) => out.writeUInt32LE(v,i*4));
  return out;
}
function chunk(name,...items) {
  const data = cat(...items);
  return cat(name, u32(data.length).reverse(), data);
}
const form = (type,...items) => chunk('FORM',type,...items);
const ddsPath = 'texture/panel.dds';
const meshPath = 'appearance/mesh/panel.msh';
const gearPath = 'appearance/mesh/suit.mgn';
const crcPath = 'misc/object_template_crc_string_table.iff';
const pack = 'akilleez_hd_core_tex_01.tre';
const config = (...lines) => ['[SharedFile]', 'maxSearchPriority=99', ...lines, ''].join('\n');
const hash = value => createHash('sha256').update(value).digest('hex');
function tile(pixel) {
  const data = Buffer.alloc(136);
  data.write('DDS ');
  for (const [off,v] of [[4,124],[12,4],[16,4],[28,1],[76,32],[80,4]]) data.writeUInt32LE(v,off);
  data.write('DXT1',84);
  data.writeUInt16LE(pixel,128);
  return data;
}
const red = tile(0xf800), green = tile(0x07e0), blue = tile(0x001f);
const crc = name => form('CSTB',chunk('CRCT',u32(17)),chunk('STRT',u32(0)),chunk('STNG',name+'\0'));
async function put(dir,path,bytes) {
  const file = join(dir,path);
  await mkdir(dirname(file), {recursive:true});
  await writeFile(file,bytes);
}

async function install(dir) {
  const tri = u32(1,0,1,2);
  const shader = chunk('NAME','shader/panel.sht\0');
  const files = {
    [crcPath]: crc('object/panel.iff'),
    [meshPath]: form('MESH',form('SPS ',shader,
      form('VTXA',chunk('INFO',u32(0,3)),chunk('DATA',Buffer.alloc(36))),
      chunk('INDX',u32(3),Buffer.of(0,0,1,0,2,0)))),
    [gearPath]: form('SKMG',form('0004',chunk('POSN',Buffer.alloc(36)),
      form('PSDT',shader,chunk('PIDX',u32(3,0,1,2)),chunk('TCSD',Buffer.alloc(24)),chunk('ITL ',tri)))),
    'appearance/collision/panel.flr': form('FLOR',chunk('VERT',u32(3),Buffer.alloc(36)),chunk('TRIS',tri)),
    'shader/panel.sht': form('SSHT',form('TXM ',chunk('DATA','NIAM'),chunk('NAME',ddsPath+'\0'))),
    [ddsPath]: red,
  };
  const rows = [], names = [], payloads = [cat('EERT5000',Buffer.alloc(28))];
  const archive = 'base.tre\0';
  let offset = 36;
  for (const [name,raw] of Object.entries(files)) {
    const bytes = deflateSync(raw);
    rows.push(u32(2,0,name.length,offset,raw.length,bytes.length));
    payloads.push(bytes);
    names.push(name+'\0');
    offset += bytes.length;
  }
  const count = names.length, size = cat(...names).length;
  await put(dir,'sku0_client.toc',cat(' COT1000',u32(0,count,count*24,size,size,1,archive.length),archive,...rows,...names));
  await put(dir,'base.tre',cat(...payloads));
}

// Use independent table flags and a reversed name block so a sequential
// TOC reader cannot accidentally pass TREE 0005 lookup.
function tree(members,{table=2,names=2,method=2,corrupt=false}={}) {
  const entries = Object.entries(members);
  const offsets = new Map(), strings = [], rows = [], payloads = [];
  let begin=0, start=36;
  for (const [name] of entries.slice().reverse()) {
    offsets.set(name,begin);
    strings.push(name+'\0');
    begin += name.length+1;
  }
  for (const [name,raw] of entries) {
    const bytes = !raw ? Buffer.alloc(0) : method===2 ? deflateSync(raw) : raw;
    if (corrupt && bytes.length) bytes[0] ^= 255;
    rows.push(u32(0,raw?.length ?? 0,start,method,method ? bytes.length : 0,offsets.get(name)));
    payloads.push(bytes);
    start += bytes.length;
  }
  const encoded = (data,type) => type===2 ? deflateSync(data) : data;
  const index = encoded(cat(...rows),table), labels = encoded(cat(...strings),names);
  return cat('EERT5000',u32(entries.length,start,table,index.length,names,labels.length,begin),...payloads,index,labels);
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),'swg-edition-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  const dir = join(root,'Local game'), file=join(root,'folders.json'), data = join(root,'Data');
  await install(dir);
  await mkdir(data);
  await put(root,'folders.json',JSON.stringify({client:dir,clientdata:data}));
  const reader = edition => new Assets(data,dir,edition);
  const write = (path,bytes) => put(dir,path,bytes);
  return {root,dir,data,file,reader,write};
}

async function api(t,fixture,pick) {
  const game = new GameFiles({client:'',file:fixture.file,pick});
  const server = gateway(undefined,game);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base = 'http://127.0.0.1:'+server.address().port;
  const post = (name,body) => fetch(base+'/api/'+name,{
    method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(body)
  });
  const action = async (body,status=200) => {
    const response=await post('game-files',body);
    assert.equal(response.status,status);
    return response.json();
  };
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return {game,action,select:edition=>action({action:'edition',edition}),visual:key=>post('visual',{key})};
}
async function readVisual(visual,key) {
  const response=await visual(key);
  assert.equal(response.status,200);
  return Buffer.from(await response.arrayBuffer());
}
async function verifyWorker({game,visual},expected) {
  const model = game.assets.register(meshPath);
  const parts = JSON.parse(await readVisual(visual,model));
  assert.equal(parts.length,1);
  const key = parts[0].texture;
  assert.match(key,/^[a-f0-9]{24}$/);
  assert.deepEqual(await readVisual(visual,key),expected);
  return {model,key,actor:game.assets.character('object/mobile/suit.iff',[],{2:35})};
}
async function contents(dir) {
  const hashes = {};
  for (const file of await readdir(dir,{recursive:true,withFileTypes:true})) {
    if (file.isFile()) hashes[join(file.parentPath,file.name)] = hash(await readFile(join(file.parentPath,file.name)));
  }
  return hashes;
}

test('edition API swaps the real worker, retires old keys, persists and leaves the installation intact',async t=>{
  const f=await fixture(t);
  await f.write(pack,tree({[ddsPath]:green}));
  const before=await contents(f.dir);
  const app=await api(t,f);
  const initial=await app.action({action:'status'});
  assert.equal(initial.ready,true);
  assert.equal(app.game.assets.edition,'historical');
  const legacy=await verifyWorker(app,red);
  assert.equal(legacy.model,hash(meshPath).slice(0,24));
  const selected=await app.select('hd');
  assert.equal(selected.edition,'hd');
  assert.equal(selected.overlay.project,1);
  assert.equal(selected.ready,true);
  assert.deepEqual(JSON.parse(await readFile(f.file)),{client:f.dir,clientdata:f.data,edition:'hd'});
  const upgraded=await verifyWorker(app,green);
  for(const field of ['model','key','actor']) assert.notEqual(upgraded[field],legacy[field]);
  assert.equal((await app.visual(legacy.key)).status,404);
  const reader=app.game.assets;
  assert.equal((await app.select('hd')).edition,'hd');
  assert.equal(app.game.assets,reader);
  assert.equal((await app.action({action:'recheck'})).edition,'hd');
  assert.deepEqual(await verifyWorker(app,green),upgraded);
  assert.equal((await app.select('historical')).ready,true);
  assert.equal((await app.visual(upgraded.key)).status,404);
  assert.deepEqual(await verifyWorker(app,red),legacy);
  assert.equal(JSON.parse(await readFile(f.file)).edition,'historical');
  const restarted=new GameFiles({file:f.file,client:''});
  t.after(()=>restarted.close());
  assert.equal((await restarted.requireAssets()).edition,'historical');
  assert.deepEqual(await contents(f.dir),before);
});

test('unavailable pack and invalid edition actions preserve working state and preferences',async t=>{
  const f=await fixture(t);
  await f.write('client.cfg',config('searchTree_00_8=swgsource_3.0.tre'));
  await f.write('swgsource_3.0.tre',tree({[ddsPath]:blue}));
  const app=await api(t,f);
  await app.action({action:'status'});
  const original=app.game.assets, saved=await readFile(f.file);
  const denied=await app.select('hd');
  assert.equal(denied.ready,true);
  assert.equal(denied.issue,'noRemaster');
  for(const body of [{action:'edition'},{action:'edition',edition:'HD'},{action:'edition',edition:null},
    {action:'edition',edition:'hd',folder:f.dir}]) {
    assert.deepEqual(await app.action(body,400),{error:'invalid'});
  }
  assert.equal(app.game.assets,original);
  await verifyWorker(app,red);
  assert.deepEqual(await readFile(f.file),saved);
});

test('configured loose visual alone enables HD and an empty folder alone does not',async t=>{
  const f=await fixture(t);
  await mkdir(join(f.dir,'ref1612'));
  await f.write('custom.cfg',config('searchPath_00_95=ref1612'));
  const app=await api(t,f);
  assert.equal((await app.select('hd')).issue,'noRemaster');
  await f.write('ref1612/'+ddsPath,blue);
  assert.equal((await app.select('hd')).edition,'hd');
  await verifyWorker(app,blue);
});

test('a broken replacement model cannot replace the worker and a saved HD preference recovers on reload',async t=>{
  const f=await fixture(t);
  await f.write(pack,tree({[gearPath]:Buffer.from('broken mesh')}));
  const app=await api(t,f);
  await app.action({action:'status'});
  const original=app.game.assets,saved=await readFile(f.file);
  const result=await app.select('hd');
  assert.ok(result.issue);
  assert.equal(app.game.assets,original);
  assert.deepEqual(await readFile(f.file),saved);
  await verifyWorker(app,red);
  await put(f.root,'folders.json',JSON.stringify({client:f.dir,clientdata:f.data,edition:'hd'}));
  const cold=await app.action({action:'recheck'});
  assert.equal(cold.ready,true);
  assert.equal(app.game.assets.edition,'historical');
  await verifyWorker(app,red);
});

function expectAsset(reader,name,bytes,archive) {
  assert.deepEqual(reader.file(name),bytes,name);
  assert.deepEqual(reader.sourceInfo(name),bytes ? {archive,length:bytes.length} : undefined,name+' provenance');
}

test('Historical uses archive metadata and artwork even when HD accepts root overrides',async t=>{
  const f=await fixture(t);
  const table=crc('object/extra_template.iff');
  await f.write(crcPath,table);
  await f.write(ddsPath,blue);
  await put(f.data,ddsPath,green);
  const historical=f.reader('historical'), hd=f.reader('hd');
  expectAsset(historical,ddsPath,red,'base.tre');
  expectAsset(hd,ddsPath,blue,'root');
  expectAsset(historical,crcPath,crc('object/panel.iff'),'base.tre');
  assert.equal(historical.template(17),'object/panel.iff');
  expectAsset(hd,crcPath,table,'root');
  assert.equal(hd.template(17),'object/extra_template.iff');
  await rm(join(f.dir,ddsPath));
  expectAsset(hd,ddsPath,red,'base.tre');
});

test('direct archives accept all eight raw/deflated combinations, arbitrary name offsets and normalized keys',async t=>{
  const f=await fixture(t);
  await f.write('custom.cfg',config('searchTree_00_66="Mixed V3.0.tre" # comment'));
  for(const table of [0,2]) for(const names of [0,2]) for(const method of [0,2]) {
    await f.write('Mixed V3.0.tre',tree({'TEXTURE\\PANEL.DDS':green,'texture/b.dds':blue},{table,names,method}));
    const hd=f.reader('hd');
    expectAsset(hd,'Texture/Panel.Dds',green,'Mixed V3.0.tre');
    expectAsset(hd,'texture/b.dds',blue,'Mixed V3.0.tre');
    expectAsset(f.reader('historical'),ddsPath,red,'base.tre');
  }
});

test('native overlay precedence uses highest priority, then SKU and path/tree/TOC order',async t=>{
  const f=await fixture(t);
  await f.write('one.tre',tree({[ddsPath]:green}));
  await f.write('two.tre',tree({[ddsPath]:blue}));
  await f.write('lab/'+ddsPath,tile(11));
  await f.write('lab2/'+ddsPath,tile(12));
  const cases=[
    [['searchTree_00_80=one.tre','searchTree_00_70=two.tre'],green,'one.tre'],
    [['searchTree_00_80=one.tre','searchTree_00_80=two.tre'],blue,'two.tre'],
    [['searchTree_01_80=one.tre','searchTree_00_80=two.tre'],green,'one.tre'],
    [['searchTree_00_80=two.tre','searchPath_00_80=lab'],blue,'two.tre'],
    [['searchTree_00_80=two.tre','searchPath_01_80=lab'],tile(11),'lab'],
    [['searchTree_00_80=two.tre','searchPath_00_95=lab'],tile(11),'lab'],
    [['searchPath_00_95=lab','searchPath_00_95=lab2'],tile(12),'lab2'],
    [['searchTree_00_8=two.tre','searchTOC_00_8=sku0_client.toc'],red,'base.tre'],
    [['searchPath_00_8=lab','searchTOC_00_8=sku0_client.toc'],red,'base.tre'],
    [['searchTree_00_70=one.tre','maxSearchPriority=60'],red,'base.tre'],
    [['[Other]','searchTree_00_80=two.tre'],red,'base.tre'],
  ];
  for(const [rows,bytes,source]of cases) {
    await f.write('custom.cfg',config(...rows));
    expectAsset(f.reader('hd'),ddsPath,bytes,source);
  }
});

test('drop-in release layouts mount late textures and preserve the four current geometry levels',async t=>{
  const f=await fixture(t);
  const extra='akilleez_hd_core_tex_23.tre', last='akilleez_hd_core_tex_24.tre';
  const current='akilleez_hd_wave2_geom_04.tre', stale='akilleez_hd_wave2_geom_05.tre';
  await f.write(extra,tree({[ddsPath]:green}));
  await f.write('akilleez_hd_core_tex_25.tre',tree({[ddsPath]:blue}));
  expectAsset(f.reader('hd'),ddsPath,green,extra);
  await f.write(last,tree({[ddsPath]:tile(13)}));
  expectAsset(f.reader('hd'),ddsPath,tile(13),last);
  await f.write(stale,tree({[ddsPath]:green}));
  await f.write(current,tree({[ddsPath]:blue}));
  const hd=f.reader('hd');
  assert.equal(hd.overlay.project,3);
  expectAsset(hd,ddsPath,blue,current);
  expectAsset(f.reader('historical'),ddsPath,red,'base.tre');
  await f.write('custom.cfg',config('searchTree_00_60='+stale));
  expectAsset(f.reader('hd'),ddsPath,green,stale);
});

test('explicit project configuration wins over discovery, including partial sets',async t=>{
  const f=await fixture(t);
  await f.write(pack,tree({[ddsPath]:green}));
  const high='akilleez_hd_wave2_geom_05.tre';
  await f.write(high,tree({[ddsPath]:blue}));
  await f.write('akilleez_hd_wave2_geom_06.tre',tree({[ddsPath]:tile(7)}));
  expectAsset(f.reader('hd'),ddsPath,blue,high);
  await f.write('custom.cfg',config('searchTree_00_60='+pack));
  const hd=f.reader('hd');
  assert.equal(hd.overlay.project,1);
  expectAsset(hd,ddsPath,green,pack);
});

test('a direct TRE tombstone hides lower sources but a higher loose mount revives the name',async t=>{
  const f=await fixture(t);
  await f.write('deleted.tre',tree({[ddsPath]:null}));
  await f.write('below/'+ddsPath,green);
  await f.write('above/'+ddsPath,blue);
  const lower=['searchTree_00_90=deleted.tre','searchPath_00_89=below'];
  await f.write('custom.cfg',config(...lower));
  expectAsset(f.reader('hd'),ddsPath,undefined);
  expectAsset(f.reader('historical'),ddsPath,red,'base.tre');
  await f.write('custom.cfg',config(...lower,'searchPath_00_95=above'));
  expectAsset(f.reader('hd'),ddsPath,blue,'above');
});

test('an unreadable override falls back with the source and length of the bytes actually returned',async t=>{
  const f=await fixture(t);
  await f.write('custom.cfg',config('searchTree_00_80=broken.tre'));
  const broken=tree({[ddsPath]:green},{corrupt:true});
  for(const bytes of [broken,broken.subarray(0,30),broken.subarray(0,-2),tree({[ddsPath]:green},{table:3})]) {
    await f.write('broken.tre',bytes);
    const hd=f.reader('hd');
    expectAsset(hd,ddsPath,red,'base.tre');
    expectAsset(hd,meshPath,f.reader('historical').file(meshPath),'base.tre');
  }
});

test('archive-only effect, program, terrain and animation table names are inspectable offline',async t=>{
  const f=await fixture(t);
  const keys=['pixel_program/test.psh','vertex_program/test.vsh','terrain/test.trn','effect/test.eft','appearance/lat/test.lat'];
  const members=Object.fromEntries(keys.map(name=>[name,Buffer.from('fixture '+name)]));
  await f.write(pack,tree(members));
  const hd=f.reader('hd');
  for (const name of keys) {
    expectAsset(hd,name,members[name],pack);
    expectAsset(f.reader('historical'),name,undefined);
  }
});

test('reopening a saved HD choice without its pack recovers historical and can retry after reinstall',async t=>{
  const f=await fixture(t);
  await f.write(pack,tree({[ddsPath]:green}));
  const app=await api(t,f);
  assert.equal((await app.select('hd')).edition,'hd');
  await rename(join(f.dir,pack),join(f.root,'away'));
  const cold=await app.action({action:'recheck'});
  assert.equal(cold.ready,true);
  assert.equal(app.game.assets.edition,'historical');
  await verifyWorker(app,red);
  await rename(join(f.root,'away'),join(f.dir,pack));
  assert.equal((await app.select('hd')).edition,'hd');
  await verifyWorker(app,green);
});

test('a second edition switch during folder selection is rejected without replacing the current worker',async t=>{
  const f=await fixture(t);
  const opened=Promise.withResolvers(),picked=Promise.withResolvers();
  const app=await api(t,f,()=>{opened.resolve();return picked.promise;});
  await app.action({action:'status'});
  const original=app.game.assets;
  const pending=app.action({action:'choose'});
  try {
    await opened.promise;
    assert.deepEqual(await app.action({action:'edition',edition:'hd'},409),{error:'busy'});
  } finally {
    picked.resolve('');
    await pending;
  }
  assert.equal(app.game.assets,original);
});

test('aborted selection or failed settings save cannot commit a new edition',async t=>{
  const f=await fixture(t);
  await f.write(pack,tree({[ddsPath]:green}));
  const app=await api(t,f);
  await app.action({action:'status'});
  const original=app.game.assets,saved=await readFile(f.file);
  await app.game.selectEdition('hd',AbortSignal.abort());
  assert.equal(app.game.assets,original);
  assert.deepEqual(await readFile(f.file),saved);
  // Make the target a directory. This remains deterministic even under privileged CI.
  await rename(f.file,f.file+'.original');
  await mkdir(f.file);
  const response=await app.select('hd');
  assert.equal(response.issue,'save');
  assert.equal(app.game.assets,original);
  assert.deepEqual(await readFile(f.file+'.original'),saved);
  assert.equal((await readdir(f.root)).filter(name=>name.endsWith('.tmp')).length,0);
  await verifyWorker(app,red);
});

test('the API cannot select HD before choosing a folder, and an invalid saved selector is recoverable',async t=>{
  const f=await fixture(t);
  await rm(f.file);
  const app=await api(t,f,()=>f.dir);
  const missing=await app.select('hd');
  assert.equal(missing.ready,false);
  assert.equal(missing.issue,'missing');
  await assert.rejects(readFile(f.file),{code:'ENOENT'});
  await put(f.root,'folders.json',JSON.stringify({client:f.dir,clientdata:f.data,edition:'other'}));
  const bad=await app.action({action:'recheck'});
  assert.equal(bad.issue,'settings');
  // Restore ordinary historical settings. Unknown values are never treated as a pack.
  await put(f.root,'folders.json',JSON.stringify({client:f.dir,clientdata:f.data}));
  assert.equal((await app.action({action:'recheck'})).ready,true);
  await verifyWorker(app,red);
});

test('changing the selected archive invalidates a warm cache and recheck reloads the replacement',async t=>{
  const f=await fixture(t);
  await f.write(pack,tree({[ddsPath]:green}));
  const app=await api(t,f);
  assert.equal((await app.select('hd')).edition,'hd');
  const first=await verifyWorker(app,green);
  await rename(join(f.dir,pack),join(f.root,'old-pack'));
  await f.write(pack,tree({[ddsPath]:blue,'texture/new.dds':red}));
  assert.equal((await app.action({action:'status'})).ready,false);
  assert.equal((await app.visual(first.key)).status,404);
  assert.equal((await app.action({action:'recheck'})).edition,'hd');
  await verifyWorker(app,blue);
});

test('a partial HD pack does not substitute for missing baseline TRE files',async t=>{
  const f=await fixture(t);
  await f.write(pack,tree({[ddsPath]:green}));
  await put(f.root,'folders.json',JSON.stringify({client:f.dir,clientdata:f.data,edition:'hd'}));
  await rename(join(f.dir,'base.tre'),join(f.root,'base.tre'));
  const app=await api(t,f);
  assert.equal((await app.action({action:'status'})).ready,false);
  assert.equal(app.game.assets,undefined);
  await rename(join(f.root,'base.tre'),join(f.dir,'base.tre'));
  assert.equal((await app.action({action:'recheck'})).edition,'hd');
  await verifyWorker(app,green);
});
