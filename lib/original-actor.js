// Only the stock non-baked skinned effects exercised on the Hall 8 fixtures.
// The caller supplies its trusted Historical Assets reader and key registrar.
import {createHash} from 'node:crypto';
import {chunks} from './iff.js';
const families = new Map([
  ['h_simple_bump',         ['none',false,false]],
  ['h_color2_specmap_bump_aniso',['normal',true,false]],
  ['h_specmap_bump',        ['main',false,false]],
  ['h_color2_bump',         ['none',true,false]],
  ['h_color2_specmap_bump', ['normal',true,false]],
  ['h_specmap_cbmp',        ['main',false,true]],
  ['h_color2_specmap_cbmp', ['separate',true,true]]
]);
const text=b=>b.toString('latin1').split('\0')[0].replaceAll('\\','/').toLowerCase();
const texturePath=p=>/^texture\/[a-z0-9_/ -]+\.dds$/.test(p);
function matches(effect,name,tag,dual,mask){
  if(!effect)return false;
  const slots=['0NIAM','1'+tag];
  if(mask==='separate')slots.push('2CEPS');
  let baked,pass,vs,ps,first=false,seen=false;
  const bindings=[];
  chunks(effect,(t,b,f,sub)=>{
    if(sub){
      if(t==='PASS'){first=!seen;seen=true;}
      return;
    }
    if(t==='DATA' && f.join('/')==='EFCT/0001')baked=b[1];
    if(!first)return;
    if(t==='DATA' && f.at(-2)==='PASS' && f.at(-1)==='0009')pass=b;
    if(f.at(-1)==='PVSH')vs=text(b);
    if(t==='DATA' && f.at(-2)==='PPSH')ps=text(b.subarray(1));
    if(f.at(-1)==='PTXM' && b.length===5)bindings.push(b[0]+b.toString('ascii',1));
  });
  if(name==='a_envmask_specmap'){
    return baked===0&&vs==='vertex_program/a_envmask_spec_vs20_for_ps20.vsh'&&
      ps==='pixel_program/a_envmask_specmap_ps20.psh'&&bindings.join(',')==='0NIAM,1CEPS,2MVNE'&&
      pass?.[4]===1&&pass[5]===1&&pass[7]===0&&pass[11]===0;
  }
  const vsName=mask==='none'?'a_simple':'a_specmap';
  return baked===0 && vs==='vertex_program/'+vsName+'_bump_vs20_for_ps20.vsh' &&
    ps==='pixel_program/'+name+'_ps20.psh' && bindings.join(',')===slots.join(',') &&
    pass?.toString('ascii',18,22)==='NIAM' && (!dual||pass.toString('ascii',22,26)==='BEUH');
}

// The remaining three Historical field outfit sections use NIDX alone.
// Keep the pre-alpha two-mask material separate from a_specmap and the visor.
const verifiedPlain=new Set([
  '28614ed3a123495ab7da04d165b4c282563d003d755c63cb3f03c743f0caa43d', // Twi'lek mouth/eyes
  '8efa6d5386e0102e5d39411bbd314b3f812132ca4e8471b9c8d1adf25d302672', // teeth
  '558a9988af967914cd829c7c0ab40b828828530c90067dbdcc831f960ed00dd5'  // formal jacket trim
]);
const digest=b=>b && createHash('sha256').update(b).digest('hex');

// Both skinned Mon Calamari heads share this black outer shell. The
// two texture slots MAIN and MASK point at the same 32px DXT5. The second
// pass adds specular independently of alpha. ENVM is owned by the scene.
export function monCalCornea(shader,read) {
  if(digest(shader)!=='786f534ec3db6ffc48e443a9ccfeecb28b17e68b53c5d431755673abb1a4deee' ||
     digest(read('effect/a_alpha_envmask_spec.eft'))!=='96724e175f9003e5e81853af9d0427c7634d19998bbf870f00be62a861378a60' ||
     digest(read('texture/mon_m_eyetrans.dds'))!=='699df9a8f2fab726827416ae4dfe6a736eaf94e07a2c8d48a54a101a274219ba')return;
  return {family:'a_alpha_envmask_spec',hd:true,envmask:true,shell:true,specular:[2,2,2],power:70};
}

// These four opaque eyes share one UV0 texture between MAIN and SPEC.
// MAIN.a gates the cell reflection and SPEC.a gates the authored highlight.
// In particular, index 55 of pc_eye_sul is intentionally RGB zero.
const eyeTemplates=new Map([
  ['shader/rod_m_eye.sht', ['5738434a079e8f9f83d564a1dbde8d6a3c68fdd773179e88ccc2be58aa1666f9',
    'texture/rod_b_eye.dds','a7d769f3a57e82f862aaf70381a3061db2bfd93b2182bc28963c6348d7372583']],
  ['shader/sul_eye.sht', ['a36af367f3e55a84a37817b598624e68c2744a212131e56ae5c036ef63b33581',
    'texture/sul_eye.dds','8abd194234a7baa5e6e4c1ad3a2e72d8035a231fe4a3d3fb7fce2c5ba6d39dc2']],
  ['shader/trn_f_eye.sht', ['c3b1ef3432dbb9179387fca4debf85b48f05970da93e84f9f75fc6836fc14d37',
    'texture/trn_m_eye.dds','e1ff3fd0e4b01bdc5175c32810c2bae68a9f73b362a800f8895ba1744de81c4c']],
  ['shader/trn_m_eye.sht', ['bd5031d210b2805cd1304a8095b98f5f04f086970aea54d4199f3f6fb24caa1c',
    'texture/trn_m_eye.dds','e1ff3fd0e4b01bdc5175c32810c2bae68a9f73b362a800f8895ba1744de81c4c']]
]);
export function opaqueEye(name,shader,read){
  const row=eyeTemplates.get(name);
  if(!row || digest(shader)!==row[0] ||
     digest(read('effect/h_envmask_specmap.eft'))!=='dd0f88051bab37d7162798f9199ef1ae7dcd97e4982a832025bfa32b941ea804' ||
     digest(read(row[1]))!==row[2])return;
  let mat;
  chunks(shader,(tag,b,p)=>{
    if(tag==='MATL' && p.includes('MATS') && b.length===68)mat=b;
  });
  if(!mat)return;
  const triple=offset=>[0,4,8].map(i=>mat.readFloatLE(offset+i));
  return {family:'h_envmask_specmap',hd:true,eye:true,envmask:true,mask:'main',
    specular:triple(52),power:mat.readFloatLE(64),emissive:triple(36)};
}

// Only shader templates measured on the four local Twi'lek outfits. The
// native first-pass test below still checks actual texture slots and programs.
const wardrobeShaders=new Set([
  '2c6168a07db25e1e4ee4b98e1204442652e2bb93193866ab6df1e17d948ed155', // jacket_s11_hs8.sht
  '69db090d7e38b6796b11a8812a3774a4240a8052ac71f790f2addeaeaf742c2b', // boots_s03_hcsb21.sht
  '392f3a73a6c193f695f828fa886ed7aa6b53ac2c86272bb4259cc99353062077', // pants_s21_hcb13.sht
  'c7e363a5bbd3159ef1ebf8d78ba4b567ea0b0420da8a0aab76f5678f6e9eff19', // twk_f_skull.sht
  '28614ed3a123495ab7da04d165b4c282563d003d755c63cb3f03c743f0caa43d', // twk_f_mouth.sht
  '748c6bb3d9af24a45677f2495feaf0b46ccd0b401cb98379480dddda758f58d3', // twk_f_face.sht
  '10b95d61760853494915465196ab1c35943a7861809dcd3f9e53b4fbcb0aa96e', // twk_f_leccu.sht
  '8efa6d5386e0102e5d39411bbd314b3f812132ca4e8471b9c8d1adf25d302672', // hum_f_teeth.sht
  'c524128d5fe734c7dca77e90ae11590af443cf4a36d7eb94c38036b76dafde0a', // jacket_s03_hc8.sht
  '558a9988af967914cd829c7c0ab40b828828530c90067dbdcc831f960ed00dd5', // jacket_s03_as9.sht
  'ff3938357ab58b627bd3c07def6d66b22c6fc467371f831cb431c6e1c0819fac', // jacket_s06_hc8.sht
  '9057ffe407769099b80999720e5bd82d7b69e943dc49de23bbc2f6b3db70a656', // jacket_s06_aes17.sht
  'ce282c169013dd480f0e247a39f2ef62be8a657f749f990790f9b00e3bca8315', // twk_f_body.sht
  '06716f2b9af06b01441424db7f5b0b4e8c008fd92c8ead1cfb148e59b8a92b3f', // shirt_s38_hcb13.sht
]);
// This local encounter is a separate actor from the player. Only accept
// its measured templates and keep the regular effect checks below.
const guardShaders=new Set([
  '98aece84ba3c8153ee9aa021ea30aa202f4bb050edcb60475dcebac0ccbcb434', // armor_bone_chest_plate_hcsb21.sht
  'caf9c4fab1b1b6e8b14824663d0af244d476f3e732f4ba782f1d1e5c47bfc3e9', // armor_bone_chest_plate_black_hcsb21.sht
  'f23ab9d1193ba7985cd8267ed345c315807f64bff86f07f0362e4a63c0bcb590', // armor_bone_bracer_hcsb21.sht
  'ffd303b9186ff0c83f279d127d4cdae52629cf4889dccff2b71a22054d5464d0', // armor_bone_bicep_hcsb21.sht
  'ebc519848429bd9a68aec7d243306d74fe28ec3d9d115ac95a9ee934b569c90a', // armor_padded_leggings_hcsb21.sht
  '59d4609a1f903d23b43af5c23aa3e1a6a810aadae2a3667c5af81d573ed5692f', // armor_padded_buckle_as9.sht
  '8e10271756b0b360d27c15fbd99e696c83ba9a450c59da3f12a07313ec513fc3', // armor_bone_boots_hcsb21.sht
  '8e7d20332e22848eb81125de3c62e2dd0e520d7c647df95d8b967428268c297a', // nautolan_hand_hcsc21.sht
  '92ff7d92a63eb9180a8550cd3eff028dd6a980c34ee4f3fde4b672a0c22e2323', // nautolan_head_m_hcsc21.sht
  'c63a42717b72361a707ebfcf8855e0e5887587aeb4ed0dd024c919b9cfe8d360', // nautolan_dreddlock_m_hcsc21.sht
  '1d8fd2075c418d51663496311e81354b97d33ccf823a8e469dc285c1d938e930', // nautolan_head_m_he9.sht
  'a11995fa084704010ddc517e0c9a99087d56dd84a4b0ad11e4341cd12e939d00', // nautolan_m_body.sht
]);
export function previewActorInfo(shader,read,register,wardrobe){
  if(wardrobe==='hall8'){
    if(!guardShaders.has(digest(shader)))return;
    const info=originalActorInfo(shader,read,register,true);
    if(info)return {...info,actor:{...info.actor,hd:true,wardrobe:'portal'}};
    return;
  }
  if((wardrobe!=='portal'&&wardrobe!=='exterior')||!wardrobeShaders.has(digest(shader)))return;
  const info=originalActorInfo(shader,read,register);
  if(!info)return;
  return {...info,actor:{...info.actor,hd:true,wardrobe}};
}

export function originalActorInfo(shader,read,register,guard=false) {
  if(!shader)return;
  try {
    const maps=new Map(),uv=new Map();
    let name,slot,mat,tag,invalid=false;
    chunks(shader,(t,b,f,sub)=>{
      if(sub)return;
      if(f.includes('TXM ')){
        if(t==='DATA')slot=b.toString('ascii',0,4);
        if(t==='NAME'){
          if(!slot||maps.has(slot))invalid=true;
          maps.set(slot,text(b));slot=undefined;
        }
      }else if(t==='NAME' && f.at(-2)==='SSHT'){
        if(name)invalid=true;
        name=text(b);
      }else if(t==='TAG ' && f.includes('MATS')){
        tag=b.toString('ascii',0,4);
      }else if(t==='MATL' && f.includes('MATS') && tag==='NIAM'){
        if(mat||b.length!==68)invalid=true;
        mat=b;
      }else if(t==='0000' && f.at(-1)==='TCSS'){
        if(b.length%5)invalid=true;
        for(let i=0;i+5<=b.length;i+=5){
          const key=b.toString('ascii',i,i+4);
          if(uv.has(key))invalid=true;
          uv.set(key,b[i+4]);
        }
      }
    });
    const family=/^effect\/(\w+)\.eft$/.exec(name)?.[1];
    if(invalid||!mat)return;
    const layered=family==='h_alpha_color2_envmask_specmap_prealpha';
    if(layered || family==='a_specmap'){
      if(!verifiedPlain.has(digest(shader)) &&
         !(guard && digest(shader)==='59d4609a1f903d23b43af5c23aa3e1a6a810aadae2a3667c5af81d573ed5692f'))return;
      const identity=layered?'1de0d5ad920929b383ff69387a26ed01822e36dc4385f0e5ee7cf17f214159e8':
        '8cda0bc8fc25d4950003eb8272ddcb52bea21262507c395d3ed375ad4d941496';
      if(digest(read(name))!==identity)return;
      const specMap=register(maps.get('CEPS')),hueMap=layered&&register(maps.get('BEUH'));
      if(!specMap || (layered&&!hueMap))return;
      const v=Array.from({length:17},(_,i)=>mat.readFloatLE(i*4));
      return {actor:{family,plain:true,exteriorOnly:true,specular:v.slice(13,16),power:v[16],
        specMap,...(layered&&{hueMap})}};
    }
    if(guard && family==='h_envmask' &&
       digest(shader)==='1d8fd2075c418d51663496311e81354b97d33ccf823a8e469dc285c1d938e930' &&
       digest(read(name))==='70e60d242e0a9158931bbdc536285c2891d6c64c22be3cdc5ad9091cea1a2d6e'){
      // The Nautolan cornea takes tint and reflection from MAIN, with no
      // specular lobe. ENVM comes from the active cell.
      return {actor:{family,mask:'none',envmask:true,exteriorOnly:true,
        specular:[0,0,0],power:1,emissive:[0,0,0]}};
    }
    if(family==='a_envmask_specmap'){
      // MAIN.a doubles as SPEC.a on this pass. The ENVM filename is only
      // an editor placeholder. The active cell owns its environment map.
      if(uv.size!==1||uv.get('NIAM')!==0||maps.size!==3||!maps.has('MVNE')||
          !texturePath(maps.get('NIAM'))||maps.get('NIAM')!==maps.get('CEPS')||
          !matches(read(name),family))return;
      const v=Array.from({length:17},(_,i)=>mat.readFloatLE(i*4));
      if(!v.every(Number.isFinite)||v[16]<=0||v[16]>1024)return;
      return {actor:{family,mask:'main',envmask:true,exteriorOnly:true,
        specular:v.slice(13,16),power:v[16],emissive:v.slice(9,12)}};
    }
    if(!families.has(family))return;
    const [mask,dual,compressed]=families.get(family);
    const nib=compressed?'MRNC':'LMRN',normal=maps.get(nib),main=maps.get('NIAM'),spec=maps.get('CEPS');
    if(!texturePath(main)||!texturePath(normal)||main===normal||
      (mask==='separate' && (!texturePath(spec)||spec===normal||spec===main)))return;
    if(uv.get('NIAM')!==0||uv.get('LMRN')!==0||uv.get('3TOD')!==1)return;
    if(!matches(read(name),family,nib,dual,mask))return;
    const v=Array.from({length:17},(_,i)=>mat.readFloatLE(i*4));
    if(!v.every(Number.isFinite)||v[16]<0||v[16]>1024)return;
    const actor={family,mask,dual,compressed,specular:v.slice(13,16),power:v[16],emissive:v.slice(9,12)};
    // Additional Original armor paths are qualified for outdoor lighting.
    // Leave portal lighting unchanged until it is independently checked.
    if(family==='h_simple_bump'||family==='h_color2_specmap_bump_aniso')actor.exteriorOnly=true;
    const key=register(normal);
    if(!key)return;
    if(mask==='separate'){
      actor.specMap=register(spec);
      if(!actor.specMap)return;
    }
    return {actor,normal:key};
  }catch{return;}
}

// Environment-only sections have NIDX but no tangent stream. Preserve
// authored normals across UV splits and reflect the native Z coordinate.
export function originalEnvironmentNormals({NORM:n},{NIDX:idx},count){
  if(!Number.isInteger(count)||count<=0||count>65535||
     !Buffer.isBuffer(n)||!Buffer.isBuffer(idx)||idx.length!==4*count||n.length%12)return;
  const normals=Buffer.alloc(count*3);
  for(let i=0;i<count;i++){
    const p=12*idx.readUInt32LE(i*4);
    if(p+12>n.length)return;
    const xyz=[n.readFloatLE(p),n.readFloatLE(p+4),-n.readFloatLE(p+8)];
    if(!(Math.abs(Math.hypot(...xyz)-1)<.01))return;
    xyz.forEach((v,j)=>normals.writeInt8(Math.max(-127,Math.min(127,Math.round(v*127))),3*i+j));
  }
  return normals.toString('base64');
}

// Historical opaque actor sections only, after the normal skinFrame failed.
// Native Vector::normalize leaves lengths below 1e-5 untouched. Such a
// tangent rounds to zero on all three signed-byte channels. Do not normalize
// it, reconstruct a direction from its neighbours, or alter the source data.
export function originalActorBasis(fields,section,count) {
  const {NORM:n,DOT3:t}=fields;
  const {NIDX:ni,DOT3:ti,TXCI:info}=section;
  if(!Number.isInteger(count)||count<1||count>65536||
     ![n,t,ni,ti,info].every(Buffer.isBuffer)||n.length%12||t.length<4||
     t.length!==4+16*t.readUInt32LE(0)||ni.length!==count*4||ti.length!==count*4||
     info.length!==8||info.readUInt32LE(0)!==1||info.readUInt32LE(4)!==2)return;
  const basis=Buffer.alloc(count*7);
  const snorm=x=>Math.max(-127,Math.min(127,Math.round(127*x)));
  let tiny=0;
  for(let i=0;i<count;i++){
    const a=12*ni.readUInt32LE(i*4),b=4+16*ti.readUInt32LE(i*4);
    if(a+12>n.length||b+16>t.length)return;
    const x=n.readFloatLE(a),y=n.readFloatLE(a+4),z=n.readFloatLE(a+8);
    const u=t.readFloatLE(b),v=t.readFloatLE(b+4),r=t.readFloatLE(b+8),w=t.readFloatLE(b+12);
    const len2=u*u+v*v+r*r;
    if(!(Math.abs(w)===1&&Math.abs(x*x+y*y+z*z-1)<.05&&Math.abs(x*u+y*v+z*r)<.1))return;
    if(len2<1e-10)tiny++;
    else if(!(Math.abs(len2-1)<.05))return;
    basis.set([snorm(x),snorm(y),snorm(-z),snorm(u),snorm(v),snorm(-r),-127*w],7*i);
  }
  // Leave ordinarily valid or fully collapsed sections to the existing path.
  if(tiny>0&&tiny<count)return basis.toString('base64');
}

// The Full riverbank suit has eight painted sections. The visor shares
// the helmet's MAIN, but it has neither a tangent frame nor a finish map.
const plates=new Map([
  ['chest',   [[2706,3935]]],
  ['helmet',  [[2024,3064]]],
  ['arms',    [[1074,1355],[1071,1355]]],
  ['bracer',  [[964,1205],[966,1205]]],
  ['shoes',   [[2455,3108]]],
  ['leggings',[[2528,3828]]]
]);
// These two MAIN maps remain 256px in Full. Require the original SKU
// pigments as well as their independently verified 1K UV0 normal maps.
const stockPigment=new Map([
  ['chest','416476a6cc61ba0a0822169d50484e4bb3a5f07b23dd84b8ca1fa6a3c8fbcd5f'],
  ['helmet','5aa80860f4137dde654331c4c723e3bfe3148778ecd19f708943a0342b9666d1']
]);

export function qualifyRiverPlates(path,parts,source,read,companion){
  if(path.template!=='object/creature/player/shared_human_male.iff' || path.wardrobe ||
     path.wearables?.length!==10 || !path.wearables.every(w=>w?.nativeDye===true &&
       typeof w.template==='string' && w.template.startsWith('object/tangible/wearables/armor/mandalorian/shared_armor_mandalorian_')) ||
     parts.length!==11)return;
  for(const p of parts){
    const a=p.actor;
    if(!a?.hd || !a.dual || a.mask!=='normal' || a.compressed || a.envmask || a.specMap ||
       a.wardrobe || !p.lit || !p.skin || !p.basis || p.cutout || p.light || p.blend || !p.normal)continue;
    const name=source(p.texture);
    const piece=/^texture\/armor_mandalorian_([a-z]+)\.dds$/.exec(name)?.[1];
    if(!plates.has(piece) || source(p.normal)!==name.slice(0,-4)+'_n.dds' ||
       a.family!==(piece==='helmet'?'h_color2_specmap_bump':'h_color2_specmap_bump_aniso') ||
       !plates.get(piece).some(([v,t])=>p.v.length===v*32 && p.i.length===t*8))continue;
    const original=stockPigment.get(piece);
    if(original && digest(read(name))!==original)continue;
    const key=companion('texture/pbr/orm/armor_mandalorian_'+piece+'_orm.dds');
    // Only the two hash-pinned retail MAIN sheets store the second
    // paint ramp above mid-grey. Reauthored masks must never opt in.
    if(typeof key==='string' && key!==p.texture && key!==p.normal)
      a.plate=original ? {key,size:256,dyeFloor:128} : {key,size:1024};
  }
}
