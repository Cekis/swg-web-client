import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {sectorProps,sectorPath,sectorSubset,layeredFrame} from '../lib/portal-surfaces.js';
import {createOriginalActorLighting} from '../public/original-actor.js';
import {textureCache} from '../public/materials.js';

import {propFrame} from '../lib/tangent-frame.js';

test('pinned crate and pillar spare UVs precede DOT3 and never displace UV0',()=>{
  const v=Buffer.alloc(2*56);
  for(const p of [0,56]){
    v.writeFloatLE(1,p+16);
    v.writeFloatLE(2,p+32);v.writeFloatLE(-3,p+36);
    v.writeFloatLE(1,p+40);v.writeFloatLE(p?-1:1,p+52);
  }
  assert.deepEqual([...Buffer.from(propFrame(v,2,true,true),'base64')],
    [0,127,0,127,0,0,129,0,127,0,127,0,0,127]);
  assert.equal(propFrame(v,2,true),undefined);
  assert.equal(propFrame(v,2,false,true),undefined);
  assert.equal(propFrame(v.subarray(8),2,true,true),undefined);
  v.writeFloatLE(0,108);
  assert.equal(propFrame(v,2,true,true),undefined);
  for(const name of ['poi_all_impl_crate_big_s01','poi_all_impl_bunker_pillar_s04']){
    const path='appearance/'+name+'.apt';
    assert.equal(sectorPath('sector:'+path),path);
    assert.equal(sectorPath('sector:'+path+'.copy'),undefined);
    assert.equal(sectorSubset(path,v,()=>Buffer.alloc(0),()=>1,
      'shader/w2_impl_int_wall_metal_ad8_t2.sht',v,2,0x35305),undefined);
  }
});

const slug='appearance/myyydril_cave_slime_stripb.apt';
const ambient={kind:'ambient',diffuse:[.2,.2,.2],specular:[0,0,0]};
const room={environment:'cube',lights:[ambient]};

test('portal material names do not admit other appearances or missing lights',()=>{
  for(const k of [slug,'sector:'+slug+'.extra','sector:../'+slug,'tree:'+slug,'sector:'+slug+'\0'])
    assert.equal(sectorPath(k),undefined);
  assert.equal(sectorPath('sector:'+slug),slug);
  assert.equal(sectorSubset(slug,Buffer.alloc(1),assert.fail,assert.fail,'shader/other.sht'),undefined);
  const props=[{template:'no'},{template:slug},{template:slug,previewModel:'fitted'}];
  sectorProps({...room,props,lights:[]},n=>n,assert.fail);
  sectorProps({...room,props},n=>n,n=>n);
  assert.deepEqual(props,[{template:'no'},{template:slug,previewModel:'sector:'+slug,localLighting:true},
    {template:slug,previewModel:'fitted',localLighting:true}]);
});

test('the authored mask and additive shine use separate samplers and do not write depth',()=>{
  const g=new T.BufferGeometry();
  g.setAttribute('normal',new T.BufferAttribute(new Float32Array(9),3));
  const lights=createOriginalActorLighting(T,true),map=new T.Texture(),spec=new T.Texture();
  assert.equal(createOriginalActorLighting(T,false).sector,undefined);
  const data={family:'a_alpha_specmap_aniso',spec:'second',shine:[1,1,1],power:20};
  const call=(d,s)=>lights.sector(d,map,null,s,null,g);
  assert.equal(call(data,spec),undefined);
  assert(lights.set(room));
  assert.equal(call({...data,family:'unknown'},spec),undefined);
  assert.equal(call(data,null),undefined);
  const m=call(data,spec);
  assert.equal(m.transparent,true);assert.equal(m.depthWrite,false);
  assert.equal(m.blendSrc,T.OneFactor);assert.equal(m.blendDst,T.OneMinusSrcAlphaFactor);
  assert.equal(m.uniforms.specSheet.value,spec);assert.equal(m.uniforms.mainSheet.value,map);
  assert.equal(m.defines.AK_CELL_BLEND,1);assert.equal(m.defines.AK_ANISO,1);
  assert.equal(lights.sector({...data,family:'a_envmask_specmap'},map,null,spec,null,g),undefined);
  const cube=new T.CubeTexture();cube.colorSpace=T.SRGBColorSpace;
  const chair=lights.sector({...data,family:'a_envmask_specmap'},map,null,spec,cube,g);
  assert.equal(chair.transparent,false);assert.equal(chair.depthWrite,true);
  assert.equal(chair.uniforms.cellEnvironment.value,cube);
  assert.equal(call({family:'a_alpha_emis_full'},null).defines.AK_CELL_LAMP,1);
  assert.equal(call({family:'a_alpha_bump',normal:'x'},null),undefined);
  lights.set(null);assert.equal(call(data,spec),undefined);
});

test('clamped pigment does not change a repeating sampler with the same key',async()=>{
  const bytes=Buffer.alloc(132);
  bytes.write('DDS ');
  for(const [i,n] of [[4,124],[8,8],[12,1],[16,1],[20,4],[28,1],[76,32],
    [80,65],[88,32],[92,0xff0000],[96,0xff00],[100,0xff],[104,0xff000000]])bytes.writeUInt32LE(n,i);
  const cache=textureCache(T,async()=>bytes,true,1),owner={},second={};
  const repeat=await cache.propTexture('a',1,owner);
  const clamp=await cache.propTexture('a',1,owner,false,'clampU');
  assert.notEqual(repeat,clamp);assert.equal(repeat.wrapS,T.RepeatWrapping);
  assert.equal(clamp.wrapS,T.ClampToEdgeWrapping);assert.equal(clamp.wrapT,T.RepeatWrapping);
  assert.equal(await cache.propTexture('a',1,second,false,'clampU'),clamp);
  assert.equal(await cache.propTexture('a',1,owner,'sector'),null);
  let freed=0;clamp.addEventListener('dispose',()=>freed++);
  cache.releaseProps(owner);await Promise.resolve();assert.equal(freed,0);
  cache.releaseProps(second);await Promise.resolve();assert.equal(freed,1);
  cache.dispose();
});

test('local terminal faces add RGB with black fog and preserve depth and framebuffer alpha',()=>{
  const path='appearance/frn_all_data_terminal_wall_s2.apt';
  assert.equal(sectorPath('sector:'+path),path);
  assert.equal(sectorPath(path),undefined);
  assert.equal(sectorSubset(path,Buffer.alloc(1),assert.fail,assert.fail,'shader/other.sht'),undefined);
  const geo=new T.BufferGeometry();
  geo.setIndex([0,1,2]);
  geo.setAttribute('normal',new T.BufferAttribute(new Float32Array(9),3));
  geo.setAttribute('uv',new T.BufferAttribute(new Float32Array(6),2));
  const lights=createOriginalActorLighting(T,true),paint=new T.Texture();
  const call=()=>lights.sector({family:'a_emisadd'},paint,null,null,null,geo);
  assert.equal(call(),undefined);
  assert(lights.set({...room,fog:{enabled:true,color:[.2,.2,.3],density:.009}}));
  const m=call();
  assert.equal(m.blending,T.CustomBlending);
  assert.equal(m.blendSrc,T.OneFactor);
  assert.equal(m.blendDst,T.OneFactor);
  assert.equal(m.blendSrcAlpha,T.ZeroFactor);
  assert.equal(m.blendDstAlpha,T.OneFactor);
  assert(m.depthTest && !m.depthWrite && m.transparent);
  assert.equal(m.side,T.FrontSide);
  assert.equal(m.uniforms.roomFogDensity.value,.009);
  assert.match(m.fragmentShader,/texture2D\(mainSheet,tc\).rgb\*visibility/);
  assert.doesNotMatch(m.fragmentShader,/discard|\.a\b|roomFogTint/);
  assert.equal(lights.sector({family:'a_emisadd'},paint,null,paint,null,geo),undefined);
  paint.colorSpace=T.SRGBColorSpace;
  assert.equal(call(),undefined);
  m.dispose();geo.dispose();paint.dispose();
});

test('the four-set prop keeps signed coordinates, reflected DOT3, and rejects singular frames',()=>{
  const path='appearance/thm_dant_jedi_temple_pillar.apt';
  assert.equal(sectorPath('sector:'+path),path);
  assert.equal(sectorPath('sector:'+path.replace('.apt','_base.apt')),undefined);
  const v=Buffer.alloc(72);
  [1,2,3,0,0,1,.5,.75,4,5,-6,7,8,9,4.88e-7,0,0,-1].forEach((x,i)=>v.writeFloatLE(x,4*i));
  const call=()=>layeredFrame(v,1,0x355505);
  const {uv,basis}=call();
  assert.deepEqual(Buffer.from(uv,'base64'),v.subarray(32,56));
  assert.deepEqual([...Buffer.from(basis,'base64')],[0,0,129,127,0,0,127]);
  assert.equal(layeredFrame(v,1,0xd205),undefined);
  assert.equal(layeredFrame(v,2,0x355505),undefined);
  for(const [offset,value]of [[56,0],[64,1],[68,.5],[24,NaN],[36,Infinity],[52,-Infinity]]){
    const old=v.readFloatLE(offset);
    v.writeFloatLE(value,offset);assert.equal(call(),undefined);v.writeFloatLE(old,offset);
  }
});

test('opaque sector blend requires all four UV sets and distinct raw layers in an active HD cell',()=>{
  const geo=new T.BufferGeometry();geo.setIndex([0,1,2]);
  for(const [k,n]of [['position',3],['normal',3],['tangent',4],['uv',2]])
    geo.setAttribute(k,new T.BufferAttribute(new Float32Array(3*n),n));
  const hd=createOriginalActorLighting(T,true),original=createOriginalActorLighting(T,false);
  assert.equal(original.sector,undefined);
  const maps=Array.from({length:5},()=>new T.Texture());
  const uv=Buffer.from(new Float32Array([1,-2,3,4,5,6,11,12,13,14,15,16,21,22,23,24,25,26]).buffer).toString('base64');
  const s={family:'a_2blend_dirt_bump',uv,normal:'normal'};
  const run=(data=s,layers=maps.slice(2))=>hd.sector(data,maps[0],maps[1],null,null,geo,layers);
  assert.equal(run(),undefined);assert(hd.set(room));
  for(const corrupt of ['?',uv.slice(1),Buffer.alloc(72,255).toString('base64')])
    assert.equal(run({...s,uv:corrupt}),undefined);
  for(const layers of [[],[null,...maps.slice(3)],maps.slice(1,4)])assert.equal(run(s,layers),undefined);
  maps[3].colorSpace=T.SRGBColorSpace;assert.equal(run(),undefined);maps[3].colorSpace=T.NoColorSpace;
  assert(!geo.hasAttribute('secondMask'));
  const m=run();
  assert.equal(m.transparent,false);assert.equal(m.depthWrite,true);assert.equal(m.side,T.FrontSide);
  assert.equal(m.defines.AK_SPEC,0);
  assert.equal(geo.attributes.secondMask.getY(0),-2);
  assert.equal(geo.attributes.secondMask.getZ(1),13);
  assert.equal(geo.attributes.dirtCoord.getY(2),26);
  for(const [i,name]of ['mainSheet','normalSheet','secondSheet','maskSheet','dirtSheet'].entries())
    assert.equal(m.uniforms[name].value,maps[i]);
  assert.match(m.fragmentShader,/texture2D\(maskSheet,uvSecondMask.zw\).a/);
  assert.match(m.fragmentShader,/mix\(b,a,weight\)\*texture2D\(dirtSheet,uvDirt\).rgb/);
  assert.match(m.fragmentShader,/texture2D\(normalSheet,tc\)/);
  hd.set(null);assert.equal(run(),undefined);
  m.dispose();geo.dispose();for(const map of maps)map.dispose();
});

test('room diffuse subsets require the original normal and the exact mask semantics',()=>{
  const h=createOriginalActorLighting(T,true);
  const paint=new T.Texture(),normal=new T.Texture();
  const geo=new T.BufferGeometry();
  geo.setAttribute('normal',new T.Float32BufferAttribute([0,0,1],3));
  const simple={family:'a_simple',emission:[1,1,1]};
  const relief={family:'a_specmap_bump',normal:'relief',power:20,shine:[.3,.4,.5]};
  const run=(data,texture=null,spec=null)=>h.sector(data,paint,texture,spec,null,geo);
  assert.equal(run(simple),undefined);
  assert(h.set(room));
  assert.equal(run({...simple,emission:null}),undefined);
  assert.equal(run(simple,normal),undefined);
  const base=run(simple);
  assert.equal(base.defines.AK_SPEC,0);
  assert.equal(base.defines.AK_PLAIN_SPEC,1);
  assert.deepEqual(base.uniforms.actorEmission.value.toArray(),simple.emission);
  assert.equal(run(relief,normal),undefined);
  geo.setAttribute('tangent',new T.Float32BufferAttribute([0,1,0,1],4));
  assert.equal(run(simple),undefined);
  assert.equal(run(relief),undefined);
  assert.equal(run(relief,paint),undefined);
  assert.equal(run(relief,normal,paint),undefined);
  assert.equal(run({...relief,power:0},normal),undefined);
  assert.equal(run({...relief,shine:[0,0,NaN]},normal),undefined);
  assert.equal(run({...relief,spec:'other'},normal),undefined);
  normal.colorSpace=T.SRGBColorSpace;assert.equal(run(relief,normal),undefined);
  normal.colorSpace=T.NoColorSpace;
  const m=run(relief,normal);
  assert.equal(m.defines.AK_SPEC,1);
  assert.equal(m.defines.AK_AUTHORED_PROP,1);
  assert.equal(m.defines.AK_CELL_LINEAR,undefined);
  assert.equal(base.defines.AK_CELL_LINEAR,1);
  assert.equal(base.defines.AK_AUTHORED_PROP,undefined);
  assert.match(m.fragmentShader,/value=paint.rgb\*hue\*diffuse;/);
  assert.equal(m.uniforms.mainSheet.value,paint);
  assert.equal(m.uniforms.normalSheet.value,normal);
  assert.equal(m.uniforms.specSheet,undefined);
  assert.equal(m.uniforms.roomAmbient,base.uniforms.roomAmbient);
  assert.deepEqual(m.uniforms.actorShine.value.toArray(),relief.shine);
  assert.equal(m.uniforms.actorPower.value,20);
  assert.equal(m.transparent,false);assert.equal(m.depthWrite,true);
  h.set(null);assert.equal(run(relief,normal),undefined);
  base.dispose();m.dispose();normal.dispose();paint.dispose();geo.dispose();
});

test('opaque static emission reads NRML alpha with the right wrap, preserving MAIN gloss and MATL',()=>{
  const geo=new T.BufferGeometry();geo.setIndex([0,1,2]);
  for(const [k,n]of [['position',3],['normal',3],['tangent',4],['uv',2]])
    geo.setAttribute(k,new T.BufferAttribute(new Float32Array(3*n),n));
  const hd=createOriginalActorLighting(T,true);
  assert.equal(createOriginalActorLighting(T,false).sector,undefined);
  const normal=new T.Texture(),paint=new T.Texture();
  const config={family:'a_specmap_bump_emismap',normal:'n',power:50,shine:[.75214,.75214,.75214]};
  const take=(s=config,map=normal,extra)=>hd.sector(s,paint,map,null,null,geo,extra);
  assert.equal(take(),undefined);
  assert(hd.set(room));
  for(const normalClamp of [false,true]){
    const s={...config,normalClamp};
    normal.wrapS=normal.wrapT=normalClamp?T.RepeatWrapping:T.ClampToEdgeWrapping;
    assert.equal(take(s),undefined);
    normal.wrapS=normal.wrapT=normalClamp?T.ClampToEdgeWrapping:T.RepeatWrapping;
    const m=take(s);
    assert(m.depthWrite && !m.transparent && m.side===T.FrontSide);
    assert.equal(m.defines.AK_SPEC,1);
    assert.equal(m.defines.AK_CELL_EMISSION_MAP,1);
    assert.equal(m.uniforms.normalSheet.value,normal);
    assert.equal(m.uniforms.mainSheet.value,paint);
    assert.equal(m.uniforms.actorPower.value,50);
    assert.deepEqual(m.uniforms.actorShine.value.toArray(),config.shine);
    assert.match(m.fragmentShader,/fillLight\+vec3\(data\.a\)\+max/);
    assert.match(m.fragmentShader,/float mask=paint\.a/);
    assert.equal(take(s,null),undefined);
    assert.equal(take(s,paint),undefined);
    assert.equal(take(s,normal,[]),undefined);
    assert.equal(take({...s,power:NaN}),undefined);
    const ordinary=take({...s,family:'a_specmap_bump'});
    assert(!ordinary.defines.AK_CELL_EMISSION_MAP);
    assert(!ordinary.fragmentShader.includes('fillLight+vec3(data.a)'));
    m.dispose();ordinary.dispose();
  }
});
