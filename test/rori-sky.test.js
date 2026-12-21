import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { roriSkyProfile, createRoriSky } from '../public/rori-sky.js';

function makeRamp(){
  const b=Buffer.alloc(18+256*10*4);
  b.set([0,0,2,0,0,0,0,0,0,0,0,0,0,1,10,0,32,8]);
  for(let x=0;x<256;x++){
    const write=(y,r,g,b1,a)=>b.set([b1,g,r,a],18+(256*(9-y)+x)*4);
    write(0,0,0,0,0);
    write(1,x,110,100,160);write(2,0,0,0,160);
    write(3,0,0,0,160);write(4,0,0,0,128);
    write(5,70,80,90,x);write(6,30,55,90,255-x);
    write(7,10,12,13,44);write(8,16,20,30,160);write(9,64,82,88,160);
  }
  return b;
}
function makeGradient(){
  const b=Buffer.alloc(128+256*32*3);
  b.write('DDS ');
  for(const [i,n]of [[4,124],[12,32],[16,256],[76,32],[80,64],[88,24],[92,0xff0000],[96,0xff00],[100,0xff]])b.writeUInt32LE(n,i);
  for(let y=0;y<32;y++)for(let x=0;x<256;x++)b.set([40,y,x],128+(y*256+x)*3);
  return b;
}
function profile(ramp=makeRamp(),image=makeGradient()){
  return roriSkyProfile({file(n){
    if(n==='terrain/colorramp/rori_global0.tga')return ramp;
    if(n==='texture/grad_sky_rori.dds')return image;
    throw Error('unexpected lookup');
  }});
}
function fixture(far=280){
  const scene=new THREE.Scene(),sun=new THREE.DirectionalLight(0xffdbb0,2.1);
  const hemi=new THREE.HemisphereLight(0xc5ddff,0x766655,1.85),ambient=new THREE.AmbientLight(0xfff2df,.85);
  scene.background=new THREE.Color(0x123456);
  scene.fog=new THREE.FogExp2(0x123456,.012);
  sun.position.set(1,2,3);sun.target.position.set(5,4,3);
  scene.add(sun,hemi,ambient);
  return {scene,sun,hemi,ambient,far};
}

test('bottom-up BGRA ramp and authored vertical gradient follow independent clocks',()=>{
  const data=JSON.parse(JSON.stringify(profile()));
  const phases=Object.values(data.phases);
  assert.deepEqual(phases.map(p=>p.x),[22,64,123,192]);
  for(const p of phases){
    assert.equal(p.sunMoon,p.x);assert.equal(p.stars,255-p.x);
    assert(p.fog[0]<p.fog[1] && p.fog[1]<p.fog[2]);
    assert.equal(p.gradient.length,128);
    assert.deepEqual(p.gradient.slice(0,4),[p.x,0,40,255]);
    assert.deepEqual(p.gradient.slice(-4),[p.x,31,40,255]);
  }
});

test('cloud light rows stay unscaled when the signed light multiplier changes',()=>{
  const ramp=makeRamp();
  const reference=profile(ramp).phases.noon;
  ramp[18+4*(256*8+64)+3]=140;
  const adjusted=profile(ramp).phases.noon;
  assert.deepEqual(adjusted.cloudLights,reference.cloudLights);
  assert.deepEqual(adjusted.cloudLights[1],[64/255,110/255,100/255]);
  assert.notDeepEqual(adjusted.key,reference.key);
});

test('pitch then yaw, negative native K and reflected Z match the selected light position',()=>{
  const data=profile(),f=fixture(),controller=createRoriSky(THREE,f,data);
  for(const [name,p] of Object.entries(data.phases)){
    const n=p.raw<.7 ? p.raw/1.4 : .5+(p.raw-.7)/.6;
    const basis=new THREE.Matrix4().makeRotationX(67.5*Math.PI/180)
      .multiply(new THREE.Matrix4().makeRotationY((360*n-(p.raw<.7?90:270))*Math.PI/180));
    const expected=new THREE.Vector3(0,0,-1).applyMatrix4(basis);expected.z*=-1;
    assert(controller.set(name));
    const actual=f.sun.position.clone().sub(f.sun.target.position).normalize();
    assert(actual.distanceTo(expected)<1e-6);
  }
  assert(data.phases.morning.keyDirection[0]>0 && data.phases.dusk.keyDirection[0]<0);
  controller.dispose();
});

test('negative bounce cannot introduce negative irradiance and positive fill preserves key hue',()=>{
  const r=makeRamp();
  r.set([255,255,255,104],18+(256*5+123)*4);
  r.set([255,255,255,170],18+(256*6+123)*4);
  const p=profile(r).phases.dusk;
  assert.deepEqual(p.lower,[0,0,0]);
  assert(p.key.every(v=>v>0));
  assert(p.key[0]>p.key[1] && p.key[1]>p.key[2]);
});

test('the same dome and texture survive phase changes, then release and restore existing scene once',()=>{
  const data=profile(),f=fixture(),{scene,sun,hemi,ambient}=f;
  const {fog,background}=scene;
  const state=()=>JSON.stringify([sun,hemi,ambient].map(l=>[l.color.toArray(),l.groundColor?.toArray(),l.position.toArray(),l.intensity]));
  const old=state();
  const controller=createRoriSky(THREE,f,data),sky=scene.children.at(-1);
  assert(sky.isMesh && !sky.frustumCulled && !sky.material.depthWrite);
  const texture=sky.material.uniforms.ramp.value;
  assert.deepEqual([...texture.image.data],data.phases.noon.gradient);
  assert.equal(texture.colorSpace,THREE.SRGBColorSpace);
  assert.equal(scene.fog.density,.008);assert.equal(hemi.intensity,Math.PI);
  assert.equal(controller.set('night'),true);assert.equal(controller.set('other'),false);
  assert.equal(scene.children.at(-1),sky);
  assert.deepEqual([...texture.image.data],data.phases.night.gradient);
  let freed=0;
  for(const x of [sky.material,sky.geometry,texture])x.addEventListener('dispose',()=>freed++);
  controller.dispose();controller.dispose();
  assert.equal(freed,3);assert.equal(scene.children.length,3);assert.equal(controller.set('noon'),false);
  assert.equal(scene.background,background);assert.equal(scene.fog,fog);assert.equal(state(),old);
});

test('no gradient uses the clear color, absent or corrupt ramp leaves the old lights intact',()=>{
  const f=fixture(2048),{scene}=f;
  const fog=scene.fog;
  const malformed=makeRamp();malformed[17]=40;
  for(const b of [null,makeRamp().subarray(0,30),malformed]){
    assert.equal(profile(b),null);
    const empty=createRoriSky(THREE,f,profile(b));
    assert.equal(empty.set('dusk'),false);empty.dispose();
    assert.equal(scene.fog,fog);
  }
  const data=profile(makeRamp(),null);
  assert.equal(data.phases.dusk.gradient,null);
  const controller=createRoriSky(THREE,f,data);
  assert.equal(scene.children.length,3);assert.equal(scene.fog.density,.005);
  assert.deepEqual(scene.background.toArray(),data.phases.noon.clear);
  controller.dispose();
});

test('the HD highlands borrow the live sky ramp only for complete measured phases',()=>{
  function setup(){
    const f=fixture(1536),data=profile();
    const clouds=['cloudTop','cloudBottom','cloudTopDetail','cloudBottomDetail'];
    f.maps=Object.fromEntries(clouds.map(n=>{
      const t=new THREE.Texture();
      if(!n.endsWith('Detail'))t.colorSpace=THREE.SRGBColorSpace;
      return [n,t];
    }));
    f.profile={hd:true,cloudRelief:true};
    f.lights=Object.fromEntries(Object.values(data.phases).map(p=>[p.x,Array.from({length:7},()=>[.4,.5,.6])]));
    return {f,data};
  }
  const {f,data}=setup(),sky=createRoriSky(THREE,f,data),t=sky.horizonRamp;
  assert.ok(t?.isDataTexture);
  assert.equal(t,f.scene.children.at(-1).material.uniforms.ramp.value);
  for(const phase of Object.keys(data.phases)){
    assert.ok(sky.set(phase));
    assert.deepEqual([...t.image.data],data.phases[phase].gradient);
  }
  sky.dispose();
  for(const change of [(f,d)=>d.phases.night.gradient=null,f=>f.profile.hd=false,
    f=>f.maps.cloudTopDetail=null,f=>f.lights=null]){
    const {f,data}=setup();
    change(f,data);
    const legacy=createRoriSky(THREE,f,data);
    assert.equal(legacy.horizonRamp,undefined);
    legacy.dispose();
  }
});
