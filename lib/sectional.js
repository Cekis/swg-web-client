import {createHash} from 'node:crypto';
import {chunks} from './iff.js';
import {propFrame} from './tangent-frame.js';

// Private model keys for the managed local preview. The same appearance in
// gameplay or another building must use its ordinary resource key.
const hash=b=>b && createHash('sha256').update(b).digest('hex');
const targets=new Map();
function fixture(path,cells,chain,consoleBody=false){
  const entry={path:'appearance/'+path+'.apt',cells,chain,consoleBody};
  targets.set('furnished:'+entry.path,entry);
}
const consoles='frn_tech_console_sectional_';
for(const [id,[apt,lod,mesh]] of Object.entries({
  b:[
    'fc80984e49b5905b09bb7b19bd17c0a5047f1e976275627a1315d496e1843159',
    '61c6d06fee09144de51b6c647f6b8d8f9ee497965364b21bf6e265d1945a8dfd',
    '74c4d9d8975f5463e58c1059e256c0d38f131863519a526088c5d5de379b128f',
  ],
  c:[
    '7ef3198fe6386823172b8ae40dc4d3be412055ef0401de6d2525c87aebff549a',
    '2c15dbd8a0efb8432532d76ce06f2e3f271ed96173a3cdb959bc887250d18fe7',
    '7d9b2fb32aa79b79d20c1b63e257ac1610a36dc7fa79705cc8a8e8a0193baa0f',
  ],
  d:[
    'ee7092ad94933af24d8f960142bb6f5bcd6658b7736755bcdba257788af6e201',
    '73329e5f1a02f28c8ebaa60dbbe75a26108d164704c3c23821c5e4e757ce5103',
    '877d9345e25a4292fbd79ab652db63c4f556d1c6e598d20d772086e3c30c63d9',
  ],
})){
  const stem=consoles+id;
  fixture(stem,[id==='b'?25:10],[
    [stem+'.apt',apt],['lod/'+stem+'.lod',lod],['mesh/'+stem+'_l0.msh',mesh]
  ],true);
}

// The two measured CMPA files each contain one identity-transform mesh
// and one independent particle system. Only follow that exact mesh chain.
fixture('frn_all_lamp_candlestick_tbl_s2_lit',[4,41,42],[
  ['frn_all_lamp_candlestick_tbl_s2_lit.apt','2debff001d2038f224b0242a6da69befd7b6a2a2f504abbbac35b6d46e251568'],
  ['component/frn_all_lamp_candlestick_tbl_s2_lit.cmp','ce5ad4f45a4ad9ab0155d2429bd6589d7919e00e514ec027ee06f862dee0e0c7'],
  ['lod/frn_all_lamp_candlestick_tbl_s2_lit_c0.lod','88ada0d3e7bec88f0436a693b3c4834148f5ae7ea9accf09a6a09a9b0bec7cd8'],
  ['mesh/frn_all_lamp_candlestick_tbl_s2_lit_c0_l0.msh','3884b812484e85dc06b4793b95f3dfe38d9f8f86dbec50c9d60ed3b28f69ee8e'],
]);
fixture('frn_all_lamp_free_s1_lit',[5],[
  ['frn_all_lamp_free_s1_lit.apt','60d3ab13637a2aa740c01989773d8be48bf9915b64c43ea365e6661691784bf5'],
  ['lod/frn_all_lamp_free_s1_lit.lod','1fac04535a685408f119d44bcd7a0cd42d167d4af0ce5866b0cfccdc62c0f70f'],
  ['component/frn_all_lamp_free_s1_lit_l0.cmp','2f7cbd068339f6162329c9a32af51a3d8087b268e6a43d39530ad4ece759283e'],
  ['lod/frn_all_lamp_free_s1_lit_l0_c0.lod','ebeca40bca834a944de89b60bf7150ec774d6c3dc75dbb43c7b806f6f1154d53'],
  ['mesh/frn_all_lamp_free_s1_lit_l0_c0_l0.msh','6841f6a014dd0a32d69fdd09e364fbab799d5ec978ba14a2c9038565694351b6'],
]);
const lightPins=new Map([
  [10,'da5d114eab1b794864f2a6ad7490a222ec7198364e2fb98acfa45bbe35c63ba9'],
  [25,'7890f499cd84bcb05c3c4572e4d06a1e7a2bfec03a47a4ce1b8df3b4c1b17e20']
]);
// The original sectionals are local preview keys. They are independent
// of both the connected models and the managed HD furniture.
const originalProps=new Map();
function original(id,cell,parts,meshHash,pins,letters,zero){
  const path='appearance/'+consoles+id+'.apt';
  const key=(cell===25?'original-office:':'original-lab:')+path;
  originalProps.set(key,{path,key,cell,parts,meshHash,pins,letters,zero});
}
original('b',25,2,'a881047bc0c2df8b11b909f2018aeade31278d8c40585289de909242d18bbefa',[
  'ee8dd82f53a783190b0bc8014eb9308870ad720cbae4da83ef3ff9158d67dddc'
],['c']);
original('c',10,3,'45d98d19e5b399febef70232efb5f3b08746c42c8aaac2957d8693a2f310378f',[
  '130e1df229b21ae648e96c3fe3063ba3160565889d3ef63960bb799faf92fb65'
],['a','d'],[315,323]);
original('d',10,5,'a1e2fefbaff4bf3963280a9c68541efee8c8b5d804ed3581f9e2b53bd33fe7f4',[
  'bde49ed62b265c853f8f7e056881cbcc04504f2be163d4c885bbd9b1b4c33386',
  '50f45c133696b2533f5acea84cf9dc11d1e3b666ade7bfdc03777d998a4a9fae'
],['a','b','c','d'],[1118,1126,1188,1196]);
const originalSheets=[
  ['a','anim_console_screen_01.dds','7c2a7e954efa899a5a33fe4d2d20d55f62de035b4670a3e912529a9a8b96bed8'],
  ['a','anim_console_screen_02.dds','331c7a45b0d6fd3ce25d258d71d9d075ce7eee5c2de7ef06047db1df327ae9a8'],
  ['a','anim_console_screen_03.dds','96540eee3afe13ad726cf69c19ccc1366f7cd8637f802772935e8e73e0e4c5a5'],
  ['b','anim_console_screen_b_01.dds','621791e1709fab438669d08aaec8303bf19f0cf4c58d335d5f04bec881436930'],
  ['b','anim_console_screen_b_02.dds','8be040080697f5557b908f8023846617f6d524837eb1b72b494e256430a4e86d'],
  ['b','anim_console_screen_b_03.dds','3584d08d7b532e5694aecd74fc57a02aee561055f3044988d5eb9c5d8872c04f'],
  ['c','anim_console_screen_c_01.dds','6ccaf7704a1fe802810c802b8b018479f22bcf64125ae39d8afbc35b252b583e'],
  ['c','anim_console_screen_c_02.dds','c0078270339db7e199df3626b2610d1b656ee2a2cee6347a47d5308fd52b716d'],
  ['d','anim_console_screen_d_01.dds','ff5d02a5e55b45c99f59a2b051bd879c87f0b7e7682647216a7f9568849888ca'],
  ['d','anim_console_screen_d_02.dds','99e7eafdb0ce6c2472e7504db5a17f2fe17b638fa3014ea4be8f3312b68dc836'],
  ['','frn_tech_console_sectional_1.dds','1c6177b145e9c2e4be5291a9a577d481ec92b0f770894ee3dc350088b55a3000'],
  ['','frn_tech_console_sectional_2.dds','aec853ca90b7d0c72ce37af76bd0061af433f84a1c3f4b68f335c6e6fcd3d186'],
  ['','frn_tech_console_sectional_n.mb.dds','b8bd473b9d97ab56e3ab0a7bad75f3a398bd7e1fa4f2751ed5ca97c54fa877bb']
];

export function originalOffice(room,lookup,register){
  const {index,name}=room;
  if(!(index===25 && name==='office' || index===10 && name==='lab1') ||
     room.mesh!=='appearance/mesh/poi_all_bunker_mad_bio_s01_r'+index+'_'+name+'_mesh_r'+index+'.msh' ||
     hash(JSON.stringify([room.lights,room.fog]))!==lightPins.get(index))return;
  for(const p of room.props||[]){
    if(!/^object\/static\/item\/shared_item_tech_console_sectional_[bcd]\.iff$/.test(p.template))continue;
    const path=lookup(p.template);
    const entry=originalProps.get((index===25?'original-office:':'original-lab:')+path);
    if(entry?.cell===index && entry.pins.includes(hash(JSON.stringify([p.template,p.matrix])))){
      p.previewModel=register(entry.key);
      p.localLighting=true;
    }
  }
}

export function originalOfficeMesh(key,read){
  const entry=originalProps.get(key);
  if(!entry)return;
  const {path,cell,letters}=entry,fallback={path};
  const chain=targets.get('furnished:'+path).chain;
  for(const [name,expected] of chain.slice(0,2)){
    if(hash(read('appearance/'+name))!==expected)return fallback;
  }
  const mesh=read('appearance/'+chain[2][0]);
  if(hash(mesh)!==entry.meshHash)return fallback;
  for(const [group,name,expected] of originalSheets){
    if(group && !letters.includes(group))continue;
    if(hash(read('texture/'+name))!==expected)return fallback;
  }
  return {mesh,path,cell,original:entry};
}

// Native DOT3 uses the stored tangent without normalizing. At these six
// pinned stock vertices its length is below 3e-6. Keep its signed-byte
// zero value and handedness, without inventing a direction. Every other
// vertex still passes the ordinary normal and tangent checks.
function consoleBasis(vertices,count,zero){
  if(!zero)return propFrame(vertices,count,true);
  if(vertices.length!==count*48)return;
  const parts=[];
  let start=0;
  for(const i of [...zero,count]){
    if(i<start || i>count)return;
    if(i>start){
      const span=propFrame(vertices.subarray(start*48,i*48),i-start,true);
      if(!span)return;
      parts.push(Buffer.from(span,'base64'));
    }
    if(i===count)break;
    const v=vertices.subarray(i*48,i*48+48);
    const normal=propFrame(v.subarray(0,32),1,false);
    if(!normal || v.readFloatLE(44)!==1 ||
       !(Math.hypot(v.readFloatLE(32),v.readFloatLE(36),v.readFloatLE(40))<.000003))return;
    parts.push(Buffer.from(normal,'base64'),Buffer.from([0,0,0,-127]));
    start=i+1;
  }
  return Buffer.concat(parts).toString('base64');
}

const rooms=new Set([...targets.values()].flatMap(t=>t.cells));
export function furnish(room,lookup,register){
  if(!rooms.has(room.index))return;
  const pin=lightPins.get(room.index);
  if(pin && hash(JSON.stringify([room.lights,room.fog]))!==pin)return;
  for(const prop of room.props||[]){
    const key='furnished:'+lookup(prop.template);
    const item=targets.get(key);
    if(item?.cells.includes(room.index)){
      prop.previewModel=register(key);
      if(!item.consoleBody && room.lights?.length && room.environment)prop.localLighting=true;
    }
  }
}
export function furnitureMesh(key,read){
  const target=targets.get(key);
  if(!target)return;
  let mesh;
  for(const [path,expected] of target.chain){
    mesh=read('appearance/'+path);
    if(hash(mesh)!==expected)return {path:target.path};
  }
  return {mesh,cell:target.consoleBody?target.cells[0]:undefined};
}

// Pin the switcher and its template. Repeated frames are deliberate, and
// the four displays have different intervals. No guessed fallback frame.
const chassis='shader/anim_frn_tech_console_sectional_asbe22.sht';
const switches=new Map([
  [chassis,'640f8bbb557e35a37c4087cdada81ee479094b9f3117f4f533ffd2ccf3dbe86f'],
  ['shader/anim_console_screen_aef11.sht','5547084746fc73a4ea5995aa2e519845237f4776c08033f74478f78e96bd1f22'],
  ['shader/anim_console_screen_b_aef11.sht','65f0c815d5190b4bdc27371d35e1895e217da9bec5d96fd424d4948ac71d3d2e'],
  ['shader/anim_console_screen_c_aef11.sht','5354d0cf59af4e9b410d05c44dcc659fa763b70daa6fc99fc31e43d828999e3f'],
  ['shader/anim_console_screen_d_aef11.sht','48a7a426e12c5ed4a1c75620a9143232f517e1a8a1e1b3c896948149479a96bc'],
]);
const text=b=>b.toString('latin1').split('\0')[0].replaceAll('\\','/').toLowerCase();
export function sectionalSurface(cell,read,register,name,vertices,count,flags,original){
  if(!lightPins.has(cell)||!switches.has(name))return;
  const raw=read(name);
  if(hash(raw)!==switches.get(name))return;
  const body=name===chassis;
  if(body?flags!==0xd205:flags!==0x1105 || vertices.length!==count*32)return;
  let base,frames=[],seconds,total;
  chunks(raw,(t,d,p,form)=>{
    if(form)return;
    if(t==='NAME')base=text(d);
    if(t==='0000' && p.at(-1)==='DTST'){
      total=d.readInt32LE();seconds=d.readFloatLE(4);
    }
    if(t==='TEXT' && d.toString('ascii',0,4)==='NIAM')frames.push(text(d.subarray(4)));
  });
  if(total!==frames.length || !(seconds>0))return;
  const shader=read(base);
  if(!body){
    if(hash(shader)!=='bd33741659bd3c322ae37dc8c0f4ddadbe940502db273538db6a34a9fe14d5f7' ||
       hash(read('effect/a_emis_full.eft'))!=='ed7d095f8d6659743fc8adfac410c58a32d38f4ecc7fe84530897f6ebde936f9')return;
    const keys=frames.map(register);
    return {texture:keys[0],screen:{keys,seconds}};
  }
  if(hash(shader)!=='dc6a1e243fdfd6834d3b4c3c9a5b629423e3e8116a4d4e527dd04ba338e5e5a1' ||
     hash(read('effect/a_specmap_bump_emismap.eft'))!=='79d170edef7b9b65cf74633f0bbf5a9e2640395a48673837715f7769f481ba4f')return;
  const basis=consoleBasis(vertices,count,original?.zero);
  if(!basis)return;
  let normal,power,specular,slot;
  chunks(shader,(t,d,p,form)=>{
    if(form)return;
    if(t==='MATL'){
      specular=[52,56,60].map(i=>d.readFloatLE(i));
      power=d.readFloatLE(64);
    }else if(p.includes('TXM ')){
      if(t==='DATA')slot=d.toString('ascii',0,4);
      if(t==='NAME'&&slot==='LMRN')normal=text(d);
    }
  });
  const keys=frames.map(register);
  return {texture:keys[0],normal:register(normal),basis,
    sectional:{cell,keys,seconds,power,specular}};
}

// The remeshed R5 floor lamp no longer has a self-illumination mask. Both
// of its atlas sheets have solid alpha. The Full library still includes
// the high-resolution version of the source mesh's emissive sheet.
export function litLampParts(source,read,original,register,parse){
  if(source!=='furnished:appearance/frn_all_lamp_free_s1_lit.apt')return;
  const sheet='texture/frn_all_lamp_free_s01_emis.dds';
  const shader='shader/frn_all_lamp_free_s01_emis_ae9_phong.sht';
  let body;
  try{body=original('appearance/mesh/frn_all_lamp_free_s1_lit_l0_c0_l0.msh')}catch{return}
  if(hash(body)!=='db38eda00213382f185a8bf175f63c2468e9b3d0c7173ae7f064a1140ef310b3' ||
     hash(read(shader))!=='5f919bdbdb7bbcc6e21276be97be98adc512e68a1bc29ca31972ce697bad7aea' ||
     hash(read('effect/a_emismap.eft'))!=='137b49f556df06aad4dcc510dc46d8bbca723ee8bf5100c81e9f9698c1b113cf' ||
     hash(read(sheet))!=='81d4a4bd28b47c0feef869f19fca7752d689e7b98d6557ca50b1dccf0be3a973')return;
  const texture=name=>name===shader && register(sheet);
  texture.roomProp=true;
  texture.prop=(name,v,count,flags)=>{
    if(name!==shader || count!==282 || flags!==0x1105)return;
    const basis=propFrame(v,count,false);
    if(basis)return {sector:{family:'a_emismap',basis}};
  };
  const parts=parse(body,texture);
  if(parts.length===1 && parts[0].texture && parts[0].sector)return parts;
}
