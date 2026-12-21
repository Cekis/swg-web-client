import {compileBrush} from './rori-brush.js';
import {compileHorizon} from './horizon.js';
import {compileLayers} from './terrain-layers.js';
import {compileRadial} from './radial.js';
import { chaseData } from './chase.js';
import {starPalette} from './sky-catalog.js';
import {roriInventory} from './rori-inventory.js';
import {treeModel} from './tree-model.js';
import {roriSkyProfile} from '../public/rori-sky.js';
import {treeTrail,heightfield} from '../public/land.js';
import {previewInventory} from './preview-inventory.js';
import {LoginError} from './login.js';

const names={
  pod:'decd_mkpodtree', wind:'decd_windswept', maple:'decd_maple_sparse',
  tree:'nboo_decd_cambylictustree', log:'decd_dogwoodlog', stump:'decd_dogwoodstump'
};
const materials={
  olive:'radl_endr_fern_olive_a1', reeds:'radl_swmp_cattails_a1', dry:'radl_grss_field_brown_light',
  cloudBottom:'cloudtile',cloudTop:'cloudtile_tato_base',
  meadow:'grss_lightforestgrass', forest:'grss_darkforestgrass_a3', soil:'dirt_muddampdark',
  stone:'rock_cliffbrwngray', grass:'radl_lightfrstgrass', straw:'radl_rori_grass_yellow',
  bank:'radl_swmp_cattails', fern:'radl_endr_fern_green_longleaf_a1',
};
const normals={cloudBottomDetail:'cloudtile_n',cloudTopDetail:'cloudtile_tato_base_n',
  meadowDetail:'grss_lightforestgrass_cn', soilDetail:'dirt_muddampdark_n', wave:'water_test_n'};

// Rori's surveyed bank uses Wet_Dirt, plus the distinct underwater mud.
const water={waterBase:'wter_rori_swampbrown',waterDetail:'water_test_n',
  waterDay:'env_rori_swamp_day',waterNight:'env_rori_swamp_night'};
const bank={hard:'dirt_dath_redhilltran'};
const bankNormals={hardDetail:'dirt_dath_redhilltran_n',stoneDetail:'rock_cliffbrwngray_n'};

// The server alone chooses the allowlisted names. Never take paths, filenames,
// placement records or a terrain payload from a browser request.
export function roriScene(assets,capture) {
  // Only the explicit HD tree exercise may use procedural terrain.
  // Invalid measured data must never fall through to generated stand-ins.
  if(!capture?.horizon && assets.edition!=='hd')throw new LoginError('noScene');
  if(capture && (capture.edition!==assets.edition || !capture.terrain ||
      !Array.isArray(capture.placements) || !capture.placements.length ||
      !(capture.layers || capture.horizon) || !capture.radial))throw new LoginError('noScene');
  const survey=capture && {...capture.terrain};
  if(capture?.horizon)survey.layers=compileHorizon(assets,capture.horizon);
  else if(capture?.layers)survey.layers=compileLayers(assets,capture.layers);
  if(capture?.radial)survey.radial=compileRadial(assets,capture.radial);
  if(survey && (!survey.layers || !survey.radial?.sets?.length))throw new LoginError('noScene');
  const species={};
  const catalog=survey ? Array.from(new Set(capture.placements.map(t=>t.kind)),kind=>[kind,kind])
    : Object.entries(names);
  for(const [id,name] of catalog){
    const model=treeModel(assets,name);
    if(!model&&survey)throw new LoginError('noScene');
    if(model)species[id]=model;
  }
  const maps={};
  const source={...materials};
  if(survey?.materials)Object.assign(source,bank);
  if(assets.edition==='hd'){
    Object.assign(source,normals);
    if(survey?.materials)Object.assign(source,bankNormals);
    if(survey?.layers)Object.assign(source,{waterBase:water.waterBase,waterDay:water.waterDay,waterNight:water.waterNight});
  }else{
    Object.assign(source,water);
    if(survey?.layers)Object.assign(source,{
      cloudBottomDetail:normals.cloudBottomDetail,cloudTopDetail:normals.cloudTopDetail
    });
  }
  for(const [key,name] of Object.entries(source)){
    const path='texture/'+name+'.dds';
    if(assets.sourceInfo(path,{indexedTexture:true}))maps[key]=assets.register(path);
  }
  if((!survey&&!species.pod)||!maps.meadow||(survey&&!maps.hard))throw new LoginError('noScene');
  const inventory=roriInventory(assets,previewInventory(assets,survey?.layers?'exterior':undefined));
  const surface=heightfield(survey||treeTrail());
  const brush=capture?.brush ? compileBrush(assets,capture.brush,capture.record) : undefined;
  // The static manager and player were sampled after the same terrain
  // update. Use the player's measured height at that exact point. Subsequent
  // movement continues to sample the terrain, including the water limit.
  const [x,measuredY,z]=brush?.reference ?? (survey?[-.0137,undefined,-.2944]:[0,undefined,0]);
  const ground=surface.height(x,z);
  const y=measuredY??ground;
  if(!(ground>surface.water-.18 && y>surface.water-.18))throw new LoginError('noScene');
  const room={index:1,links:[],name:'Rori',triangles:[]};
  const sky=roriSkyProfile(assets,{survey:!!survey});
  if(sky)sky.catalog=starPalette(assets);
  if(assets.edition!=='hd' && (!sky || !Object.values(sky.phases).every(p=>survey.layers.lights?.[p.x]) ||
      ![...Object.keys(water),'cloudBottom','cloudTop','cloudBottomDetail','cloudTopDetail'].every(tag=>maps[tag])))
    throw new LoginError('noScene');
  return {
    type:'view', ...(chaseData(assets) && {chase:chaseData(assets)}), pose:{room:1,position:[x,y,z],yaw:survey?Math.atan2(.99072552,-.13399409):0,speed:0},
    rooms:[room],objects:[],archive:assets.archiveReady,area:survey?'Rori survey':'Rori tree trail',
    inventory,player:inventory.outfits.mando ?? inventory.outfits.suit,
    // Recorded scale of the operator's Rori pilot. Never modify the
    // connected character, other local scenes or the chase camera.
    ...(survey && inventory.outfits.mando && {pilotScale:1.0124932527542114}),
    field:{maps,species,sky,...(brush?{brush}:{}),...(survey?{survey,placements:capture.placements}:{})}
  };
}
