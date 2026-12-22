import {createHash} from 'node:crypto';
import {chunks} from './iff.js';

// Known static outer hulls. Pin root, component, ordered child LODs,
// number of placements and ordered mesh sets (stock fallback or Full).
// Sequence digests cover concatenated, fixed-width SHA-256 hex strings.
const assemblies = new Map([
  ['appearance/lod/mun_tato_garage_s01_u01.lod', [
    '84390dbede7c30d1f70c66fbb6c6bd12c48176bce6bb3bad73307210a86fd229',
    'b852560a96d4180b408f306d2c9f4ea17815cdc508b8683ba2ce9185c706db35',
    '7fe1ead0d082100b51cb933e03d56d3f52c7640ee59659b92e1ca8eac01c1bfe',
    2,
    '776f2e904f94e7870bd7b28b00957fe6d19765684578886149ba3d147f79c477',
    'ff1f219f5706ddf5d85f9a712b1e47bca31673a1a97cfde3cb732e5262fc3f6f']],
  ['appearance/lod/mun_all_military_base_gate_house_impl_s01.lod', [
    'feab04c135409e460fcdeaf6663c2074a579fe88a3b32ea417429d702119e10e',
    'f54b78fe36e05a2ec7e47c735b2206cc6a4d03116568f388b9d52814c13526d7',
    '2c11c107f717dca6b1cf7338e68e5ae5633084a6e369ae1e3b55d3dcd185d884',
    2,
    'fdc1edd376500a66e1dac430ffaef3f96b083b8fd2bd601ea027e9820d72878a']],
  ['appearance/lod/mun_nboo_garage_s01_u01.lod', [
    'fadf84a8e2cad03c99750373f662569748852d4a83c13407bd1922cd8793589e',
    '852939fc04b4a56f3a9345559f6bf5631e561e8a87d2a8ebd509b925104bc27a',
    '8bedb5a2dcec627a5003a60f42ba9b389c2352ecbf4e001e862a9f4034fcc723',
    2,
    '1b7904f74bc335e2b74bbd47f9a541fd344c449e4c844a9955f59257d5f19b40',
    'fbfc750245bc877935896317deecaa01d6afb8fbe0e73e6c60a3817b4b14b519']],
  ['appearance/lod/thm_nboo_thed_imprv_bronze_arch.lod', [
    '98def34884876a1db3e677f0f088c52cc92b14d9b9be6e6bf4a087e2031435b4',
    '9b348000c414f0c3242de03a3edfcc811b6724898f25ea9ceb3d85f36787308d',
    'e3ff5032f7943eaefc6dc3e6ee7274d258a3aac05167562f420df7173abeb01c',
    3,
    'd26682c1d5bbba9b611d2c357bcbbbd40590b9d5d319461a194b16c19ef14d17']],
  ['appearance/lod/mun_nboo_bank_s01.lod', [
    'd797dd827e0f770d167dd2da3b5084c4dc596a52d749e757c33ebf3f1e9cf266',
    'f11db5f7d6107dc732d3c349ce3df5c3efbab6527e62ee42a7ea5de2e534e099',
    '7ec36ff78674e37f1df8963623c0ac0f1d7d9e00743cd36954dd99f9b1bef5d4',
    2,
    '9136611b8a93f63b008c9d92268ea478e4dd989ec523fc2774d513c623a3bfb1',
    '7b18a38d9a5369e3f47edfbc0dcb7efa8e0ec9cf8416164f7668f3ed0e3c83f6']],
  ['appearance/lod/thm_nboo_thed_imprv_triumval_arch.lod', [
    'd5e45064645fd95ec9b55c958223ce53de7d150475427c54399b5eaf580ab2a8',
    'cfa510541318ca4f164f8f2912cab3bc0b53ab52fd2213bd9017a388b67d6ef8',
    '40bc7e60ded4399c6e1006ab9e2d9c69b6ed66d5200556b2f53a2709ff1eb080',
    7,
    '9e84a6b6f6580516da5638a4d72866029f89b9a9639d134a6b2c3cefd2b1633c',
    'b11953e7a5891e44233c2ed7e1631c52a868111b0097c5aece6c3de44d8560e0']],
  ['appearance/lod/thm_nboo_thed_power_generator.lod', [
    '091ad09aee1a1dcd7a38bac4cd077e86fee779b913169ca666d195ab58dc7e2e',
    '713b5c01193fdebde0e4291533ee830bc88da3cba3c74c11b5b5bbe9d374d4f2',
    'e3706a722f4011c976e951af60fa9ef298bf3a0238062a58d4b39e03f591e53c',
    9,
    '64debfde85d38f04e14d302abfd6a121c4fb34e5316f09d445be0b5e58929fa8',
    '834c04b43c393c632abafe6a253d26e214efef2e5c9f5877dee1fc1946a1625e']],
  ['appearance/lod/rock_agrlt_geyser_main.lod', [
    '711557a2131d863cd81615f5c5583a03c54dcd8b1759fb1a3ff967e1bd5bfeec',
    '8f9509e60e6ab79135daee3f33901c6fbbddbaee406f5af3faee9a80e521146a',
    'bc62e97537fea0755aae50beeeda5a1522876439f3e69d092be687981fc28272',
    12,
    '492d8eef1405f3664d2d7eeed65b22226fe4c306adef2959412e9ed3e68fce65',
    '2cd4d0bc5ade160a3470415d0e3c588ee7f06f8f6ebc9884ccb2b57591c36522']],
  ['appearance/lod/mun_corl_garage_s01_u01.lod', [
    'b13e7a47f30e479f38eddeb56959998dbdd7120e2c656cfb0d226ef5c9bdce2e',
    '92da66201bc5cac31d27a593419fc092d5c30629ae861626c6e68cb78c6e7d9e',
    '01c47a53b3ef46b5770ccd732cb63c438a46c68eb8c443c3463303a30a9a1154',
    2,
    '58fb1cab69d5d8334e43d0e6539be655a9bf1dde1ad8efa93df69868584e0953',
    '4f0f566e4b4b896c5849a3f69816acd361aa07fd3aeda769ed936f655e21970a']],
  ['appearance/lod/thm_nboo_thed_theed_palace_r0_mesh.lod', [
    'b1d9ee8400cfe385976483daaccee8fcc62c72b9b787a94130c7d9540269d45e',
    '537d43e89962cfd9eb37aeedced6ca2bc1bdc0be67d338d3c02ba16d3d7e3e68',
    '6ee5c2a2ae9cca76e2c12ce8b6c5cd1e01b2adfaa8c9f6e69d890beae7f7da73',
    10,
    'c43aecb0fb864e2d24a1ec3c5d1a21373ee2b3dcd8fb849d06396b5198c256ec',
    'dcc83203808ac014b9b40c33f56f8131a9c9b85895916ae332064965ac820842']],
  ['appearance/lod/mun_all_military_base_guard_house_rebl_s01_r0_mesh.lod', [
    '1da5fb6c87a5374ffad111ce257797942b353c8d150392ebfb172f32054edcc7',
    '474f7b3fbd6b52ca6147d210ee254fc22c44388b2eaf80420ac0e4b74456ac14',
    '5fdb22dc639544afe2937f59488e0472a8a476c8c488bfe6c917f3f6137f33e3',
    4,
    'b5fdb78ff9ad75f79f607f40db63002c25d86f840497243998ef56b44fb1062a']],
  ['appearance/lod/mun_all_military_base_guard_house_impl_s01_r0_mesh.lod', [
    '96024a43c1246b91f92728a4b909a12de31fa13a839c12c6b64a063a1e56de16',
    '959d44ffa21279ae57e8f84380dda2010606a5c4e5d83a33b47ec2a6bf11e1c6',
    'b10a6c1ce381ffc9b97ab4d3d93e8b44cfe1233a25ca75b76e307fc353cfd830',
    4,
    '7867ea4476b121124acabe85468c4cc179a76de59553bafc9f6fa21251241b31']],
  ['appearance/lod/mun_nboo_guild_combat_s01_r0_exterior_mesh_exterior.lod', [
    '1e9ebe62b35873c5e206efc3f71c3a74d07a9abe6f940ea79b5d99e335d124ab',
    '7bf2c3e89e8790eb76e2f370511ae98c9e60bea066296ef1270b5eaf6ee19231',
    'c5b8e8fc702aee24b24994088469b851e22343bd69a1b3dd9a7edc4656dde314',
    2,
    'cce61139f0f150ac6a7dfe688958747c806fb7a54f656b96d4d350f6f4deaedd',
    'a2b2c262850e012687ad22a2b84ca3f968e18923c40d86a0adc75337a2ecb520']],
  ['appearance/lod/echo_base_pob_r0_mesh_r0.lod', [
    '4033ca02abf3b6b1fb6930c8208ecdca9444c0c7dba7b43c3ff6c10bca3825a3',
    'f32fb1c919faa76912e85510e49e0af6e61f80a3893496b63ceaca2563f0c387',
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    8,
    '917fc49c13c15a0a8eaff36bed6fceb4663d58a4592b6032ad863ac3101bf6ca']],
  ['appearance/lod/thm_tato_lucky_despot_r0_mesh.lod', [
    '00b9f898d7c97b7cccfde91cf1095b6385acd9b7e0be85c177ff314c342d3d61',
    'c4ed320dfbe556d049a36dee2640758b4069f838234036cc282c887266be2057',
    'fe626a4410006651a4f0bbc1b5bef9aed1106d3d5709ee144ec58442d872845c',
    7,
    '6c3fda48e5adb26f40403371b3cdfa968352c9b81cdfbcf74bc0d059fb46ab18']],
  ['appearance/lod/thm_tato_fort_tusken_r0_mesh.lod', [
    'b63f2cd9110db52fd2847c0e753e5b40537671c7157a7f0e87c5f6c3c52d06c0',
    '0996bd9bbd46cfaa05d7338f28edd653b65b75f30add9905054d10f1170a9aa3',
    'c654dc9c098499e71654e6c6f22ba6aad29da8381e995cd36b83c7899d5d1043',
    15,
    '28c560e935833576d0597e31e40ae4235372343bee235db76dac6e0b99f914f0']],
  ['appearance/lod/mun_corl_guild_combat_s01_r0_exterior_mesh_exterior.lod', [
    '941d28f3e00bd3480ab4e2aea59f331acd42946b59c858d42b031ac28b33e74c',
    '59ca41e589071e3ad9d34769c337eac9496d57d088dbd02cb24e124a727f65c1',
    '19faa5db17ddfd748200f374ec6da34784df3e1740ba2e53936ecfdd6d02f2e2',
    2,
    '13acc068fd5a864e8dea5946fc52546b6f4e3c7616f62606cd6d58343855a3c5',
    'd11309cd8ed134ba87334ee320dd192100f2c09eda38e2bfdd7f44da668b1566']],
  ['appearance/lod/mun_all_guild_combat_s01_r0_mesh.lod', [
    'ca05f88a444946fb6b7f0ed7f57f39412a3de358b2c7fe37b0e73541012954c6',
    'c29d8d14f2c07180621153f67be53063918be6a5eba3939cb739b138d656f02a',
    '2137682ad3dc1469f1f1b54dd9bf0612aa18e10a1c2356bd74422a0d9608321b',
    2,
    'e831d9ce990683e407e3fc975ccb1a61e0d580b07ec4b746d8e5a9f0193aea69',
    '23fe871834f12f0cd27820cf8eb275aba08b1af53186f0673260636ff3773bf5']],
  ['appearance/lod/thm_must_mining_outpost_r0_mesh_r0.lod', [
    '29de5bffa090fc5a8d022487e467e1b4af9130c34e5d53bbfa452d2199ce76ce',
    '08338d696b813d8adc82bce6bc07578c64c1824a9b0c84af338c021006f68657',
    'ee755302b3f719b7324875afeae087fef1fb2db64260b54248229f742568ca00',
    3,
    'cdf27124078ec50e41a2b60a940325d9e727778ca3346991eaba88c0327d9fe3']],
  ['appearance/lod/thm_yavn_temple_exar_kun_r0_mesh.lod', [
    '12c29c2583285d4dcf45d37f471c5ae02ebd639abf38b51d7496c5782957d140',
    'ffaa925d9f2351a3a1a699e4766ffe93cca8693079be4c2745ca9b9b29e35365',
    'd90464f3366abd7dc4cb6b703e18fee59ddb72169f9ecee7f3a64c3ea270df07',
    2,
    '05f01d6ab736c24ed4fdfdc0fa12f9aa43f0c4a7d30a89c76a64f5d011536c0c',
    'cd48aaf6549e2f00b359d4e923297e76e46c6fdf1ac384831fe22681a8474526']],
  ['appearance/lod/thm_tato_jabbas_palace_r0_mesh.lod', [
    '5d816e37208a11b1aefb1433f0430da9cca039a74b9243fc156e8d2b1ad6ab37',
    '34c4cef6d7ca23833a2949e5ae278ea732ac9f94e4e66ddb4e48c5f995b766aa',
    '1d3fd168eb2c66d93f9881a5d8da432615b39c33f849f86ee577b2385ea5d586',
    3,
    'a19c40c25e7a2a3fa87b624055e032fb578c6b5f3e16171426a5a54294d4216d',
    'b29994bc736742ffecd43814bae206f0795e05aaf463905d38c2e45556953e14']],
]);
const effect='8481477f6c31ed2ea4e7822cc7c93873d35fa99de9b367fa8209a4e887584af5';
const collisions = new Map([
  ['appearance/mesh/ply_all_house_lg_window_s02_hue_r0_mesh_l0.msh', [
    ['fc25940a0ab9464e0030beba0a1cae4f1bf3ec1422967442ac869ce264c4a1a8'],
    [[0,'shader/initialshadinggroup.sht','a46aebe112b9133f2e069a9b8ed275e7e9c7b9c5a0d3472f546b9835b6274b97'],[9,'shader/inviscollide.sht','a46aebe112b9133f2e069a9b8ed275e7e9c7b9c5a0d3472f546b9835b6274b97']]]],
  ['appearance/mesh/ply_tato_house_sm_s01_window_hue_r0_mesh_l0.msh', [
    ['37cc230af06e1b16952e9eab7f77d6d03ebec9926099e106c93373691ddb4d4d','43c0df756455445db897ed64f79c214d2b1456627f4bd4cdc182f8c38dda66ce'],
    [[7,'shader/e_invisible_collidable_phong1.sht','30feed7a354c0313cde582e9b87c39066645093b42b86acc5621acfb423f11cc']]]],
  ['appearance/mesh/ply_all_house_m_window_s02_hue_r0_exterior_mesh_l0.msh', [
    ['7e3d169dccbce5c0256f883f46a34c755094e8f4dad858a672141ed3b0155a83'],
    [[9,'shader/e_invisible_collide.sht','a46aebe112b9133f2e069a9b8ed275e7e9c7b9c5a0d3472f546b9835b6274b97']]]],
  ['appearance/mesh/ply_house_sm_s03_hue_r0_exterior_mesh_r0_l0.msh', [
    ['8d1b99a127f70256c140d1f34124a5dd857af410583d2e23175493b07fdff780'],
    [[1,'shader/e_invisible_collidable.sht','a46aebe112b9133f2e069a9b8ed275e7e9c7b9c5a0d3472f546b9835b6274b97']]]],
  ['appearance/mesh/ply_house_med_s03_hue_r0_exterior_mesh_r0_l0.msh', [
    ['bb39b106bdd014b5f4c6c3578ceaf1aec1b4e8d25c98d9cfbeefbf8446702143'],
    [[2,'shader/e_invisible_collidable.sht','a46aebe112b9133f2e069a9b8ed275e7e9c7b9c5a0d3472f546b9835b6274b97']]]],
  ['appearance/mesh/ply_nboo_house_sm_s01_window_hue_r0_mesh_l0.msh', [
    ['32773151a4b19e8b863157180c8bac43683e4e8ec7fbf37960997cfaabed05fd'],
    [[12,'shader/e_invisible_collide.sht','a46aebe112b9133f2e069a9b8ed275e7e9c7b9c5a0d3472f546b9835b6274b97']]]],
  ['appearance/mesh/ply_all_house_sm_s01_window_hue_r0_exterior_mesh_l0.msh', [
    ['edaa9d9dbc8cf26fb744f3ce86f5ef8d0ea48f1e64f1429595b38e4c617eeb28'],
    [[6,'shader/e_invisible_collidable.sht','a46aebe112b9133f2e069a9b8ed275e7e9c7b9c5a0d3472f546b9835b6274b97']]]],
]);

const identity = [1,0,0,0, 0,1,0,0, 0,0,1,0];
const u8Proto = Object.getPrototypeOf(Uint8Array.prototype);
const u8Tag = Object.getOwnPropertyDescriptor(u8Proto, Symbol.toStringTag).get;
const u8Buf = Object.getOwnPropertyDescriptor(u8Proto, 'buffer').get;
const u8Off = Object.getOwnPropertyDescriptor(u8Proto, 'byteOffset').get;
const u8Len = Object.getOwnPropertyDescriptor(u8Proto, 'byteLength').get;
const asBuffer = v => Buffer.isBuffer(v)
  ? v
  : ArrayBuffer.isView(v) && u8Tag.call(v) === 'Uint8Array'
    ? Buffer.from(u8Buf.call(v), u8Off.call(v), u8Len.call(v))
    : undefined;
const hash = b => {
  const buf = asBuffer(b);
  check(buf);
  return createHash('sha256').update(buf).digest('hex');
};
function check(ok) {
  if (!ok) throw Error('Unsupported exterior assembly');
}
function structure(b,kind) {
  const buf = asBuffer(b);
  check(buf && buf.length >= 12 && buf.length <= 65536 &&
    buf.toString('latin1',0,4)==='FORM' && buf.readUInt32BE(4)===buf.length-8 && buf.toString('latin1',8,12)===kind);
  return buf;
}
function childName(b,start,suffix) {
  const end=b.indexOf(0,start);
  check(end>start && end-start<=224 && end+1+suffix===b.length);
  return b.toString('latin1',start,end);
}

// CHLD order and the file suffix do not identify the near mesh. The
// nearest part of Fort Tusken, for example, ends with _l0_c0.msh.
function near(b,outer=false) {
  b = structure(b,'DTLA');
  let count=0,id;
  const children=new Map();
  chunks(b,(tag,bytes,p,form)=>{
    if(form || p[0]!=='DTLA') return;
    if(tag==='INFO' && p.length===2){
      check(count===0 && bytes.length%12===0 && bytes.length>0 && bytes.length<=120);
      count=bytes.length/12;
      for(let offset=0;offset<bytes.length;offset+=12){
        if(bytes.readFloatLE(offset+4)!==0)continue;
        // Exar Kun has one pinned root at 0..0. DetailAppearance clamps to
        // the sole child. Every distance-selected nested level must span >0.
        const far=bytes.readFloatLE(offset+8);
        check(id===undefined && (outer || (Number.isFinite(far) && far>0)));
        id=bytes.readUInt32LE(offset);
      }
    } else if(tag==='CHLD' && p.length===3 && p[2]==='DATA'){
      check(bytes.length>=4);
      const key=bytes.readUInt32LE(0);
      check(!children.has(key) && children.size<10);
      children.set(key,childName(bytes,4,0));
    }
  });
  check(count===children.size && children.has(id) && (!outer || count===1));
  const path=children.get(id);
  check((outer ? /^component\/[a-z0-9_]+\.cmp$/ : /^mesh\/[a-z0-9_]+\.msh$/).test(path));
  return 'appearance/'+path;
}

function components(row,b,read,decode) {
  const [root,component,layout,number,...sets]=row;
  check(hash(b)===root);
  const cmp=structure(read(near(b,true)),'CMPA');
  check(hash(cmp)===component);
  const paths=[];
  const structureHash=createHash('sha256');
  chunks(cmp,(tag,bytes,p,form)=>{
    if(form || tag!=='PART') return;
    check(p.join('/')==='CMPA/0005' && paths.length<16);
    const ref=childName(bytes,0,48);
    check(identity.every((v,i)=>bytes.readFloatLE(bytes.length-48+4*i)===v));
    check(/^(?:lod\/[a-z0-9_]+\.lod|mesh\/[a-z0-9_]+\.msh)$/.test(ref));
    if(ref.endsWith('.lod')){
      const lod=structure(read('appearance/'+ref),'DTLA');
      structureHash.update(hash(lod));
      paths.push(near(lod));
    } else paths.push('appearance/'+ref);
  });
  check(paths.length===number && structureHash.digest('hex')===layout);

  // No registered textures or response parts until every member passes.
  const members=createHash('sha256');
  let bytes=0;
  const meshes=paths.map(path=>{
    const mesh=asBuffer(read(path));
    check(mesh && mesh.length>=12 && mesh.length<=3*1024*1024 &&
      mesh.toString('latin1',0,4)==='FORM' && mesh.readUInt32BE(4)===mesh.length-8 &&
      mesh.toString('latin1',8,12)==='MESH');
    bytes+=mesh.length;
    check(bytes<=6*1024*1024);
    members.update(hash(mesh));
    return mesh;
  });
  check(sets.includes(members.digest('hex')));
  const out=[];
  for(const mesh of meshes){
    const entries=decode(mesh);
    check(Array.isArray(entries) && entries.length>0 && out.length+entries.length<=128 &&
      entries.every(p=>p && typeof p==='object' && p.texture));
    out.push(...entries);
  }
  return out;
}

// These invisible colliders are still intact in the archive. Only omit
// render subsets with the exact source, shader and effect that were checked.
function removeCollision(row,b,read,decode,expectedEffect) {
  const [hashes,slots]=row;
  check(hashes.includes(hash(b)));
  check(hash(read('effect/e_invisible_collidable.eft'))===expectedEffect);
  for(const [,name,digest] of slots)check(hash(read(name))===digest);
  const parts=decode(b);
  check(Array.isArray(parts) && parts.length>slots.length && slots.every(([i])=>parts[i] && typeof parts[i]==='object' && !parts[i].texture));
  return parts.filter((_,i)=>!slots.some(([which])=>which===i));
}

// Pure server-side resolver. Neither the catalogue nor the reader comes
// from a browser or a game packet. No generic component descent is enabled.
export function staticExteriorDecoder(assemblies,collisions,effect) {
  return function exteriorParts(path,b,read,decode) {
    if(typeof path!=='string'||typeof read!=='function'||typeof decode!=='function')return;
    const row=assemblies.get(path), hidden=collisions.get(path);
    if(!row && !hidden)return;
    try {
      const buf=asBuffer(b);
      if(!buf || buf.length>6*1024*1024)return;
      return row ? components(row,buf,read,decode) : removeCollision(hidden,buf,read,decode,effect);
    }catch{return;}
  };
}

export const exteriorParts=staticExteriorDecoder(assemblies,collisions,effect);
