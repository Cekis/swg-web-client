import {applyBasis} from './materials.js';
import {shadowVertexPars,shadowFragmentPars,receiveHDShadow} from './hd-shadow.js';

const roles=new Map([
  ['a_envmask_specmap',['main',false,true]],
  ['h_simple_bump',['none',false,false]],
  ['h_specmap_bump',['main',false,false]],
  ['h_color2_specmap_bump',['normal',true,false]],
  ['h_color2_specmap_bump_aniso',['normal',true,false]]
]);

// Preserve the authored clothing, face and separate gloss programs. The
// measured CNRM sheets are DXT5 with X in alpha and Y in green. The regular
// RGB normal role and its guard remain unchanged for every other consumer.
async function wardrobeMaterial(THREE,controller,part,geo,texture,rank){
  const a=part.actor;
  if(!a.hd || !controller?.wardrobeLighting?.(a.wardrobe) || !part.skin || !part.lit ||
     part.light || part.blend || part.cutout || part.foliage || !part.texture ||
     !geo?.hasAttribute('skinIndex') || !geo.hasAttribute('skinWeight') ||
     geo.hasAttribute('normal') || !geo.index?.count || geo.index.count%3)return;
  const [main,detail,spec,hue]=await Promise.all([
    texture(part.texture,rank,'hdEncoded'),
    part.normal && texture(part.normal,rank,a.compressed?'hdEncoded':true),
    a.specMap && texture(a.specMap,rank,'hdEncoded'),
    a.hueMap && texture(a.hueMap,rank,'hdEncoded')
  ]);
  const raw=m=>m?.isTexture&&m.colorSpace===THREE.NoColorSpace;
  if(!controller.wardrobeLighting(a.wardrobe)||!raw(main)||(part.normal&&!raw(detail))||
     (a.specMap&&!raw(spec))||(a.hueMap&&!raw(hue))||!applyBasis(THREE,geo,part))return;
  const material=a.plain ? controller.plain(part,main,spec,hue,geo) :
    a.envmask ? controller.environment(part,main,geo) : controller.material(part,main,detail,geo,spec);
  if(!material)return;
  material.name='HD '+a.wardrobe+' wardrobe '+a.family;
  if(a.wardrobe==='portal')return material;
  material.userData.hdActor=true;
  return exteriorShadows(THREE,material);
}

// Use only with a private geometry, exactly as in the original actor path.
export async function hdActorMaterial(THREE,controller,part,geo,texture,rank){
  if(part?.actor?.wardrobe)return wardrobeMaterial(THREE,controller,part,geo,texture,rank);
  const a=part?.actor,role=roles.get(a?.family);
  if(!a?.hd || !role || !part.basis || !part.lit || part.light || part.blend ||
     part.cutout || part.foliage || !part.skin || !part.texture || !controller?.fieldLighting?.() ||
     !geo?.hasAttribute('skinIndex') || !geo.hasAttribute('skinWeight') ||
     geo.hasAttribute('normal') || !geo.index || !geo.index.count || geo.index.count%3 ||
     role[0]!==a.mask || role[1]!==!!a.dual || role[2]!==!!a.envmask ||
     !!a.envmask===!!part.normal || a.compressed || a.specMap || a.plain)return;
  const [main,nrm]=await Promise.all([
    texture(part.texture,rank,'hdEncoded'),
    part.normal?texture(part.normal,rank,true):null
  ]);
  const raw=m=>m?.isTexture&&m.colorSpace===THREE.NoColorSpace;
  if(!controller.fieldLighting() || !raw(main) || (part.normal&&!raw(nrm)) ||
     !applyBasis(THREE,geo,part))return;
  const material=a.envmask ? controller.environment(part,main,geo)
    : controller.material(part,main,nrm,geo);
  if(!material)return;
  material.name='HD exterior actor '+a.family;
  return exteriorShadows(THREE,material);
}

function exteriorShadows(THREE,material){
  material.defines.AK_HD_ACTOR=1;
  material.vertexShader=shadowVertexPars+material.vertexShader;
  material.fragmentShader=shadowFragmentPars+material.fragmentShader;
  material.userData.hdActor=true;
  return receiveHDShadow(THREE,material);
}
