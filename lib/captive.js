// Only the two static animal displays in Caveroom 2. Never convert a live
// creature, rerig a model or reinterpret another h_color2 shader.
import {createHash} from 'node:crypto';
import {standingRabbit} from './captive-pose.js';
import {chunks} from './iff.js';
import {skinFrame,normalName} from './tangent-frame.js';
import {paletteColor} from './characters.js';

const displays=[
  {template:'object/static/creature/shared_corellia_durni.iff',path:'appearance/durni_hue.sat',
    shader:'shader/w2m_durni_hue_hc8.sht',paint:'texture/durni_hue.dds',palette:'palette/creature_rabbit.pal',
    proof:'f1ee59f9d212bd6119316c384b36ac288adaef1b0e1ca3609c0e52d23bebb671',
    colors:'f049f9bd296f36aac588e4cd310726978653829abac5a4e5245e7f886cfa91a4',
    albedo:'f031e7e2905447a692f55321109940439c377b120de5e2fea785ec2a8fe3292a',
    normal:'2a0777e9a5b69d0ca4afb985c41e71cdcf0d5c4c0df7fc3dbe6e6aee1e188bd4'},
  {template:'object/static/creature/shared_dantooine_voritor_lizard.iff',path:'appearance/voritor_lizard_hue.sat',
    shader:'shader/w2m_voritor_hc8_phong.sht',paint:'texture/voritor_hue.dds',palette:'palette/creature_dune_lizard_earthtones.pal',
    proof:'2d2da471d284f8d9f2963bacf826678174ff80c44f8fa4472e32e9ae5b3a7e0c',
    colors:'48f9a6f27195aa45cf9400d1897861e10e9e236b797952dfe1f37e28a89e840c',
    albedo:'861b9053bc1e7aba9d1e8f945fae8a63a3beb2fca84f9dee0e6599f0321a822f',
    normal:'01da4e176244c9034b4cb109ded84576e660729207783483f5279dd4e2bda64f'}
];
const prefix='captive:';
export function captivePath(source){
  if(typeof source==='string' && source.startsWith(prefix))
    return displays.find(d=>d.path===source.slice(prefix.length))?.path;
}

export function captiveProps(room,lookup,register){
  if(room.index!==18 || room.name!=='caveroom2' || !room.lights?.length ||
     room.mesh!=='appearance/mesh/poi_all_bunker_mad_bio_s01_r18_caveroom2_mesh_r18.msh')return;
  for(const prop of room.props||[]){
    const d=displays.find(v=>v.template===prop.template);
    if(!d || prop.previewModel || lookup(prop.template)!==d.path)continue;
    const key=register(prefix+d.path);
    if(key){prop.previewModel=key;prop.localLighting=true;}
  }
}

const matches=(data,proof)=>data && createHash('sha256').update(data).digest('hex')===proof;
export function captiveSurface(path,mesh,parts,read,register){
  const d=displays.find(v=>v.path===path),part=parts?.[0];
  if(!d || !mesh || parts?.length!==1 || !part?.lit || part.skin || part.cutout || part.blend || part.sector)return;
  try{
    const shader=read(d.shader),effect=read('effect/h_color2_bump.eft');
    // Exact L0 MGN + SHT + EFT. One PSDT, one UV, signed DOT3,
    // opaque MAIN.a hue mask, MAIN palette default 0, HUEB fixed white.
    if(!shader || !effect ||
       createHash('sha256').update(mesh).update(shader).update(effect).digest('hex')!==d.proof ||
       part.texture!==register(d.paint))return;
    const normal=normalName(shader,1,true);
    if(!normal || !matches(read(d.paint),d.albedo) || !matches(read(normal),d.normal))return;
    const palette=read(d.palette);
    if(!matches(palette,d.colors))return;
    const color=paletteColor(palette,0),fields={},section={};
    let mat;
    chunks(shader,(t,b)=>{if(t==='MATL')mat=b;});
    chunks(mesh,(tag,b,p,form)=>{
      if(form)return;
      if(p.length===2)fields[tag]=b;
      else if(p.includes('PSDT'))section[tag]=b;
    });
    const count=section.PIDX.readUInt32LE(),basis=skinFrame(fields,section,count);
    if(!Number.isInteger(color) || !basis || mat?.length!==68 ||
       Buffer.byteLength(part.v,'base64')!==count*24)return;
    const key=register(normal);
    if(key && key!==part.texture)
      part.sector={family:'h_color2_bump',basis,normal:key,colors:[color,0xffffff],
        shine:[52,56,60].map(i=>mat.readFloatLE(i)),power:mat.readFloatLE(64)};
    if(part.sector && d.template==='object/static/creature/shared_corellia_durni.iff'){
      const posed=standingRabbit(read,mesh,part);
      if(posed){part.v=posed.v;part.sector.basis=posed.basis;}
    }
  }catch{
    // Optional HD data must never prevent the already decoded mesh from loading.
  }
}
