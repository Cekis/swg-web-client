import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,symlink,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadRoriExhibit,roriExhibit,riverbankFile} from '../lib/rori-exhibit.js';
import {exhibitBrushProfile} from '../lib/rori-brush.js';
import {studyFor} from '../lib/rori-editions.js';
import {Assets} from '../lib/assets.js';

test('optional riverbank ignores missing, oversized and modified files',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'riverbank-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const entry=join(dir,riverbankFile);
  for(const key of [null,undefined,{},entry,dir,''])assert.equal(await loadRoriExhibit(key),undefined);
  for(const n of [10,1329226,1329227]){
    await writeFile(entry,Buffer.alloc(n));
    assert.equal(await loadRoriExhibit(entry),undefined);
  }
});

test('an untrusted exhibit cannot admit private studies, external filenames or the other edition',()=>{
  const untrusted=Object.freeze({edition:'hd',name:riverbankFile});
  assert.equal(studyFor({hd:untrusted},'hd'),undefined);
  for(const edition of ['historical','hd'])for(const token of [undefined,untrusted,{},new Uint8Array()])
    assert.throws(()=>roriExhibit({edition},token),{code:'noScene'});
  for(const stem of ['../sample','pt_buzzing_insects_small','fern_giantfern.lod','swmp_shor_cattail_rand'])
    assert.throws(()=>exhibitBrushProfile({edition:'hd'},stem),/preview/);
  assert.throws(()=>exhibitBrushProfile({edition:'historical'},'fern_giantfern'),/preview/);
});

// Optional integration check. Neither an installation nor game content is
// required for CI. Supply the test-only local paths to exercise a real copy.
const file=process.env.RIVERBANK_TEST_FILE,root=process.env.RIVERBANK_TEST_GAME;
test('verified offline layout only resolves local HD art',{skip:!file||!root},async t=>{
  const token=await loadRoriExhibit(file);
  assert.ok(token && Object.isFrozen(token));
  assert.deepEqual(Object.keys(token),[]);
  assert.equal(studyFor({hd:token},'hd'),undefined);
  assert.throws(()=>roriExhibit({edition:'historical'},token),{code:'noScene'});
  assert.throws(()=>roriExhibit({edition:'hd'},token),{code:'noScene'});
  const dir=await mkdtemp(join(tmpdir(),'riverbank-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const alternate=join(dir,'changed');
  const bytes=await readFile(file);
  bytes[bytes.length>>1]^=1;
  await writeFile(alternate,bytes);
  assert.equal(await loadRoriExhibit(alternate),undefined);
  if(process.platform!=='win32'){
    const link=join(dir,'link');
    await symlink(file,link);
    assert.equal(await loadRoriExhibit(link),undefined);
  }
  const assets=new Assets(undefined,root,'hd');
  const view=roriExhibit(assets,token);
  assert.equal(view.area,'Rori riverbank');
  assert.equal(view.pilotScale,undefined);
  const {brush,survey,placements,species}=view.field;
  assert.deepEqual([brush.items.length,brush.marsh.items.length],[723,160]);
  assert.equal(survey.samples.length,193*193);
  assert.equal(survey.layers.horizon.count,5976);
  assert.equal(survey.layers.horizon.indices,140712);
  assert.equal(survey.layers.horizon.frame,undefined);
  assert.deepEqual(survey.radial.layers.map(k=>k.count),[22314,194]);
  assert.equal(survey.radial.sets.length,8);
  assert.equal(placements.length,77);
  assert.equal(Object.keys(species).length,11);
  assert.ok(survey.radial.sets.every(set=>assets.sourceFor(set.texture)));
  assert.ok(brush.items.concat(brush.marsh.items).every(plant=>plant.levels.every(l=>assets.sourceFor(l.model))));
});
