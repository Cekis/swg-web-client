import test from 'node:test';
import assert from 'node:assert/strict';
import {roriInventory} from '../lib/rori-inventory.js';
import {previewInventory} from '../lib/preview-inventory.js';
import {changePack,contents,wornModel} from '../public/packing.js';

function chunk(tag,data) {
  const bytes=Buffer.from(data,'latin1'),size=Buffer.alloc(4);
  size.writeUInt32BE(bytes.length);
  return Buffer.concat([Buffer.from(tag),size,bytes]);
}

function wardrobe(fault) {
  const information=[];
  const assets={
    file(path) {
      if(path.startsWith('customization/'))return chunk('DATA',
        (fault==='dictionary'?'\x03':'\x01')+'\0/private/index_color_2\0\x02\0/private/index_color_1\0');
      if(path.startsWith('palette/')){
        if(fault==='palette'&&path.includes('metal'))return;
        const b=Buffer.alloc(24+256*4);
        b.write('RIFF');b.write('PAL data',8);b.writeUInt16LE(256,22);
        return b;
      }
      if(path.startsWith('object/creature/'))return Buffer.from('fixture');
      if(path.startsWith('object/tangible/')){
        if(fault==='piece' && path.endsWith('gloves.iff'))return;
        const id=path.split('/').at(-1).slice(25);
        return chunk('XXXX','arrangementDescriptorFilename\0\x01abstract/slot/arrangement/'+id+'\0');
      }
      if(path.startsWith('abstract/')){
        const slot=path.split('/').at(-1).split('.')[0];
        return chunk('ARG ',(fault==='conflict'?'same':slot)+'\0');
      }
    },
    character(path,wearables) {
      if(path.endsWith('shared_human_male.iff')){
        information.push(...wearables);
        return 'mandoModel';
      }
      return 'control'+wearables[0].template;
    },
  };
  const original=previewInventory(assets);
  return {original,field:roriInventory(assets,original),information};
}

test('Rori reads ten matched pieces with native private IDs and leaves the standard preview untouched',()=>{
  const {field,original,information}=wardrobe();
  assert.equal(original.outfits.mando,undefined);
  assert.equal(wornModel(original),original.outfits.suit);
  assert.equal(wornModel(field),'mandoModel');
  assert.equal(information.length,10);
  assert.deepEqual(information.map(w=>w.values),[
    {1:6,2:145},{1:145,2:157},{1:6,2:145},{1:6,2:145},{1:6,2:145},
    {1:6,2:145},{2:31},{2:31},{1:6,2:145},{1:31,2:145},
  ]);
  assert(information.every(w=>w.nativeDye && w.template.startsWith('object/tangible/wearables/armor/mandalorian/')));
  assert.equal(contents(field,'worn').length,10);
  assert.equal(contents(field,'worn').filter(i=>i.changeable).length,1);
});

test('linked gear follows one atomic wardrobe change even after swapping, stowing and restoring',()=>{
  const {field}=wardrobe();
  let state=JSON.parse(JSON.stringify(field));
  function change(kind,key,model,count){
    const result=changePack(state,{kind,key,revision:state.revision});
    assert.equal(result.error,undefined);
    state=result.state;
    assert.equal(wornModel(state),state.outfits[model]);
    assert.equal(contents(state,'worn').length,count);
    assert.equal(new Set(state.items.map(i=>i.key)).size,state.items.length);
    assert.equal(contents(state,'worn').filter(i=>i.key.startsWith('mando')).length,model==='mando'?10:0);
  }
  assert.equal(changePack(state,{kind:'unequip',key:'mando-helmet',revision:0}).state,state);
  change('equip','suit','suit',3);
  change('equip','mando','mando',10);
  change('unequip','mando','none',2);
  change('equip','vest','vest',3);
  change('equip','mando','mando',10);
  assert.equal(changePack(state,{kind:'equip',key:'suit',revision:0}).state,state);
});

test('missing or conflicting metadata leaves the original model and inventory intact',()=>{
  for(const fault of ['dictionary','palette','piece','conflict']){
    const {field,original,information}=wardrobe(fault);
    assert.equal(field,original);
    assert.equal(information.length,0);
  }
});
