import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { displayProp } from '../lib/display-props.js';
import { applyBasis, propMaterial, screenTracks } from '../public/materials.js';

const cat=(...parts)=>Buffer.concat(parts.map(p=>typeof p==='string'?Buffer.from(p):p));
function u32(n){const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;}
function f(...n){const b=Buffer.alloc(4*n.length);n.forEach((x,i)=>b.writeFloatLE(x,4*i));return b;}
function chunk(tag,...parts){const b=cat(...parts);return cat(tag,u32(b.length).reverse(),b);}
const form=(tag,...parts)=>chunk('FORM',tag,...parts);
const tx=(slot,name)=>form('TXM ',form('0001',chunk('DATA',slot),chunk('NAME','texture/'+name+'.dds\0')));
const id=x=>x;

function sequence({side=false,lum='a_emis_full',delta=.1,tag='NIAM',first=side?0:1}={}){
  const stem=side?'anim_bank_side_screen':'anim_bank_terminal';
  const root=form('SSHT',form('0001',chunk('NAME','effect/'+lum+'.eft\0')));
  const sw=form('SWTS',form('0000',chunk('NAME','shader/defaultemis.sht\0'),
    form('DTST',chunk('0000',u32(8),f(delta))),
    ...Array.from({length:8},(_,i)=>chunk('TEXT',tag,'texture/'+stem+'_0'+(i+first)+'.dds\0'))));
  return displayProp(key=>key==='shader/defaultemis.sht'?root:sw,id,
    'shader/'+stem+'.sht',Buffer.alloc(32),1,0x1105);
}

test('fixed-duration screens start at their own frame zero and reject incompatible switches',()=>{
  for(const side of [false,true]){
    const p=sequence({side});
    assert.equal(p.screen.keys.length,8);
    assert.equal(p.texture,p.screen.keys[0]);
    assert(p.texture.endsWith(side?'_00.dds':'_01.dds'));
  }
  for(const bad of [{first:0},{tag:'CEPS'},{delta:NaN},{delta:0},{lum:'ambiguous'}])assert(!sequence(bad));
});

test('switches advance on scene time, wrap, freeze on missing images and stop at release',async()=>{
  const image=[{},{}],mat={map:image[0]};
  const track=screenTracks(async k=>image[k]);
  track.add(mat,{keys:[0,1],seconds:.1},1);
  const broken={map:image[0]};
  track.add(broken,{keys:[0,2],seconds:.1},1);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(track.advance(.09),false);
  assert(track.advance(.02));assert.equal(mat.map,image[1]);assert.equal(broken.map,image[0]);
  assert(track.advance(.3));assert.equal(mat.map,image[0]);
  track.dispose();assert(!track.advance(.11));assert.equal(mat.map,image[0]);
});

function solid({bank=true,uv=0,wrong=false,power=bank?4:20,tangent=1,flags=bank?0xd205:0x1105}={}){
  const name=bank?'ksk_metl_decal':'frn_all_tech_chest_s01';
  const effect=bank?'a_specmap_bump':'a_envmask_spec';
  const source=form('SSHT',form('0000',
    chunk('NAME','effect/'+effect+'.eft\0'),
    form('MATS',form('0000',chunk('MATL',f(1,1,1,1,1,1,1,1,0,0,0,0,1,.5,.5,.5,power)))),
    form('TCSS',chunk('0000','NIAM',Buffer.of(uv),bank?'LMRN\0'+'3TOD\x01':'')),
    form('TXMS',tx('NIAM',wrong?'other':name),bank?tx('LMRN',name+'_n'):tx('MVNE','env_jabbapalace'))));
  const v=cat(f(0,0,0,0,0,1,0,0),bank?f(1,0,0,tangent):'');
  return displayProp(()=>source,id,'shader/'+name+(bank?'_asb14':'')+'.sht',v,1,flags);
}

test('unit-color solids keep authored normals and use MAIN alpha as specular only on the keyboard family',()=>{
  for(const bank of [true,false]){
    const p=solid({bank});
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0],3));g.setIndex([0,0,0]);
    assert(applyBasis(THREE,g,p));
    assert.equal(g.attributes.normal.getZ(0),-1);assert.equal(g.hasAttribute('tangent'),bank);
    const map=new THREE.Texture(),detail=new THREE.Texture();
    const m=propMaterial(THREE,p,map,detail);
    assert.equal(m.vertexColors,false);assert.equal(m.transparent,false);
    assert.equal(m.shininess,bank?4:20);assert.equal(!!m.normalMap,bank);
    const shader={fragmentShader:THREE.ShaderLib.phong.fragmentShader};
    m.onBeforeCompile(shader);
    assert.equal(shader.fragmentShader.includes('material.specularStrength *= sampledDiffuseColor.a'),bank);
    g.dispose();m.dispose();map.dispose();detail.dispose();
  }
  for(const bad of [{uv:1},{wrong:true},{power:Infinity},{tangent:0},{flags:0xd20d}])assert(!solid(bad));
});
