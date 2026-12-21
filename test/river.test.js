import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as THREE from 'three';
import {visualProfile} from '../public/visual-profile.js';

// The browser serves the pinned Three build through /three.module.js.
async function load(){
  const caller=new URL('../public/river.js',import.meta.url).href;
  const hook=registerHooks({
    resolve(specifier,context,next){
      if(context.parentURL===caller&&specifier==='./three.module.js')
        return {url:import.meta.resolve('three'),shortCircuit:true};
      return next(specifier,context);
    }
  });
  try{return await import(caller);}finally{hook.deregister();}
}
const {river,riverPhases,wetCells,reflectCamera}=await load();
const field={size:3,step:1,half:1,water:0,at:()=>-1};
function setup({bed=true,resolution=1440,ripplePercent,mirrorAgeMs,resolveRipples,reflectCards}={}){
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(56,16/9,.05,1100);
  camera.position.set(.1,1.4,1.5);
  camera.lookAt(0,0,0);
  scene.fog=new THREE.FogExp2(0x547878,.003);
  const size=new THREE.Vector2(3840,2160);
  let fields=0,rt=null,mirrors=0,copies=0,failed=false,disposals=0;
  const renderer={
    getRenderTarget:()=>rt,setRenderTarget(value){rt=value;},
    getDrawingBufferSize:out=>out.copy(size),outputColorSpace:THREE.SRGBColorSpace,
    copyFramebufferToTexture(t){
      assert.equal(rt,null);
      assert(t.isFramebufferTexture);
      assert.equal(t.format,THREE.RGBFormat);
      assert.equal(t.internalFormat,'RGB8');
      assert.equal(t.colorSpace,THREE.NoColorSpace);
      assert.equal(t.image.width,size.x);
      assert.equal(t.image.height,size.y);
      ++copies;
    },
    render(active,c){
      if(rt?.texture.name==='Rori swell field'){
        assert.notEqual(active,scene);
        assert.equal(rt.width,256);assert.equal(rt.height,256);
        assert.equal(rt.depthBuffer,false);
        assert.equal(rt.texture,water.mesh.material.uniforms.waveField.value);
        ++fields;
        return;
      }
      assert.equal(active,scene);
      assert.equal(water.mesh.visible,false);
      assert(rt.isWebGLRenderTarget);
      assert(c.position.y<0);
      ++mirrors;
      if(failed)throw Error('mirror interruption');
    }
  };
  const maps={wave:new THREE.Texture(),waterBase:new THREE.Texture(),
      waterDay:new THREE.CubeTexture(),waterNight:new THREE.CubeTexture()};
  for(const t of Object.values(maps))t.addEventListener('dispose',()=>++disposals);
  const lights={64:Array.from({length:7},()=>[.86,.76,.71])};
  const water=river({scene,camera,renderer,maps,lights,surface:field,resolution,ripplePercent,mirrorAgeMs,resolveRipples,transmission:bed,reflectCards});
  const u=water.mesh.material.uniforms;
  const before=()=>water.mesh.onBeforeRender(renderer,scene,camera);
  return {water,u,maps,before,scene,renderer,camera,size,
      fields:()=>fields,count:()=>[mirrors,copies,disposals],fail:()=>{failed=true;}};
}
test('HD reflection bounds, reprojection and cold settings are isolated',()=>{
  const stock=visualProfile('historical'),hd=visualProfile('hd');
  assert.equal(stock.waterTransmission,false);
  assert.equal(stock.mirrorLimit,0);
  assert.equal(hd.mirrorLimit,1440);
  const {water,camera,u,count,size,renderer,fail}=setup();
  water.update(0,true);
  assert.deepEqual(u.mirrorSize.value.toArray(),[1440,810]);
  assert.equal(u.reflectionReady.value,1);
  water.update(10,false);assert.deepEqual(count(),[1,0,0]);
  size.set(1280,720);
  water.update(11,false);
  assert.deepEqual(u.mirrorSize.value.toArray(),[640,360]);
  assert.deepEqual(count(),[2,0,0]);
  camera.position.y=-1;
  water.update(13,true);assert.equal(u.reflectionReady.value,0);
  camera.position.y=1.4;
  fail();assert.throws(()=>water.update(20,true),/interruption/);
  assert.equal(renderer.getRenderTarget(),null);
  assert.equal(water.mesh.visible,true);
  assert.equal(u.reflectionReady.value,0);
  water.dispose();
});
test('Water resolves main color only, resizes and releases its own targets exactly once',()=>{
  const {water,u,before,scene,camera,renderer,size,count}=setup();
  water.mesh.onBeforeRender(renderer,scene,new THREE.PerspectiveCamera());
  assert.equal(u.sceneReady.value,0);
  renderer.setRenderTarget({});
  before();assert.equal(u.sceneReady.value,0);
  renderer.setRenderTarget(null);
  before();assert.equal(u.sceneReady.value,1);
  const old=u.sceneColor.value;
  let releases=0;
  old.addEventListener('dispose',()=>releases++);
  before();assert.equal(u.sceneColor.value,old);
  size.set(960,540);before();assert.notEqual(u.sceneColor.value,old);
  assert.equal(releases,1);
  u.sceneColor.value.addEventListener('dispose',()=>releases++);
  water.dispose();water.dispose();before();
  assert.equal(releases,2);
  assert.equal(u.sceneReady.value,0);
  assert.deepEqual(count(),[0,3,0]);
  const preview=setup({bed:false});preview.before();
  assert.equal(preview.u.sceneReady.value,0);
  preview.water.dispose();
});
test('Rori phases use authored cubes and SWG handedness without affecting the shared textures',()=>{
  const {water,u,maps}=setup();
  const phase={x:64,keyDirection:[0,0,-1],raw:.35};
  assert.equal(water.setPhase('noon',phase),true);
  assert.equal(u.environmentMap.value,maps.waterDay);
  assert.equal(u.keyDir.value.z,1);
  assert(u.keyRGB.value.x>0);
  assert.equal(water.setPhase('night',{...phase,raw:.85}),true);
  assert.equal(u.environmentMap.value,maps.waterNight);
  assert.equal(u.pigment.value,maps.waterBase);
  assert.equal(u.surfaceMap.value,maps.wave);
  assert.equal(u.cubeReady.value,1);
  water.dispose();
  assert.equal(water.setPhase('noon',phase),false);
});
test('Wrapped drift agrees with the full world-coordinate flow across long sessions',()=>{
  const wrap=x=>x-Math.floor(x);
  for(const t of [0,4.128,86400,31536000]){
    const {tint,normals,micro,swell,ripple}=riverPhases(t);
    const u=6328*.075+t*.008,v=6422*.075-t*.013;
    const expected=[u,v,u*1.65,v*1.65,6422*.24-t*.019,6328*.24+t*.012,v*4.1+t*.03,u*4.1-t*.021];
    for(const [i,x] of [...tint,...normals,...micro].entries()){
      assert(x>=0&&x<1);assert(Math.abs(x-wrap(expected[i]))<1e-8);
    }
    assert([...swell,...ripple].every(v=>Math.abs(v)<2*Math.PI));
  }
});
test('Wet terrain triangles follow the survey diagonals at a shallow bank',()=>{
  const dry=wetCells({...field,at:()=>1});
  assert.equal(dry.index.count,0);
  const edges=wetCells({...field,reversed:()=>true,at:(i,j)=>i===0&&j===0?-.5:.25});
  assert.deepEqual([...edges.index.array],[0,1,3,1,2,3]);
  assert.deepEqual([...edges.attributes.waterDepth.array],[.5,-.25,-.25,-.25]);
  assert.equal(reflectCamera(new THREE.PerspectiveCamera(),new THREE.PerspectiveCamera(),0),false);
  dry.dispose();edges.dispose();
});

test('oblique depth pins shore contact and scales ripple travel with receiver distance',()=>{
  for(const heading of [0,.41,1.33,-2.6]){
    const camera=new THREE.PerspectiveCamera(58,16/9,.05,1100);
    camera.position.set(12,78,-9);
    const plane=new THREE.Vector3(12+Math.sin(heading)*24,75,-9+Math.cos(heading)*24);
    camera.lookAt(plane);
    camera.updateMatrixWorld();
    const current=camera.projectionMatrix.clone();
    const mirror=new THREE.PerspectiveCamera();
    assert.equal(reflectCamera(camera,mirror,75,.935),true);
    assert(camera.projectionMatrix.equals(current));
    const vp=new THREE.Matrix4().multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
    const inverse=vp.clone().invert();
    const here=new THREE.Vector4(...plane.toArray(),1).applyMatrix4(vp);
    for(const t of [1.005,1.1,1.5,2,8]){
      const p=plane.clone().sub(mirror.position).multiplyScalar(t).add(mirror.position);
      const ndc=p.project(mirror);
      assert(ndc.z>=-1&&ndc.z<1);
      const receiver=new THREE.Vector4(...ndc.toArray(),1).applyMatrix4(inverse);
      assert(Math.abs(1-here.w*receiver.w-(1-1/t))<1e-10);
    }
    const inside=plane.clone().setY(74.98).project(mirror);
    assert(inside.z < -1);
    for(const scale of [0,-1,NaN,1.01])assert(!reflectCamera(camera,mirror,75,scale));
  }
});

test('mirror overscan keeps both axes inside the ripple guard at common resolutions',()=>{
  const {water,u,camera,size}=setup();
  for(const [w,h] of [[3840,2160],[2560,1440],[1920,1080],[1024,768],[3440,1440]]){
    camera.aspect=w/h;
    camera.updateProjectionMatrix();size.set(w,h);
    water.update(1000,true);
    assert.equal(u.reflectionReady.value,1);
    const mesh=u.mirrorDepth.value;
    assert(mesh.isDepthTexture);
    assert.equal(mesh.minFilter,THREE.NearestFilter);
    assert.equal(mesh.magFilter,THREE.NearestFilter);
    const product=u.viewClip.value.clone().multiply(u.inverseClip.value);
    assert(product.elements.every((v,j)=>Math.abs(v-(j%5===0?1:0))<1e-10));
    for(const i of [-1,1])for(const j of [-1,0]){
      const a=camera.position.clone(),b=new THREE.Vector3(i,j,0).unproject(camera);
      const dir=b.sub(a);
      if(dir.y>=0)continue;
      const hit=a.clone().addScaledVector(dir,-a.y/dir.y).applyMatrix4(u.viewClip.value);
      for(const axis of ['x','y']){
        const edge=.5-.5*Math.abs(hit[axis]);
        assert(edge>=.014+10.5/u.mirrorSize.value[axis]);
      }
    }
  }
  water.dispose();
});

test('Rori ripple controls attenuate only the mirror and leave the shared field live',()=>{
  for(const [percent,gain] of [[undefined,.18],[0,0],[18,.18],[100,1],[130,1],[-1,0],[NaN,.18]]){
    const {water,u,fields,count,camera}=setup({ripplePercent:percent});
    const map=u.waveField.value;
    assert.equal(map.colorSpace,THREE.NoColorSpace);
    assert.equal(map.type,THREE.UnsignedByteType);
    assert.equal(map.wrapS,THREE.RepeatWrapping);assert.equal(map.wrapT,map.wrapS);
    assert.equal(map.minFilter,THREE.LinearFilter);assert.equal(map.magFilter,map.minFilter);
    assert.equal(map.generateMipmaps,false);
    assert.equal(u.rippleGain.value,gain);
    assert.equal(u.waveReady.value,0);
    water.update(0,true);water.update(12,false);
    assert.equal(fields(),2);assert.equal(count()[0],1);
    assert.equal(u.waveReady.value,1);
    camera.position.y=-1;
    water.update(17,true);assert.equal(fields(),2);assert.equal(u.waveReady.value,0);
    let releases=0;
    map.renderTarget.addEventListener('dispose',()=>++releases);
    water.dispose();water.dispose();
    assert.equal(releases,1);
  }
});

test('Rori wave gain matches clear weather, handles wind gaps and restores targets on failure',async()=>{
  const {makeRiverWaves}=await import('../public/river-waves.js');
  const old={},renderer={
    getRenderTarget:()=>old,getActiveCubeFace:()=>3,getActiveMipmapLevel:()=>2,
    setRenderTarget(...args){current=args;},
    render(scene){
      assert.equal(current[0].texture,field.texture);
      const obj=scene.children[0];
      assert.equal(obj.geometry.attributes.position.count,3);
      assert.equal(obj.material.blending,THREE.NoBlending);
      data=obj.material.uniforms.modeInput.value.slice();
      if(fail)throw Error('swell interruption');
    }
  };
  let current,data,fail=false;
  const field=makeRiverWaves(renderer,THREE);
  assert.equal(field.update(0),true);
  assert.deepEqual(current,[old,3,2]);
  assert.equal(data.length,36);
  const gains=data.filter((_,i)=>i%2===1);
  assert(Math.abs(Math.min(...gains)-.570952713)<1e-6);
  assert(Math.abs(Math.max(...gains)-.71868664)<1e-6);
  assert(Math.abs(gains.reduce((a,g)=>a+g*g,0)-7.07905865)<2e-6);
  const initial=data[1];
  field.update(.05,0,0);
  assert(data[1]<initial&&data[1]>.46);
  field.update(1,0,0);
  assert(Math.abs(data[1]-.4592850378)<1e-6);
  field.update(1.2,NaN,0);
  assert.equal(data[1],1);
  assert.equal(field.update(-1),false);
  fail=true;
  assert.throws(()=>field.update(1.3),/swell interruption/);
  assert.deepEqual(current,[old,3,2]);
  field.dispose();
  assert.equal(field.update(1.4),false);
});

test('Mirror hits stop at the source age or two frames, whichever comes first',()=>{
  const cases=[
    [undefined,[10,42,43],2],[NaN,[10,42,43],2],[0,[0,0,0],3],[-1,[0,1,2],3],
    [45,[0,44,45],2],[45,[0,20,30,40,41,42,43],3],
    [90,[0,89.9,90],2],[130,[0,89,90],2],[33.99,[0,32,33],2],
    [90,[0,0,0,0,0,0,0],3],[90,[0,50,49],2]
  ];
  for(const [mirrorAgeMs,times,expected] of cases){
    const {water,fields,count,u}=setup({mirrorAgeMs});
    for(const now of times)water.update(now,false);
    assert.equal(fields(),times.length);
    assert.equal(count()[0],expected,JSON.stringify({mirrorAgeMs,times}));
    assert.equal(u.reflectionReady.value,1);
    water.dispose();
  }
});

test('Mirror reuse requires an identical source pose, lens, viewport and environment',()=>{
  const {water,camera,count,fields,size,scene,u}=setup({mirrorAgeMs:90});
  let t=0,n=0;
  function expectFresh(changed=false){
    water.update(++t,changed);
    assert.equal(count()[0],++n);
    assert.equal(u.reflectionReady.value,1);
    water.update(++t,false);
    assert.equal(count()[0],n);
    assert.equal(fields(),t);
  }
  expectFresh();
  camera.position.x+=1e-10;expectFresh();
  camera.rotateY(.001);expectFresh();
  camera.fov+=.01;camera.updateProjectionMatrix();expectFresh();
  // The render target still rounds to 1440 by 810 for the next frame.
  size.set(4096,2304);expectFresh();
  assert.deepEqual(u.mirrorSize.value.toArray(),[1440,810]);
  scene.fog.density+=.0001;expectFresh();
  scene.fog.color.g+=.0001;expectFresh();
  expectFresh(true);
  water.setPhase('noon',{x:64,keyDirection:[0,0,-1],raw:.35});expectFresh();
  water.dispose();
});

test('Invalid time, unavailable water and interrupted updates invalidate retained mirrors',()=>{
  const {water,camera,renderer,count,u}=setup({mirrorAgeMs:90});
  water.update(0,true);
  water.update(NaN,false);assert.equal(u.reflectionReady.value,0);
  water.update(1,false);assert.equal(count()[0],2);
  const y=camera.position.y;
  camera.position.y=-1;
  water.update(2,false);assert.equal(u.reflectionReady.value,0);
  camera.position.y=y;
  water.update(3,false);assert.equal(count()[0],3);
  const draw=renderer.render;
  renderer.render=()=>{throw Error('wave interrupted');};
  assert.throws(()=>water.update(4,false),/wave interrupted/);
  assert.equal(u.reflectionReady.value,0);
  renderer.render=draw;
  water.update(5,false);assert.equal(count()[0],4);
  water.dispose();
});

test('Card filtering wraps only a fresh planar render and unwinds on renderer failure',()=>{
  let calls=0,inside=false;
  const {water,renderer,u,count,fail}=setup({reflectCards(draw){
    ++calls;inside=true;
    try{return draw();}finally{inside=false;}
  }});
  const render=renderer.render;
  renderer.render=(scene,camera)=>{
    assert.equal(inside,renderer.getRenderTarget().texture.name!=='Rori swell field');
    render(scene,camera);
  };
  water.update(0,true);
  water.update(10,false);
  assert.equal(calls,1);
  assert.equal(count()[0],1);
  fail();
  assert.throws(()=>water.update(20,true),/mirror interruption/);
  assert.equal(calls,2);
  assert.equal(inside,false);
  assert.equal(water.mesh.visible,true);
  assert.equal(renderer.getRenderTarget(),null);
  assert.equal(u.reflectionReady.value,0);
  water.dispose();
});

test('Only active HD displacement resolves its two bands at the guarded mirror size',()=>{
  for(const opts of [{},{resolveRipples:false},{resolveRipples:1},{resolveRipples:true,ripplePercent:0}]){
    const {water,u}=setup(opts);
    water.update(0,true);
    assert.equal(water.mesh.material.defines.RIVER_RESOLVE_RIPPLES,0);
    assert.equal(u.rippleBandwidth,undefined);
    assert.equal(u.reflectionReady.value,1);
    water.dispose();
  }
  const {water,u,size,count,fields}=setup({resolveRipples:true,mirrorAgeMs:90});
  assert.equal(water.mesh.material.defines.RIVER_RESOLVE_RIPPLES,1);
  assert.equal(u.rippleGain.value,.18);
  let now=0;
  for(const [w,h] of [[3840,2160],[4096,2304],[1920,1080],[1080,1920],[1281,721]]){
    size.set(w,h);
    water.update(++now,false);
    const [x,y]=u.mirrorSize.value.toArray();
    const span=Math.max(w/x,h/y)/(1-2*Math.min(.1,.014+11/Math.min(x,y)));
    const controls=u.rippleBandwidth.value.toArray();
    for(const [i,f] of [45,128].entries())
      assert.ok(Math.abs(controls[i]-f*span*Math.PI/Math.sqrt(3)/20)<1e-10);
    for(const frequency of controls)for(const footprint of [0,.001,.025,.1,.3,1.]){
      const square=(frequency*footprint)**2;
      let previous=0;
      for(let j=0;j<=128;j++){
        const f=j/128,displacement=f/(1+square*f);
        assert.ok(displacement>=previous && displacement<=f);
        previous=displacement;
      }
    }
    assert.match(water.mesh.material.fragmentShader,/cycles\*cycles\*freePath/);
    const mirrorCount=count()[0];
    water.update(++now,false);
    assert.equal(count()[0],mirrorCount);
    assert.equal(fields(),now);
    assert.deepEqual(controls,u.rippleBandwidth.value.toArray());
    assert.equal(u.reflectionReady.value,1);
  }
  water.dispose();
});

test('HD river follows measured fans beyond the movement square, including mixed triangles',()=>{
  const bank={size:193,step:2,half:192,water:0,at:()=>1};
  const g=new THREE.BufferGeometry();
  const y=[0,-1,1,2,3,-.5,-.25,0,1];
  const p=new THREE.Float32BufferAttribute(y.flatMap((h,i)=>[
    [194,192,192,194,196,196,196,194,192][i],h,[0,0,-2,-2,-2,0,2,2,2][i]
  ]),3);
  g.setAttribute('position',p);
  g.setIndex([0,2,1,0,3,2,0,4,3,0,6,4,0,7,6,0,8,7,0,1,8]);
  const before=p.array.slice();
  const shape=wetCells(bank,g);
  assert.equal(shape.index.count,12);
  let k=0;
  for(const i of [0,2,1,0,6,4,0,7,6,0,1,8]){
    const j=shape.index.getX(k++);
    assert.equal(shape.attributes.position.getX(j),p.getX(i));
    assert.equal(shape.attributes.position.getY(j),0);
    assert.equal(shape.attributes.position.getZ(j),p.getZ(i));
    assert.equal(shape.attributes.waterDepth.getX(j),-y[i]);
  }
  assert.deepEqual(p.array,before);
  assert.equal(shape.attributes.position.count,7);
  shape.dispose();
  assert.equal(wetCells(bank).index.count,0);
  assert.equal(wetCells(field,g).index.count,24);
  assert.equal(wetCells(bank,{}).index.count,0);
  for(const invalid of [0,1,9,65535]){
    g.index.setX(1,invalid);
    assert.equal(wetCells(bank,g).index.count,0);
  }
  g.index.setX(1,2);
  p.setY(1,NaN);
  assert.equal(wetCells(bank,g).index.count,0);
  g.dispose();
});

test('High water mirror recovers unused sky rows with unchanged projection depth and guard',()=>{
  const {water,camera,u,size,count}=setup({resolveRipples:true,ripplePercent:100});
  let i=0;
  for(const [w,h] of [[3840,2160],[2160,3840],[2560,1440],[3440,1440],[3840,3840],[1280,720]]){
    camera.aspect=w/h;
    size.set(w,h);
    for(const fov of [30,64,92])for(const tilt of [-1.1,-.23,0,.14,.67]){
      if(tilt>=fov*Math.PI/360)continue;
      camera.fov=fov;
      camera.updateProjectionMatrix();
      camera.rotation.set(tilt,1.2,0,'YXZ');
      camera.updateMatrixWorld();
      const a=camera.projectionMatrix.clone();
      // Keep the river plane under test inside the main culling sphere.
      water.mesh.geometry.boundingSphere.radius=100;
      water.update(++i,true);
      assert.equal(u.reflectionReady.value,1);
      assert(camera.projectionMatrix.equals(a));
      const [mw,mh]=u.mirrorSize.value.toArray();
      const v=1-2*Math.min(.1,.014+11/Math.min(mw,mh));
      const old=new THREE.PerspectiveCamera();
      assert(reflectCamera(camera,old,0,v,mh>=640?.002:.02));
      const before=new THREE.Matrix4().multiplyMatrices(old.projectionMatrix,old.matrixWorldInverse);
      const focus=u.mirrorFocus.value;
      assert(focus>=1&&focus<=2);
      if(tilt>=0&&mh>=640&&Math.min(mw,mh)<=810)assert.equal(focus,2);
      if(mh<640)assert.equal(focus,1);
      const after=u.viewClip.value;
      for(const j of [0,2,3,4,6,7,8,10,11,12,14,15])assert.equal(before.elements[j],after.elements[j]);
      for(const x of [-1,-.4,0,.7,1])for(let k=0;k<=32;k++){
        const y=k/16-1;
        const d=new THREE.Vector3(x,y,0).unproject(camera).sub(camera.position);
        if(d.y>=-1e-7)continue;
        const plane=camera.position.clone().addScaledVector(d,-camera.position.y/d.y);
        const uv=plane.clone().applyMatrix4(after);
        const pre=plane.clone().applyMatrix4(before);
        assert(Math.abs((uv.y+v)-(pre.y+v)*focus)<1e-7);
        assert(Math.abs(uv.x-pre.x)<1e-8);
        const restored=uv.clone().applyMatrix4(u.inverseClip.value);
        assert(plane.distanceTo(restored)<1e-6*Math.max(1,plane.length()));
        assert(.5-.5*Math.abs(uv.y)>=.014*v*focus+.5/mh-1e-10);
      }
    }
  }
  assert.equal(count()[0],i);
  water.dispose();
});

test('ordinary, rolled, low resolution and offset mirrors retain the original projection',()=>{
  for(const [cap,resolve,roll,offset] of [[1440,false,0,0],[768,true,0,0],[1024,true,0,0],
      [1440,true,.12,0],[1440,true,0,.02]]){
    const {camera,water,u}=setup({resolution:cap,resolveRipples:resolve});
    camera.rotation.set(0,.45,roll,'YXZ');
    camera.projectionMatrix.elements[9]=offset;
    water.update(1,true);
    assert.equal(u.reflectionReady.value,1);
    assert.equal(u.mirrorFocus.value,1);
    water.dispose();
  }
});

test('High measured mirror admits the immediate bank but rejects the water plane',()=>{
  for(const [cap,res,active] of [[1440,true,true],[1440,false,false],[1024,true,false],[768,true,false]]){
    const {camera,water,u}=setup({resolution:cap,resolveRipples:res});
    camera.position.set(0,1.62,0);
    camera.rotation.set(0,0,0);
    water.mesh.geometry.boundingSphere.radius=100;
    water.update(1,true);
    assert.equal(u.reflectionReady.value,1);
    for(const distance of [4,35,95,180,900]){
      const above=y=>{
        const clip=new THREE.Vector4(0,y,-distance,1).applyMatrix4(u.viewClip.value);
        return clip.z+clip.w>0;
      };
      assert(!above(-.001)&&!above(0)&&!above(.001));
      assert.equal(above(.003),active);
      assert(above(.021));
    }
    water.dispose();
  }
});

test('Long reflected waves reuse the live spectrum only on the qualified mirror',()=>{
  for(const settings of [{},{resolution:768},{resolution:1024},{resolveRipples:false},
                        {ripplePercent:0},{ripplePercent:100}]){
    const {water,u,fields,count,camera}=setup({resolveRipples:true,...settings});
    const active=!Object.keys(settings).length;
    assert.equal(water.mesh.material.defines.RIVER_LONG_SWELL,Number(active));
    camera.lookAt(0,1.4,-10);
    water.update(20,false);
    assert.equal(u.waveReady.value,1);
    assert.equal(u.reflectionReady.value,1);
    if(active){
      assert(u.mirrorFocus.value>1);
      const data=u.swellDrive.value;
      assert.equal(data.length,8);
      assert.equal(data.buffer.byteLength,18*2*4);
      assert(Math.abs(data[0]-.17)<1e-6);
      const gain=data[1],phase=data[0];
      water.update(36,false);
      assert.equal(fields(),2);
      assert.equal(count()[0],1);
      assert.equal(data,u.swellDrive.value);
      assert(Math.abs(data[0]-phase+2.6246885412*.016)<1e-6);
      assert.equal(data[1],gain);
      water.update(NaN,false);
      assert.equal(u.waveReady.value,0);
      assert.equal(u.reflectionReady.value,0);
    }else assert.equal(u.swellDrive,undefined);
    water.dispose();
  }
});
