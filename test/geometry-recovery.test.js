import test from 'node:test';
import assert from 'node:assert/strict';
import {chunks} from '../lib/iff.js';
import {correctSubdivision} from '../lib/subdivision.js';
import {recoverFrame} from '../lib/recover-frame.js';
import {fitInterior,fittedPath,fittedMesh} from '../lib/interior-geometry.js';
import {correctTree} from '../lib/tree-subdivision.js';

const raw=(name,data)=>{
  const b=Buffer.alloc(8);
  b.write(name);
  b.writeUInt32BE(data.length,4);
  return Buffer.concat([b,data]);
};
const form=(name,...items)=>raw('FORM',Buffer.concat([Buffer.from(name),...items]));
function fixture(level,warp=false,damage='',extra=false){
  const pts=[[0,0],[2,0],[0,2]];
  let tris=[[0,1,2]];
  for(let i=0;i<level;i++){
    const edges=new Map();
    function midpoint(a,b){
      const key=Math.min(a,b)*100+Math.max(a,b);
      if(!edges.has(key))edges.set(key,pts.push(pts[a].map((x,j)=>(x+pts[b][j])/2))-1);
      return edges.get(key);
    }
    tris=tris.flatMap(([a,b,c])=>{
      const x=midpoint(a,b),y=midpoint(b,c),z=midpoint(c,a);
      return [[a,x,z],[x,b,y],[z,y,c],[x,y,z]];
    });
  }
  const flags=extra?0x35305:0xd205,stride=extra?56:48;
  const vertices=Buffer.alloc(stride*pts.length);
  for(const [i,[x,y]] of pts.entries()){
    const v=[x,warp?y+i%2*.2:y,warp?.12:0,0,0,1,x,y,...(extra?[x*.23,y*2]:[]),1,0,0,1];
    if(damage==='nan' && i===1)v[0]=NaN;
    if(damage==='uv' && i===3)v[6]+=.25;
    if(damage==='detail' && i===5)v[9]+=.25;
    v.forEach((n,j)=>vertices.writeFloatLE(n,i*stride+j*4));
  }
  const ids=tris.flat(),le=Buffer.alloc(4+ids.length*2);
  if(damage==='order')ids[3]=ids[0];
  if(damage==='range')ids[1]=pts.length;
  le.writeUInt32LE(ids.length);
  ids.forEach((n,j)=>le.writeUInt16LE(n,j*2+4));
  const header=Buffer.alloc(8);
  header.writeUInt32LE(flags);
  header.writeUInt32LE(pts.length,4);
  return form('MESH',form('0005',form('SPS ',form('0001',
    raw('INFO',Buffer.of(damage==='strip'?8:9,0,0,0,1,0)),
    form('VTXA',form('0003',raw('INFO',header),raw('DATA',vertices))),raw('INDX',le)))));
}

test('repair displaced corners and edge midpoints, retaining every non-position byte',()=>{
  for(const n of [1,2])for(const extra of [false,true]){
    const base=fixture(0,false,'',extra),hd=fixture(n,true,'',extra),before=Buffer.from(hd);
    const result=correctSubdivision(base,hd,[0]);
    assert.deepEqual(result,fixture(n,false,'',extra));
    assert.deepEqual(hd,before);
    assert.notDeepEqual(result,hd);
    result[0]^=1;
    assert.deepEqual(hd,before);
  }
});
test('require the paired topology and all comparable UV sets before repair',()=>{
  const a=fixture(0,false,'',true),b=fixture(1,true,'',true);
  for(const k of ['nan','uv','detail','order','range','strip']){
    assert.equal(correctSubdivision(a,fixture(1,true,k,true)),undefined,k);
  }
  for(const slots of [[],[0,0],[0,1],['0'],[-1],null]){
    assert.equal(correctSubdivision(a,b,slots),undefined);
  }
  for(const bad of [null,a,a.subarray(1),Buffer.from('FORM'),b.subarray(0,-1),fixture(3,true)])
    assert.equal(correctSubdivision(a,bad),undefined);
  let v;
  const edited=Buffer.from(b);
  chunks(edited,(t,q)=>{if(t==='INDX')v=q;});
  v.writeUInt16LE(0,4+2*4);
  assert.equal(correctSubdivision(a,edited),undefined);
});
test('only registered matching assets can ask for stock comparison data',()=>{
  const key='appearance/thm_all_tankfarm_s01.apt';
  const room={lights:[{}],props:[{template:key},{template:'other'}]};
  fitInterior(room,v=>v,v=>v);
  assert.equal(room.props[0].previewModel,'fitted:'+key);
  assert.equal(room.props[0].localLighting,true);
  assert.equal(room.props[1].previewModel,undefined);
  const fail=()=>assert.fail('unverified base request');
  for(const path of [key,key+'x','fitted:'+key+'.bak',{},'tree:../asset','fitted:appearance/../mount.apt'])
    assert.equal(fittedPath(path),undefined);
  assert.equal(fittedMesh('fitted:'+key,'appearance/mesh/thm_all_tankfarm_s01_l0.msh',fixture(1),fail),undefined);
  assert.equal(correctTree('appearance/mesh/decd_mkpodtree_l0.msh',fixture(1),fail),undefined);
});

test('recover an orthonormal frame from UV0 for a rotated stream, reject healthy or ambiguous input',()=>{
  const bytes=Buffer.alloc(4*48);
  const ids=Buffer.from([0,0,1,0,2,0,2,0,1,0,3,0]);
  for(let i=0;i<4;i++){
    const x=i%2,y=i>>1;
    [x,y,0,1,0,0,x,y,0,1,0,1].forEach((n,j)=>bytes.writeFloatLE(n,i*48+j*4));
  }
  const before=Buffer.from(bytes);
  const result=Buffer.from(recoverFrame(bytes,4,ids),'base64');
  for(let j=0;j<4;j++)
    assert.deepEqual([...new Int8Array(result.buffer,result.byteOffset+7*j,7)],[0,0,-127,127,0,0,-127]);
  assert.deepEqual(bytes,before);
  assert.equal(recoverFrame(bytes,4,ids.subarray(0,6)),undefined);
  assert.equal(recoverFrame(bytes,4,Buffer.of(0,0,1,0,4,0)),undefined);
  for(const bad of [NaN,0,-1]){
    const q=Buffer.from(bytes);
    q.writeFloatLE(bad,3*48+28);
    assert.equal(recoverFrame(q,4,ids),undefined);
  }
  for(let i=0;i<4;i++){bytes.writeFloatLE(0,i*48+12);bytes.writeFloatLE(1,i*48+20);}
  assert.equal(recoverFrame(bytes,4,ids),undefined);
});
