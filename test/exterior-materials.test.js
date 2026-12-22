import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {exteriorAlpha} from '../lib/original-fixture.js';
import {meshParts} from '../lib/assets.js';

test('Static exterior opacity requires a verified appearance, layout and authored pass',()=>{
  const source='appearance/mun_nboo_bank_s01.apt',main='texture/thed_ivy_a4.dds';
  const read=()=>assert.fail('unexpected loose lookup');
  for(const [path,tex,flags,hd] of [[source,main,0x1105,false],[source,main,0x110d,true],
      ['fixture:'+source,main,0x1105,true],[source,'texture/thed_ivy_a1.dds',0x1105,true],
      [source,main,0x1105,true]]){
    assert.equal(exteriorAlpha(path,tex,flags,Buffer.from('a_alpha.eft'),read,hd),false);
  }
});

function chunk(tag,...args){
  const body=Buffer.concat(args),header=Buffer.alloc(8);
  header.write(tag);header.writeUInt32BE(body.length,4);
  return Buffer.concat([header,body]);
}
const form=(tag,...body)=>chunk('FORM',Buffer.from(tag),...body);
const text=s=>Buffer.from(s+'\0');
const word=i=>{const b=Buffer.alloc(4);b.writeUInt32LE(i);return b;};
function shader(family,main){
  const ni=Buffer.from('NIAM'),key=Buffer.concat([ni,Buffer.of(0)]);
  return form('SSHT',form('0000',
    form('MATS',form('0000',chunk('TAG ',ni),chunk('MATL',Buffer.alloc(68)))),
    form('TXM ',form('0001',chunk('DATA',ni,Buffer.of(0,0,0,0,2,2,2)),chunk('NAME',text(main)))),
    form('TCSS',chunk('0000',key)),
    form('ARVS',chunk('0000',ni,Buffer.of(1))),
    chunk('NAME',text('effect/'+family+'.eft'))));
}
function panel(name,flags=0x1105){
  const stride=flags&8?36:32,vertices=Buffer.alloc(stride*3);
  for(let i=0;i<3;i++){
    vertices.writeFloatLE(1,i*stride+20);
    if(i){
      vertices.writeFloatLE(1,i*stride+4*(i-1));
      vertices.writeFloatLE(1,i*stride+stride-8+4*(i-1));
    }
    if(flags&8)vertices.writeUInt32LE(0xff909090,i*stride+24);
  }
  return form('SPS ',form('0001',chunk('NAME',text(name)),
    form('VTXA',chunk('INFO',word(flags),word(3)),chunk('DATA',vertices)),
    chunk('INDX',word(3),Buffer.of(0,0,1,0,2,0))));
}

test('An unrecognized effect on the correct appearance and texture stays on the ordinary path',()=>{
  const source='appearance/mun_nboo_bank_s01.apt',main='texture/thed_ivy_a4.dds';
  const bytes=shader('a_alpha',main);
  const selected=[];
  const lookup=key=>{
    selected.push(key);
    return form('EFCT',form('0001',chunk('DATA',Buffer.of(1))));
  };
  // Correctly structured MAIN, UV and reference data are insufficient.
  // Require the native effect identity, even for an exact sheet name.
  assert.equal(exteriorAlpha(source,main,0x1105,bytes,lookup,true),false);
  assert.deepEqual(selected,['effect/a_alpha.eft']);
  for(const [owner,layout,hd]of [[source,0x1105,false],[source,0x110d,true],['fixture:'+source,0x1105,true]]){
    assert.equal(exteriorAlpha(owner,main,layout,bytes,lookup,hd),false);
  }
  assert.equal(selected.length,1);
  const pane='appearance/ply_all_house_lg_window_s02_hue_r0.apt';
  const glass='texture/ply_window_house_window.dds';
  assert.equal(exteriorAlpha(pane,glass,0x15305,shader('a_emismap',glass),lookup,true),false);
  assert.equal(selected.length,1);
});

test('A shared MAIN never propagates one exterior pass to another material or a colored primitive',()=>{
  const main='texture/thed_ivy_a4.dds',source='appearance/mun_nboo_bank_s01.apt';
  const leaf='shader/leaf.sht',pane='shader/pane.sht';
  const file=form('MESH',panel(leaf),panel(pane),panel(leaf,0x110d));
  const plain=meshParts(file,()=>main);
  const inputs=new Map([[leaf,shader('a_alpha',main)],[pane,shader('a_emismap',main)]]);
  let lookups=0;
  const texture=()=>main;
  texture.remastered=true;
  texture.staticSurface=(name,flags)=>{
    const selected=exteriorAlpha(source,main,flags,inputs.get(name),()=>{lookups++;return null;},true);
    return selected?{texture:main,exteriorAlpha:true}:{texture:main};
  };
  const rejected=meshParts(file,texture);
  assert.equal(lookups,1);
  assert.deepEqual(rejected,plain);
  assert.equal(rejected.length,3);
  // Exercise the transport with synthetic, prequalified per-primitive metadata.
  texture.staticSurface=(name,flags)=>name===leaf && flags===0x1105
    ? {texture:main,exteriorAlpha:true} : {texture:main};
  const approved=meshParts(file,texture);
  assert.deepEqual(approved,[{...plain[0],exteriorAlpha:true},plain[1],plain[2]]);
  assert.deepEqual(meshParts(file,()=>main),plain);
});
