import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {sceneContext,previewProfile,previewRatio,visualProfile,projectView} from '../public/visual-profile.js';
import {sourceSize,textureCache} from '../public/materials.js';
import {originalFixtureMesh} from '../public/original-fixture.js';

const hd=visualProfile('hd'),stock=visualProfile('historical');
const balanced=visualProfile('hd','balanced'),economy=visualProfile('hd','economy');
test('HD preview choices preserve stock, unknown, and full detail behavior',()=>{
  for(const mode of ['high','economy','balanced',null,'auto','constructor']){
    assert.equal(visualProfile('historical',mode),stock);
    assert.equal(visualProfile('mismatch',mode),stock);
  }
  for(const mode of [undefined,'high','toString',false,'__proto__'])assert.equal(visualProfile('hd',mode),hd);
  for(const [p,edge,tex,af] of [[balanced,2560,1024,8],[economy,1920,512,4]]){
    assert.ok(Object.isFrozen(p));
    assert.deepEqual([p.edgeLimit,p.textureLimit,p.maxAnisotropy],[edge,tex,af]);
    for(const k of ['antialias','alphaCoverage','mirrorRipplePercent','waterTransmission','canopyNormals',
      'terrainRelief','horizontalFov','directionalShadows','radialSpacing','radialStart','radialEnd'])
      assert.equal(p[k],hd[k]);
  }
  assert.equal(previewRatio(hd,3840,2160,2),1.6);
  assert.equal(previewRatio(stock,3840,2160,2),1.6);
});

test('Long edge and pixel budgets cover tablet, portrait, square, ultrawide and high DPI without lens changes',()=>{
  for(const p of [balanced,economy])for(const [w,h]of [[3840,2160],[7680,4320],[1280,720],[1700,3100],[3840,3840],
    [1440,1024],[1080,2400],[320,480],[10240,1080],[3440,1440]])for(const dpr of [.75,1,1.25,1.5,2,3]){
    const d=previewRatio(p,w,h,dpr);
    const x=Math.floor(d*w),y=Math.floor(d*h);
    assert.ok(x>0&&y>0&&d<=dpr&&d<=1.6);
    assert.ok(x*y<=p.pixelLimit&&Math.max(x,y)<=p.edgeLimit);
    if(w*dpr<=p.edgeLimit&&h*dpr<=p.edgeLimit&&w*h*dpr*dpr<=p.pixelLimit)assert.equal(d,Math.min(1.6,dpr));
    const a=new THREE.PerspectiveCamera(),b=new THREE.PerspectiveCamera();
    projectView(a,w/h,hd);projectView(b,w/h,p);
    assert.ok(a.projectionMatrix.equals(b.projectionMatrix));
  }
  assert.equal(previewRatio(economy,0,0,NaN),1);
});

// Power-of-two RGBA fixture with a distinct constant in each authored level.
function sheet(size){
  const n=1+Math.log2(size),bytes=128+4*((size*size*4-1)/3);
  const data=Buffer.alloc(bytes);data.write('DDS ');
  for(const [i,v] of [[4,124],[8,8],[12,size],[16,size],[20,size*4],[28,n],[76,32],[80,65],
    [88,32],[92,0xff0000],[96,0xff00],[100,0xff],[104,0xff000000]])data.writeUInt32LE(v,i);
  for(let i=0,k=128,w=size;i<n;i++,w>>=1){
    data.fill(16+i,k,k+w*w*4);
    k+=w*w*4;
  }
  return data;
}

test('Reduced previews retain authored mip bytes, source validation, role boundaries and hardware AF caps',async()=>{
  const source=sheet(2048);
  for(const [p,skip] of [[hd,0],[balanced,1],[economy,2]]){
    const cache=textureCache(THREE,async()=>source,true,6,p);
    const map=await cache.texture('k',0,'hdEncoded');
    assert.equal(map.image.width,2048>>skip);
    assert.equal(sourceSize(map).width,2048);
    assert.equal(map.mipmaps.length,12-skip);
    assert.equal(map.mipmaps[0].data[0],16+skip);
    assert.equal(map.mipmaps.at(-1).data[0],27);
    assert.equal(map.anisotropy,Math.min(6,p.maxAnisotropy));
    assert.equal(map.generateMipmaps,false);
    assert.equal(map.colorSpace,THREE.NoColorSpace);
    assert.equal(await cache.texture('k',2,'hdEncoded'),map);
    assert.equal((await cache.texture('k',0,'cellNormal')).image.width,2048);
    let freed=0;map.addEventListener('dispose',()=>freed++);
    cache.dispose();await Promise.resolve();
    assert.equal(freed,1);assert.equal(cache.texture('k',1),null);
  }
  const historical=textureCache(THREE,async()=>source,false,16,economy);
  const untouched=await historical.texture('x',1,'encoded');
  assert.equal(untouched.image.width,2048);assert.equal(untouched.anisotropy,1);
  historical.dispose();
});

test('Only the correct original size qualifies a reduced W4 companion or a matched opaque triplet',async()=>{
  const hash='f'.repeat(24),lights={roomAmbient:{value:new THREE.Vector3()}};
  const source=sheet(2048),other=sheet(1024);
  const v=[0,0,1,1,0,0,-1];
  const frame=Buffer.from(new Float32Array([...v,...v,...v]).buffer).toString('base64');
  for(const role of ['rockORM','opaqueORM'])for(const ok of [true,false]){
    const cache=textureCache(THREE,async key=>key===hash&&!ok?other:source,true,8,economy);
    const fixture={family:'a_simple_bump',bump:true,detail:false,normal:'n',frame,emission:[0,0,0],shine:[0,0,0],[role]:hash};
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,0,1],2));g.setIndex([0,1,2]);
    const mesh=await originalFixtureMesh(THREE,{fieldLighting:()=>lights},{fixture,texture:'d'},g,cache.texture,1,true);
    assert.ok(mesh);
    const uniforms=mesh.material.uniforms;
    assert.equal(uniforms.mainSheet.value.image.width,512);
    assert.equal(Boolean(uniforms[role]),ok);
    if(ok)assert.equal(uniforms[role].value.image.width,512);
    mesh.geometry.dispose();mesh.material.dispose();cache.dispose();
  }
});


test('each preview preset sets a display budget independently of detail and the installed pack',()=>{
  const dims=(plan,w,h,dpr)=>{
    const ratio=previewRatio(plan,w,h,dpr);
    return [Math.floor(w*ratio),Math.floor(h*ratio)];
  };
  for(const [quality,base,lines,width] of [
    ['high',hd,2160,3840],['balanced',balanced,1440,2560],['economy',economy,1080,1920]
  ]){
    assert.equal(previewProfile('historical',quality,2160),stock);
    const initial=previewProfile('hd',quality);
    assert.ok(Object.isFrozen(initial));
    assert.deepEqual(dims(initial,1920,1080,2),[width,lines]);
    assert.deepEqual(dims(initial,3840,2160,1),[width,lines]);
    assert.deepEqual(dims(initial,7680,4320,1),[width,lines]);
    assert.deepEqual(dims(initial,1280,720,1),[1280,720]);
    for(const value of [NaN,0,719,1280,2161,Infinity,'1440',null,undefined]){
      assert.deepEqual(previewProfile('hd',quality,value),initial);
    }
    for(let n=720;n<=2160;n+=120){
      const plan=previewProfile('hd',quality,n);
      assert.equal(plan.lines,n);
      for(const key of Object.keys(base)){
        if(!['pixelLimit','edgeLimit'].includes(key))assert.equal(plan[key],base[key]);
      }
      for(const [w,h]of [[1300,1920],[2179,1024],[7680,1300],[2000,2000],[1000,5000]]){
        const [x,y]=dims(plan,w,h,2.5);
        assert.ok(x*y<=plan.pixelLimit && Math.max(x,y)<=plan.edgeLimit && x<=2.5*w && y<=2.5*h);
      }
    }
    assert.deepEqual(previewProfile('hd',quality),initial);
  }
});

test('only the outdoor HD preview keeps the presented image across compositor reads',()=>{
  const classic={antialias:false,alpha:false};
  const normal={antialias:true,alpha:false};
  assert.deepEqual(sceneContext(stock,true),classic);
  assert.deepEqual(sceneContext(stock,false),classic);
  assert.deepEqual(sceneContext(hd),normal);
  for(const p of [hd,balanced,economy,previewProfile('hd','balanced',2160)]){
    assert.deepEqual(sceneContext(p,false),normal);
    assert.deepEqual(sceneContext(p,true),{...normal,preserveDrawingBuffer:true});
    assert.deepEqual(sceneContext({...p,antialias:false},true),classic);
    assert.equal('preserveDrawingBuffer' in p,false);
  }
});
