import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { downloadSpace, install, remoteFor } from '../tools/hd-library.mjs';
import { earlierRelease, release } from '../lib/hd-release.js';
import { openLibrary, selection, isOrmSheet, verifyArchive } from '../lib/hd-library.js';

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
    ['starter',1,394439898,378],['core',30,56780111505,56187],['full',40,77779705498,74807]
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
  for (const tier of ['__proto__','toString','beta','',null]) assert.throws(()=>selection(tier));
  // Libraries checked before two packs were replaced: the receipts of that time carry these ids.
  assert.deepEqual(['core','full'].map(tier=>selection(tier,earlierRelease).id),['dea172cab0af294cceb8cf5a4ebcb38ab81e26bb1f28cd9d669da356148eafda','3face4028ca4e790b073435cc3b1dff8a397a81a7bb6821e93a7a33be1ef4fbf']);
  assert.equal(selection('starter',earlierRelease).id,selection('starter').id);
});

test('a pack that is no longer online is refused before anything is downloaded, and a Core folder from before two packs were replaced stays valid',async t=>{
  const l=await lab(t),run=options=>l.run({catalog:release,...options});
  for (const [tier,missing,said] of [['starter',/starter/,/starter pack is no longer online as a whole \(akilleez_hd_web_starter\.tre\)/],['full',/pbr_orm/,/\(akilleez_hd_pbr_orm_01\.tre and 9 more\)/],['core',/web_/,/web_shaders_01\.tre and 2 more\)/]]) {
    const asked=[]; await assert.rejects(run({tier,fetcher:async(url,{headers})=>{asked.push(headers.Range);return new Response('x',{status:missing.test(url)?404:206});}}),said);
    assert.equal(asked.length,selection(tier).rows.length); assert(asked.every(r=>/^bytes=[1-9]\d*-$/.test(r)));
  }
  assert.deepEqual(await readdir(l.root),[]);
  await assert.rejects(run({tier:'starter',local:true}),/Missing local archive akilleez_hd_web_starter/);
  await writeFile(join(l.root,'akilleez_hd_core_tex_10.tre'),'x');   // alone: the current packs are wanted
  await assert.rejects(run({tier:'core',local:true}),/Missing local archive/);
  await writeFile(join(l.root,'akilleez_hd_core_tex_12.tre'),'x');
  await assert.rejects(run({tier:'core',local:true}),/Move akilleez_hd_core_tex_10\.tre aside/);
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
  assert.deepEqual(library.textureInfo(item),{archive:l.starter.name,length:12});
  assert.deepEqual(library.textureInfo(mask),{archive:l.material.name,length:bc3().length});
  for(const key of ['texture/absent.dds','texture/../foo.dds','shader/new.sht','toString',null])
    assert.equal(library.textureInfo(key),undefined);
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
  assert.throws(()=>library.textureInfo(item));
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

test('upgrade planning includes the transient copy only until each archive has been published',()=>{
  const plan = (pairs,b=1n) => downloadSpace(pairs.map(([bytes,offset])=>({bytes,offset})),b);
  assert.deepEqual(plan([[101,101]]),{download:0,growth:0n,peak:101n});
  assert.deepEqual(plan([[100,30],[10,0],[30,30]]),{download:80,growth:80n,peak:170n});
  assert.deepEqual(plan([[11,3],[7,2]],4n),{download:13,growth:12n,peak:20n});
  assert.deepEqual(plan([]),{download:0,growth:0n,peak:0n});
  for (const tier of ['starter','core','full']) {
    const {rows,bytes}=selection(tier);
    const size = plan(rows.map(({bytes})=>[bytes,0]),4096n);
    assert.equal(size.download,bytes);
    assert(size.growth>=BigInt(bytes));
    assert(size.peak>size.growth && size.peak<=size.growth+2n**31n);
  }
});

test('a disjoint Starter stays usable until Core verifies, and Full reuses Core',async t=>{
  const l=await lab(t),core=tiny('texture/core.dds'),map=l.maps;
  const name='akilleez_hd_core_tex_01.tre';
  l.catalog.core=[row(name,core)];
  const calls=[];
  const fetcher=async url=>{
    calls.push(url.pathname);
    if (url.pathname.endsWith('/'+l.starter.name)) return new Response(l.body);
    if (url.pathname.endsWith('/'+name)) return new Response(core);
    if (url.pathname.endsWith('/'+l.material.name)) return new Response(map);
    throw Error('Unexpected archive');
  };
  await l.run({fetcher});
  const initial=await readFile(l.file);
  await assert.rejects(l.run({tier:'core',fetcher:async()=>new Response(null,{status:404})}),/404/);
  assert.deepEqual(initial,await readFile(l.file));
  assert.equal(l.open().status.library,'starter');
  await l.run({tier:'core',fetcher});
  assert(!l.open().read(item));
  assert.equal(l.open().status.library,'core');
  await l.run({tier:'full',fetcher});
  assert(l.open().hasCompanion(mask));
  assert.equal(l.open().status.library,'full');
  await l.run({local:true});
  assert.equal(l.open().status.library,'starter');
  assert.equal(calls.length,3);
  assert(calls[0].endsWith('/try/'+l.starter.name));
  assert(calls[1].endsWith('/test/'+name));
  assert(calls[2].endsWith('/test/'+l.material.name));
  assert.deepEqual(await readFile(join(l.root,name)),core);
  assert.deepEqual(await readFile(join(l.root,l.material.name)),map);
});

test('relative redirects keep the resume offset, unsafe redirects do not leak a signed URL',async t=>{
  const l=await lab(t),calls=[];
  await writeFile(l.part,l.body.subarray(0,17));
  const url='https://files.example/a?token=never-print';
  const links={[l.starter.name]:url};
  for(const next of ['http://cdn.example/x','https://user@cdn.example/x','https://files.example/loop?token=never-print']){
    let n=0;
    await assert.rejects(l.run({links,fetcher:async(u,o)=>{
      n++;assert.equal(o.credentials,'omit');
      return new Response(null,{status:307,headers:{location:next}});
    }}),e=>/Could not finish/.test(e.message)&&!e.message.includes('never-print'));
    assert.equal(n,next.includes('/loop')?18:3);
    assert.deepEqual(await readFile(l.part),l.body.subarray(0,17));
  }
  await l.run({links,fetcher:async(u,o)=>{
    calls.push([u.href,o.headers.Range,o.credentials]);
    if (calls.length===1) return new Response(null,{status:308,headers:{location:'./other'}});
    return new Response(l.body.subarray(17),{status:206,headers:{
      'Content-Range':'bytes 17-'+(l.body.length-1)+'/'+l.body.length
    }});
  }});
  assert.deepEqual(calls,[[url,'bytes=17-','omit'],['https://files.example/other','bytes=17-','omit']]);
  assert(!l.events.join('').includes('never-print'));
  assert.deepEqual(await readFile(l.path),l.body);
});

test('managed asset keys follow the verified tier, including shared models, costumes and maps',async t=>{
  const {Assets}=await import('../lib/assets.js');
  const l=await lab(t,tiny(item,bc3()));
  await writeFile(l.path,l.body);
  await writeFile(join(l.root,l.material.name),l.maps);
  const fixtureReader=()=>{
    // Swap the catalog only during synchronous construction. The regular
    // installer and gateway accept no user-defined revision or archive names.
    const saved={...release},previous=process.env.SWG_HD_LIBRARY;
    try {
      Object.assign(release,l.catalog);
      process.env.SWG_HD_LIBRARY=l.file;
      return new Assets(undefined,l.root,'hd');
    } finally {
      Object.assign(release,saved);
      if(previous==null)delete process.env.SWG_HD_LIBRARY;
      else process.env.SWG_HD_LIBRARY=previous;
    }
  };
  const mesh='appearance/mesh/room.msh';
  const template='object/creature/player/shared_twilek_female.iff';
  const keys=a=>[a.register(item),a.register(mesh),
    a.character(template),a.character(template,['coat'],[1,2])];
  const historical=new Assets(undefined,l.root,'historical');
  assert.equal(historical.register(mesh),sha(mesh).slice(0,24));
  const prior=[keys(historical)];
  for(const tier of ['starter','core','full']){
    await l.run({tier,local:true});
    const assets=fixtureReader(),ids=keys(assets);
    assert.deepEqual(keys(fixtureReader()),ids);
    assert.equal(new Set(ids).size,ids.length);
    assert.deepEqual(assets.resource(ids[0]).bytes,bc3());
    for(const old of prior.flat()){
      assert(!ids.includes(old));
      assert.equal(assets.sourceFor(old),undefined);
      assert.equal(assets.resource(old),undefined);
    }
    prior.push(ids);
  }
  await l.run({tier:'starter',local:true});
  assert.deepEqual(keys(fixtureReader()),prior[1]);
  assert.deepEqual(keys(historical),prior[0]);
});
