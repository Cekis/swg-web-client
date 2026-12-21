import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as THREE from 'three';
import {surveyBank} from '../lib/horizon.js';
import {visualProfile,previewProfile} from '../public/visual-profile.js';

async function load(){
  const url=new URL('../public/terrain-layers.js',import.meta.url);
  const parents=[url.href,new URL('horizon.js',url).href];
  const hook=registerHooks({
    resolve(specifier,context,next){
      if(parents.includes(context.parentURL)&&specifier==='./three.module.js')
        return {url:import.meta.resolve('three'),shortCircuit:true};
      return next(specifier,context);
    }
  });
  try{return await import(url.href);}finally{hook.deregister();}
}
const {surveyControls,terrainLayers}=await load();
const names=['_a1','_a2',''].map(alt=>['','_n','_spec'].map(s=>'texture/dirt_dath_redhilltran'+alt+s+'.dds'));
const hd=visualProfile('hd');
const renderer={capabilities:{isWebGL2:true,precision:'highp',maxTextures:16,maxVaryings:16,
  maxTextureSize:2048,getMaxAnisotropy:()=>16}};
const key=i=>String(i).padStart(24,'0');
const mkBank=()=>({ids:[3,1,2],mode:3,orm:[key(31),key(32),key(33)]});

test('Only HD world-space fans with all three exact Dath roles admit the bank controls',()=>{
  const visits=[],lookup=[];
  const assets={edition:'hd',sourceFor:t=>t,hasCompanion:t=>{lookup.push(t);return true;},
    register:t=>{visits.push(t);return key(visits.length+30);}};
  for(const mode of ['0','5','03','1x','-1','',3])assert.equal(surveyBank(assets,names,3,mode),undefined);
  assert.equal(surveyBank({...assets,edition:'historical'},names,3,'3'),undefined);
  assert.equal(surveyBank(assets,names,2,'3'),undefined);
  for(let k=0;k<3;k++){
    const invalid=structuredClone(names);invalid[k][k]=invalid[k][(k+1)%3];
    assert.equal(surveyBank(assets,invalid,3,'3'),undefined);
  }
  assert.deepEqual(lookup,[]);
  const missing={...assets,hasCompanion:t=>!t.includes('_a2_')};
  for(const mode of ['1','2','3','4'])assert.deepEqual(surveyBank(missing,names,3,mode),{mode:+mode,ids:[3,1,2]});
  assert.deepEqual(visits,[]);
  assert.deepEqual(surveyBank(assets,names,3,'3'),mkBank());
  assert.deepEqual(visits,['','_a1','_a2'].map(a=>'texture/pbr/orm/dirt_dath_redhilltran'+a+'_orm.dds'));
});

function fixture(){
  const b=Buffer.alloc(116);b.writeInt16LE(6328);b.writeInt16LE(6420,2);b.writeUInt16LE(4,4);
  b[6]=255;b[7]=1;
  for(let i=0;i<9;i++){
    b.writeFloatLE(75+i*.03,8+i*12);b.writeUInt32LE(0xffffff,12+i*12);
    b.writeUInt32LE((512<<20)+(1023<<10)+512,16+i*12);
  }
  const cells=Buffer.alloc(2048);cells.set([3,1,2,0,2,5,11,0]);
  const layers={v:2,bank:mkBank(),mipBudget:512,cells:cells.toString('base64'),
    masks:[key(21),key(22),key(23)],materials:names.map((_,j)=>[0,1,2].map(k=>key(3*j+k))),
    lights:{64:Array.from({length:7},()=>[.5,.5,.5])},
    horizon:{v:1,count:1,local:3,indices:24,bytes:b.length,far:1536,data:b.toString('base64')}};
  return {survey:{layers,water:0,origin:[6328,75,6422]},
    sky:{planet:'rori',family:'mainswamp',weather:0,phases:{noon:{raw:.35,x:64,keyDirection:[0,1,0],fog:[.2,.3,.4]}}}};
}

test('Terrain declines a mismatched profile, site, palette, or device, and rejects aliased ORM slots',()=>{
  const f=fixture(),pick=(world=f,profile=hd,hw=renderer)=>surveyControls(world,profile,hw);
  assert.deepEqual(pick(),{...mkBank(),af:16});
  for(const k of ['isWebGL2','precision','maxTextures','maxVaryings','maxTextureSize','getMaxAnisotropy'])
    assert.equal(pick(f,hd,{capabilities:{...renderer.capabilities,[k]:undefined}}),undefined);
  assert.equal(pick(f,visualProfile('historical')),undefined);
  for(const change of [w=>w.sky.weather=1,w=>w.sky.planet='naboo',w=>w.survey.water=1,
    w=>w.survey.origin[0]++,w=>w.survey.layers.v=1,w=>w.survey.layers.bank.mode=0,
    w=>w.survey.layers.bank.ids[1]=3,w=>w.survey.layers.bank.ids[0]=4]){
    const w=fixture();change(w);assert.equal(pick(w),undefined);
  }
  f.survey.layers.bank.orm[2]=key(8);assert.equal(pick().orm,null);
});

// Minimal complete square DXT5 chains. Real assets are never required by CI.
function dds(w){
  let size=128;
  for(let k=w;k;k>>=1)size+=16*Math.max(1,k/4)**2;
  const b=Buffer.alloc(size);b.write('DDS ');b.writeUInt32LE(w,12);b.writeUInt32LE(w,16);
  b.writeUInt32LE(Math.log2(w)+1,28);b.write('DXT5',84);return b;
}
const color=dds(1024),gloss=dds(512);
async function bind(mode,failure,horizonRamp,expected=false,profile=hd){
  const field=fixture(),initial=new THREE.PlaneGeometry(384,384,192,192);
  const terrain=new THREE.Mesh(initial),prior=terrain.material;
  const request=new AbortController(),seen=[];
  const bank=field.survey.layers.bank;bank.mode=mode;
  const resource=async id=>{
    if(bank.orm.includes(id)){
      seen.push(id);
      if(id===bank.orm[1]){
        if(failure==='cancel')request.abort();
        if(failure==='broken')return color.subarray(1);
        if(failure==='missing')throw Error('missing texture');
      }
    }
    return [2,5,8].includes(+id)?gloss:color;
  };
  const ctl=await terrainLayers({field,terrain,renderer,profile,resource,signal:request.signal,horizonRamp});
  if(failure==='cancel')assert.equal(ctl,undefined);
  else{
    assert.ok(ctl);
    const material=terrain.material,u=material.uniforms;
    assert.equal(terrain.geometry.index.count,24);
    assert.equal(!!u.shoreMaps,!!mode&&!failure);
    if(mode){
      assert.deepEqual(u.shoreControls.value.toArray(),[mode&1,(mode>>1)&1,1/256,3]);
      assert.deepEqual(u.shoreIds.value.toArray(),[3,1,2]);
      assert.match(material.fragmentShader,/groundMask\(a,f.transition\)/);
      assert.equal(seen.length,failure?2:3);
    }else{
      assert.doesNotMatch(material.fragmentShader,/groundLayer/);
      assert.deepEqual(seen,[]);
    }
    assert.equal(!!material.defines.RORI_UPLAND,expected);
    assert.equal(u.horizonRamp?.value,expected?horizonRamp:undefined);
    assert.equal(material.fragmentShader.includes('void upland('),expected);
    const owned=[material,terrain.geometry,...Object.values(u).map(x=>x.value).filter(t=>t?.isTexture && t!==horizonRamp)];
    if(u.shoreMaps)assert.equal(u.shoreMaps.value.mipmaps.length,10);
    let releases=0;
    for(const obj of owned)obj.addEventListener('dispose',()=>releases++);
    ctl.dispose();ctl.dispose();
    assert.equal(releases,owned.length);
  }
  assert.equal(terrain.geometry,initial);assert.equal(terrain.material,prior);
  prior.dispose();initial.dispose();
}
test('Matched one-fan transactions preserve the mesh on abort and release every acquired map once',async()=>{
  for(const mode of [0,1,2,3,4])await bind(mode);
  for(const failure of ['cancel','broken','missing'])await bind(3,failure);
});

test('elevated air needs a verified bank, a compatible sky ramp and a live phase owner',async()=>{
  const t=new THREE.DataTexture(new Uint8Array(128),1,32);
  let disposed=0;
  t.addEventListener('dispose',()=>disposed++);
  await bind(3,null,t);
  t.magFilter=t.minFilter=THREE.LinearFilter;
  await bind(0,null,t);
  await bind(3,null,t,true);
  await bind(3,null,t,false,{...hd,horizonAir:false});
  t.colorSpace=THREE.SRGBColorSpace;
  await bind(3,null,t);
  assert.equal(disposed,0);
  t.dispose();
});

test('Outer atlas mips are bounded by survey position, slopes, UVs and preview controls',async()=>{
  async function width(quality,variant='default'){
    const field=fixture(),s=field.survey;
    s.size=193;s.step=2;field.coverRadius=64;
    const h=s.layers.horizon,b=Buffer.from(h.data,'base64');
    b.writeInt16LE(variant==='near'?6500:7360,0);
    if(variant==='slope')b.writeFloatLE(380,8);
    if(variant==='local')b[7]=0;
    h.data=b.toString('base64');
    s.layers.materials.push([key(9),key(10),key(11)]);
    const cells=Buffer.from(s.layers.cells,'base64');
    cells[2]=4;s.layers.cells=cells.toString('base64');
    if(variant==='other')delete field.coverRadius;
    const profile={...previewProfile('hd',quality,2160)};
    if(variant==='uncapped')delete profile.lines;
    if(variant==='lens')profile.horizontalFov=10;
    if(variant==='disabled')profile.outerMips=false;
    if(variant==='larger')profile.edgeLimit=8192;
    const terrain=new THREE.Mesh(new THREE.PlaneGeometry(384,384,192,192));
    const original=terrain.geometry,request=new AbortController();
    const resource=async id=>{
      if(+id===10&&variant==='abort')request.abort();
      if(+id===10&&variant==='short')return color.subarray(0,-10);
      return [2,5,8,11].includes(+id)?gloss:color;
    };
    const result=await terrainLayers({field,profile,renderer,terrain,resource,signal:request.signal});
    if(['abort','short'].includes(variant))assert.equal(result,undefined);
    else assert.ok(result);
    const u=terrain.material.uniforms;
    if(result){
      assert.equal(u.distantReflections.value.image.width,256);
      assert.equal(u.pigments.value.image.width,512);
      assert.equal(u.distantPigments.value.image.depth,2);
      assert.equal(u.distantPigments.value.mipmaps.at(-1).width,1);
      result.dispose();
    }
    assert.equal(terrain.geometry,original);
    original.dispose();terrain.material.dispose();
    return u?.distantPigments.value.image.width;
  }
  assert.equal(await width('high'),512);
  assert.equal(await width('balanced'),256);
  assert.equal(await width('economy'),128);
  for(const flag of ['near','slope','local','other','uncapped','lens','disabled','larger'])
    assert.equal(await width('economy',flag),512,flag);
  for(const flag of ['abort','short'])assert.equal(await width('economy',flag),undefined,flag);
});

test('Border tags close only supported parent edges, without changing layer payloads',async()=>{
  async function inspect(kind){
    const field=fixture(),s=field.survey,l=s.layers;
    field.coverRadius=64;
    const raw=Buffer.from(l.horizon.data,'base64'),cells=Buffer.alloc(2048),parts=[];
    for(let j=0;j<9;j++){
      const b=Buffer.from(raw);
      b.writeInt16LE(6324+(j%3)*4);b.writeInt16LE(6416+Math.floor(j/3)*4,2);
      if(kind==='local'&&j===1)b[7]=0;
      parts.push(b);
      cells[j*8]=j===4||kind==='same'?1:3;
      cells[j*8+4]=2;
    }
    if(kind==='cut')cells[0]=2;
    if(kind==='overlap')parts[1]=parts[0];
    if(kind==='tag')cells[7]=8;
    if(kind==='four')cells.set([1,1,2,3,2,5,6,7],32);
    Object.assign(l.horizon,{count:9,indices:24*9,bytes:116*9,data:Buffer.concat(parts).toString('base64')});
    l.cells=cells.toString('base64');
    const terrain=new THREE.Mesh(new THREE.PlaneGeometry(384,384,192,192));
    const profile={...previewProfile('hd',kind==='economy'?'economy':'high'),bankBorders:kind!=='off'};
    const result=await terrainLayers({field,profile,terrain,renderer,resource:async id=>[2,5,8].includes(+id)?gloss:color});
    assert.ok(result);
    const {defines,uniforms}=terrain.material,actual=Buffer.from(uniforms.cells.value.image.data);
    const expect=kind==='join'||kind==='cut';
    assert.equal(Boolean(defines.RORI_JOINS),expect,kind);
    if(expect){
      assert.equal(actual[39],15);
      actual[39]=0;
      if(kind==='cut'){assert.equal(actual[7],32);actual[7]=0;}
    }
    assert.deepEqual(actual,cells);
    assert.equal(l.cells,cells.toString('base64'));
    result.dispose();terrain.geometry.dispose();terrain.material.dispose();
  }
  for(const k of ['join','cut','local','same','overlap','tag','off','four','economy'])await inspect(k);
});

test('HD stitched fans share a measured material only at matching retained poles',async()=>{
  for(const kind of ['match','alternate','independent','multilayer','height','uv','intact','disabled','fallback']){
    const field=fixture(),s=field.survey,l=s.layers;
    field.coverRadius=64;
    const a=Buffer.from(l.horizon.data,'base64'),b=Buffer.from(a);
    a[6]=kind==='intact'?255:254;
    b.writeInt16LE(6320);b.writeUInt16LE(8,4);
    const slope=(200<<20)+(920<<10)+320;
    for(let i=0;i<9;i++){
      a.writeFloatLE(75,8+12*i);
      b.writeFloatLE(75,8+12*i);
      b.writeUInt32LE(slope,16+12*i);
    }
    if(kind==='height')for(const j of [6,5])b.writeFloatLE(75.5,8+12*j);
    if(kind==='uv')b[7]=0;
    const cells=Buffer.alloc(2048);
    cells.set([1,3,0,0,2,6,0,0,3,0,0,0,3,0,0,0]);
    if(kind==='alternate'){cells[1]=2;cells[8]=2;}
    if(kind==='independent')cells[8]=2;
    if(kind==='multilayer'){cells[2]=2;cells[6]=1;}
    if(kind==='fallback')field.coverRadius=0;
    l.cells=cells.toString('base64');
    Object.assign(l.horizon,{count:2,indices:a[6]===255?48:45,bytes:232,data:Buffer.concat([a,b]).toString('base64')});
    const old=new THREE.PlaneGeometry(384,384,192,192),terrain=new THREE.Mesh(old),prior=terrain.material;
    const result=await terrainLayers({field,terrain,renderer,profile:{...hd,stitchLayers:kind!=='disabled'},
      resource:async id=>[2,5,8].includes(+id)?gloss:color});
    assert.ok(result,kind);
    const {stitchWeight:w,poleNormal:n}=terrain.geometry.attributes;
    const enabled=kind==='match'||kind==='alternate';
    assert.equal(!!terrain.material.defines.RORI_STITCH,enabled,kind);
    if(enabled){
      assert.deepEqual([...w.array].flatMap((q,i)=>q?[i]:[]),[2,8]);
      assert.equal(n.getX(2),n.getX(9+6));
      assert.equal(n.getX(8),n.getX(9+5));
      assert.notEqual(n.getX(0),n.getX(8));
    }else assert.equal(w,undefined);
    assert.equal(l.cells,cells.toString('base64'));
    assert.equal(l.horizon.data,Buffer.concat([a,b]).toString('base64'));
    result.dispose();
    assert.equal(terrain.geometry,old);
    assert.equal(terrain.material,prior);
    old.dispose();prior.dispose();
  }
});

test('Outer 16:32 joins require a measured adjacent material, matching UV and unused rotation',async()=>{
  for(const mode of ['single','mixed','pair','near','same','height','uv','intact','disabled','occupied','duplicate','missing','corner']){
    const field=fixture(),l=field.survey.layers;
    field.coverRadius=64;
    const a=Buffer.from(l.horizon.data,'base64'),x=mode==='near'?6328:6608;
    a.writeInt16LE(x);a.writeUInt16LE(16,4);a[6]=mode==='intact'?255:mode==='corner'?250:254;
    for(let i=0;i<9;i++)a.writeFloatLE(75,8+12*i);
    const b=Buffer.from(a);
    b.writeInt16LE(x-(mode==='missing'?34:32));b.writeUInt16LE(32,4);b[6]=255;
    if(mode==='height')b.writeFloatLE(76,8+6*12);
    if(mode==='uv')b[7]=0;
    const pair=mode==='pair'||mode==='duplicate',c=Buffer.from(a);
    if(pair&&mode!=='duplicate')c.writeInt16LE(6436,2);
    const cells=Buffer.alloc(2048);
    cells.set([1,mode==='mixed'?2:0,0,0,4,6,0,mode==='occupied'?4:0,
       mode==='same'?1:3,0,0,0,5,0,0,0,1,0,0,0,4,0,0,0]);
    l.cells=cells.toString('base64');
    const raw=Buffer.concat(pair?[a,b,c]:[a,b]);
    Object.assign(l.horizon,{count:pair?3:2,indices:pair?66:mode==='intact'?48:mode==='corner'?42:45,
      bytes:raw.length,data:raw.toString('base64')});
    const old=new THREE.PlaneGeometry(384,384,192,192),terrain=new THREE.Mesh(old),prior=terrain.material;
    const result=await terrainLayers({field,terrain,renderer,profile:{...hd,outerStitch:mode!=='disabled'},
      resource:async id=>[2,5,8].includes(+id)?gloss:color});
    assert.ok(result,mode);
    const enabled=['single','mixed','pair'].includes(mode);
    assert.equal(!!terrain.material.defines.RORI_CROSS,enabled,mode);
    const data=terrain.material.uniforms.cells.value.image.data;
    if(enabled){
      assert.equal(data[7],pair?83:19);
      if(pair)assert.equal(data[23],147);
    }else assert.deepEqual([...data],[...cells],mode);
    assert.equal(l.cells,cells.toString('base64'));
    assert.equal(l.horizon.data,raw.toString('base64'));
    result.dispose();old.dispose();prior.dispose();
  }
});
