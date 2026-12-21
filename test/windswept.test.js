import test from 'node:test';
import assert from 'node:assert/strict';
import {windsweptSurface} from '../lib/tree-model.js';

function chunk(tag,...parts){
  const b=Buffer.concat(parts),head=Buffer.alloc(8);
  head.write(tag);head.writeUInt32BE(b.length,4);
  return Buffer.concat([head,b]);
}
const form=(tag,...parts)=>chunk('FORM',Buffer.from(tag),...parts);
const text=s=>Buffer.from(s+'\0');
function shader(main,blend,duplicate=false) {
  return form('SSHT',form('0000',
    chunk('NAME',text(blend?'effect/a_alpha_bump.eft':'effect/a_simple_bump.eft')),
    form('TXM ',chunk('DATA',text('NIAM')),chunk('NAME',text(main)),
      ...(duplicate?[chunk('NAME',text(main))]:[]))));
}
const source='appearance/decd_windswept.apt';
for(const stem of ['leaf2','leaf5','branch3','branch4','branch5','bark']){
  test('Ordinary windswept '+stem+' respects MAIN, effect, color and opacity',()=>{
    const leaf=stem!=='bark';
    const name=leaf?'shader/w2a_decd_windswept_'+stem+'_aa7_ab_t1.sht':'shader/w2_decd_windswept_bark_as8.sht';
    const main='texture/decd_windswept_'+stem+'.dds';
    const raw=shader(main,leaf);
    const painted=leaf?{blend:true}:{};
    const select=(src=source,id=name,b=raw,path=main,flags=0xd205)=>windsweptSurface(src,id,b,path,flags);
    assert.deepEqual(select(),{...painted,neutralFoliage:true});
    assert.deepEqual(select(source,name,raw,main,0xd20d),painted);
    for(const wrong of [
      ['appearance/decd_windswept_a1.apt'],['tree:'+source],[source,name.replace('w2','w3')],
      [source,name,raw,'texture/another.dds'],[source,name,shader('texture/another.dds',leaf)],
      [source,name,shader(main,!leaf)],[source,name,shader(main,leaf,true)],
      [source,name,Buffer.alloc(0)],[source,name,raw.subarray(0,10)],[source,name,null]
    ])assert.equal(select(...wrong),undefined);
  });
}
