import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createInteriorOcclusion} from '../public/interior-occlusion.js';
import {visualProfile,previewProfile} from '../public/visual-profile.js';

const build=(q,lines)=>previewProfile('hd',q,lines);
const camera=new T.PerspectiveCamera(71,16/9,.045,280);
const scene=new T.Scene();

function fixture({aa=4,depth=[4,2],incomplete=false,fail=false,drawGone=false,missingDepth=false,resolveMissing=false,throwAlloc=false,max=8192}={}){
  const size=new T.Vector2(3840,2160),draws=[],targets=new Set(),retired=[];
  let active=null,reads=0;
  const gl={
    RENDERBUFFER:1,RGBA8:2,DEPTH_COMPONENT24:3,SAMPLES:4,FRAMEBUFFER:5,FRAMEBUFFER_COMPLETE:6,
    getContextAttributes:()=>({antialias:!!aa}),
    COLOR_ATTACHMENT0:7,DEPTH_ATTACHMENT:8,DRAW_FRAMEBUFFER_BINDING:9,MAX_RENDERBUFFER_SIZE:10,
    TEXTURE:11,FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE:12,NONE:0,
    getParameter:k=>k===9?(drawGone?null:active):k===10?max:aa,
    getFramebufferAttachmentParameter:(_,point)=>point===8&&missingDepth?0:11,
    getInternalformatParameter:(_,format)=>format===3?depth:[4,2],
    checkFramebufferStatus:()=>++reads===2 && incomplete || resolveMissing&&active?.depthTexture&&!active.samples?0:6,
    isContextLost:()=>false
  };
  const renderer={
    getContext:()=>gl,outputColorSpace:T.SRGBColorSpace,
    capabilities:{maxTextureSize:8192},
    getDrawingBufferSize:v=>v.copy(size),
    getRenderTarget:()=>active,
    setRenderTarget:rt=>{
      if(rt && !targets.has(rt)){
        targets.add(rt);
        rt.addEventListener('dispose',()=>retired.push(rt));
      }
      active=rt;
      if(rt && throwAlloc && !rt.depthTexture)throw Error('allocation rejected');
    },
    render:(mesh,lens)=>{
      draws.push({mesh,lens,target:active});
      if(fail && mesh!==scene)throw Error('gather failed');
    }
  };
  return {renderer,size,draws,targets,retired};
}

test('Historical, live sessions and Economy cannot allocate interior framebuffers',()=>{
  const blocked={getContext:()=>assert.fail('wrong edition')};
  for(const p of [visualProfile(),visualProfile('hd'),previewProfile('historical','high'),build('economy')])
    assert.equal(createInteriorOcclusion(T,blocked,p),undefined);
  assert.equal(createInteriorOcclusion(T,fixture({depth:[]}).renderer,build('high')),undefined);
});

test('sample actual depth at native resolution, gather half-size, resolve once, re-use and resize',()=>{
  for(const [quality,count] of [['high',8],['balanced',5]]){
    const {renderer,size,draws,targets,retired}=fixture();
    const contact=createInteriorOcclusion(T,renderer,build(quality,2160));
    assert.ok(contact.draw(scene,camera));
    const [first,second,third]=draws;
    assert.equal(draws.length,3);
    assert.equal(first.mesh,scene);
    assert.equal(first.lens,camera);
    assert.equal(first.target.texture.colorSpace,T.SRGBColorSpace);
    assert.equal(first.target.samples,4);
    assert.equal(first.target.texture.internalFormat,'RGBA8');
    assert.equal(first.target.isXRRenderTarget,true);
    assert.equal(second.target.isXRRenderTarget,undefined);
    assert.match(third.mesh.material.fragmentShader,/sRGBTransferEOTF\(texture2D\(frame,uv\)\)/);
    assert.equal(second.mesh.material.defines.AK_OCCLUSION_RAYS,count);
    assert.equal(second.mesh.material.uniforms.surface.value,first.target.depthTexture);
    assert.equal(second.target.depthBuffer,false);
    assert.deepEqual([second.target.width,second.target.height],[1920,1080]);
    assert.equal(third.mesh.material.uniforms.illumination.value,second.target.texture);
    assert.equal(third.mesh.material.uniforms.frame.value,first.target.texture);
    assert.equal(third.target,null);
    assert.ok(contact.draw(scene,camera));
    assert.equal(targets.size,2);
    size.set(1355,777);
    assert.ok(contact.draw(scene,camera));
    assert.deepEqual([draws[7].target.width,draws[7].target.height],[678,389]);
    assert.equal(retired.length,2);
    contact.release();
    assert.equal(retired.length,4);
    assert.equal(third.mesh.material.uniforms.illumination.value,null);
    assert.ok(contact.draw(scene,camera));
    contact.dispose();
    assert.equal(retired.length,6);
    assert.equal(contact.draw(scene,camera),false);
  }
});

test('unsuitable size, incomplete framebuffer and nested draws preserve the direct render path',()=>{
  const {renderer,size,draws,retired}=fixture({incomplete:true});
  const contact=createInteriorOcclusion(T,renderer,build('balanced'));
  assert.equal(contact.draw(scene,camera),false);
  size.set(1920,1080);
  const target=new T.WebGLRenderTarget(1,1);
  renderer.setRenderTarget(target);
  assert.equal(contact.draw(scene,camera),false);
  assert.equal(renderer.getRenderTarget(),target);
  renderer.setRenderTarget(null);
  assert.equal(contact.draw(scene,camera),false);
  assert.equal(renderer.getRenderTarget(),null);
  assert.equal(retired.length,2);
  assert.equal(contact.draw(scene,camera),false);
  assert.equal(draws.length,0);
  contact.dispose();
});
test('an interrupted pass restores the canvas without swallowing the scene error',()=>{
  const {renderer,retired}=fixture({fail:true});
  const contact=createInteriorOcclusion(T,renderer,build('high'));
  assert.throws(()=>contact.draw(scene,camera),/gather failed/);
  assert.equal(renderer.getRenderTarget(),null);
  assert.equal(retired.length,2);
  assert.equal(contact.draw(scene,camera),false);
  contact.dispose();
  assert.equal(retired.length,2);
});


test('failed allocation, missing draw/resolve or depth never submit a partial scene',t=>{
  const warning=t.mock.method(console,'warn',()=>{});
  for(const options of [{drawGone:true},{missingDepth:true},{resolveMissing:true},{throwAlloc:true}]){
    const {renderer,retired,draws}=fixture(options);
    const contact=createInteriorOcclusion(T,renderer,build('high'));
    assert.equal(contact.draw(scene,camera),false);
    assert.equal(renderer.getRenderTarget(),null);
    assert.equal(draws.length,0);
    assert.equal(warning.mock.callCount(),options.throwAlloc ? 1 : 0);
    assert.equal(retired.filter(t=>t.depthTexture).length,1);
    assert.equal(retired.find(t=>t.depthTexture).samples,4);
    assert.equal(contact.draw(scene,camera),false);
    contact.dispose();
  }
});

test('respect renderbuffer limit and retire previous valid targets before direct fallback',()=>{
  const {renderer,size,retired,draws}=fixture({max:2048});
  const contact=createInteriorOcclusion(T,renderer,build('high'));
  assert.equal(contact.draw(scene,camera),false);
  size.set(1600,900);
  assert.ok(contact.draw(scene,camera));
  size.set(3840,2160);
  assert.equal(contact.draw(scene,camera),false);
  assert.equal(draws.length,3);
  assert.equal(retired.length,2);
  contact.dispose();
});

test('skip unsupported presentation modes',()=>{
  const {renderer}=fixture();
  assert.equal(createInteriorOcclusion({...T,REVISION:'181'},renderer,build('high')),undefined);
  renderer.xr={isPresenting:true};
  assert.equal(createInteriorOcclusion(T,renderer,build('high')),undefined);
  renderer.xr.isPresenting=false;
  renderer.outputColorSpace=T.LinearSRGBColorSpace;
  assert.equal(createInteriorOcclusion(T,renderer,build('high')),undefined);
});
