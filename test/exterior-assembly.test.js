import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {exteriorParts,staticExteriorDecoder} from '../lib/exterior-assembly.js';

function chunk(tag,...payload){
  const body=Buffer.concat(payload), head=Buffer.alloc(8);
  head.write(tag);
  head.writeUInt32BE(body.length,4);
  return Buffer.concat([head,body]);
}
const form=(name,...children)=>chunk('FORM',Buffer.from(name),...children);
const id=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;};
const str=s=>Buffer.from(s+'\0');
const digest=b=>createHash('sha256').update(b).digest('hex');
const group=items=>digest(items.map(digest).join(''));
const identity=[1,0,0,0,0,1,0,0,0,0,1,0];
function part(ref,matrix=identity){
  const data=Buffer.alloc(48);
  matrix.forEach((n,i)=>data.writeFloatLE(n,i*4));
  return chunk('PART',str(ref),data);
}
function lod(...rows){
  const info=Buffer.alloc(rows.length*12);
  rows.forEach(([key,n,f],i)=>{
    info.writeUInt32LE(key,i*12);
    info.writeFloatLE(n,i*12+4);
    info.writeFloatLE(f,i*12+8);
  });
  return form('DTLA',form('0007',chunk('INFO',info),
    form('DATA',...rows.map(([k,,,path])=>chunk('CHLD',id(k),str(path))))));
}
const root='appearance/lod/test.lod';
const rootBytes=lod([7,0,100,'component/outer.cmp']);
const meshA=form('MESH',chunk('NAME',str('first')));
const meshB=form('MESH',chunk('NAME',str('second')));
const cm='appearance/component/outer.cmp',near='appearance/lod/left.lod';
const first='appearance/mesh/first_l0_c0.msh',second='appearance/mesh/second.msh';
const left=part('lod/left.lod'),right=part('mesh/second.msh');
const detail=lod([3,25,500,'mesh/must_not_open.msh'],[9,0,25,'mesh/first_l0_c0.msh']);
function fixture({parts=[left,right],levels=detail,outer=rootBytes}={}){
  const cmp=form('CMPA',form('0005',...parts));
  const records=new Map([[cm,cmp],[near,levels],[first,meshA],[second,meshB]]);
  const row=[digest(outer),digest(cmp),group([levels]),parts.length,group([meshA,meshB])];
  const lookup=staticExteriorDecoder(new Map([[root,row]]),new Map());
  const calls=[],decoded=[];
  function read(n){calls.push(n);return records.get(n);}
  function decode(b){
    decoded.push(b);
    return [{texture:b===meshA?'A':'B'}];
  }
  const run=()=>lookup(root,outer,read,decode);
  return {lookup,calls,records,decoded,run,read,decode};
}
test('the product catalogue cannot be enlarged by a template or path',()=>{
  let visits=0;
  const unexpected=()=>{visits++;};
  for(const key of [root,'tree:'+root,'../'+root,'appearance/lod/star_destroyer_space.lod',
    'appearance/lod/thm_nboo_thed_theed_palace_r0_mesh.lod']){
    assert.equal(exteriorParts(key,rootBytes,unexpected,unexpected),undefined);
  }
  assert.equal(visits,0);
});
test('identity components select the zero-distance CHLD by ID and keep PART order',()=>{
  const c=fixture();
  assert.deepEqual(c.run(),[{texture:'A'},{texture:'B'}]);
  assert.deepEqual(c.calls,[cm,near,first,second]);
  assert.deepEqual(c.decoded,[meshA,meshB]);
});
test('reject reordered, missing or truncated resources before the first decode',()=>{
  for(const file of [cm,near,first,second]){
    for(const substitute of [undefined,Buffer.from('FORM'),meshA,meshB]){
      const c=fixture();
      if(c.records.get(file)===substitute)continue;
      c.records.set(file,substitute);
      assert.equal(c.run(),undefined);
      assert.equal(c.decoded.length,0);
    }
  }
  const c=fixture();
  c.records.set(first,meshB);
  c.records.set(second,meshA);
  assert.equal(c.run(),undefined);
  assert.equal(c.decoded.length,0);
  assert.equal(c.lookup(root,rootBytes,()=>{throw Error('unreadable');},c.decode),undefined);
});
test('reject unsupported transforms, paths, nested components, excess parts and ambiguous levels',()=>{
  const moved=[...identity];moved[3]=.125;
  for(const fields of [
    {parts:[left,part('mesh/second.msh',moved)]},
    {parts:[left,part('mesh/../../escape.msh')]},
    {parts:[left,part('component/nested.cmp')]},
    {parts:Array(17).fill(right)},
    {levels:lod([1,5,50,'mesh/first_l0_c0.msh'])},
    {levels:lod([1,0,5,'mesh/first_l0_c0.msh'],[1,5,10,'mesh/other.msh'])},
    {levels:lod([1,0,5,'mesh/first_l0_c0.msh'],[2,0,5,'mesh/other.msh'])},
    {levels:lod([1,0,5,'mesh/../../../escape.msh'])},
    {levels:lod([1,0,5,'component/nested.cmp'])},
    {outer:lod([3,0,5,'component/outer.cmp'],[5,5,10,'component/other.cmp'])}]){
    const c=fixture(fields);
    assert.equal(c.run(),undefined);
    assert.ok(c.calls.every(k=>k===cm||k===near));
    assert.equal(c.decoded.length,0);
  }
});
test('a failed part does not publish a partial response',()=>{
  for(const bad of [[],[{}],Array(128).fill({texture:'B'}),null]){
    const c=fixture();
    assert.equal(c.lookup(root,rootBytes,c.read,b=>b===meshA?c.decode(b):bad),undefined);
  }
});
test('collision omission requires the entire mesh, shader, effect and a textureless slot',()=>{
  const shader='shader/box.sht',effect='effect/e_invisible_collidable.eft';
  const s=Buffer.from('shader'),e=Buffer.from('effect');
  const lookup=staticExteriorDecoder(new Map(),new Map([[first,[[digest(meshA)],[[1,shader,digest(s)]]]]]),digest(e));
  const read=n=>n===effect?e:n===shader?s:undefined;
  const decode=()=>[{texture:'A'},{},{texture:'B'}];
  assert.deepEqual(lookup(first,meshA,read,decode),[{texture:'A'},{texture:'B'}]);
  assert.equal(lookup(first,meshB,read,decode),undefined);
  assert.equal(lookup(first,meshA,n=>n===shader?e:read(n),decode),undefined);
  assert.equal(lookup(first,meshA,n=>n===effect?s:read(n),decode),undefined);
  assert.equal(lookup(first,meshA,read,()=>[{}, {texture:'visible'}]),undefined);
  assert.equal(lookup(first,meshA,read,()=>[{}]),undefined);
});
