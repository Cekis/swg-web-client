import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {pilotShadow} from '../public/hd-shadow.js';
import {visualProfile} from '../public/visual-profile.js';

function setup(grade='high'){
  const profile=visualProfile('hd',grade);
  const terrain={name:'Rori HD layers',defines:{OFEN_FANS:1},uniforms:{}};
  const player=new THREE.Group(),sun=new THREE.DirectionalLight();
  sun.position.set(-97.49,20.56,8.52);
  const count={renders:0,clears:0,freed:0,materials:0,geometries:0};
  const main={};
  function dress(){
    const body=new THREE.Group(),root=new THREE.Bone();
    const rig=new THREE.Skeleton([root]);
    const mesh=new THREE.SkinnedMesh(new THREE.BoxGeometry(1,1.8,.8),new THREE.MeshBasicMaterial());
    mesh.geometry.addEventListener('dispose',()=>count.geometries++);
    body.add(root,mesh);
    mesh.bind(rig,new THREE.Matrix4());
    for(const settings of [{transparent:true},{alphaTest:.5},{depthWrite:false}]){
      const skip=new THREE.SkinnedMesh(mesh.geometry,new THREE.MeshBasicMaterial(settings));
      skip.bind(rig,new THREE.Matrix4());
      body.add(skip);
    }
    player.clear().add(body);
    player.body=body;
    return mesh;
  }
  const renderer={
    capabilities:{isWebGL2:true,maxTextures:16,precision:'highp'},
    shadowMap:{enabled:true,needsUpdate:true},target:main,
    getActiveCubeFace:()=>2,getActiveMipmapLevel:()=>1,
    getRenderTarget(){return this.target;},
    setRenderTarget(t,f,m){
      if(t===main){assert.deepEqual([f,m],[2,1]);}
      else if(!this.first){
        this.first=t;
        t.addEventListener('dispose',()=>count.freed++);
      }
      this.target=t;
    },
    clearDepth(){count.clears++;},
    render(scene,camera){
      assert(camera.isOrthographicCamera);
      assert(!this.shadowMap.enabled);
      assert.equal(this.first,this.target);
      assert.equal(scene.children.length,1);
      const proxy=scene.children[0];
      assert(proxy.material.isMeshDepthMaterial && proxy.material.side===THREE.DoubleSide);
      assert(!proxy.material.colorWrite && proxy.material.depthWrite);
      if(!count.renders++)proxy.material.addEventListener('dispose',()=>count.materials++);
      this.draw=proxy;
      if(this.fail)throw Error('interrupted');
    }
  };
  const start=()=>pilotShadow(THREE,renderer,player,sun,terrain,profile);
  return {count,player,renderer,dress,start,terrain,main,sun,profile};
}

test('the pilot map follows the posed rig and only occupies the HD fan terrain',()=>{
  const {count,player,renderer,dress,start,terrain,main,sun}=setup();
  const caster=start();
  assert(caster);
  const u=terrain.uniforms;
  caster.update();
  assert.equal(count.renders,0);
  const current=dress();
  player.position.set(3,.61,-2);
  caster.update();
  assert.equal(renderer.target,main);
  assert(renderer.shadowMap.enabled&&renderer.shadowMap.needsUpdate);
  assert.equal(renderer.draw.geometry,current.geometry);
  assert.equal(renderer.draw.skeleton,current.skeleton);
  assert(renderer.draw.matrix.equals(current.matrixWorld));
  assert.equal(current.parent,player.body);
  assert.equal(u.pilotDepth.value,renderer.first.depthTexture);
  assert.equal(u.pilotDepth.value.compareFunction,THREE.LessEqualCompare);
  assert.equal(u.pilotCenter.value.w,1/192);
  const a=new THREE.Vector3(3,1.51,-2);
  const q=a.clone().applyMatrix4(u.pilotView.value);
  const r=a.clone().addScaledVector(sun.position.clone().normalize(),-10).applyMatrix4(u.pilotView.value);
  assert(Math.hypot(r.x,r.y,q.x,q.y)<1e-6 && r.z>q.z && r.z<1);
  sun.position.set(0,95,38);
  sun.target.position.set(5,0,6);
  const previous=u.pilotView.value.clone();
  const next=dress();
  player.position.x=4.5;
  caster.update();
  assert.equal(renderer.draw.skeleton,next.skeleton);
  assert.equal(u.pilotCenter.value.x,4.5);
  assert(!previous.equals(u.pilotView.value));
  player.visible=false;
  caster.update();
  assert.equal(u.pilotCenter.value.w,0);
  player.visible=true;
  sun.position.y=-20;
  caster.update();
  assert.equal(u.pilotCenter.value.w,0);
  assert.equal(count.renders,2);
  caster.dispose();caster.dispose();caster.update();
  assert.equal(u.pilotDepth.value,null);
  assert.deepEqual(count,{renders:2,clears:2,freed:1,materials:1,geometries:0});
});

test('a failed pilot pass restores the framebuffer and leaves no stale shadow',()=>{
  const {renderer,dress,start,terrain,main}=setup('balanced');
  const caster=start();
  dress();
  caster.update();
  assert.equal(terrain.uniforms.pilotCenter.value.w,1/128);
  renderer.fail=true;
  assert.throws(()=>caster.update(),/interrupted/);
  assert.equal(renderer.getRenderTarget(),main);
  assert.equal(terrain.uniforms.pilotCenter.value.w,0);
  assert.deepEqual(renderer.shadowMap,{enabled:true,needsUpdate:true});
  caster.dispose();
});

test('preservation, Economy, non-survey and limited GPUs do not allocate a pilot pass',()=>{
  assert.equal(setup('economy').start(),undefined);
  const {terrain,player,sun,renderer,profile,start}=setup();
  assert(!pilotShadow(THREE,renderer,player,sun,terrain,visualProfile('historical')));
  assert(!pilotShadow(THREE,renderer,null,sun,terrain,profile));
  renderer.capabilities.maxTextures=8;
  assert(!start());
  renderer.capabilities.maxTextures=16;
  delete terrain.defines.OFEN_FANS;
  assert(!start());
  assert.deepEqual(terrain.uniforms,{});
  assert.deepEqual(terrain.defines,{});
});
