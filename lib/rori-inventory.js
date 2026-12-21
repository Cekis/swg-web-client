// Local Rori preview only. The packed customization IDs run opposite to
// the displayed dye numbers. ID 2 is index_color_1, ID 1 is index_color_2.
import { ItemTemplates } from './inventory.js';
import { customizationNames, paletteColor } from './characters.js';
import { withOutfitLayers } from '../public/packing.js';

const avatar='object/creature/player/shared_human_male.iff';
const prefix='object/tangible/wearables/armor/mandalorian/shared_armor_mandalorian_';
const armor=[
  ['chest_plate','Chest plate',145,6],
  ['helmet','Helmet',157,145],
  ['bicep_l','Left bicep',145,6], ['bicep_r','Right bicep',145,6],
  ['bracer_l','Left bracer',145,6], ['bracer_r','Right bracer',145,6],
  ['gloves','Gloves',31], ['belt','Belt',31],
  ['leggings','Leggings',145,6], ['shoes','Boots',145,31],
];

export function roriInventory(assets,preview) {
  // Resolve only small metadata on the gateway. The normal visual worker
  // still performs fitting, mesh assembly and loading for the chosen edition.
  try {
    if(!assets.file?.(avatar))return preview;
    const ids=customizationNames(assets.file('customization/customization_id_manager.iff'));
    if(ids.get(1)!=='/private/index_color_2'||ids.get(2)!=='/private/index_color_1')return preview;
    for(const [palette,last] of [['metal',157],['cloth_general',6],['leather',31]]){
      if(paletteColor(assets.file('palette/wr_'+palette+'.pal'),last)==null)return preview;
    }
    const templates=new ItemTemplates(assets),used=new Set(),wearables=[],rows=[];
    for(const [piece,label,first,second] of armor){
      const template=prefix+piece+'.iff';
      const choices=templates.get(template).arrangements;
      if(choices?.length!==1||!choices[0].length)return preview;
      const slots=choices[0];
      for(const slot of slots){
        if(used.has(slot))return preview;
        used.add(slot);
      }
      const chest=piece==='chest_plate';
      const values=second==null ? {2:first} : {1:second,2:first};
      wearables.push({template,values,nativeDye:true});
      rows.push({key:chest?'mando':'mando-'+piece,name:chest?'Mandalorian armor':label,
        kind:'Armor',slots,parent:'worn',volume:1,changeable:chest,
        description:chest?'Chest plate and nine matching pieces. Equip or remove this entire outfit together.':
          'Part of the Mandalorian outfit. Use the chest plate to change the whole set.'});
    }
    const model=assets.character(avatar,wearables);
    if(!model)return preview;
    const items=preview.items.filter(i=>i.parent!=='worn' || i.changeable)
      .map(i=>i.parent==='worn'?{...i,parent:'bag'}:i);
    const basic=preview.items.filter(i=>i.parent==='worn'&&!i.changeable);
    const [chest,...mando]=rows;
    return withOutfitLayers({...preview,outfits:{...preview.outfits,mando:model},
      items:[chest,...items],outfitLayers:{basic,mando}});
  } catch {return preview;}
}
