import test from 'node:test';
import assert from 'node:assert/strict';
import { visualProfile, chaseStops, nextChase } from '../public/visual-profile.js';


test('Historical is the safe default and does not inherit remaster state',()=>{
  const stock=visualProfile();
  for(const unknown of ['historical',undefined,null,{hd:true},'Ultra','HD','__proto__'])
    assert.strictEqual(visualProfile(unknown),stock);
  assert(Object.isFrozen(stock));
  for(const key of ['hd','antialias','contactShadow']){
    assert.equal(stock[key],false,key);
    assert.equal(visualProfile('hd')[key],true,key);
    assert.throws(()=>{stock[key]=true;});
  }
  assert.equal(stock.maxAnisotropy,1);
  assert.strictEqual(visualProfile('historical'),stock);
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
