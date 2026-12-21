import assert from 'node:assert/strict';
import test from 'node:test';
import {bakedSubset} from '../lib/original-wall.js';
import {createOriginalWalls} from '../public/original-wall.js';

// Synthetic prelit pass. The parser must inspect the active pass, including
// pass version, depth writes, sampler slots, coordinate indices and program.
function item(tag,...items){
  const payload=Buffer.concat(items.map(i=>Buffer.from(i)));
  const header=Buffer.alloc(8);
  header.write(tag);header.writeUInt32BE(payload.length,4);
  return Buffer.concat([header,payload]);
}
const form=(tag,...items)=>item('FORM',tag,...items);
function inputs({prelit=1,aux=1,writes=1,valid=true}={}){
  const slot=(tag,name)=>form('TXM ',form('0001',item('DATA',tag),item('NAME','texture/'+name+'.dds\0')));
  const shader=form('SSHT',form('0000',item('MATL',Buffer.alloc(68)),
    slot('ATED','stone'),slot('NIAM','mortar'),form('TCSS',item('0000','NIAM',[0],'ATED',[aux])),
    item('NAME','effect\\c_detail.eft\0')));
  const data=Buffer.alloc(30);
  data.set([0,1,0,0,1,writes,3]);data[17]=15;
  const effect=form('EFCT',form('0001',item('DATA',[2,prelit]),form('PASS',form('0008',item('DATA',data),
    form('PVSH',item('0000','vertex_program/tfcl_2uv.vsh\0')),
    form('PPSH',form('0001',item('DATA',[1],'pixel_program/mul_mta.psh\0'),
      form('PTXM',item('0002',[0],'NIAM')),form('PTXM',item('0002',[1],valid?'ATED':'CEPS'))))))));
  const vertices=Buffer.alloc(132);
  for(let i=0;i<3;i++){vertices.writeFloatLE(i+1,44*i+36);vertices.writeFloatLE(-i-1,44*i+40);}
  return [shader,vertices,3,0x520d,n=>n==='effect/c_detail.eft'&&effect,n=>n==='texture/stone.dds'?'detail-id':undefined];
}

test('prelit detail keeps secondary signed UVs, refusing mismatched effects or malformed data',()=>{
  const {wall}=bakedSubset(...inputs());
  assert.equal(wall.detail,'detail-id');
  assert.equal(wall.kind,'detail');
  assert.deepEqual([...new Float32Array(Uint8Array.from(Buffer.from(wall.uv,'base64')).buffer)],[1,-1,2,-2,3,-3]);
  for(const bad of [{prelit:0},{aux:0},{writes:0},{valid:false}])assert.equal(bakedSubset(...inputs(bad)),undefined);
  const i=inputs();i[1].writeFloatLE(NaN,36);assert.equal(bakedSubset(...i),undefined);
  const badStride=inputs();badStride[3]=0x110d;assert.equal(bakedSubset(...badStride),undefined);
});
test('original surface programs preserve front faces, alpha, light and room changes', async()=>{
  const T=await import(process.env.THREE_MODULE||'three'),walls=createOriginalWalls(T);
  const mesh=()=>{
    const g=new T.BufferGeometry();g.setIndex([0,1,2]);
    for(const a of ['position','color','uv'])g.setAttribute(a,new T.BufferAttribute(new Float32Array(a==='uv'?6:9),a==='uv'?2:3));
    return g;
  };
  const t=new T.Texture(),detail=new T.Texture(),geo=mesh();
  assert.equal(walls.material(bakedSubset(...inputs()).wall,geo,t,null),undefined);
  assert.deepEqual([...geo.index.array],[0,1,2]);
  const m=walls.material(bakedSubset(...inputs()).wall,geo,t,detail);
  assert.equal(m.defines.DETA,1);assert.equal(m.side,T.FrontSide);
  assert.deepEqual([...geo.index.array],[0,2,1]);assert.equal(geo.attributes.secondaryUV.count,3);
  const a=walls.material({kind:'alpha',threshold:1},mesh(),t);
  assert.equal(a.uniforms.wallThreshold.value,1/255);assert.equal(a.transparent,true);assert.equal(a.depthWrite,false);
  const lamp=walls.material({kind:'lamp'},mesh(),t);assert.equal(lamp.defines.EMISSION,1);
  walls.set({fog:{enabled:true,density:.002,color:[.25,.25,.26]}});
  assert.equal(lamp.uniforms.wallFogDensity.value,.002);
  assert.deepEqual(m.uniforms.wallFogColor.value.toArray(),[.25,.25,.26]);
  walls.set(null);assert.equal(a.uniforms.wallFogDensity.value,0);
  t.colorSpace=T.SRGBColorSpace;assert.equal(walls.material({kind:'simple'},mesh(),t),undefined);
});
test('a cell lamp reads opacity as emission, never as coverage or a normal map', async()=>{
  const T=await import(process.env.THREE_MODULE||'three');
  const data=Buffer.alloc(30);
  data.set([0,1,0,0,1,1,3]);
  data[17]=15;
  const shader=form('SSHT',form('0000',item('MATL',Buffer.alloc(68)),
    form('TXM ',form('0001',item('DATA','NIAM'),item('NAME','texture/local_light.dds\0'))),
    form('TCSS',item('0000','NIAM',[0])),item('NAME','effect/c_emismap.eft\0')));
  const pass=()=>form('EFCT',form('0001',item('DATA',[2,1]),form('PASS',form('0008',item('DATA',data),
    form('PVSH',item('0000','vertex_program/tfcl.vsh\0')),
    form('PPSH',form('0001',item('DATA',[1],'pixel_program/emismap.psh\0'),
      form('PTXM',item('0002',[0],'NIAM'))))))));
  const read=()=>bakedSubset(shader,Buffer.alloc(108),3,0x110d,pass,assert.fail,true);
  const {wall}=read();
  assert.equal(wall.kind,'lamp');
  const room=createOriginalWalls(T,25),geo=new T.BufferGeometry();
  room.set({index:25,fog:{enabled:true,color:[.1,.2,.3],density:.01}});
  geo.setIndex([0,1,2]);
  for(const a of ['position','color','uv'])geo.setAttribute(a,new T.BufferAttribute(new Float32Array(a==='uv'?6:9),a==='uv'?2:3));
  const tex=new T.Texture();
  const lamp={kind:wall.kind,cell:25};
  const material=room.material(lamp,geo,tex,null,null);
  assert.equal(material.defines.EMISSION,1);
  assert.equal(material.transparent,false);
  assert.equal(material.depthWrite,true);
  assert.equal(material.uniforms.wallFogDensity.value,.01);
  assert.match(material.fragmentShader,/mix\(value,pixel.rgb,pixel.a\)/);
  assert.equal(await room.relief({wall:lamp,light:true},assert.fail,1),undefined);
  data[7]=1;
  assert.equal(read(),undefined);
  material.dispose();tex.dispose();geo.dispose();
});

test('W2 cave edge clamps only MAIN V on the authored material and ordered passes',()=>{
  const data=Buffer.alloc(30);
  data.set([0,1,0,0,1,1,3]);data[17]=15;
  const pass=(vs,ps,...slots)=>form('PASS',form('0009',item('DATA',data),
    form('PVSH',item('0000','vertex_program/'+vs+'.vsh\0')),
    form('PPSH',form('0001',item('DATA',[1],'pixel_program/'+ps+'.psh\0'),
      ...slots.map((tag,i)=>form('PTXM',item('0002',[i],tag)))))));
  const slot=(tag,name,flags)=>form('TXM ',form('0001',item('DATA',tag,flags),item('NAME','texture/'+name+'.dds\0')));
  const repeat=[0,0,0,0,2,2,2],clampV=[0,0,2,0,2,2,2];
  function read(flags,{name='cave_rock_mine_wall_blend',normal=repeat,uv=0,swapped=false,hd=true}={}){
    const effect=form('EFCT',form('0001',item('DATA',[2,1]),
      pass('w2_c_simple_bump_vs20','a_simple_bump_ps20','NIAM',swapped?'CEPS':'LMRN'),
      pass('c_simple','a_simple','NIAM')));
    const shader=form('SSHT',form('0000',item('MATL',Buffer.alloc(68)),
      slot('NIAM',name,flags),slot('LMRN','relief',normal),
      form('TCSS',item('0000','NIAM',[0],'LMRN',[uv],'3TOD',[1])),
      item('NAME','effect/w2_c_simple_bump.eft\0')));
    return bakedSubset(shader,Buffer.alloc(156),3,0xd20d,()=>effect,()=>undefined,hd)?.wall;
  }
  assert.deepEqual(read(clampV),{kind:'simple',hall8:true,clampV:true});
  const unmarked={kind:'simple',hall8:true};
  for(const flags of [repeat,[0,2,0,0,2,2,2],[0,2,2,0,2,2,2],[0,0,2]])
    assert.deepEqual(read(flags),unmarked);
  assert.deepEqual(read(repeat,{normal:clampV}),unmarked);
  assert.deepEqual(read(clampV,{name:'cave_rock_mine_wall_blend_alt'}),unmarked);
  for(const opts of [{hd:false},{swapped:true},{uv:1}])assert.equal(read(clampV,opts),undefined);
});

test('HD floor drain keeps the signed dirt coordinates independent of MAIN U clamping',()=>{
  const data=Buffer.alloc(30);
  data.set([0,1,0,0,1,1,3]);data[17]=15;
  const pass=(vs,ps,...slots)=>form('PASS',form('0009',item('DATA',data),
    form('PVSH',item('0000','vertex_program/'+vs+'.vsh\0')),
    form('PPSH',form('0001',item('DATA',[1],'pixel_program/'+ps+'.psh\0'),
      ...slots.map((tag,i)=>form('PTXM',item('0002',[i],tag)))))));
  const effect=form('EFCT',form('0001',item('DATA',[2,1]),
    pass('w2_c_detail_bump_vs20','a_detail_bump_ps20','NIAM','LMRN','ATED'),
    pass('tfcl_2uv','mul_mta','NIAM','ATED')));
  const slot=(tag,name,flags)=>form('TXM ',form('0001',item('DATA',tag,flags),item('NAME','texture/'+name+'.dds\0')));
  const repeat=[0,0,0,0,2,2,2],clampU=[0,2,0,0,2,2,2];
  function read(flags,name='bunk_mine_concfloor_drain'){
    const shader=form('SSHT',form('0000',item('MATL',Buffer.alloc(68)),
      slot('ATED','dirt',repeat),slot('NIAM',name,flags),slot('LMRN','relief',repeat),
      form('TCSS',item('0000','NIAM',[0],'ATED',[1],'LMRN',[0],'3TOD',[2])),
      item('NAME','effect/w2_c_detail_bump.eft\0')));
    const v=Buffer.alloc(180);
    v.writeFloatLE(-2.75,36);v.writeFloatLE(4,40);
    return bakedSubset(shader,v,3,0x3530d,()=>effect,n=>n==='texture/dirt.dds'?'dirt':undefined,true).wall;
  }
  const wall=read(clampU);
  assert.equal(wall.clampU,true);
  assert.equal(wall.detail,'dirt');
  const uv=Buffer.from(wall.uv,'base64');
  assert.equal(uv.readFloatLE(0),-2.75);
  assert.equal(uv.readFloatLE(4),4);
  for(const f of [repeat,[0,0,2,0,2,2,2],[0,2,2,0,2,2,2],[0,2]])
    assert.equal(read(f).clampU,undefined);
  assert.equal(read(clampU,'unrelated').clampU,undefined);
});

test('HD prelit glass and sump use the owning cube, not cutout or a second diffuse light', async()=>{
  const T=await import(process.env.THREE_MODULE||'three');
  const lights=[
    ...[1,0,0].map(a=>({kind:'parallel',direction:[0,1,0],diffuse:[1,1,1],specular:[a,a,a]})),
    ...[1,0,0].map(a=>({kind:'point',position:[1,2,3],attenuation:[0,0,1],diffuse:[9,9,9],specular:[a,a,a]}))
  ];
  for(const cell of [10,42]){
    const w=createOriginalWalls(T,cell);
    const g=new T.BufferGeometry();
    for(const k of ['color','uv','position'])g.setAttribute(k,new T.BufferAttribute(new Float32Array(9),3));
    g.setIndex([0,1,2]);
    const wall={kind:'pane',water:cell===10,cell,basis:Buffer.from([0,127,0,0,127,0,0,127,0]).toString('base64')};
    const p={wall,texture:'main',cutout:true};
    const map=(key,rank,role)=>key==='main' && role==='hdEncoded' && new T.Texture();
    const cube=key=>key==='local' && Object.assign(new T.CubeTexture(),{colorSpace:T.SRGBColorSpace});
    assert.equal(await w.pane(p,g,map,cube),undefined);
    w.set({index:cell,environment:'local',lights});
    assert.equal(await w.pane(p,g,map,()=>null),undefined);
    assert.equal(await w.pane(p,g,()=>null,cube),undefined);
    assert.equal(await w.pane({...p,punchout:{}},g,map,cube),undefined);
    assert.equal(await w.pane({...p,wall:{...wall,water:!wall.water}},g,map,cube),undefined);
    assert.deepEqual([...g.index.array],[0,1,2]);
    const m=await w.pane(p,g,map,cube);
    assert.equal(m.side,T.FrontSide);
    assert(m.transparent && !m.depthWrite && m.depthTest && !m.alphaTest && !m.toneMapped);
    assert(!m.uniforms.cellEnergy && !m.uniforms.cellPoint);
    assert.equal(!!m.defines.PANE_SPEC,cell===10);
    assert.deepEqual([...g.index.array],[0,2,1]);
    if(cell===10)assert.deepEqual(m.uniforms.panePos.value.toArray(),[1,2,-3]);
    assert.match(m.fragmentShader,/2\.\*paint\.a/);
    assert.match(m.fragmentShader,/textureCube\(paneEnvironment,paneRay\)/);
    m.dispose();g.dispose();
  }
});

test('HD plain cell detail needs both UVs, its opaque pass and a verified owner',async()=>{
  assert.equal(bakedSubset(...inputs(),true),undefined);
  for(const x of [{aux:0},{valid:false},{writes:0},{prelit:0}])assert.equal(bakedSubset(...inputs(x),true,true),undefined);
  const {wall}=bakedSubset(...inputs(),true,true);
  assert.equal(wall.bakedMain,'texture/mortar.dds');
  assert.equal(wall.detail,'detail-id');
  const T=await import(process.env.THREE_MODULE||'three');
  function fragment(id){
    const w=createOriginalWalls(T,id),g=new T.BufferGeometry();
    for(const key of ['position','color','uv'])g.setAttribute(key,new T.BufferAttribute(new Float32Array(9),3));
    g.setIndex([0,1,2]);
    const m=w.material({...wall,baked:true,cell:10},g,new T.Texture(),new T.Texture());
    assert(m && m.depthWrite && !m.transparent);
    assert.deepEqual([...g.getAttribute('secondaryUV').array],[1,-1,2,-2,3,-3]);
    assert.equal(m.defines.DETA,1);
    assert(!m.uniforms.reliefMap && !m.uniforms.cellORM);
    assert.equal(!!m.defines.AK_AUTHORED_BAKE,id===10);
    return m.fragmentShader;
  }
  assert.match(fragment(10),/#ifdef AK_AUTHORED_BAKE\s+vec3 value=prelit\*pixel.rgb;/);
  for(const id of [undefined,33])assert.match(fragment(id),/prelit\*pixel.rgb/);
});

test('HD shell reads authored alpha and full emission separately from mask lighting',async()=>{
  const T=await import(process.env.THREE_MODULE||'three');
  const view=createOriginalWalls(T,42);
  function read(alpha,{owner=true,ref=1,writes=+!alpha,slot=0,material=1,flags=0x110d}={}){
    const data=Buffer.alloc(30);
    data.set([0,1,0,0,1,writes,3,+alpha,0,4,5,+alpha]);data[16]=4;data[17]=alpha?7:15;
    const effect=form('EFCT',form('0001',item('DATA',[2,1]),form('PASS',form(alpha?'0009':'0008',
      item('DATA',data),form('PVSH',item('0000',alpha?'vertex_program/tfcl.vsh\0':'vertex_program/tf.vsh\0')),
      form('PPSH',form('0001',item('DATA',[1],alpha?'pixel_program/a_alpha.psh\0':'pixel_program/t_only.psh\0'),
        form('PTXM',item('0002',[0],'NIAM'))))))));
    const mat=Buffer.alloc(68);
    for(const i of [0,1,2,3,4,5,6,7,...(alpha?[]:[9,10,11])])mat.writeFloatLE(material,i*4);
    const shader=form('SSHT',form('0000',item('MATL',mat),
      form('TXM ',form('0001',item('DATA','NIAM'),item('NAME',alpha?'texture/newbie_tank.dds\0':'texture/bunk_mine_lamp_bulb_a.dds\0'))),
      form('TCSS',item('0000','NIAM',[slot])),form('ARVS',item('0000','NIAM',[ref])),
      item('NAME',alpha?'effect/c_alpha.eft\0':'effect/c_emis_full.eft\0')));
    return bakedSubset(shader,Buffer.alloc(108),3,flags,()=>effect,()=>null,true,false,owner);
  }
  for(const alpha of [true,false]){
    for(const bad of [{owner:false},{writes:+alpha},{slot:1},{flags:0x520d},alpha?{ref:128}:{material:0}])
      assert.equal(read(alpha,bad),undefined);
    const {wall}=read(alpha);
    assert.equal(wall.kind,alpha?'alpha':'bulb');
    const g=new T.BufferGeometry();
    for(const a of ['position','color','uv'])g.setAttribute(a,new T.BufferAttribute(new Float32Array(9),3));
    g.setIndex([0,1,2]);
    const m=view.material({...wall,baked:true,cell:42},g,new T.Texture());
    assert(m && m.transparent===alpha && m.depthTest && m.depthWrite!==alpha);
    assert.equal(m.defines[alpha?'CUT':'FULL_EMISSION'],1);
    if(alpha)assert.equal(m.uniforms.wallThreshold.value,1/255);
    else assert.equal(view.material({...wall,baked:true,cell:35},g,new T.Texture()),undefined);
    assert.deepEqual([...g.index.array],[0,2,1]);
  }
});
