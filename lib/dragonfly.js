// Deliberately narrow. Only the recorded PEFT revision, its SAT, the
// original mesh, skeleton, logical animation and authored flight clip.
import {createHash} from 'node:crypto';
import {chunks} from './iff.js';
export const emitter='appearance/pt_flocking_dragonfly_01.prt';
const fingerprint=b=>b&&createHash('sha256').update(b).digest('hex');
export function emitterProfile(bytes){
  if(fingerprint(bytes)!=='3fc9877f7f5515e197fb4e30c1688bad3a7c24951c785fe79cd89d2642c51369')return;
  // ParticleEmitterDescription::load_0012. The only supported shape
  // is ED_omni, circle, world-space snap on spawn, air, soft box.
  const waves=[],mesh=[];
  let cfg,template;
  const base='PEFT/0001/EMGP/0001/EMTR/0012';
  chunks(bytes,(tag,b,path,form)=>{
    if(form)return;
    const group=path.join('/');
    if(tag==='0001'&&(group===base+'/WVFM'||group===base+'/PTMH/WVFM')){
      const values=Array.from({length:b.readInt32LE(8)},(_,i)=>
        [0,4,8,12].map(d=>b.readFloatLE(12+16*i+d)));
      (group===base+'/WVFM'?waves:mesh).push(values);
    }
    if(group===base&&tag==='0000')cfg=b.subarray(b.indexOf(0)+1);
    if(group===base+'/PTMH'&&tag==='0000')template=b.toString('ascii',0,b.indexOf(0));
  });
  if(!cfg||waves.length!==16||mesh.length!==4||template!=='appearance/pt_ambient_dragonfly_01.sat')return;
  // Packed fields before the NUL-terminated sound path occupy 48 bytes.
  const offset=cfg.indexOf(0,48)+1;
  const f=at=>cfg.readFloatLE(offset+at);
  return {height:waves[1][0][1],shape:waves[7][0][1],rate:waves[9][0][1],
    speed:waves[10][0].slice(1),life:waves[14][0].slice(1),size:mesh[0],
    period:cfg.readFloatLE(13),limit:cfg.readFloatLE(21),
    distance:f(39),alignment:f(43),cohesion:f(47),repulsion:f(51),
    width:f(55),ceiling:f(59),snap:f(85)};
}

// Each expected frame originates from the operator's sealed survey. Paths
// remain on the server. Reject missing HD mesh overrides in the HD edition.
const signatures={
  "appearance/pt_flocking_dragonfly_01.prt": [
    "data_other_00.tre",
    2260,
    "3fc9877f7f5515e197fb4e30c1688bad3a7c24951c785fe79cd89d2642c51369"
  ],
  "appearance/pt_ambient_dragonfly_01.sat": [
    "data_other_00.tre",
    220,
    "7558309efb5f5b710064aa403ff06ab1fd546c97b0d8037eae841bc8a7b31399"
  ],
  "appearance/skeleton/dragonfly.skt": [
    "data_other_00.tre",
    639,
    "f98a176f4470c57f06ce562eb0048f2206c1271e10226e7e9896362936c75786"
  ],
  "appearance/mesh/pt_ambient_dragonfly_01.mgn": [
    "data_skeletal_mesh_01.tre",
    3513,
    "eb360c02b607eef54fb5258ae592181e9cdf361d152b8f6dcf5d4ec94a6d1974"
  ],
  "appearance/lat/pt_ambient_dragonfly.lat": [
    "data_other_00.tre",
    203,
    "3f28f85c5b8330b469db280e13cc24dc9f0b0614ffb15d21378941469ba013ad"
  ],
  "appearance/animation/dragonfly_loc_fly.ans": [
    "data_animation_00.tre",
    1024,
    "9bfcbb9dc300d43f6079b2c36d10d39baf5bfde4d2e6db345169ef840c00aefb"
  ],
  "shader/pt_ambient_dragon_fly_01_as6.sht": [
    "data_other_00.tre",
    284,
    "1e5b0e6554fbd3307d30739acc5e4edd0c8f4be6b597b5c06839891668e56af0"
  ],
  "effect/a_spec.eft": [
    "patch_11_00.tre",
    1136,
    "fb01907ad7993ead874a0b6ed7abc6038d9f2736d07ae88abae89ca4f35cdc56"
  ],
  "pixel_program/a_spec_pp_ps20.psh": [
    "patch_23_client_00.tre",
    2648,
    "b02235a94c939f37ce69b7e24c011e30f9dbfdfc0893c3b61ac6647adc641c27"
  ],
  "texture/pt_ambient_dragon_fly.dds": [
    "data_texture_05.tre",
    87536,
    "d5ae1cbcc80fca677051545afb0cf36c53aec73d49fdc406f220c018af806ad5"
  ]
};
const high={
  "appearance/mesh/pt_ambient_dragonfly_01.mgn": [
    "akilleez_hd_wave2_geom_03.tre",
    105953,
    "de73c0036b2572561b8c02661504c47856ab8e2a01380c08516cf7f446606cff"
  ],
  "pixel_program/a_spec_pp_ps20.psh": [
    "akhd_ps_hemi97.tre",
    2648,
    "b02235a94c939f37ce69b7e24c011e30f9dbfdfc0893c3b61ac6647adc641c27"
  ]
};
// Same measured payloads in the 28-archive release, with two different providers.
const releaseHigh={
  'appearance/mesh/pt_ambient_dragonfly_01.mgn':['akilleez_hd_wave2_geom_02.tre', ...high['appearance/mesh/pt_ambient_dragonfly_01.mgn'].slice(1)],
  'pixel_program/a_spec_pp_ps20.psh':['patch_23_client_00.tre', ...high['pixel_program/a_spec_pp_ps20.psh'].slice(1)]
};
const sat='appearance/pt_ambient_dragonfly_01.sat';

const ans='appearance/animation/dragonfly_loc_fly.ans';
const sht='shader/pt_ambient_dragon_fly_01_as6.sht';
function verified(read,hd,sourceInfo,providers=high){
  const names=Object.keys(signatures);
  if(names.length!==10)return;
  let config,material;
  for(const file of names){
    const [archive,len,sha]=hd&&providers[file]||signatures[file];
    const bytes=read(file);
    if(!bytes||bytes.length!==len||fingerprint(bytes)!==sha||
       (sourceInfo && sourceInfo(file)?.archive!==archive))return;
    if(file===emitter)config=emitterProfile(bytes);
    if(file===sht)chunks(bytes,(name,b,path)=>{
      if(name==='MATL'&&path.includes('MATS'))material=Array.from({length:17},(_,i)=>b.readFloatLE(4*i));
    });
  }
  if(config&&material?.every(Number.isFinite)&&material[16]>0)
    return {profile:{...config,lodBias:hd ? .625 : 1},emissive:material.slice(9,12),specular:material.slice(13,16),power:material[16]};
}
const survey={
  historical:'f3ac3162ead046a159dffd092ea25e85f03bb516a0cb4850bce83257bfd3d066',
  hd:'772b63f77c15ef1bda6b14c53368cf90024499db741da830588e75bb60540378'
};
import {nativeRecord} from './rori-records.js';
const release='865a686e93db00aa1e3931f2269f4e8a89af25aad9256bd9df542afaad4400d1';
export function flockData(assets,record){
  const fresh=assets.edition==='hd' &&
    (record===release || nativeRecord('hd',record)?.marshRoots>0);
  if(process.env.SWG_RORI_DRAGONFLIES!=='1'||!record||(!fresh && record!==survey[assets.edition]))return;
  const checked=verified(k=>assets.file(k),assets.edition==='hd',k=>assets.sourceInfo(k),fresh?releaseHigh:high);
  if(!checked)return;
  return {profile:checked.profile,key:assets.character(emitter),anchors:[]};
}
export function flightActor(read,texture,assemble,animation){
  const verifiedAsset=verified(read,texture.remastered);
  if(!verifiedAsset)return;
  const {emissive,specular,power}=verifiedAsset;
  const flight=name=>{
    if(name!==sht)return;
    return {texture:texture(name,read(name)),actor:{dragonfly:true,plain:true,exteriorOnly:true,
      family:'a_spec',emissive,specular,power}};
  };
  const model=assemble(read,{flight},sat,read(emitter),[]);
  if(!model||model.parts.length!==1||model.parts.some(p=>!p.texture||!p.basis||!p.skin||
      !p.actor?.dragonfly||p.cutout||p.blend||p.normal))return;
  const idle=animation(read(ans),model.joints);
  if(!(idle?.duration>0)||!idle.tracks.some(track=>track.times.length>1))return;
  // A weighted sum of rigid transforms cannot exceed the maximum
  // unweighted displacement. Bound both rest and animated reach without
  // sampling clips. Rotations preserve length and CKAT offsets are linear.
  let radial=0;
  const vertices=Buffer.from(model.parts[0].v,'base64');
  for(let p=0;p<vertices.length;p+=24)
    radial=Math.max(radial,Math.hypot(...[p,p+4,p+8].map(i=>vertices.readFloatLE(i))));
  const reach=[];
  for(const [i,j] of model.joints.entries()){
    const track=idle.tracks.find(t=>t.bone===i);
    let limit=(reach[j.parent]||0)+2*Math.hypot(...j.t);
    for(const {v} of track?.offsets||[])limit+=v.reduce((r,x)=>Math.max(r,Math.abs(x)),0);
    reach.push(limit);
  }
  const bound=radial+Math.max(...reach);
  if(!Number.isFinite(bound)||bound<=0)return;
  model.parts[0].actor.bound=bound;
  return {...model,clips:{idle}};
}
