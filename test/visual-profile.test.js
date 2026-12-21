import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { visualProfile, projectView, bankViews, applyBankView, chaseStops, nextChase } from '../public/visual-profile.js';

const degrees=rad=>rad*180/Math.PI;
const lens=camera=>[0,5].map(i=>degrees(2*Math.atan(1/camera.projectionMatrix.elements[i])));
function near(actual,expected,tolerance=.00001){
  assert.ok(Math.abs(actual-expected)<tolerance,actual+' vs '+expected);
}

test('Historical is the safe default and does not inherit remaster state',()=>{
  const stock=visualProfile();
  for(const unknown of ['historical',undefined,null,{hd:true},'Ultra','HD','__proto__'])
    assert.strictEqual(visualProfile(unknown),stock);
  assert(Object.isFrozen(stock));
  for(const key of ['hd','antialias','contactShadow','canopyNormals','alphaCoverage','planarReflection',
    'cloudRelief','skyHighlights','terrainRelief','directionalShadows']){
    assert.equal(stock[key],false,key);
    assert.equal(visualProfile('hd')[key],true,key);
    assert.throws(()=>{stock[key]=true;});
  }
  assert.deepEqual([stock.maxAnisotropy,stock.radialSpacing,stock.radialStart,stock.radialEnd,stock.radialClip],[1,1,20,32,34]);
  assert.strictEqual(visualProfile('historical'),stock);
});

test('preservation restores the original horizontal lens after HD and a lab view',()=>{
  const camera=new T.PerspectiveCamera();
  for(const aspect of [16/9,4/3,21/9,4/3,16/9]){
    for(const profile of [visualProfile(),visualProfile('hd'),visualProfile()]){
      projectView(camera,aspect,profile);
      const [h,v]=lens(camera);
      if(profile.hd)near(v,71);
      else { near(h,60);near(v,60/aspect); }
      for(const view of bankViews){
        projectView(camera,aspect,profile,view);
        near(lens(camera)[0],view.horizontal);
        near(camera.aspect,aspect);
        applyBankView(camera,view);
        assert(camera.getWorldDirection(new T.Vector3()).distanceTo(
          new T.Vector3(...view.forward).multiply(new T.Vector3(1,1,-1)).normalize())<1e-6);
        assert.deepEqual(camera.position.toArray(),[view.position[0],view.position[1],-view.position[2]]);
      }
      projectView(camera,aspect,profile);
      near(lens(camera)[1],v);
    }
  }
  projectView(camera,9/16,visualProfile());
  near(lens(camera)[1],45);
  assert(lens(camera)[0]<60);
});

test('the stock chase camera uses the authored zoom stops, not a lab multiplier',()=>{
  assert.equal(chaseStops[3],1.25);
  let index=3;
  for(let i=0;i<20;i++)index=nextChase(index,120);
  assert.equal(chaseStops[index],14);
  for(let i=0;i<20;i++)index=nextChase(index,-100);
  assert.equal(index,0);
  assert.equal(chaseStops[nextChase(0,100)],.5);
  assert.equal(nextChase(5,0),5);
});

test('native canopy anchor lands on the same 4K pixel',()=>{
  const camera=new T.PerspectiveCamera();
  projectView(camera,16/9,visualProfile(),bankViews[0]);
  applyBankView(camera,bankViews[0]);
  camera.updateMatrixWorld(true);
  const root=new T.Vector3(6439.9141-6328,80.162033-75,6422-6438.2993).project(camera);
  near((1+root.x)*1920,1210.77,.01);
  near((1-root.y)*1080,948.48,.01);
});
