import {createHash} from 'node:crypto';
import { chunks } from './iff.js';

// These are the stock prelit paths. A texture name or an _a1 suffix is
// insufficient to decide if the surface discards pixels or writes depth.
const passes = new Map([
  ['effect/c_simple.eft', ['simple','c_simple','a_simple']],
  ['effect/c_detail.eft', ['detail','tfcl_2uv','mul_mta']],
  ['effect/c_emismap.eft', ['lamp','tfcl','emismap']],
  ['effect/c_alpha.eft', ['alpha','tfcl','a_alpha']]
]);
// These two W2 effects ship a prelit implementation alongside their
// tangent-space implementation. Neither program consumes specular.
// Keep the prelit pass as the base and preserve DETA set 1.
const hallPasses=new Map([
  ['effect/w2_c_simple_bump.eft',passes.get('effect/c_simple.eft')],
  ['effect/w2_c_detail_bump.eft',passes.get('effect/c_detail.eft')],
  ['effect/c_emismap.eft',passes.get('effect/c_emismap.eft')]
]);
const nameOf=b=>b.toString('latin1').split('\0')[0].replaceAll('\\','/').toLowerCase();
const dds=name=>typeof name==='string' && /^texture\/[a-z0-9_./ -]+\.dds$/.test(name) && !name.includes('..');

function matchPass(effect,[kind,vertex,pixel],wave,primary=false){
  let prelit,selected=false,seen=0,state,vs,ps;
  const samplers=[];
  if(!effect)return false;
  chunks(effect,(t,b,f,form)=>{
    if(form){
      if(t==='PASS')selected=seen++===(wave && !primary?1:0);
      return;
    }
    if(t==='DATA' && f.join('/')==='EFCT/0001')prelit=b[1];
    if(!selected)return;
    if(f.at(-2)==='PASS' && f.at(-1)===(wave||kind==='alpha'?'0009':'0008') && t==='DATA')state=b;
    if(f.at(-1)==='PVSH')vs=nameOf(b);
    if(f.at(-2)==='PPSH' && t==='DATA')ps=nameOf(b.subarray(1));
    if(f.at(-1)==='PTXM' && b.length===5)samplers[b[0]]=b.toString('ascii',1);
  });
  const expected='NIAM'+(primary?',LMRN':'')+(kind==='detail'?',ATED':'');
  if(prelit!==1 || !state || state.length<18 || vs!=='vertex_program/'+vertex+'.vsh' ||
     ps!=='pixel_program/'+pixel+'.psh' || samplers.join(',')!==expected)return false;
  const s=state;
  if(s[4]!==1 || s[6]!==3)return false;
  if(kind==='alpha')return s[5]===0 && s[7]===1 && s[9]===4 && s[10]===5 &&
    s[11]===1 && s[16]===4 && s[17]===7;
  return s[0]===0 && s[1]===1 && s[2]===0 && s[5]===1 && s[7]===0 && s[11]===0 && s[17]===15;
}

export function bakedSubset(shader,vertices,count,flags,read,register,hall=false,plain=false,shell=false){
  if(!shader || !(flags&8) || !Number.isInteger(count) || count<1)return;
  try{
    let family,slot,material,reference,mainAddress,clampV;
    const maps=new Map(), uv=new Map();
    chunks(shader,(t,b,f,form)=>{
      if(form)return;
      if(t==='MATL')material=b;
      if(f.includes('TXM ')){
        if(t==='DATA'){
          slot=b.toString('ascii',0,4);
          if(slot==='NIAM'){
            mainAddress=b.length===11 && b[5]===2 && b[6]===0;
            clampV=b.length===11 && b[5]===0 && b[6]===2;
          }
        }
        if(t==='NAME')maps.set(slot,nameOf(b));
      }else if(t==='NAME')family=nameOf(b);
      if(f.includes('TCSS') || f.includes('ARVS')){
        if(b.length%5)throw Error('Invalid sampler table');
        for(let i=0;i<b.length;i+=5){
          const tag=b.toString('ascii',i,i+4);
          if(f.includes('TCSS'))uv.set(tag,b[i+4]);
          else if(tag==='NIAM')reference=b[i+4];
        }
      }
    });
    // In these two prelit passes MAIN and MASK both reference the
    // same UV0 texture. ENVM is supplied by the cell, not the placeholder
    // texture in the SHT. Keep unknown effects and animations out.
    if(hall && (family==='effect/c_alpha_envmask.eft' || family==='effect/c_alpha_envmask_specmap.eft')){
      const water=family==='effect/c_alpha_envmask_specmap.eft';
      const effect=read(family), main=water?'texture/bunk_mine_water_dirty.dds':'texture/bunk_mine_glass_dirty_a1.dds';
      if(flags!==0x110d || vertices.length!==36*count || reference!==1 || maps.get('NIAM')!==main ||
         maps.get('KSAM')!==main || uv.get('NIAM')!==0 || !effect ||
         digest(shader)!==(water?'01c3b19c4d5bbc3d2a0ee5377ce93aa3364422d811985cbf3a16eb2125ed229d':
           '425ee8602e23af0553cf482343d4d6a57e4a7e543ab9617aad06c6602b5baa9a') ||
         digest(effect)!==(water?'d4cae6fe9b681faa465fa2dd1d715c6256315c48e07718fc1de6fa688f852d2a':
           '9c43890142edb8da67c741a3086b16211edfc7a1b43f7e6245abd5a664b653ac'))return;
      const basis=Buffer.alloc(3*count);
      for(let i=0;i<count;i++){
        const n=[12,16,20].map(at=>vertices.readFloatLE(36*i+at)),len=Math.hypot(...n);
        if(!Number.isFinite(len) || Math.abs(len-1)>.01)return;
        for(let j=0;j<3;j++)basis.writeInt8(Math.round(n[j]*(j===2?-127:127)/len),3*i+j);
      }
      return {wall:{kind:'pane',water,main,basis:basis.toString('base64')}};
    }
    // Only registered Core / Full preview rooms can opt into these
    // authored shell passes. Verify ordered sources again in qualifyWalls.
    const main=maps.get('NIAM');
    const grille=hall && shell && family==='effect/c_detail.eft' &&
      main==='texture/bunk_mine_walkgrate_a1.dds' && maps.get('ATED')==='texture/bunk_mine_concfloor_dirta.dds';
    const alpha=hall && shell && family==='effect/c_alpha.eft' && reference===1 &&
      ['texture/newbie_tank.dds','texture/decd_dath_hangingmoss.dds','texture/bunk_mine_walkgrate.dds'].includes(main);
    // tf.vsh supplies cMaterial_diffuseColor, not a light bake or the
    // emissive mask used by c_emismap. All channels here are one.
    if(hall && shell && family==='effect/c_emis_full.eft' && main==='texture/bunk_mine_lamp_bulb_a.dds'){
      if(flags!==0x110d || vertices.length!==36*count || uv.get('NIAM')!==0 || material?.length!==68 ||
         ![0,1,2,3,4,5,6,7,9,10,11].every(i=>material.readFloatLE(4*i)===1) ||
         !matchPass(read(family),['bulb','tf','t_only'],false))return;
      return {wall:{kind:'bulb',bakedMain:main}};
    }
    const baked=alpha || grille || (hall && plain && (family==='effect/c_detail.eft' || family==='effect/c_simple.eft'));
    const path=(hall && !baked?hallPasses:passes).get(family);
    const wave=hall && !baked && path?.[0]!=='lamp';
    if(!path || material?.length!==68 || ![9,10,11].every(i=>material.readFloatLE(4*i)===0) ||
       uv.get('NIAM')!==0 || !dds(maps.get('NIAM')) || !matchPass(read(family),path,wave))return;
    const kind=path[0], paired=kind==='detail';
    if(wave && !matchPass(read(family),[kind,'w2_c_'+kind+'_bump_vs20','a_'+kind+'_bump_ps20'],true,true))return;
    // Ten pinned c_detail rims have no second texture coordinate set.
    // Preserve the opaque MAIN and bake only. Do not read the next vertex
    // as DETA, tile it from UV0, or reinterpret MAIN alpha as a cutout.
    if(grille && flags===0x110d && vertices.length===36*count && uv.get('ATED')===1)
      return {wall:{kind:'simple',bakedMain:main}};
    const stride=(paired?44:36)+(wave?16:0);
    if(wave && (uv.get('LMRN')!==0 || uv.get('3TOD')!==(paired?2:1) || !dds(maps.get('LMRN'))))return;
    const format=wave ? (paired?0x3530d:0xd20d) : (paired?0x520d:0x110d);
    if(flags!==format || vertices.length!==count*stride)return;
    if(kind==='alpha' && !Number.isInteger(reference))return;
    const wall={kind};
    if(baked){
      wall.bakedMain=maps.get('NIAM');
      if(clampV && wall.bakedMain==='texture/cave_rock_mine_wall_blend.dds')wall.clampV=true;
    }else if(hall)wall.hall8=true;
    // The W2 variant keeps the original vertical edge on MAIN.
    // NRML still repeats on both axes. Do not change other samplers.
    if(wave && kind==='simple' && clampV &&
       maps.get('NIAM')==='texture/cave_rock_mine_wall_blend.dds')wall.clampV=true;
    // The W2 floor drain clamps MAIN across the strip while tiling it
    // lengthwise. Its normal and signed secondary dirt UVs still repeat.
    if((wave || baked) && paired && mainAddress && maps.get('NIAM')==='texture/bunk_mine_concfloor_drain.dds')
      wall.clampU=true;
    if(kind==='alpha')wall.threshold=reference;
    if(paired){
      if(uv.get('ATED')!==1 || !dds(maps.get('ATED')))return;
      const coords=Buffer.alloc(8*count);
      for(let i=0;i<count;i++){
        const offset=i*stride+36;
        if(!Number.isFinite(vertices.readFloatLE(offset)) || !Number.isFinite(vertices.readFloatLE(offset+4)))return;
        vertices.copy(coords,i*8,offset,offset+8);
      }
      wall.detail=register(maps.get('ATED'));
      if(!wall.detail)return;
      wall.uv=coords.toString('base64');
    }
    return {wall};
  }catch{return;}
}

// Local HD tour meshes use building coordinates.
// Check both the exact room lights and the ordered material list. A shared
// texture or a similar room name is insufficient for this path.
const digest=data=>createHash('sha256').update(data).digest('hex');
const cells=[
  {index:26, name:'hall7', path:'appearance/mesh/poi_all_bunker_mad_bio_s01_r26_hall7_mesh_r26.msh',
   cell:'1f7a5b259ca0b2a3ffc191e5937d0fd0da61cf467ed07b36d7ced7b68049d601',
   mesh:'726f1c10e35c4420990ce7ab631c5a0e4fef85d474fafa0150afb2b8947632a8',
   shaders:'0a24ed180e6d4fffc76ae2ec3c9c4f721917ccec42278d0a7a3bc3c038a49fcc'},
  {index:27, name:'hall8', path:'appearance/mesh/poi_all_bunker_mad_bio_s01_r27_hall8_mesh_r27.msh',
   cell:'1f7a5b259ca0b2a3ffc191e5937d0fd0da61cf467ed07b36d7ced7b68049d601',
   mesh:'8f9dbf26fc276d13dc694d8646b44faa0c0ecbf3d5f80a6bd93264ee3ed0f621',
   shaders:'851d4571ad0eba7268bb9e1888ccc1aa38cf850b959c1557b92bc173ff51ab94'},
  {index:28, name:'transition6', path:'appearance/mesh/poi_all_bunker_mad_bio_s01_r28_transition6_mesh_r28.msh',
   cell:'e73e50e65325989ed342ebbf1f273c378016ea6f266a0c9062514ee7aec1bb0b',
   mesh:'fdc365c5d6e29d307332792886c98b59be706aa90c4625f40da6d8f73689dcb7',
   shaders:'d1bb742ce881a6b1f86bdc68660ea740d2e951c3593dbd2da6c1bfe60f18f435'}
];
// Additional Core / Full cells. Keep the controller's three existing
// rooms independent of this extension. A repeated shader list does
// not imply an identical mesh, light rig, fog or assignment.
const extension=[
  [1,'cave_entrance',
   'f44909fa34cb2554572371b0d481424a4fe2b5bc5fb400885e1e59175ebbdc5a',
   '811659e9f71764d448513217b82a9502473fd327188e0e4dcdfafacc37c1db2b',
   '2501c80c88ea72bf21929a04f4636bd281e45a062f42a3a1260e53b0357610df'],
  [33,'intersection6',
   '2fff361de3fb0bdbd72c93f60e6995b26c498cd5850a4dc985fc0f4b70cca80b',
   'ca5772d5364fb47a1cf9859baea5e6c87e8468ec165458919142b8389a88cacc',
   '99b6bd7221731353e58d58e90f9a26ebda40cfc36cbd4bf259edc04da1b83b6c'],
  [10,'lab1',
   'da5d114eab1b794864f2a6ad7490a222ec7198364e2fb98acfa45bbe35c63ba9',
   'f2cb374cfc27d54afbe8d51d01a0c57daf0309df3aa1818e828f855b883b75a5',
   '947bc00e4a752004a81a58f41de5c041d3f099a1fdc46b6e3c34c778fee5324d'],
  [2,'hall1',
   'f44909fa34cb2554572371b0d481424a4fe2b5bc5fb400885e1e59175ebbdc5a',
   'aab7e4c36239feee590af3f24eac1bac11f37931cd92a57522f0bb6c7c37f40c',
   'e0e0a16850d043e57db0b1b9fca7b73fe542a289ecdad6d13af7459b608acf31'],
  [3,'hall2',
   'f44909fa34cb2554572371b0d481424a4fe2b5bc5fb400885e1e59175ebbdc5a',
   '374f584f306dc463bbbb122b53a5e64c3f58857d02bdeba43f283415ff1a38aa',
   'e0e0a16850d043e57db0b1b9fca7b73fe542a289ecdad6d13af7459b608acf31'],
  [4,'transition1',
   '96a687341369fd05983514f61e02154f4ca76eea40b2d5b3ea6d4d2b7079c312',
   '048c70616aae9bfb6d65e6aa228f7b3a1661fecd46f6028837a2e9ba01a1787a',
   '59d3181bb7c42394693cfab8cddd5cc3b1eaa7afcfae402d14b402d3d7c3c845'],
  [5,'assistant_armory',
   '0b2249d0e5b97ad2fd44bb93b04c5af3854bba26bd9838938f724a232ee47b38',
   '812a8a6a71c46e595c6eea499d98263ded7abf967c5a3f36bf769f096155a584',
   'e9a2f0ef0206dc5c1b86c40f11d89b6614296cee4927c19de4c34a21d4c13aed'],
  [6,'transition2',
   '1a4ba7f5f12cc986e56caa171372ca71dfe2b8439e2bd98a1daf403cd02681ea',
   '54b88a6dbfa8cd13ad9790e918e27c334169a0a19bb6b80d0b5708a1405e095b',
   '990ce717297a9a60233229e7f6e40745353399a04fdbb29332402ba0e27871f3'],
  [7,'intersection1',
   'f1240e87f6c4d0cfee59e1c0815d39bff04b4bc714574ca6bdddaa62ce26aac5',
   'b3f655992b8eb338ff384a276606ee9b4763f1e7f9d2dadc0b669530c90e383b',
   '723aa4b5a53d17a021777f7c8d07725d38a782783376dc03dc45364e03e80ff7'],
  [8,'caveroom1',
   'd44b43078c816c8f6eae75bc3317b49f9459091ce0363a7ee95a3446696f1d3f',
   'efab892975839266a4522d3563ea49b95c7f2118afa8f9fd3d9984fcddf714bf',
   '62390d894e54a2cb2364a171dc12cc0b935e9e6561a6e3f8b723a74dcecf0f39'],
  [9,'transition3',
   'd567f9f86344929b2e9f41d773c50e835c4c559fa5323e9833b486fd0157748f',
   '639a40bc699af21f24ecdbf221f16ffcc3cc0193ca1b8a10808bb10f32d1d1c7',
   '2ca73ee9a75c6946b7d05b3a635100bcf6254f0c9ab1200f015dad984a96d04a'],
  [11,'hall3',
   '911cfff7bc079b0647310aa3d4cb61c2d9ed9e661f2e3ceb15cfa49c94160c59',
   'd0e3c0995bdf9adc5d955f58f86920229925f186645db2e3d6cc102889525eeb',
   '53110e0b5672aaaf13ad0800d3b9beabec2c0ebb59d61d1d1f2819ad21688a1e'],
  [12,'intersection2',
   '19692cd148f0d303d2d488c87795268b401e29ab084f8fe77e8c5ece5a71c412',
   '3546b758a813870e4276e0270ca2f6f902c8a39e8f7982d29fd8118665a396d1',
   'ca58f53e4564bbe15137f5608abd4ab31628ad86682bfc25b9f2069f14428030'],
  [13,'largecavehall1',
   '23b212cda39e58db5ec6731862bdc3288a946307f4355da398e6bb0f7b122204',
   '5a8677c023351f31ef319e7eb369d49a279303ff226cfb5e07e83dfaadd48927',
   '5e1389688bd7d1b19bf665d6b37545565be613d949875606ded244abcca621a4'],
  [14,'largecavehall2',
   '398f1a6e719c20017c6cf88b6a1a54837e6a73dab2516ec6eb0d3e5d2eeaf16b',
   '326dbd86daac91c53805204583062529d1a2787586ba67ebc55b499dae4ff64b',
   '0d5030f69b438c853c0686b41277b8d6deaf608280b42081c62d958dfc58ecaf'],
  [15,'hall4',
   'ef5c6871c4ee45bc3927d671da8d91aa1d054b68e295d2442eb01b91108f03b2',
   'bb0ff549e0e8900e050bf8b3e80ad3b6592dddd60175fb805cfca211f7aa6c80',
   '0f61cc7305830d8479a0ff8817614905b9e1df8abc593a5748d571c52829011c'],
  [16,'intersection3',
   'ebcc31a6eb25643b02c5cff11292b6f365156569be1cbb856a29e54aa51de3bd',
   'f0246ca7756c72e701732f63d29037e0223b02bfb9b708b733f1957ec508c288',
   '0f61cc7305830d8479a0ff8817614905b9e1df8abc593a5748d571c52829011c'],
  [17,'hall5',
   'bedb67c6270aec90427c9332f1317da45614d1e5deb0de41cdca9f984daaaba4',
   'f24074be9d29d32c3a26ebdd937fac612c1deab69c520727ba2f12265b8d6b8c',
   'b18eb0d3d2bffb1977721bfb7f51ebdaa103e501fe11d9c88c18cfa9ca8cc50a'],
  [18,'caveroom2',
   '865ae551faeb85fc8f8bfe0e9940d508412536bb875e1637f1161b3b178fc2bb',
   '025558f5e5a0fa5e80d8b1bba779847044543114811537be610c2c8451b6bbe7',
   '7cdef4a10b2f8f79afb22ba7bdb972fcde215fa394560aaf7bb18d5e44c6ae1d'],
  [19,'hall6',
   'b3a5ae2df2b49605ef49c3675e5ca02992aa5b2b339dd2d5f75eb992512da9d7',
   'e99479a7156fd31853634663e6b1b764d8cfba223976b7fe1b193e067344a8fb',
   'ca58f53e4564bbe15137f5608abd4ab31628ad86682bfc25b9f2069f14428030'],
  [20,'intersection4',
   'f7a3bd3448288797bc4932085671ea166fa4d370d98156fe29443337cc27465f',
   '3911dc1973ef39ba1447edd0ddef392702102b5ab067f28d897eac3805aabecf',
   '3ac2acd5d34b2c7b4214d5a650774d62d616304911d80b0ac2a08cf8806f77e9'],
  [21,'transition4',
   '83af5eebbc6f6c984aa025b65965fdc00ff92c767d8fab6680c1c3424adbfb0d',
   '2f22f2e4cd18e9d28ccceb105729262636d6e0ef165e97b221f9d407f323e481',
   'd1bb742ce881a6b1f86bdc68660ea740d2e951c3593dbd2da6c1bfe60f18f435'],
  [22,'bedroom',
   '443e128c1d5e263d146904454e6733b209c55e284a81572ce97a29d61183bad8',
   'e654e1b92f267a5d41cf9faf63579f90ef4677f6f44f83c0282a8cd7355c86d2',
   'acd013cc4b9c0baec1dab5fa0cd3d974f857b5b45bd7863abb1cf6f26a18d953'],
  [23,'cavecage1',
   'cf93e644f44cdba4e1c06d8ebaf0e079f632bfdc9c4bbee8e69a6f39a5b63f0c',
   '22a9430c40fc1cead2358d3031a7917ed8e1a87f347493623c943aee0b9e35d2',
   '5b13c57fc8b127baee70209ef1a9466a7d57f6f1914e66a0b71d205a460446aa'],
  [24,'transition5',
   '3d878964732ce8649c89b38544592767fbec9b08d7ac869528c58382af0e5145',
   '4f7b952144cbe29137f7980f8291d531d6ed3a6c5478798808f348d2324da79d',
   '57a4eabf4a8b750568c2087bf7a48dde1454f439c888059963178825e0154151'],
  [25,'office',
   '7890f499cd84bcb05c3c4572e4d06a1e7a2bfec03a47a4ce1b8df3b4c1b17e20',
   '0fdbbfbc88e9a2dc13a0433847296e5f6ad26cd4ba30dcd57aa66f07fd7c00c6',
   'e9a2f0ef0206dc5c1b86c40f11d89b6614296cee4927c19de4c34a21d4c13aed'],
  [29,'intersection5',
   '36d814500fb4867d433c80f7c7c260eda8280814beb19708307e9a086b2d41ba',
   '8808d4eca8b326e62dbce69e7a04c59344d08cb595284aaf911a38d3ad4ffe1d',
   '3f3ed38b1136cc3755aeb9d7ed3bbc65ea19868325589533ab87707e1762c2ac'],
  [30,'hall9',
   '514e4c156ab7e62c2a949cc411bf177251feecd0fd1ca042eeae1fbef8a57f99',
   'e06182ee0d3d985011640122a15c4bd042c4a8ac41bd1d75595746b72f54416b',
   '44d6b44de03f5d17597672222cc3f96319f586d57c8ee4b5dfc6c15fcfb500b8'],
  [31,'transition7',
   '7a95b072c0f9208e28164223924ae6f69731bb54a490283a58a0d6db5019fb1c',
   'e31854529edd046b5f02db058e65293726a7a72a41da5c400a48cb023c2045b2',
   'd1bb742ce881a6b1f86bdc68660ea740d2e951c3593dbd2da6c1bfe60f18f435'],
  [32,'operatingroom1',
   'b3c4559c015a42a7fc10f78f32e07ae18f6c924a4e7fd5f133689c305296a2d4',
   '2786c3f6371dd16ad12666fa723b041c7754a5e956a6c4e4f1760cfc2609ca53',
   'f12a05d28911491fa0f4006d627af80277faaea34e51efd26520538f10cce4c2'],
  [34,'transition8',
   '25e3d1cea360b2f06310ad9af204cb2b388d034ee5beeb8a6fdd6023dcb8b28e',
   'aec05342d15a4fc56065811cf82b1322d73bc546b28dd31e7eed71b124b00d9b',
   'd1bb742ce881a6b1f86bdc68660ea740d2e951c3593dbd2da6c1bfe60f18f435'],
  [35,'operatingroom2',
   '5cf8dd178869176e026aa773dc5f53a10050f0533bf0d1a0dcb07906131f30fb',
   'b388f1af2460dd546313bee1a761ecde03b4e07917fd5e73bf397752a2f134e8',
   'f12a05d28911491fa0f4006d627af80277faaea34e51efd26520538f10cce4c2'],
  [36,'transition9',
   '1da70de3a20d61b8e4ed5289168c3b36e08a60df519e713c75ba3b352cf1e5c2',
   '9fd2ed35e9fbf2cd7c63bb995a48b4dce3cca1fd735326c0bfe5fb8fe3b21248',
   '2be671fb0616cb9bab8e5fe4e361b55b656a7c061a5472793052d035bc7e2d24'],
  [37,'cavecages2',
   'fdfa636790b0f28158e1dcfcd71e65a7723acfc966edc969a5cbe46093aff99e',
   '30b8b2c3e482c706db6657563d7d51a6fad6861b8b9183470229a4e5c2f5162f',
   '48fa44be3ecfdc9272020c26bb2a75ec65c83430e91b73481bd057b457d534a5'],
  [38,'cavecages3',
   '18986c010f72af9b289d4fe06609b24dd87ff3e848a60aada2704eb2b440fc41',
   'a6e17a8be5730643556524fc3656d0a0ce337481aa8edaf577fdd9519702d5e9',
   '34bf9c5b21c7f55dd72b4eb0643e5e2640f0b48dc73e8518a6fa7fa28b8e39b4'],
  [39,'cavecages4',
   '55863aa2e15f6a6fcb8c71f1c491cb205e446456ea30412c3e254899e211210d',
   '8f10b7617c36461d1ff128c56b1231ed4259d178f150fa2d6865270dc3d0620f',
   'e3375cb210367558faa96b037341e77cb3348c1f194659441e9ea2b56119fd99'],
  [40,'largecavehall3',
   'e9d191afe8d0de9f07d493341e404e28d3d98f43e4a9f8a78d41ef12a3a5a463',
   '7f31a7e05f870188c4b374b4ab3b8bbb8a3d58a8e29dda09f7bc20933a918d55',
   'db32d21894528c628aeb072fd16b0070020bad654a90743c8244aa047fdee252'],
  [41,'transition10',
   'a63128d226e1929a11370bd03ecad97615a7fc7eed95ddc8109ae9fdd1856fb4',
   '01ee97c96c1af4a6c92701cd03d0ff6d7591b219267e25c36d9c82ca6ca43049',
   '957a9a896dcec2162170eb56518a544f88fc1e281344bcfcbd7ffbe7c1ef9a26'],
  [42,'grandcageroom',
   '39c4857a8cd98204d5f1e6839ee80c0e1d758fdbc48ab68b453a37dca4c4fb70',
   'cd90e1b12c80d0e739e9de746673c81188fc0596d660bbb644c96484d44650ed',
   '398e7c320f953fff1c11274c4f05e0de3d1cc8b5392e79deb5c299e61eec4fd8'],
  [43,'largeendcave',
   '9d06e9069a351cc87b2cec04d20e1ba7b1db10927b6a724a48a30174e554ac40',
   '89c9703821b4141f25569eb4be83d8e5f4fcebbd11b973db9c27955a3a98324c',
   '9ce528964abcf3036342e506593099873d1ef96cd2127e52e4fd9926be80aa95'],
  [44,'spiralhallway',
   'f44909fa34cb2554572371b0d481424a4fe2b5bc5fb400885e1e59175ebbdc5a',
   'ca46a28c6bcfa83df400943f0a6fbcd49c4862ca7eb491773a2762d8fa3bc5d5',
   '2995108c2f0d0b3bd49713f1a20d4f5af375c1866af642f46c2882f3c0c18e50']
].map(([index,name,cell,mesh,shaders])=>({
  index,name,cell,mesh,shaders,
  path:`appearance/mesh/poi_all_bunker_mad_bio_s01_r${index}_${name}_mesh_r${index}.msh`
}));
const bakedCells=new Set([1,10,33]);
export function bakedCell(path){
  return extension.some(c=>bakedCells.has(c.index) && c.path===path);
}
export function extendedCell(path){
  return extension.some(c=>c.path===path);
}
export function previewWallKey(room,extended=false){
  const c=(extended?cells.concat(extension):cells).find(c=>room.index===c.index && room.name===c.name && room.mesh===c.path);
  if(c && digest(JSON.stringify([room.lights,room.fog]))===c.cell)return 'prelit:'+c.path;
}
export function previewWallPath(source,extended=false){
  if(typeof source==='string' && source.startsWith('prelit:'))
    return (extended?cells.concat(extension):cells).find(c=>source==='prelit:'+c.path)?.path;
}

// Keep the existing Hall 8 fallback for its original nine subsets, and
// leave the neighboring cells on their generic path for unqualified parts.
export function qualifyWalls(path,mesh,shaders,parts,sourceFor,companion,readOriginal){
  const c=cells.find(c=>path===c.path) || extension.find(c=>path===c.path);
  const match=c && mesh && digest(mesh)===c.mesh && shaders.length===parts.length &&
    shaders.every(Boolean) && digest(shaders.map(digest).join(''))===c.shaders;
  for(const p of parts){
    const w=p.wall;
    if(!w)continue;
    if(w.kind==='pane'){
      if(match && c.index===(w.water?10:42) && p.texture && p.cutout &&
         !p.punchout && !p.blend && !p.normal && !p.basis && !p.light && sourceFor(p.texture)===w.main){
        delete w.main;
        w.cell=c.index;
      }else delete p.wall;
      continue;
    }
    if(w.bakedMain){
      // Before these verified subset records, the filename heuristic
      // treated the opaque walkgrate detail and footer as cutouts.
      const alpha=w.kind==='alpha' && w.threshold===1 && p.cutout;
      const bulb=w.kind==='bulb' && !p.cutout;
      const grille=w.kind==='simple' && w.bakedMain==='texture/bunk_mine_walkgrate_a1.dds';
      if(match && (alpha || bulb || grille || bakedCells.has(c.index)) &&
         p.texture && sourceFor(p.texture)===w.bakedMain &&
         !p.normal && !p.basis && !p.blend && !p.punchout && !p.light &&
         (!p.cutout || alpha || w.bakedMain==='texture/bunk_mine_walkgrate_a1.dds')){
        p.cutout=false;
        delete w.bakedMain;
        w.cell=c.index;
        w.baked=true;
      }else delete p.wall;
      continue;
    }
    // Do not infer alpha from the word "grate". These exact W2 passes
    // are opaque. Only promote the candidate TBN once both pins and the
    // source pass agree. Real cutouts and fallback aliases stay intact.
    if(match && w.grateFrame && !p.punchout && !p.blend && !p.light && p.cutout){
      Object.assign(p,w.grateFrame);
      p.cutout=false;
    }
    delete w.grateFrame;
    // c_emismap is opaque. MAIN.a selects self-illumination, not
    // coverage. Its prelit pass has no normal or tangent dependency.
    if(match && c.index!==27 && w.kind==='lamp' && p.light && p.texture &&
       !p.cutout && !p.punchout && !p.blend && !p.normal && !p.basis){
      delete w.hall8;
      w.cell=c.index;
      continue;
    }
    if(!match || !p.basis || !p.normal || p.blend || p.cutout || p.light ||
       !(w.kind==='simple' || w.kind==='detail')){
      if(c?.index!==27)delete p.wall;
      continue;
    }
    delete w.hall8;
    w.cell=c.index;
    const main=sourceFor(p.texture);
    // Only these exact MAIN names in the verified tour have companion
    // sheets. No alpha, emissions, detail, normal or cutout substitutions.
    if(!/^texture\/(?:bunk_mine_|cave_rock_mine_)[a-z0-9_]+\.dds$/.test(main))continue;
    try{
      const sheet=companion('texture/pbr/orm/'+main.slice(8,-4)+'_orm.dds');
      if(sheet && ![p.normal,p.texture,w.detail].includes(sheet))w.orm=sheet;
    }catch{ /* A missing companion must not drop authored relief. */ }
  }
  if(match)restoreJamb(c,parts,readOriginal,sourceFor);
}

// Two mirrored frame panels each lost the lower corner when the HD
// passage was subdivided. Keep the split rim and all its original triangles.
// Restore each missing face using the same panel's stock UV and light.
// Never borrow the underside UV from the coincident horizontal panel.
const jambs = new Map([
  [16,[6,1028,488,490,705,255,'c0cbada31edd0020e71e04a3f86451b49842a36c64572f04157c34e9cc801ac1']],
  [17,[4,489,208,209,355,61,'f3ac59770b027023e174d2383682a0eeba3311424d02777551874601cdafc235']],
]);
function restoreJamb(c,parts,readOriginal,sourceFor){
  const spec=jambs.get(c.index);
  if(!spec || !readOriginal)return;
  const [slot,count,upper,inner,lower,original,hash]=spec,p=parts[slot];
  if(p?.wall?.cell!==c.index || p.wall.kind!=='simple' || !p.basis ||
     sourceFor(p.texture)!=='texture/bunk_mine_rust_base.dds' ||
     sourceFor(p.normal)!=='texture/bunk_mine_rust_base_w2n.dds')return;
  try{
    const stock=readOriginal(c.path);
    if(!Buffer.isBuffer(stock) || digest(stock)!==hash)return;
    let frame=false,cap=false,corner,tip;
    const [boxCount,edge,side,top,left,right,originalTip]=c.index===16
      ? [781,425,236,733,293,292,184] : [358,193,88,347,127,126,23];
    chunks(stock,(tag,b,path,form)=>{
      if(form || !path.includes('SPS '))return;
      if(tag==='NAME'){
        const name=b.toString('ascii',0,b.length-1);
        frame=name==='shader/bunk_mine_rust_base_cs8.sht';
        cap=name==='shader/bunk_mine_rust_electricbox_cs8.sht';
      }
      if(cap && path.includes('VTXA') && tag==='DATA')tip=b.subarray(originalTip*36,(originalTip+1)*36);
      if(frame && path.includes('VTXA') && tag==='DATA')corner=b.subarray(original*36,(original+1)*36);
    });
    if(corner?.length!==36)return;
    const v=Buffer.from(p.v,'base64'),basis=Buffer.from(p.basis,'base64');
    if(v.length!==count*24 || basis.length!==count*7 ||
       !v.subarray(lower*24,lower*24+12).equals(corner.subarray(0,12)) ||
       !v.subarray(inner*24+20,inner*24+24).equals(corner.subarray(24,28)))return;
    const frameBasis=basis.subarray(upper*7,upper*7+7);
    if(!frameBasis.equals(basis.subarray(inner*7,inner*7+7)))return;
    const face=Buffer.alloc(6);
    face.writeUInt16LE(count,0);face.writeUInt16LE(inner,2);face.writeUInt16LE(upper,4);
    parts[slot]={...p,
      v:Buffer.concat([v,corner.subarray(0,12),corner.subarray(28,36),corner.subarray(24,28)]).toString('base64'),
      basis:Buffer.concat([basis,frameBasis]).toString('base64'),
      i:Buffer.concat([Buffer.from(p.i,'base64'),face]).toString('base64')};

    // Close the hairline between the two upper bevels. The casing's ledge
    // has the same position but a different atlas island and tangent sign.
    const q=parts[slot+1];
    if(q?.wall?.cell!==c.index || q.wall.kind!=='simple' || !q.basis || tip?.length!==36 ||
       sourceFor(q.texture)!=='texture/bunk_mine_rust_electricbox.dds' ||
       sourceFor(q.normal)!=='texture/bunk_mine_rust_electricbox_w2n.dds')return;
    const b=Buffer.from(q.v,'base64'),t=Buffer.from(q.basis,'base64');
    if(b.length!==boxCount*24 || t.length!==boxCount*7 ||
       !v.subarray(top*24,top*24+12).equals(tip.subarray(0,12)) ||
       !v.subarray(side*24,side*24+12).equals(b.subarray(left*24,left*24+12)) ||
       t[right*7+6]!==t[left*7+6])return;
    const seam=Buffer.alloc(12);
    [edge,side,top,left,right,boxCount].forEach((n,i)=>seam.writeUInt16LE(n,i*2));
    const plate=Buffer.concat([Buffer.from(parts[slot].i,'base64'),seam.subarray(0,6)]);
    parts[slot+1]={...q,
      v:Buffer.concat([b,tip.subarray(0,12),tip.subarray(28,36),tip.subarray(24,28)]).toString('base64'),
      basis:Buffer.concat([t,t.subarray(right*7,right*7+7)]).toString('base64'),
      i:Buffer.concat([Buffer.from(q.i,'base64'),seam.subarray(6)]).toString('base64')};
    parts[slot].i=plate.toString('base64');
  }catch{ /* Missing source data retains the previously verified geometry. */ }
}
