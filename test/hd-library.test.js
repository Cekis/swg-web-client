import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { install, remoteFor } from '../tools/hd-library.mjs';
import { release } from '../lib/hd-release.js';
import { openLibrary, selection, isOrmSheet, riverbank, verifyArchive } from '../lib/hd-library.js';

const sha = data => createHash('sha256').update(data).digest('hex');
const u32 = (...values) => {
  const data = Buffer.alloc(values.length*4);
  values.forEach((v,i)=>data.writeUInt32LE(v,4*i));
  return data;
};
function tiny(name, data = Buffer.from('local pixels')) {
  const body = deflateSync(data), filename = Buffer.from(name+'\0');
  const table = u32(0,data.length,36,2,body.length,0);
  return Buffer.concat([Buffer.from('EERT5000'),
    u32(1,36+body.length,0,table.length,0,filename.length,filename.length),body,table,filename]);
}
function bc3() {
  // 4x2, 2x1 and 1x1 each fit in a single compressed block.
  const b=Buffer.alloc(128+3*16);
  b.write('DDS ');
  b.write('DXT5',84);
  for (const [pos,value] of [[4,124],[12,2],[16,4],[28,3],[76,32],[80,4]]) b.writeUInt32LE(value,pos);
  return b;
}
const item = 'texture/foo.dds', mask = 'texture/pbr/orm/foo_orm.dds';
const row = (name,data) => ({name,bytes:data.length,files:1,sha256:sha(data)});
async function lab(t, body = tiny(item), maps = tiny(mask,bc3())) {
  const root = await realpath(await mkdtemp(join(tmpdir(),'hd library ')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const file = join(root,'selected.json');
  const starter = row('akilleez_hd_web_starter.tre',body);
  const material = row('akilleez_hd_pbr_orm_01.tre',maps);
  const catalog = {tag:'test',starterTag:'try',starter:[starter],core:[starter],materials:[material],
    aliases:{models:{'shader/new.sht':'shader/base.sht'}}};
  const events = [], path = join(root,starter.name), part=join(root,'.swg-hd-'+starter.sha256+'.part');
  const run = options => install({root,file,catalog,tier:'starter',log:value=>events.push(value),
    retry:async()=>{},fetcher:async()=>{throw Error('Unexpected network');},...options});
  return {root,file,catalog,starter,material,events,path,part,body,maps,run,open:()=>openLibrary(file,catalog)};
}

test('published library tiers have exact totals and disjoint deployment sets',()=>{
  for (const [tier,count,bytes,files] of [
    ['starter',1,394439898,378],['core',30,56780111505,56190],['full',40,77779705498,74810]
  ]) {
    const s=selection(tier);
    assert.deepEqual([s.rows.length,s.bytes,s.files],[count,bytes,files]);
    for (const r of s.rows) {
      assert(r.bytes<2**31);
      const tag = tier==='starter'?release.starterTag:release.tag;
      assert.equal(remoteFor({tier},r.name).href,
        'https://github.com/Akilleez-QA/swg-web-client/releases/download/'+tag+'/'+r.name);
    }
  }
  assert.deepEqual(selection('full').rows.slice(0,30),selection('core').rows);
  assert(!selection('full').rows.some(r=>r.name===selection('starter').rows[0].name));
  assert.equal(riverbank.name,'rori-riverbank-v1.bin.gz');
  for (const tier of ['__proto__','toString','beta','',null]) assert.throws(()=>selection(tier));
});

test('direct sources reject insecure, unlisted and credential-bearing URLs',()=>{
  assert.equal(remoteFor({mirror:'https://cdn.example/files'},'one.tre').href,'https://cdn.example/files/one.tre');
  const signed='https://cdn.example/one?token=private';
  assert.equal(remoteFor({links:{'one.tre':signed}},'one.tre').href,signed);
  for (const mirror of [signed,'https://user@cdn.example/','http://cdn.example/','file:///tmp/','//cdn.example/'])
    assert.throws(()=>remoteFor({mirror},'one.tre'));
  assert.throws(()=>remoteFor({links:{}},'missing'));
  assert.throws(()=>remoteFor({links:Object.create({file:signed})},'file'));
});

test('managed archives are verified locally and read on demand, without network or extraction',async t=>{
  const l=await lab(t);
  await writeFile(l.path,l.body);
  await writeFile(join(l.root,l.material.name),l.maps);
  const status=await l.run({local:true,tier:'full'});
  assert.equal(status.companions,1);
  assert.equal(status.project,2);
  const library=l.open();
  assert.equal(library.alias('shader/new.sht'),'shader/base.sht');
  assert.equal(library.alias('toString'),undefined);
  assert.equal(library.read(item).bytes.toString(),'local pixels');
  assert(library.hasCompanion(mask));
  for (const bad of ['texture/foo.dds','texture/pbr/orm/../foo_orm.dds','missing.dds'])
    assert.equal(library.hasCompanion(bad),false);
  assert.equal(library.read('../selected.json'),undefined);
  assert.equal(library.check(),undefined);
  assert.deepEqual((await readdir(l.root)).sort(),[l.material.name,l.starter.name,basename(l.file)].sort());
  await appendFile(l.path,'!');
  assert.equal(library.check().issue,'invalidRemaster');
  assert.throws(()=>library.read(item));
  assert.throws(l.open);
});

test('a range request follows a signed redirect, validates the resumed file and skips it next time',async t=>{
  const l=await lab(t), calls=[];
  await writeFile(l.part,l.body.subarray(0,17));
  const fetcher=async(url,o)=>{
    calls.push([url.hostname,o.headers.Range,o.redirect,o.credentials,o.headers['Accept-Encoding']]);
    if (calls.length===1) return Response.redirect('https://cdn.example/file?token=private');
    return new Response(l.body.subarray(17),{status:206,headers:{
      'Content-Length':l.body.length-17, 'Content-Range':'bytes 17-'+(l.body.length-1)+'/'+l.body.length
    }});
  };
  await l.run({fetcher});
  assert.deepEqual(calls,['github.com','cdn.example'].map(h=>[h,'bytes=17-','manual','omit','identity']));
  assert.deepEqual(await readFile(l.path),l.body);
  assert(!(await readdir(l.root)).includes(basename(l.part)));
  assert(!l.events.join('').includes('private'));
  await l.run();
  assert.equal(l.open().status.library,'starter');
});

test('interrupted requests resume and a whole response restarts without duplicating the prefix',async t=>{
  const l=await lab(t), ranges=[];
  await l.run({fetcher:async (url,o)=>{
    ranges.push(o.headers.Range);
    return new Response(ranges.length===1?l.body.subarray(0,19):l.body);
  }});
  assert.deepEqual(ranges,[undefined,'bytes=19-']);
  assert.deepEqual(await readFile(l.path),l.body);
});

test('a previously completed partial can finish offline and the installer does not overwrite existing data',async t=>{
  const l=await lab(t);
  await writeFile(l.part,l.body);
  await l.run();
  const receipt = await readFile(l.file);
  const damaged = Buffer.alloc(l.body.length);
  await writeFile(l.path,damaged);
  await assert.rejects(l.run({fetcher:()=>new Response(l.body)}),/Could not verify/);
  assert.deepEqual(await readFile(l.path),damaged);
  assert.deepEqual(await readFile(l.file),receipt);
});

test('truncated, encoded, out-of-range and insecure responses do not activate',async t=>{
  const l=await lab(t);
  await writeFile(l.part,l.body.subarray(0,6));
  for (const build of [
    ()=>new Response(l.body,{headers:{'Content-Encoding':'gzip'}}),
    ()=>new Response(l.body,{headers:{'Content-Length':999}}),
    ()=>new Response(l.body.subarray(6),{status:206,headers:{'Content-Range':'bytes 0-1/2'}}),
    ()=>Response.redirect('http://unsafe.example/object?token=private'),
    ()=>new Response(null,{status:404})
  ]) {
    await assert.rejects(l.run({fetcher:build}),/Could not finish/);
    assert.deepEqual(await readdir(l.root),[basename(l.part)]);
    assert.equal((await readFile(l.part)).length,6);
  }
});

test('a failed upgrade retains the last working library and quarantines mismatched data',async t=>{
  const l=await lab(t);
  await writeFile(l.path,l.body);
  await l.run({local:true});
  const previous=await readFile(l.file);
  await assert.rejects(l.run({tier:'full',fetcher:()=>new Response(Buffer.alloc(l.maps.length))}),/SHA-256/);
  assert.deepEqual(await readFile(l.file),previous);
  assert.equal(l.open().read(item).bytes.toString(),'local pixels');
  assert.equal((await readdir(l.root)).filter(n=>n.includes('.bad-')).length,1);
  assert(!(await readdir(l.root)).includes(l.material.name));
});

test('installer does not replace other settings or activate missing archives',async t=>{
  const l=await lab(t);
  await assert.rejects(l.run({local:true}),/Missing local/);
  await writeFile(l.file,'{"client":"protected"}');
  await assert.rejects(l.run({fetcher:()=>new Response(l.body)}),/Refusing/);
  assert.equal(await readFile(l.file,'utf8'),'{"client":"protected"}');
  await rm(l.file);
  await writeFile(l.path,l.body);
  await l.run({local:true});
  const r=JSON.parse(await readFile(l.file));
  for (const change of [{id:'0'.repeat(64)},{tier:'other'},{stamps:[]},{root:'.'}]) {
    await writeFile(l.file,JSON.stringify({...r,...change}));
    assert.throws(l.open);
  }
});

test('symlinks cannot become a verified part or a managed archive',async t=>{
  const l=await lab(t);
  const original=join(l.root,'source');
  await writeFile(original,l.body);
  try { await symlink(original,l.part,'file'); }
  catch (e) { if(e.code==='EPERM')return t.skip('Symlinks unavailable on this machine'); throw e; }
  await assert.rejects(l.run());
  await rm(l.part);
  await symlink(original,l.path,'file');
  await assert.rejects(l.run({local:true}));
  assert.throws(()=>verifyArchive(l.path,l.starter));
  assert.deepEqual(await readFile(original),l.body);
});

test('catalog rejects unrecognized paths, duplicate virtual members and oversized releases',async t=>{
  const l=await lab(t,tiny(item),tiny(item));
  await writeFile(l.path,l.body);
  await writeFile(join(l.root,l.material.name),l.maps);
  await assert.rejects(l.run({local:true,tier:'full'}));
  for (const name of ['texture/../foo.dds','object/example.iff','shader/code.psh','texture/other..dds']) {
    const data=tiny(name);
    await writeFile(l.path,data);
    assert.throws(()=>verifyArchive(l.path,row(l.starter.name,data)));
  }
  for (const change of [{name:'../data.tre'},{bytes:2**31},{files:0},{sha256:'bad'}])
    assert.throws(()=>selection('starter',{...l.catalog,starter:[{...l.starter,...change}]}));
});

test('ORM requires supported single-surface BC3 and the whole authored mip chain',()=>{
  const valid=bc3();
  assert(isOrmSheet(valid));
  for (const [pos,value] of [[4,0],[16,3],[16,8192],[12,0],[24,2],[28,1],[76,0],[80,0],[84,0],[112,512]]) {
    const damaged=Buffer.from(valid);
    damaged.writeUInt32LE(value,pos);
    assert(!isOrmSheet(damaged));
  }
  assert(!isOrmSheet(valid.subarray(0,-1)));
  assert(!isOrmSheet(Buffer.concat([valid,Buffer.alloc(1)])));
});
