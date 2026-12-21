// Opt-in operator proof for the four verified HD mossy rocks. No archive or
// request may supply a filesystem path. A missing match keeps the stock part.
import {rockArchiveReader} from './rock-trees.js';
import {isAbsolute,join} from 'node:path';
import {realpathSync,statSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const sha=b=>createHash('sha256').update(b).digest('hex');
// mesh name suffix, original serialized geometry + material, MAIN, NRML, W11
const records=new Map([
  ['m_a1',
   '1311267b6d1528f1a1c6a2a76558aa50eaf2bc6ff3dd8f662c9141ec7d224a53',
   'f051ea4d9506732025ffe6d8b4c8626f1b73b78017c974d3ec45ea9531dbdfce',
   'ac62ec5586bad9fe4a453453cd4d7db23b6d157d6a745d7a830c6c0b08ed8d73',
   '02e75a01926b6830a298d2732871f3ec1b5e012155e0e9584a7260111040fb85'],
  ['sm',
   '1f680b12d4e286ae3e1e0bd90b7326e0712a3369d46d9093126d079692377b9c',
   '8404077f00cc3275599431da514c39b09d541f1fc742420eb8d05197d67496cb',
   'a5fb345ffd09ff77ff1d1513e9b2dc68ea2a44e68c98f6d7f6aced10dc1b34a2',
   '160edc5a8cd1ea948e5f8de829138e61bb0be61fececc3b535dab5262a6a4b54'],
  ['m',
   'cf90491f34a9946ce42c77a4c3291ec41db498824d8f367058a1a1e682a4304d',
   '02495a5b7017d244a3156d9e1e40799878492caf6818bb35348fb03004542444',
   'a5136ce2c974284478440013d02232952ba99dc25ff3f265376571c4d236c6ae',
   '0b2589f223bebb96480a396801daac626aeaef99d29b2ffd9a83217c83d18283'],
  ['lg',
   '54f54be6d0058798a452f593dc5966e32a651c31f2a2b8060a5cc4248dc7a503',
   'fad63f78e01c6b24b1a21ba8a601a412a0d10b2ae3e483e0c4a6fdeb1d4dbf02',
   '1ff7770909762bf67e6219c81aaf2d3798a358298c9a5e93f5d6512cfe8a5d55',
   'b829dfc50eb9137dc7e3441d7fbc126dde6611c8b908f92aa0bbe59d5e1a1f0e']
].map(([id,body,base,nrm,orm])=>[
  'tree:appearance/mesh/rock_endr_mossyrock_'+id+'_l0.msh',
  {stem:'w4_rock_endr_mossyrock_'+id+'_l0',body,base,nrm,orm}
]));

export function selectRockSource(env){
  const {SWG_HD_ROCK_ORM_TRE_ROOT:pack,SWG_HD_ROCK_ORM_TRE_SEAL:seal,SWG_HD_ROCK_ORM_ROOT:loose}=env;
  if(pack===undefined&&seal===undefined)return loose;
  if(loose||!pack||!seal)return;
  return rockArchiveReader(pack,seal,records.values());
}

function looseSheet(root,stem){
  if(!isAbsolute(root))return;
  const name=join(root,'texture','pbr','orm',stem+'_d_orm.dds');
  if(realpathSync(name)!==name)return;
  const size=statSync(name);
  if(size.isFile()&&size.size===5592560)return readFileSync(name);
}

export function addRockSheet(root,source,parts,read,images,prefix='hd:',sourceFor){
  const record=records.get(source);
  if(!record || parts.length!==1 || parts[0]?.fixture?.family!=='a_simple_bump')return;
  // The four reference hashes include pre-library DDS keys. Compare the
  // original representation without modifying the scoped keys sent to the GPU.
  const canonical=prefix==='hd:' ? undefined : (_,value)=>{
    if(typeof value!=='string'||value.length!==24)return value;
    const path=sourceFor(value);
    return typeof path==='string'&&path.endsWith('.dds') ? sha('hd:'+path).slice(0,24) : value;
  };
  if(sha(JSON.stringify(parts,canonical))!==record.body)return;
  const {stem,base,nrm,orm}=record;
  const key=sha(prefix+'rock-orm-v1:'+orm).slice(0,24);
  try{
    if(!images.has(key)){
      const bytes=typeof root==='function'?root(stem):looseSheet(root,stem);
      if(bytes?.length!==5592560 || sha(bytes)!==orm ||
         sha(read('texture/'+stem+'_d.dds'))!==base ||
         sha(read('texture/'+stem+'_n.dds'))!==nrm)return;
      // The approved hash covers the BC3 header and all twelve mip levels.
      images.set(key,{type:'application/octet-stream',bytes});
    }
    parts[0].fixture.rockORM=key;
  }catch{ /* Optional inspection media may be absent. */ }
}
