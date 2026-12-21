import { chunks } from './iff.js';

// Server-selected field study only. The client receives opaque model keys and
// sphere distances. Existing preview and live mesh registrations are untouched.
const species = new Set([
  'rock_endr_mossyrock_lg',
  'rock_endr_mossyrock_m',
  'rock_endr_mossyrock_m_a1',
  'rock_endr_mossyrock_sm',

  'decd_dogwoodlog', 'decd_dogwoodstump', 'decd_dogwoodtreebranches',
  'decd_lok_mkpud', 'decd_maple_sparse', 'decd_maple_sparse_a1',
  'decd_maplefallen', 'decd_mapletreeleaves_a2', 'decd_megaleaf', 'decd_mkpodtree',
  'decd_treecanopy', 'decd_treecanopy_a1', 'decd_treecanopy_a2', 'decd_treecanopy_a3',
  'decd_windswept', 'decd_windswept_a1', 'decd_windswept_a2', 'decd_windswept_a3',
  'nboo_decd_cambylictustree', 'nboo_decd_cambylictustree_a1',
]);
export function surveyModel(name) {return species.has(name);}

function nameOf(b,offset=0){
  const end=b.indexOf(0,offset);
  return end<0 ? '' : b.toString('latin1',offset,end).toLowerCase().replaceAll('\\','/');
}

export function treePath(key) {
  const match=/^tree:(appearance\/mesh\/([a-z0-9_]+)_l[0-9]\.msh)$/.exec(key);
  return match && species.has(match[2]) ? match[1] : undefined;
}

export function treeModel(assets,name) {
  if(!species.has(name))return;
  const file=assets.file('appearance/lod/'+name+'.lod');
  if(!file || file.length>65536 || file.toString('ascii',8,12)!=='DTLA')return;
  const levels=[], paths=new Map();
  let center, radius, pivot;
  try{
    chunks(file,(tag,b,p,form)=>{
      if(form)return;
      if(tag==='SPHR' && p.includes('EXSP') && !p.includes('CPST') && !center){
        center=[b.readFloatLE(0),b.readFloatLE(4),b.readFloatLE(8)];
        radius=b.readFloatLE(12);
      }
      if(p.length===2 && tag==='PIVT')pivot=Boolean(b.readUInt8(0));
      if(p.length===2 && tag==='INFO'){
        if(levels.length || b.length%12 || b.length>120)throw Error('Invalid tree levels');
        for(let i=0;i<b.length;i+=12)
          levels.push({id:b.readInt32LE(i),near:b.readFloatLE(i+4),far:b.readFloatLE(i+8)});
      }
      if(p.length===3 && p[2]==='DATA' && tag==='CHLD'){
        const id=b.readInt32LE(0),path=nameOf(b,4);
        if(paths.has(id))throw Error('Repeated tree level');
        paths.set(id,path);
      }
    });
  }catch{return;}
  if(!center || !center.every(Number.isFinite) || !Number.isFinite(radius) || radius<=0 ||
     !levels.length || paths.size!==levels.length)return;
  levels.sort((a,b)=>a.far-b.far);
  for(const [index,{id,near,far}] of levels.entries()){
    if(!Number.isFinite(near)||!Number.isFinite(far)||near<0||far<=near||
       (index && levels[index-1].far>=far)||
       paths.get(id)!=='mesh/'+name+'_l'+index+'.msh')return;
  }
  return {center,radius,pivot:!!pivot,levels:levels.map(({id,near,far})=>({
    near,far,model:assets.register('tree:appearance/'+paths.get(id))
  }))};
}

// Determine blend by shader effect, never by DDS name or filename tokens.
// Packed L2 leaves and bark can share a DDS. An _a1 suffix can mean a variant.
export function treeMaterial(shader,expectedMain) {
  if(!shader || shader.toString('ascii',8,12)!=='SSHT')return;
  let effect,slot,main;
  try{
    chunks(shader,(tag,b,p,form)=>{
      if(form)return;
      if(tag==='NAME'&&p.length===2){
        if(effect)throw Error('Multiple effects');
        effect=nameOf(b);
      }
      if(p.includes('TXM ')){
        if(tag==='DATA')slot=b.toString('ascii',0,4);
        if(tag==='NAME' && slot==='NIAM'){
          if(expectedMain&&main!==undefined)throw Error('Multiple MAIN textures');
          main=nameOf(b);
        }
      }
    });
  }catch{return;}
  if(!main?.endsWith('.dds')||(expectedMain&&main!==expectedMain))return;
  switch(effect){
    case 'effect/a_alpha.eft':
    case 'effect/a_alpha_bump.eft':
      return {blend:true,cutout:false};
    case 'effect/a_simple.eft':
    case 'effect/a_simple_bump.eft':
      return {blend:false,cutout:false};
  }
}

// Ordinary world objects do not enter the field's dedicated tree renderer.
// These HD sheets still require their own authored transparency and have
// no baked light unless VTXA explicitly supplies a diffuse color.
export function windsweptSurface(source,name,shader,main,flags) {
  if(source!=='appearance/decd_windswept.apt'||!Number.isInteger(flags))return;
  const leaf=/^shader\/w2a_(decd_windswept_(?:leaf[25]|branch[345]))_aa7_ab_t1\.sht$/.exec(name);
  const bark=name==='shader/w2_decd_windswept_bark_as8.sht';
  if(!leaf&&!bark)return;
  const expected=bark?'texture/decd_windswept_bark.dds':'texture/'+leaf[1]+'.dds';
  if(main!==expected || treeMaterial(shader,expected)?.blend!==!!leaf)return;
  return {...(leaf&&{blend:true}),...(!(flags&8)&&{neutralFoliage:true})};
}
