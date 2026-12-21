import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {opaqueCompanionPath} from '../lib/original-fixture.js';
import {originalFixtureMesh} from '../public/original-fixture.js';

function state(stem='thed_stair_b',detail=false){
  const maps={NIAM:'texture/'+stem+'.dds',LMRN:'texture/'+stem+'_n.dds'};
  const uv={NIAM:0,LMRN:0,'3TOD':detail?2:1};
  if(detail){maps.ATED='texture/wash.dds';uv.ATED=1;}
  return {maps,uv,material:Array(17).fill(0),family:detail?'a_detail_bump':'a_simple_bump'};
}

test('Pair raw MAIN with the verified normal stem and preserve UV1 separately',()=>{
  assert.equal(opaqueCompanionPath(state(),null,0xd205),'texture/pbr/orm/thed_stair_b_orm.dds');
  const bark=state('decd_mkpod_bark');
  bark.maps.LMRN='texture/decd_mkpod_bark_w2n.dds';
  assert.equal(opaqueCompanionPath(bark,{kind:4},0xd205),'texture/pbr/orm/decd_mkpod_bark_orm.dds');
  const crate=state('w4_con_gen_crate_basic_s1_l0_d');
  crate.maps.LMRN='texture/w4_con_gen_crate_basic_s1_l0_n.dds';
  assert.equal(opaqueCompanionPath(crate,null,0xd205),'texture/pbr/orm/w4_con_gen_crate_basic_s1_l0_d_orm.dds');
  const detail=state('thed_trim_c',true);
  assert.equal(opaqueCompanionPath(detail,null,0x35305),'texture/pbr/orm/thed_trim_c_orm.dds');
  detail.uv['3TOD']=1;
  assert.equal(opaqueCompanionPath(detail,null,0x35305),undefined);
});

test('Reject unrelated sheets, special pass types and all four reserved W4 solids',()=>{
  const reject=(s,tree)=>assert.equal(opaqueCompanionPath(s,tree,0xd205),undefined);
  for(const k of ['lg','m','m_a1','sm']){
    const s=state('w4_rock_endr_mossyrock_'+k+'_l0_d');
    s.maps.LMRN=s.maps.NIAM.replace('_d.dds','_n.dds');
    reject(s);reject(s,{solid:true});
  }
  for(const family of ['h_color2_bump','a_alpha_bump','a_punchout_bump','a_simple_bump_decal',
                       'a_emismap_bump','a_specmap_bump','w2_c_simple_bump']){
    reject({...state(),family});
  }
  for(const alter of [
    s=>s.maps.LMRN='texture/other_n.dds',s=>s.maps.CEPS='texture/gloss.dds',
    s=>s.uv.NIAM=1,s=>s.uv.LMRN=1,s=>s.uv['3TOD']=0,s=>s.material[10]=.1
  ]){const s=state();alter(s);reject(s);}
  reject(state('../diffuse'));
  for(let kind=0;kind<4;kind++)reject(state(),{kind});
});

const id='a'.repeat(24);
function map(w=8,h=2){
  const m=new THREE.DataTexture(new Uint8Array(w*h*4),w,h);
  for(;;){
    m.mipmaps.push({width:w,height:h,data:new Uint8Array(w*h*4)});
    if(w===1&&h===1)break;
    w=Math.max(1,w>>1);h=Math.max(1,h>>1);
  }
  return m;
}

async function render({hd=true,tree=false,detail=false,mutate=()=>{},alter=()=>{},key=id}={}){
  const f={family:detail?'a_detail_bump':'a_simple_bump',bump:true,detail,
    normal:'normal',emission:[0,0,0],shine:[0,0,0],opaqueORM:key};
  if(detail)f.layer='wash';
  if(tree)f.kind=4;
  const vertex=[0,0,1,1,0,0,-1,...(detail?[.2,.4]:[])];
  f.frame=Buffer.from(new Float32Array([...vertex,...vertex,...vertex]).buffer).toString('base64');
  const p={texture:'main',...(tree?{canopy:f,foliage:true,blend:false}:{fixture:f})};
  mutate(p,f);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,0,1],2));
  geo.setIndex([0,1,2]);
  const calls=[],lights={roomAmbient:{value:new THREE.Vector3(.1,.2,.3)}};
  const mesh=await originalFixtureMesh(THREE,{fieldLighting:()=>lights},p,geo,(name,rank,role)=>{
    const t=map();calls.push([name,rank,role]);alter(name,t);return t;
  },7,hd);
  assert(mesh);assert.deepEqual([...geo.index.array],[0,2,1]);
  assert.equal(mesh.material.uniforms.roomAmbient,lights.roomAmbient);
  return {m:mesh.material,calls};
}

test('Solid wood, fixture and detail variants keep shadows, light uniforms, winding and transfer',async()=>{
  for(const settings of [{tree:true},{},{detail:true}]){
    const {m,calls}=await render(settings);
    assert.equal(m.defines.FIX_OPAQUE_ORM,1);
    assert.equal(m.uniforms.opaqueORM.value.mipmaps.length,4);
    assert.equal(m.lights,true);
    assert.equal(m.depthWrite,true);
    assert.equal(m.transparent,false);
    assert.deepEqual(calls.at(-1),[id,7,'hdEncoded']);
    assert.deepEqual(calls[1],['normal',7,true]);
    assert.match(m.vertexShader,/opaqueView=view\*frame/);
    assert.match(m.fragmentShader,/texture2D\(opaqueORM,tc\)\.rg/);
    if(settings.detail)assert(m.uniforms.layerSheet);
    if(settings.tree)assert.equal(m.defines.FIX_CANOPY,4);
  }
});

test('Optional mapping cannot modify Historical, alpha, cutout, emissions or existing rock paths',async()=>{
  const original=await render({hd:false});
  assert.deepEqual(original.calls,[['main',7,'encoded'],['normal',7,'actor']]);
  assert.doesNotMatch(original.m.fragmentShader,/opaqueORM|rockORM/);
  for(const mutate of [
    p=>p.blend=true,p=>p.cutout=true,p=>p.light=true,
    (_,f)=>f.emission[0]=.1,(_,f)=>f.opaqueORM='../texture.dds',
    (_,f)=>f.rockORM='b'.repeat(24),
    (_,f)=>f.family='a_alpha_bump',(_,f)=>f.family='a_punchout_bump'
  ]){
    const {m,calls}=await render({mutate});
    assert(!calls.some(a=>a[0]===id));
    assert(!m.uniforms.opaqueORM);
  }
});

test('Missing, wrong shape, color converted or damaged optional levels preserve the base shader',async()=>{
  const control=await render({key:null});
  for(const change of [
    ()=>{throw Error('unavailable');},m=>m.image.height=8,m=>m.colorSpace=THREE.SRGBColorSpace,
    m=>m.generateMipmaps=true,m=>m.mipmaps.pop(),m=>delete m.mipmaps[1],
    m=>m.mipmaps[1].width=2,m=>m.mipmaps[2].data=new Uint8Array(3)
  ]){
    const {m}=await render({alter:(name,t)=>{if(name===id)change(t);}});
    assert.equal(m.vertexShader,control.m.vertexShader);
    assert.equal(m.fragmentShader,control.m.fragmentShader);
    assert.deepEqual(m.defines,control.m.defines);
    assert(!m.uniforms.opaqueORM);
  }
  const bad=await render({alter:(name,t)=>{if(name==='normal')t.image.width=4;}});
  assert(!bad.calls.some(a=>a[0]===id));
});

test('Only an approved opaque tree may pair 1024×2048 MAIN and companion with 512×1024 normals',async()=>{
  const mutate=(_,f)=>f.halfNormal=true;
  const alter=(k,t)=>Object.assign(t,k==='normal'?map(512,1024):map(1024,2048));
  const good=await render({tree:true,mutate,alter});
  assert.equal(good.m.defines.FIX_OPAQUE_ORM,1);
  assert.equal(good.m.uniforms.opaqueORM.value.mipmaps.length,12);
  for(const options of [{tree:true},{mutate},{mutate,hd:false}])
    assert(!(await render({...options,alter})).m.uniforms.opaqueORM);
  for(const change of [
    (k,t)=>{if(k==='normal')Object.assign(t,map(512,512));},
    (k,t)=>{if(k===id)Object.assign(t,map(512,1024));},
    (k,t)=>{if(k==='normal')t.mipmaps.pop();},
    (k,t)=>{if(k==='main')t.generateMipmaps=true;},
    (k,t)=>{if(k===id)t.mipmaps[1].data=null;}
  ]){
    const {m}=await render({tree:true,mutate,alter(k,t){alter(k,t);change(k,t);}});
    assert(!m.uniforms.opaqueORM);
    assert.equal(m.defines.FIX_BUMP,1);
  }
});
