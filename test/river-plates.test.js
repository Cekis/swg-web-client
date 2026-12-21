import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {qualifyRiverPlates} from '../lib/original-actor.js';
import {hdActorMaterial} from '../public/hd-actor.js';
import {createOriginalActorLighting} from '../public/original-actor.js';

const key='ab'.repeat(12);
const pilot={
  template:'object/creature/player/shared_human_male.iff',
  wearables:['chest_plate','helmet','bicep_l','bicep_r','bracer_l','bracer_r',
    'gloves','belt','leggings','shoes'].map(piece=>({nativeDye:true,
      template:'object/tangible/wearables/armor/mandalorian/shared_armor_mandalorian_'+piece+'.iff'}))
};
const plate=()=>({
  texture:'paint',normal:'relief',lit:true,color:0xffffff,secondary:0x333333,
  v:'A'.repeat(1074*32),i:'A'.repeat(1355*8),skin:'skinned',
  basis:Buffer.from(Array(3).fill([0,0,127,127,0,0,127]).flat()).toString('base64'),
  actor:{hd:true,dual:true,family:'h_color2_specmap_bump_aniso',mask:'normal',
    specular:[.5,.5,.5],emissive:[0,0,0],power:20}
});

test('only the local river suit with a matching surface and trusted companion acquires a plate key',()=>{
  function lookup(p,path=pilot,match=true,stem='arms'){
    const src=k=>k==='paint'?'texture/armor_mandalorian_'+stem+'.dds':
      k==='relief'?'texture/armor_mandalorian_'+stem+'_n.dds':undefined;
    qualifyRiverPlates(path,[p,...Array(10).fill({})],src,()=>Buffer.from('different SKU'),n=>{
      assert.equal(n,'texture/pbr/orm/armor_mandalorian_arms_orm.dds');
      return match?key:undefined;
    });
    return p.actor.plate;
  }
  assert.deepEqual(lookup(plate()),{key,size:1024});
  assert(!lookup(plate(),pilot,false));
  assert(!lookup(plate(),{...pilot,wardrobe:'portal'}));
  assert(!lookup(plate(),{...pilot,wearables:pilot.wearables.map(w=>({...w,nativeDye:false}))}));
  for(const change of [{texture:'other'},{normal:'other'},{cutout:true},{skin:''},{blend:true},{i:'A'}])
    assert(!lookup({...plate(),...change}));
  for(const change of [{envmask:true},{mask:'main'},{family:'a_envmask_specmap'},{hd:false}])
    assert(!lookup({...plate(),actor:{...plate().actor,...change}}));
  assert(!lookup({...plate(),v:'A'.repeat(2706*32),i:'A'.repeat(3935*8)},pilot,true,'chest'));
});

function triangle(){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,0,1,0,1,0,0],3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,0,1,1,0],2));
  for(const k of ['skinWeight','skinIndex'])g.setAttribute(k,new THREE.Float32BufferAttribute(Array(12).fill(0),4));
  return g.setIndex([0,1,2]);
}
function map(n){
  const t=new THREE.DataTexture(new Uint8Array(n*n*4),n,n);
  for(let w=n;w;w>>=1)t.mipmaps.push({width:w,height:w,data:w===n?t.image.data:new Uint8Array(4*w*w)});
  return t;
}

test('plate visibility and roughness are optional raw channels, with intact paint after any failed lookup',async()=>{
  const c=createOriginalActorLighting(THREE,true);
  const noon={x:1,raw:.5,keyDirection:[0,0,1],fog:[.05,.05,.05]};
  const field={sky:{planet:'rori',family:'mainswamp',phases:{noon}},
    survey:{layers:{v:2,lights:{1:Array.from({length:7},()=>[.3,.3,.3])}}}};
  assert(c.setExterior(field));
  const normal=map(1024);
  async function build(companion,size=256,dyeFloor){
    const p=plate(),main=map(size);
    p.actor.plate={key,size,dyeFloor};
    const m=await hdActorMaterial(THREE,c,p,triangle(),async(k,r,role)=>{
      if(k==='paint')return main;
      if(k==='relief')return normal;
      assert.equal(k,key);
      assert.equal(role,'hdEncoded');
      return companion();
    },1);
    assert(m?.userData.hdActor&&m.depthWrite&&!m.transparent&&!m.alphaTest);
    assert.equal(m.uniforms.normalSheet.value,normal);
    assert.equal(m.uniforms.mainSheet.value,main);
    assert.equal(!!m.defines.AK_PLATE_ORM,!!m.uniforms.plateSheet);
    assert.equal(!!m.defines.AK_PLATE_MID_DYE,!!m.defines.AK_PLATE_ORM && size===256 && dyeFloor===128);
    return m.uniforms.plateSheet?.value;
  }
  for(const n of [256,1024]){
    const good=map(n);
    assert.equal(await build(()=>good,n),good);
    assert.equal(await build(()=>good,n,128),good);
    assert.equal(await build(()=>good,n,127),good);
    assert(!await build(()=>null,n,128));
  }
  const corrupt=map(256);
  corrupt.mipmaps.pop();
  assert(!await build(()=>corrupt));
  const sparse=map(256);
  delete sparse.mipmaps[2];
  assert(!await build(()=>sparse));
  assert(!await build(()=>map(512)));
  assert(!await build(()=>Object.assign(map(256),{colorSpace:THREE.SRGBColorSpace})));
  assert(!await build(()=>null));
  assert(!await build(()=>{throw new Error('missing')}));
});
