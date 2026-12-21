import assert from 'node:assert/strict';
import test from 'node:test';
import {captivePath,captiveProps,captiveSurface} from '../lib/captive.js';

const entries=[
  ['object/static/creature/shared_corellia_durni.iff','appearance/durni_hue.sat'],
  ['object/static/creature/shared_dantooine_voritor_lizard.iff','appearance/voritor_lizard_hue.sat']
];
function cell(){
  return {index:18,name:'caveroom2',lights:[{}],
    mesh:'appearance/mesh/poi_all_bunker_mad_bio_s01_r18_caveroom2_mesh_r18.msh',
    props:entries.map(([template])=>({template}))};
}
const lookup=t=>new Map(entries).get(t), register=s=>'key:'+s;
test('only the paired static displays can request room-local lighting',()=>{
  const room=cell();
  captiveProps(room,lookup,register);
  for(const [index,[,path]] of entries.entries()){
    const p=room.props[index];
    assert.equal(p.localLighting,true);
    assert.equal(p.previewModel,'key:captive:'+path);
    assert.equal(captivePath('captive:'+path),path);
    for(const key of [undefined,{},path,'captive:'+path+'/','sector:'+path,'captive:../'+path])
      assert.equal(captivePath(key),undefined);
  }
});
test('reject a different room, static template, appearance or prequalified placement',()=>{
  for(const tweak of [{index:19},{name:'caveroom1'},{mesh:'other.msh'},{lights:[]},
    {props:[{template:'object/mobile/shared_durni.iff'}]},
    {props:entries.map(([template])=>({template,previewModel:'prior'}))}]){
    const room={...cell(),...tweak},before=structuredClone(room);
    captiveProps(room,lookup,register);
    assert.deepEqual(room,before);
  }
  const room=cell();
  captiveProps(room,t=>lookup(t===entries[0][0]?entries[1][0]:entries[0][0]),register);
  assert.deepEqual(room,cell());
  captiveProps(room,lookup,()=>undefined);
  assert.deepEqual(room,cell());
});
test('invalid artwork or a live rig must keep the original decoded subset intact',()=>{
  const path=entries[0][1];
  for(const [k,parts] of [[path,[{lit:true}]],[path,[{lit:true,skin:'skin'}]],
      [path,[{lit:true,blend:true}]],[path,[{lit:true},{lit:true}]],['other',[{lit:true}]]]){
    for(const read of [()=>Buffer.alloc(6),()=>undefined,()=>{throw Error('unavailable');}]){
      const original=structuredClone(parts);
      captiveSurface(k,Buffer.alloc(4),parts,read,register);
      assert.deepEqual(parts,original);
    }
  }
});

import {standingRabbit} from '../lib/captive-pose.js';
test('the static display pose never runs on a live rig, wrong material or unverified source',()=>{
  const fallback={v:'AAAA',sector:{family:'h_color2_bump',basis:'AA=='}};
  const before=structuredClone(fallback);
  let reads=0;
  const read=()=>{reads++;return Buffer.from('unknown')};
  for(const p of [undefined,{}, {...fallback, skin:'present'}, {sector:{family:'a_simple',basis:'AA=='}}]){
    assert.equal(standingRabbit(read,Buffer.alloc(1),p),undefined);
  }
  assert.equal(reads,0);
  for(const invalid of [read,()=>undefined,()=>{throw Error('unreadable')}])
    assert.equal(standingRabbit(invalid,Buffer.alloc(0),fallback),undefined);
  assert.equal(reads,1);
  assert.deepEqual(fallback,before);
});

import {cp,copyFile,mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';

const game=process.env.RIVERBANK_TEST_GAME;
test('the portable client poses the display with only its packaged Three files',
  {skip:!game || !process.env.SWG_HD_LIBRARY},async t=>{
    const root=await mkdtemp(join(tmpdir(),'swg-portable-pose-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const src=file=>new URL('../'+file,import.meta.url);
    const spec=await readFile(src('host/PackageClient.ps1'),'utf8');
    const vendor=[...spec.matchAll(/'(node_modules\/three\/[\w./-]+)'/g)].map(m=>m[1]);
    assert(vendor.includes('node_modules/three/build/three.core.js'));
    await mkdir(join(root,'node_modules/three/build'),{recursive:true});
    for(const file of ['package.json',...vendor]){
      assert(!file.includes('..'));
      await copyFile(src(file),join(root,file));
    }
    for(const dir of ['lib','public'])await cp(src(dir),join(root,dir),{recursive:true});
    const load=file=>import(pathToFileURL(join(root,'lib',file)));
    const {Assets}=await load('assets.js');
    const {previewScene}=await load('scene.js');
    const hd=new Assets(undefined,game,'hd');
    const room=previewScene(hd,18).rooms.find(r=>r.index===18);
    const bodies=room.props.flatMap(p=>p.model?JSON.parse(gunzipSync(hd.resource(p.model).bytes)):[])
      .filter(p=>p.texture && hd.sourceFor(p.texture)==='texture/durni_hue.dds');
    assert.equal(bodies.length,1);
    const [part]=bodies;
    if(hd.overlay.library==='starter'){
      assert(!part.sector);
      return;
    }
    assert.equal(part.sector.family,'h_color2_bump');
    const data=Buffer.from(part.v,'base64');
    assert.equal(data.length,4349*24);
    let top=-Infinity;
    for(let i=4;i<data.length;i+=24)top=Math.max(top,data.readFloatLE(i));
    // Bind pose reaches 0.821 m and sticks through the cage lid.
    assert(Math.abs(top-.498704)<.00001);
  });
