import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as THREE from 'three';
import {visualProfile} from '../public/visual-profile.js';

async function load(){
  const hook=registerHooks({
    resolve(s,ctx,next){
      if(s==='./three.module.js')return {url:import.meta.resolve('three'),shortCircuit:true};
      return next(s,ctx);
    }
  });
  try{return await import('../public/field.js');}finally{hook.deregister();}
}
const {fieldZone}=await load();

// One flat fan covers all walking poles. No game payload is needed.
function survey(){
  const fan=Buffer.alloc(116);
  fan.writeInt16LE(6328-256);fan.writeInt16LE(6422-256,2);
  fan.writeUInt16LE(512,4);fan[6]=255;fan[7]=1;
  for(let i=0;i<9;i++){
    fan.writeFloatLE(75.25,8+12*i);
    fan.writeUInt32LE(0xffffff,12+12*i);
    fan.writeUInt32LE((512<<20)+(1023<<10)+512,16+12*i);
  }
  const cells=Buffer.alloc(2048);
  cells.set([1,0,0,0,2]);
  const points=Buffer.from(new Float32Array([1,.25,2,0,1,0,0,1,0,1,0,0,1,1,1,.3,.5,0,.1,1]).buffer).toString('base64');
  return {size:193,step:2,samples:Array(193*193).fill(.25),water:0,origin:[6328,75,6422],
    radial:{version:2,layers:[{min:0,max:64,count:1},{min:100,max:512,count:1}],
      sets:[0,1].map(index=>({index,count:1,points,ref:128,texture:'cards'+index}))},
    layers:{v:2,mipBudget:512,cells:cells.toString('base64'),masks:['a','b','c'],
      materials:[['main','normal',null]],lights:{64:Array.from({length:7},()=>[.5,.5,.5])},
      horizon:{v:1,count:1,indices:24,local:1,bytes:fan.length,data:fan.toString('base64')}}};
}

function sheet(){
  let bytes=128;
  for(let w=1024;w;w>>=1)bytes+=16*Math.max(w/4,1)**2;
  const data=Buffer.alloc(bytes);
  data.write('DDS ');data.writeUInt32LE(1024,12);data.writeUInt32LE(1024,16);
  data.writeUInt32LE(11,28);data.write('DXT5',84);
  // Distinct source and retained blocks. The second marker starts mip 1.
  data.writeUInt16LE(0xf800,128+8);
  data.writeUInt16LE(0x07e0,128+1024*1024+8);
  return data;
}

const source=sheet();
async function run(quality,failure){
  const scene=new THREE.Scene(),sun=new THREE.DirectionalLight(),control=new AbortController();
  const light=[.35,.4,.55];
  const phase={raw:.35,x:64,keyDirection:[0,1,0],fog:light,ambient:light,key:light,upper:light,lower:light,
    clear:light,gradient:Array(128).fill(128)};
  const field={maps:{meadow:'unused',forest:'unused',olive:'cards0',cloudTop:'cloud'},
    species:{},placements:[],survey:survey(),sky:{planet:'rori',phases:{noon:phase,dusk:phase,night:phase,morning:phase}}};
  const reads=[],state={enabled:false};
  const texture=async(key,_,role)=>{
    reads.push([key,role]);
    if(key==='cards1'&&failure==='cards')return null;
    if(key==='cards1'&&failure==='cancel-cards')control.abort();
    return new THREE.Texture();
  };
  const resource=async key=>{
    if(key==='b'){
      if(failure==='cancel-atlas')control.abort();
      if(failure==='atlas')throw Error('missing');
      if(failure==='truncated')return source.subarray(0,-1);
    }
    return source;
  };
  const args={field,scene,sun,hemi:new THREE.HemisphereLight(),ambient:new THREE.AmbientLight(),
    actorLights:{setEnvironment(){},setExterior(){}},room:{},camera:new THREE.PerspectiveCamera(),renderer:{shadowMap:state},
    profile:visualProfile('hd',quality),signal:control.signal,texture,resource,ui(){},redraw(){},
    here:new THREE.Vector3(),time:{setAttribute(){}}};
  const job=fieldZone(args);
  if(!failure){
    const zone=await job;
    const ground=zone.root.children.find(x=>x.material?.name==='Rori HD layers');
    assert.equal(ground.geometry.index.count,24);
    const mip=ground.material.uniforms.pigments.value.mipmaps[0];
    assert.equal(mip.width,512);
    assert.deepEqual([...mip.data.subarray(0,3)],[0,255,0]);
    assert.equal(state.enabled,true);
    assert.ok(scene.fog);
    zone.dispose();
  }else if(failure.startsWith('cancel-')){
    assert.equal(await job,undefined);
    assert.equal(control.signal.aborted,true);
  }else{
    await assert.rejects(job,failure==='cards'?/card texture unavailable/:/terrain layer data unavailable/);
  }
  assert.equal(state.enabled,false);
  assert.equal(scene.children.length,0);
  assert.equal(scene.fog,null);
  assert.equal(scene.background,null);
  assert.ok(reads.some(([key])=>key==='cloud'));
  assert.ok(reads.every(([key,role])=>key==='cloud'||role==='hdCard'));
  if(!failure)assert.ok(reads.some(([key,role])=>key==='cards0'&&role==='hdCard'));
}

test('Every measured HD tier keeps card reads and uses the authored atlas without loading fallback roles',async()=>{
  for(const grade of ['high','balanced','economy'])await run(grade);
});
test('Measured HD field fails closed on missing atlas or cards and aborts without a procedural replacement',async()=>{
  for(const failure of ['cancel-atlas','atlas','truncated','cancel-cards','cards'])await run('high',failure);
});

test('Procedural, incomplete and Historical requests still enter their own map paths',async()=>{
  for(const kind of ['procedural','partial','historical']){
    const field={maps:{meadow:'meadow'},placements:[{}]};
    if(kind!=='procedural')field.survey=survey();
    if(kind==='partial')delete field.survey.radial;
    const ctrl=new AbortController(),requested=[];
    const texture=async key=>{requested.push(key);ctrl.abort();};
    const profile=visualProfile(kind==='historical'?'historical':'hd');
    const area=await fieldZone({field,profile,texture,signal:ctrl.signal,room:{}});
    assert.equal(area,undefined);
    assert.deepEqual(requested,['meadow']);
  }
});
