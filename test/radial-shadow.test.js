import test from 'node:test';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const url=new URL('../public/rori-radial.js',import.meta.url).href;
const hook=registerHooks({resolve(specifier,ctx,next){
  if(ctx.parentURL===url&&specifier==='./three.module.js')
    return {url:import.meta.resolve('three'),shortCircuit:true};
  return next(specifier,ctx);
}});
const {buildRadial}=await import(url).finally(()=>hook.deregister());

async function site({hd=true,pilot=true,origin=[6328,75,6422],shadows=true,fans=true}={}){
  const layers=[{min:0,max:hd?64:32,count:2,angle:0},{min:100,max:512,count:2,angle:0}];
  const sets=layers.map((l,index)=>{
    const rows=[-.2,.2].map(y=>[index?180:4,y,0,0,1,0,0,1,0,1,0,0,1,1,1,1,1,0,.1,1]);
    return {index,count:2,texture:'map'+index,ref:0,rows,
      points:Buffer.from(new Float32Array(rows.flat()).buffer).toString('base64')};
  });
  const field={sky:{phases:{}},survey:{origin,layers:{lights:{},horizon:{}},radial:{version:hd?2:1,layers,sets}}};
  const surface={step:2,reversed:true,half:192,water:0,height:()=>.2};
  const group=new THREE.Group(),camera=new THREE.PerspectiveCamera();
  const cards=await buildRadial({field,group,camera,surface,signal:new AbortController().signal,
    profile:{hd,directionalShadows:shadows,planarReflection:hd},texture:async()=>new THREE.Texture()});
  const ground={name:'Rori HD layers',defines:{OFEN_FANS:fans,RORI_PILOT:pilot},uniforms:{
    pilotDepth:{value:null},pilotCenter:{value:new THREE.Vector4()},pilotView:{value:new THREE.Matrix4()}}};
  const draw=()=>group.children.map(m=>{
    const g=m.geometry,b=g.attributes.anchor.data;
    return [m.renderOrder,g.instanceCount,Buffer.from(new Uint8Array(b.array.buffer))];
  });
  const before=draw();
  cards.receiveBankShadow?.(ground);
  assert.deepEqual(draw(),before);
  return {cards,group,ground,draw,before};
}

test('HD cover receives the live bank and pilot masks without becoming a caster',async()=>{
  const {cards,group,ground,draw,before}=await site();
  assert.equal(group.children.length,2);
  const depth=new THREE.DepthTexture(16,16);
  ground.uniforms.pilotDepth.value=depth;
  for(const mesh of group.children){
    const m=mesh.material;
    assert(mesh.receiveShadow && !mesh.castShadow && m.lights);
    assert(m.transparent && m.forceSinglePass && !m.depthWrite && m.depthTest);
    assert(m.defines.RORI_COVER && m.defines.RORI_PILOT);
    for(const name in ground.uniforms)assert.equal(m.uniforms[name],ground.uniforms[name]);
    assert.equal(m.uniforms.pilotDepth.value,depth);
    assert.match(m.fragmentShader,/light=min\(light,pilotVisibility/);
    assert.match(m.fragmentShader,/if\(sampleInfo.z==0.\)gl_FragColor.rgb-=/);
    assert(m.fragmentShader.indexOf('gl_FragColor.a<=sampleInfo.y')<m.fragmentShader.indexOf('1.-coverVisibility()'));
    assert.match(m.vertexShader,/coverBeam=max\(diffuse.rgb-indirect/);
  }
  assert.throws(()=>cards.reflectCards(()=>{throw Error('interrupted')}),/interrupted/);
  assert.deepEqual(draw(),before);
  let releases=0;depth.addEventListener('dispose',()=>releases++);
  cards.dispose();cards.dispose();
  assert.equal(group.children.length,0);
  assert.equal(releases,0);
  depth.dispose();
  assert.equal(releases,1);
});

test('Historical, unmeasured and shadow-disabled banks never acquire a receiver',async()=>{
  for(const args of [{hd:false},{origin:[0,0,0]},{shadows:false},{fans:false}]){
    const {group,cards}=await site(args);
    for(const mesh of group.children){
      assert(!mesh.receiveShadow && !mesh.material.lights);
      assert(!mesh.material.defines.RORI_COVER && !mesh.material.defines.RORI_PILOT);
      assert.equal(mesh.material.uniforms.pilotDepth,undefined);
      if(args.hd===false)assert(!mesh.material.fragmentShader.includes('coverVisibility'));
    }
    cards.dispose();
  }
  const {group,cards}=await site({pilot:false});
  for(const mesh of group.children){
    assert(mesh.receiveShadow && mesh.material.defines.RORI_COVER);
    assert.equal(mesh.material.defines.RORI_PILOT,undefined);
    assert.equal(mesh.material.uniforms.pilotDepth,undefined);
  }
  cards.dispose();
});
