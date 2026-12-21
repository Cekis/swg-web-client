import {createHash} from 'node:crypto';
import {chunks} from './iff.js';
import {paletteColor} from './characters.js';

const digest=b=>b && createHash('sha256').update(b).digest('hex');
const text=b=>b.toString('latin1').split('\0')[0].replaceAll('\\','/').toLowerCase();
export function fixturePath(name){
  if(name==='fixture:appearance/mesh/frst_fltg_lillypad1.msh')return name.slice(8);
  return /^fixture:appearance\/mesh\/[a-z0-9_]+_l\d\.msh$/.test(name)?name.slice(8):undefined;
}

// First eligible desktop pass of the historical fixture effects.
// Hash the small effect, not a path or an edition-independent placeholder.
const identities=new Map([
  ['a_alpha','4b89d12098adb63f9582aee765d80400dc81a824a32da1c6f127481452385f58'],
  ['a_alpha_envmask_spec_collide','2203121e17a193bd245a72d11e9fa0a395a390349de331ac4845bd6085ec2998'],
  ['a_detail_bump','77e5d3e282186ed6cf511aa84ff942dbd5a632c89de191cd3ce91231e043a66a'],
  ['a_detail_specmap','190e1165af6d02a7edc77327f01c13441a21c36b955a1c85a032a33abc50fd6b'],
  ['a_emis_full','ed7d095f8d6659743fc8adfac410c58a32d38f4ecc7fe84530897f6ebde936f9'],
  ['a_emismap','137b49f556df06aad4dcc510dc46d8bbca723ee8bf5100c81e9f9698c1b113cf'],
  ['a_emismap_bump','e9bb0a6bdf82dd23f1a377048b353d3899a8ef0661ccfa88947501a9aa2a9d12'],
  ['a_envmask_specmap','b0dd6472453c03920a7b91155877d2ad99c7fb47fff5a4f14e1b44dfd1dd6daf'],
  ['a_punchout','2a98670f85924ec32877f9b3b51576ee49642a2602de8cf08d6122bec5c98fdc'],
  ['a_simple','883d8493d89906f620e849da19922a716380cd1673d45e8638b9c82c1e9c0bfc'],
  ['a_simple_bump','0feb10ed0551a6fe5b23f64d242f426a15e71a7ad6aff97e13f347fa88d0b70c'],
  ['a_simple_bump_decal','fce97cd49d74ab1583976c6a8965eac8f2424d6a6407febb7211966115cb7c4b'],
  ['a_specmap','8cda0bc8fc25d4950003eb8272ddcb52bea21262507c395d3ed375ad4d941496'],
  ['a_specmap_bump','04bf768b2ae4171ab91284edc28029043a6c27b3427c8149cb0b692666c4945c'],
  ['h_color2','78487d1a93a424b4113953e32cb97b1772b7a9d8a42d1df181457662b0e3af70'],
  ['h_color2_bump','c17e3ebb8e935cf18d78f7ea105abe0f2610780e929d6471055dd8d279801c67'],
  ['h_color2_envmask_specmap','dd74cd491f248293fa93167a29adb6cfe5aae38bf6539b81577de78a75833b2e'],
  ['h_color2_specmap_bump','882ae2aba97676d2f87ff43450499ef96eef3611d0b672165db3681199d42ea8'],
]);

// The remaster supplies authored tangent frames on fixture vegetation
// and extractors. These effects do not belong to the historical route.
const additionalHD=new Map([
  ['w2_c_simple_bump','cad5384ebeae8c10e1e4f3fa6c380c763cc3f8ec69622871119a51f7bc61652f'],
  ['c_simple','b261443d2ce9dcdfdee7fef062e584ffb6cbcf5f67023f38b13d6b8e9fe87a7a'],
  ['a_spec','fb01907ad7993ead874a0b6ed7abc6038d9f2736d07ae88abae89ca4f35cdc56'],
  ['a_alpha_bump','eadf2f0c516ee0308401bc80b8f747d5a4ca6d89871998d6f82b84794f8402f9'],
  ['a_punchout_bump','cdca22f339761efe95a4864ff3e2b68ca1a4b9a471659faa23832225f681b67d'],
  ['a_specmap_bump_detail','a815393f1ac862782fbe75192d670dc1d11e607d273c1b9db1d8c164a60288c5'],
]);

// Only the twelve verified HD house trims using this exact legacy template have
// measured FLOAT2 UV1 bound as DOT3. Never reinterpret other tangent sets.
const hdTrimStreams=new Set([
  '5a4c1228a3894b06b960d73f7cb7cb99ca718801bc53a96ac68bb6acca4c9074',
  '5c87f4759eb8da02c3799e2fa16b565b7d6eacb00df05188b09c1d11b534ae89',
  '68aa48989f6bd1996c5ad2e786e52f65245c639ff71df54632207aa4a33710af',
  '9193ccfbacb23eedc36a9a2dac95ad8e97c6e0bdf109c068e39b4283361aa685',
  'c7b939d8faf3a041f832723838428d29c1e760ce0af33594286be63c5e259f9f',
  '3f544a6580c01f67a64187a0f4b8e0ffcb433031f4fb6caaef97c7dc1ab2a6c1',
  '483acca5a66d4577eb3f21dc5202cb53647ec5ecec92a36a53f6d5da0c23e47f',
  '9dde3cd563654f61cfd7e1233c48798f5ab78eec4e0b3328d88b4609f78730b6',
  'a6b7128c42bedba0fd745da0a9b89bb8103ba22ce114b78af6bdb4f0b7a438a8',
  'a9bf098dff0566a517e6c2b34484a790b9012649c723465663912458e0ac340e',
  'ae1121a52ea443fbd9bbd80453216fd2d7cfd49b81c9948c8db4bd7e919a5a5c',
  'b89b12c9c53b193ad2faa04f7a9cf901c5986be39e358fec6e22f439526130db',
]);

function inspect(shader,read,hd){
  let tag,material,slot,effect;
  const maps={},uv={},colors={NIAM:0xffffff,BEUH:0xffffff};
  chunks(shader,(t,b,p,form)=>{
    if(form)return;
    if(t==='TAG ' && p.includes('MATS'))tag=b.toString('ascii',0,4);
    if(t==='MATL' && p.includes('MATS')){
      if(material||tag!=='NIAM'||b.length!==68)throw Error('Material');
      material=Array.from({length:17},(_,i)=>b.readFloatLE(4*i));
    }
    if(p.includes('TXM ')){
      if(t==='DATA')slot=b.toString('ascii',0,4);
      if(t==='NAME'){
        if(!slot||maps[slot])throw Error('Texture');
        const path=text(b);
        if(!/^texture\/[a-z0-9_]+\.dds$/.test(path))throw Error('Path');
        maps[slot]=path;slot=undefined;
      }
    }else if(t==='NAME' && p.at(-2)==='SSHT'){
      if(effect)throw Error('Effect');
      effect=text(b);
    }
    if(p.at(-1)==='TCSS'){
      if(b.length%5)throw Error('UV');
      for(let i=0;i<b.length;i+=5){
        const key=b.toString('ascii',i,i+4);
        if(key in uv)throw Error('Repeated UV');
        uv[key]=b[i+4];
      }
    }
    if(p.at(-1)==='TFNS'){
      if(b.length%8)throw Error('Colors');
      for(let i=0;i<b.length;i+=8){
        const key=b.toString('ascii',i,i+4);
        if(key in colors)colors[key]=b.readUInt32LE(i+4)&0xffffff;
      }
    }
    if(t==='PAL ' && p.at(-1)==='TFAC'){
      const pos=b.indexOf(0);
      if(pos<0||pos+11>b.length)throw Error('Palette');
      const key=b.toString('ascii',pos+2,pos+6),file=text(b.subarray(pos+6));
      if(!(key in colors)||!/^palette\/[a-z0-9_]+\.pal$/.test(file))throw Error('Palette path');
      const rgb=paletteColor(read(file),b.readInt32LE(b.length-4));
      if(rgb==null)throw Error('Palette index');
      colors[key]=rgb;
    }
  });
  const family=/^effect\/([a-z0-9_]+)\.eft$/.exec(effect)?.[1];
  const hash=identities.get(family)??(hd===true&&additionalHD.get(family));
  if(!hash||digest(read(effect))!==hash||
     !maps.NIAM||uv.NIAM!==0||!material?.every(Number.isFinite))return;
  return {maps,uv,material,colors,family};
}

// Both passes sample MAIN on UV0. The pinned effects decide whether the
// reference means a binary mask or source alpha with depth writes disabled.
function coverage(shader,read,hd,blend){
  if(hd!==true || !Buffer.isBuffer(shader) || !shader.includes(blend?'a_alpha':'a_punchout') ||
      shader.toString('ascii',8,12)!=='SSHT' || shader.readUInt32BE(4)!==shader.length-8)return;
  try{
    const s=inspect(shader,read,true);
    const family=blend?'a_alpha':'a_punchout';
    const bump=s?.family===family+'_bump';
    if(!s || (!bump&&s.family!==family) ||
       Object.keys(s.maps).length!==(bump?2:1) || Object.keys(s.uv).length!==(bump?3:1) ||
       (bump&&(!s.maps.LMRN || s.maps.LMRN===s.maps.NIAM || s.uv.LMRN!==0 || s.uv['3TOD']!==1)))return;
    let ref,sampler;
    const tags=new Set();
    chunks(shader,(tag,b,p,form)=>{
      if(form)return;
      if(p.at(-1)==='ARVS'){
        if(ref || tag!=='0000' || b.length!==5 || b.toString('latin1',0,4)!=='NIAM')throw Error('Alpha reference');
        ref=b;
      }
      if(tag==='DATA' && p.includes('TXM ')){
        const key=b.toString('latin1',0,4);
        if(tags.has(key)||!s.maps[key]||p.at(-1)!=='0001'||b.length!==11||b[4]||
           (b[5]!==0&&b[5]!==2)||(b[6]!==0&&b[6]!==2)||b.readUInt32LE(7)!==0x02020200 ||
           (sampler && !b.subarray(4).equals(sampler)))throw Error('Addressing');
        sampler=b.subarray(4);
        tags.add(key);
      }
    });
    if(ref?.[4]!==(blend?1:128) || tags.size!==Object.keys(s.maps).length || !tags.has('NIAM'))return;
    const clamp=sampler[1] ? (sampler[2]?'clampUV':'clampU') : sampler[2]?'clampV':false;
    return {family:s.family,main:s.maps.NIAM,alpha:ref[4],clamp};
  }catch{ return; }
}

export function originalPunchout(shader,read,hd){
  return coverage(shader,read,hd,false);
}

// Keep this opt-in to verified static appearances. A matching DDS name
// alone does not imply that a shader samples its alpha as coverage.
const exteriorSheets=new Map([
  ['appearance/mun_nboo_bank_s01.apt',['texture/thed_ivy_a4.dds',0x1105]],
  ['appearance/thm_nboo_block_bldg_32x16_s01.apt',['texture/thed_ivy_a4.dds',0xd205]],
  ['appearance/ply_all_house_lg_window_s02_hue_r0.apt',['texture/ply_window_house_window.dds',0x15305]]
]);
export function exteriorAlpha(source,main,flags,shader,read,hd){
  const layout=exteriorSheets.get(source);
  if(hd!==true || !layout || layout[0]!==main || layout[1]!==flags)return false;
  const pass=coverage(shader,read,true,true);
  return !!pass && pass.main===main && !pass.clamp &&
    pass.family===(flags===0xd205?'a_alpha_bump':'a_alpha');
}

// The static exterior preview has no field ramp. Retain the same material
// and DOT3 inputs for the two measured window families under scene lights.
const windows=new Map([
  ['appearance/thm_nboo_thed_imprv_building_s10.apt',
    ['shader/thed_red_window_ae9.sht',0x1105,'d699de348f19dc1dedc5dc22778dba11c8d69687d092a7b67ee051f8075469e9']],
  ['appearance/thm_nboo_block_bldg_32x16_s01.apt',
    ['shader/thed_palace_window_a3_aeb14.sht',0xd205,'d54d5439f64489e6c415f7600fc2949c9ba823f5a41b07ae74a03d4562884c58']]
]);
export function exteriorWindowSurface(source,name,vertices,count,flags,read,register){
  const slot=windows.get(source);
  if(!slot || slot[0]!==name || slot[1]!==flags)return;
  const shader=read(name);
  if(!Buffer.isBuffer(shader) || digest(shader)!==slot[2])return;
  const part=originalFixtureSurface(shader,vertices,count,flags,read,register,true);
  const f=part?.fixture;
  if(!part?.texture || !f || f.family!==(flags===0xd205?'a_emismap_bump':'a_emismap') ||
     f.bump!==!!f.normal || f.normal===part.texture)return;
  return {exteriorWindow:{frame:f.frame,family:f.family,normal:f.normal}};
}

// The four numeric sheet roles follow LeafTransmission::upload, plus opaque
// wood. This selector only runs for server-registered HD tree: appearances.
const treeSlots=new Map();
function sheetPairs(names,kind,bump){
  for(const name of names)treeSlots.set(bump?'shader/w2a_'+name+'_aa7_ab_t1.sht':'shader/'+name+'_aa7.sht',
    {name,kind,family:bump?'a_alpha_bump':'a_alpha'});
}
sheetPairs(['decd_maple_leaves_open','decd_maple_leaves_open2','decd_mkpod_leaves','nboo_decd_cambylictusleaves','nboo_decd_cambylictusleaves_a1'],0,true);
sheetPairs(['nboo_decd_cambylictusleaves','nboo_decd_cambylictusleaves_a1'],0,false);
sheetPairs(['decd_dogwoodbranches','decd_dogwoodbranches_a1','decd_maplebranches','decd_maplebranches_a1','decd_mkpod_branch'],1,true);
sheetPairs(['pak_decd_mkpodtree_l2'],2,false);
sheetPairs(['decd_maple_sparse_a1_spr','decd_maple_sparse_spr'],3,true);
for(const name of [
  'decd_dogwoodbark',
  'decd_maplebark',
  'decd_mkpod_bark',
  'decd_stumpcap',
  'decd_stumpinsidebark',
  'nboo_cambylictusbark',
  'nboo_cambylictusroots',
  'nboo_cambylictusroots_a1'
])treeSlots.set('shader/w2_'+name+'_as8.sht',{name,kind:4,family:'a_simple_bump'});

for(const name of ['nboo_cambylictusbark','pak_decd_mkpodtree_l2','decd_dogwoodbark',
  'decd_maplebark','decd_stumpcap','decd_stumpinsidebark']){
  treeSlots.set('shader/'+name+'_as8.sht',{name,kind:4,family:'a_simple'});
}

// Release v2.8 uses the W4 sheet for both the L0 and L3 stump.
treeSlots.set('shader/w3_w4_decd_dogwoodstump_l0.sht',{
  name:'w4_decd_dogwoodstump_l0_d',normal:'w4_decd_dogwoodstump_l0_n',
  kind:4,family:'a_simple_bump'
});

// Same sheet kinds as native LeafTransmission. These operator trees
// share a texture across opaque trunk and alpha subsets at distant LOD.
const windswept=['decd_windswept_leaf2','decd_windswept_leaf5'];
sheetPairs(windswept,0,true);
sheetPairs(windswept,0,false);
sheetPairs(['decd_windswept_branch3','decd_windswept_branch4','decd_windswept_branch5'],1,true);
sheetPairs(['decd_dogwoodbranches','decd_maplebranches'],1,false);
sheetPairs(['pak_decd_windswept_l2'],2,false);
treeSlots.set('shader/w2_decd_windswept_bark_as8.sht',
  {name:'decd_windswept_bark',kind:4,family:'a_simple_bump'});
treeSlots.set('shader/pak_decd_windswept_l2_as8.sht',
  {name:'pak_decd_windswept_l2',kind:4,family:'a_simple'});

// The native outdoor roster also holds solid rocks. The four measured
// W4 templates use UV0 for both sheets and the UV1 tangent for DOT3.
for(const size of ['lg','m','m_a1','sm']){
  const stem='w4_rock_endr_mossyrock_'+size+'_l0';
  treeSlots.set('shader/w3_'+stem+'.sht',
    {name:stem+'_d',normal:stem+'_n',solid:true,family:'a_simple_bump'});
}

function validTree(slot,state){
  const {maps,uv,family}=state;
  const bump=family.endsWith('_bump');
  if(slot.family!==family||maps.NIAM!=='texture/'+slot.name+'.dds'||
     Object.keys(maps).length!==(bump?2:1))return false;
  return !bump||maps.LMRN==='texture/'+(slot.normal??slot.name+'_w2n')+'.dds'&&uv.LMRN===0&&uv['3TOD']===1;
}

// An optional map is a companion of MAIN, never an independent filename
// supplied by a client. The caller authenticates the pack and the exact member.
// Keep the authored DETAIL UV and reject the old DOT3/DETA alias here, even
// when the base renderer can reconstruct a usable frame for that mesh.
export function opaqueCompanionPath({maps,uv,family,material},tree,flags){
  if(tree && (tree.solid||tree.kind!==4))return;
  const detail=family==='a_detail_bump';
  if(!detail&&family!=='a_simple_bump')return;
  if(!/^texture\/[a-z0-9_]+\.dds$/.test(maps.NIAM)||uv.NIAM!==0||uv.LMRN!==0||
     (detail&&(!maps.ATED||uv.ATED!==1)))return;
  if(uv['3TOD']!==(detail?2:1)||Object.keys(maps).length!==(detail?3:2)||
     (flags!==(detail?0x35305:0xd205)&&!(tree&&flags===0xd20d))||
     material.slice(9,12).some(n=>n!==0))return;
  const stem=maps.NIAM.slice(8,-4);
  if(stem.startsWith('w4_rock_endr_mossyrock_'))return;
  const normal=maps.LMRN;
  if(normal!=='texture/'+stem+'_n.dds'&&normal!=='texture/'+stem+'_w2n.dds'&&
     !(stem.endsWith('_d')&&normal==='texture/'+stem.slice(0,-2)+'_n.dds'))return;
  return 'texture/pbr/orm/'+stem+'_orm.dds';
}

export function originalFixtureSurface(shader,vertices,count,flags,read,register,hd=false,treeName,verifiedCompanion){
  const tree=hd===true && treeSlots.get(treeName);
  if(treeName!==undefined && !tree)return;
  if(tree?.solid && flags!==0xd205)return;
  if(tree&&!([0x1105,0x110d,0xd205,0xd20d].includes(flags)))return;
  if(!Buffer.isBuffer(shader)||!Buffer.isBuffer(vertices)||!Number.isInteger(count)||count<1||count>65535)return;
  const stride={0x1105:32,0x110d:36,0x5205:40,0xd205:48,0xd20d:52,0x35305:56}[flags];
  if(!stride||vertices.length!==count*stride)return;
  try{
    const state=inspect(shader,read,hd);
    if(!state||(tree&&!validTree(tree,state)))return;
    const {family,maps,uv,material,colors}=state;
    const bump=family.includes('_bump'),detail=family.includes('_detail');
    const baked=family==='w2_c_simple_bump'||family==='c_simple';
    // The roots and broad maple leaves store COLOR0 before UV0. The
    // a_* vertex program ignores that field, unlike w2_c_simple_bump.
    const coloredTree=tree&&bump&&flags===0xd20d;
    if(flags===0xd20d&&!coloredTree&&family!=='w2_c_simple_bump')return;
    if(baked){
      if(flags!==(bump?0xd20d:0x110d)||(bump&&uv['3TOD']!==1))return;
    }else if(family==='a_spec'){
      if(flags!==0x1105)return;
    }else if(additionalHD.has(family)){
      if((!coloredTree&&flags!==(detail?0x35305:0xd205))||uv['3TOD']!==(detail?2:1))return;
    }
    const decal=family==='a_simple_bump_decal';
    const needsSpec=['a_detail_specmap','a_specmap','a_envmask_specmap'].includes(family);
    const reflection=family.includes('_envmask'),needsMask=reflection&&!needsSpec;
    if(bump && (!maps.LMRN||uv.LMRN!==0||!(flags===0xd205||flags===0x35305||flags===0xd20d)))return;
    if(detail && (!maps.ATED||uv.ATED!==1||!(flags===0x5205||flags===0x35305)))return;
    if(decal && (!maps.LACD||uv.LACD!==0))return;
    if(needsSpec && (!maps.CEPS||(uv.CEPS??0)!==0))return;
    if(reflection && (!maps.MVNE||(needsMask&&!maps.KSAM)))return;
    // StaticShaderTemplate fixes a DOT3 slot colliding with DETA on old brick.
    // One stock trim has UV1 mapped as DOT3 without this collision. A D3D9
    // FLOAT2 read as a float4 supplies (u,v,0,1), not the unused final stream.
    let set=uv['3TOD'];
    if(bump && detail && set===uv.ATED)set=2;
    const trim=bump && set===1 && flags===0x35305;
    if(trim){
      const id=digest(vertices);
      if(family!=='h_color2_bump')return;
      if(id!=='c6798af7ff68bc8b264f2e62b820ff4a6ec8b0bf890c3a82bcaa81ca529235fb'&&
          !(hd===true&&hdTrimStreams.has(id)&&digest(shader)===
            '3c16d67ea8006f6a15db708599935df8b9b321f649c0db4aa5a1f7140cc63810'))return;
    }
    if(bump&&!trim&&set!==(flags===0x35305?2:1))return;
    let path=hd===true&&typeof verifiedCompanion==='function'&&opaqueCompanionPath(state,tree,flags);
    const size=3+(bump?4:0)+(detail?2:0)+(baked?3:0),stream=Buffer.alloc(count*size*4);
    for(let i=0;i<count;i++){
      const at=i*stride,readFloat=j=>vertices.readFloatLE(at+j);
      const frame=[readFloat(12),readFloat(16),-readFloat(20)];
      if(!(Math.abs(Math.hypot(...frame)-1)<.05))return;
      if(bump){
        const x=readFloat(stride-16),y=readFloat(stride-12),z=readFloat(stride-8),w=readFloat(stride-4);
        const length=Math.hypot(x,y,z);
        if(!trim && (Math.abs(w)!==1||!(Math.abs(length-1)<.05||length<1e-5)))return;
        // Legacy meshes permit zero tangents. Keep the old shader for those.
        if(path&&(length<.95||Math.abs(x*frame[0]+y*frame[1]-z*frame[2])>.05))path=undefined;
        if(trim)frame.push(readFloat(32),readFloat(36),0,-1);
        else frame.push(x,y,-z,-w);
      }
      if(detail)frame.push(readFloat(32),readFloat(36));
      // D3DCOLOR is BGRA in memory. Both vertex programs add these
      // values to the light accumulators without sRGB conversion.
      if(baked)frame.push(vertices[at+26]/255,vertices[at+25]/255,vertices[at+24]/255);
      if(!frame.every(Number.isFinite))return;
      frame.forEach((x,j)=>stream.writeFloatLE(x,4*(i*size+j)));
    }
    const texture=register(maps.NIAM);
    const fixture={family,bump,detail,frame:stream.toString('base64'),
      emission:material.slice(9,12),shine:material.slice(13,16),power:material[16]};
    if(bump)fixture.normal=register(maps.LMRN);
    if(detail||decal)fixture.layer=register(detail?maps.ATED:maps.LACD);
    if(needsSpec||needsMask)fixture.gloss=register(needsMask?maps.KSAM:maps.CEPS);
    if(family.startsWith('h_'))fixture.hue=[colors.NIAM,colors.BEUH];
    if(path&&texture&&fixture.normal&&(!detail||fixture.layer)){
      try{
        const key=verifiedCompanion(path);
        if(typeof key==='string'&&/^[0-9a-f]{24}$/.test(key)&&
           ![texture,fixture.normal,fixture.layer].includes(key))fixture.opaqueORM=key;
      }catch{ /* A missing or rejected optional sheet must not lose the material. */ }
    }
    if(tree){
      if(!texture||(bump&&!fixture.normal))return;
      // Use the solid material and its original frame, never leaf lighting.
      // These three approved UV0 bark/roots passes pair a 1K×2K MAIN
      // and companion with an authored 512×1024 W2 normal. No alpha card
      // or fixture using a similarly named texture may opt in by dimensions.
      if(fixture.opaqueORM && tree.kind===4 && family==='a_simple_bump' &&
         /^nboo_cambylictus(?:bark|roots(?:_a1)?)$/.test(tree.name))fixture.halfNormal=true;
      if(tree.solid)return {texture,fixture,foliage:false,blend:false,cutout:false};
      return {texture,blend:tree.kind!==4,cutout:false,canopy:{...fixture,kind:tree.kind}};
    }
    return {texture,fixture};
  }catch{return;}
}
