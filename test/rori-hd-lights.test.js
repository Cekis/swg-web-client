import test from 'node:test';
import assert from 'node:assert/strict';
import {roriHDLights,roriHDFog} from '../public/rori-sky.js';

// Reproduce the BGRA ramp's signed scale using selected real Rori poles.
// Zero rows remove any contribution from incidental room or secondary lights.
const pole=(r,g,b,k)=>[r,g,b].map(v=>v/255*k);
const empty=()=>[0,0,0];
const four=v=>v.map(n=>+n.toFixed(4));
const y=([r,g,b])=>.2126*r+.7152*g+.0722*b;
const day=[empty(),pole(245,208,159,1.125),pole(239,219,189,1.15625),
  empty(),empty(),pole(27,26,28,1.15625),pole(162,139,123,1.125)];
test('HD exterior noon reproduces observed daylight key and tangent and preserves lobe energy',()=>{
  const rows=structuredClone(day);
  const corrected=roriHDLights(rows,.35);
  assert.deepEqual(four(corrected[1]),[1.0046,.9295,.8089]);
  assert.deepEqual(four(corrected[6]),[.514,.4807,.4843]);
  const noWhite=roriHDLights(rows,.35,{white:0});
  for(const i of [1,2,6])assert(Math.abs(y(noWhite[i])-y(corrected[i]))<1e-10);
  for(const i of [0,3,4,5])assert.deepEqual(noWhite[i],corrected[i]);
  assert.deepEqual(rows,day);
  corrected.forEach((c,i)=>assert.notEqual(c,rows[i]));
  assert.deepEqual(roriHDLights(rows,.35,{white:0,skyFill:0,separation:0}),rows);
});
test('night key and tangent match the recorded column 191, with daylight disabled by phase',()=>{
  const night=[empty(),pole(121,159,196,1.15625),pole(99,127,159,1.125),
    empty(),empty(),pole(34,64,83,1.15625),pole(36,43,51,1.125)];
  const corrected=roriHDLights(night,.85);
  assert.deepEqual(four(corrected[1]),[.6036,.7932,.9777]);
  assert.deepEqual(four(corrected[6]),[.1231,.1470,.1744]);
  assert.deepEqual(corrected,roriHDLights(night,.85,{white:0}));
});
test('HD light input validation, black source and bounded haze',()=>{
  assert(!roriHDLights(day.slice(0,6),.35));
  assert(!roriHDLights(day,NaN));
  assert(!roriHDLights(day,.35,{white:Infinity}));
  assert(!roriHDLights([empty(),[0,NaN,0],...day.slice(2)],.35));
  const dark=day.map(empty);
  assert.deepEqual(roriHDLights(dark,.35,{skyFill:0}),dark);
  assert(Math.abs(roriHDFog(1536)-.0018995581)<1e-9);
  assert(roriHDFog(512)>roriHDFog(1536));
  assert.equal(roriHDFog(2048),roriHDFog(8192));
});

import {exteriorActorData} from '../public/original-actor.js';

test('HD chamber and actor light data adapt once, and returning to stock retains the raw array',()=>{
  const noon={x:64,raw:.35,keyDirection:[0,1,0],fog:[.2,.3,.4]};
  const raw=structuredClone(day);
  const query={sky:{planet:'rori',family:'mainswamp',phases:{noon}},
    survey:{layers:{v:2,lights:{64:raw}}}};
  const data=exteriorActorData(query,noon,1536,true);
  const names=['ambient','key','specular','fill','bounce','back','tangent'];
  assert.deepEqual(names.map(k=>data[k]),roriHDLights(raw,noon.raw));
  assert.equal(data.density,roriHDFog(1536));
  assert.deepEqual(exteriorActorData(query,noon,1536,true),data);
  assert.deepEqual(raw,day);
  assert.equal(exteriorActorData(query,noon,1536,false),undefined);
  const preview=exteriorActorData(query,{...noon,raw:undefined},1536,true);
  assert.deepEqual(names.map(k=>preview[k]),raw);
  query.survey.layers.v=1;
  const stock=exteriorActorData(query,noon,1536,false);
  assert.deepEqual(names.map(k=>stock[k]),day);
  assert.equal(stock.density,.006);
  assert.equal(exteriorActorData(query,noon,1536,true),undefined);
});
