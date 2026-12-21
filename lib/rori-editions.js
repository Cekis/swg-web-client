// Operator-only measured riverbank. Record both camera and data provenance.
// Completed runs are pinned by the operator outside the player's installation.
// Normal login, indoor preview and the separate tree exercise need no survey.
import { createHash } from 'node:crypto';
import { lstat,readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadSurvey } from './rori-survey.js';
import { readBrushProof } from './rori-brush.js';
import { nativeRecord } from './rori-records.js';

const approved=new WeakSet();
const editions=['historical','hd'];
const hash=data=>createHash('sha256').update(data).digest('hex');
const requireMatch=(ok,what)=>{if(!ok)throw Error('Unexpected Rori study '+what);};
async function verify(folder,edition) {
  const record=join(folder,'record.sha');
  const stat=await lstat(record);
  requireMatch(stat.isFile() && stat.size>0 && stat.size<=4096,'index');
  const contents=await readFile(record);
  const run=nativeRecord(edition,hash(contents));
  requireMatch(run,edition+' index');
  const required=new Set(['rori-horizon.bin','rori-horizon.log','rori-radial.bin','rori-radial.log',
    'rori-terrain.log','rori-terrain.tsv','rori-layers.tsv','rori-flora.tsv','rori-flora-proof.tsv',
    'rori-brush.bin','rori-brush.log','rori-brush-state.log',
    'rori-camera.log','rori-camera.tsv','rori-light.log']);
  if(run.marshRoots!==undefined){
    required.add('rori-marsh.bin');
    required.add('rori-marsh.log');
  }
  for(const line of contents.toString('utf8').trimEnd().split('\n')){
    const parts=line.match(/^([a-f0-9]{64})  (rori-[a-z-]+\.(?:bin|tsv|log))$/);
    requireMatch(parts,'entry');
    requireMatch(required.delete(parts[2]),'unexpected or duplicate file');
    const file=join(folder,parts[2]);
    const info=await lstat(file);
    requireMatch(info.isFile() && info.size<=18*1024*1024,parts[2]);
    requireMatch(hash(await readFile(file))===parts[1],parts[2]);
  }
  requireMatch(required.size===0,'missing measured files');
  return run;
}

export async function readEditionCapture(folder,edition) {
  if(!editions.includes(edition))throw Error('Unknown visual edition');
  const run=await verify(folder,edition);
  const capture=await loadSurvey(folder,{edition});
  const {horizon,radial}=capture;
  requireMatch(horizon?.frame===run.frame && radial?.frame===run.frame,'view and vegetation frame');
  requireMatch(horizon.far===run.far && horizon.count===run.cells && capture.layers &&
    capture.placements.length===run.world && Boolean(radial.hd)===(edition==='hd') &&
    radial.layers[0].count===run.nearCards && radial.layers[1].count===run.farCards,'terrain layers');
  const brush=await readBrushProof(folder,edition,capture);
  requireMatch(brush?.frame===run.frame && brush.count===run.roots,'static flora');
  requireMatch(await verify(folder,edition)===run,'capture changed');
  const result=Object.freeze({...capture,edition,brush,record:run.record});
  approved.add(result);
  return result;
}

// An invalid capture disables that one exercise. Keep the other edition and
// normal login available. Neither edition falls back to the other's files.
export async function loadEditionSurveys(options={},report=console.warn) {
  const surveys={};
  for(const edition of editions){
    const folder=options[edition];
    if(!folder)continue;
    try{surveys[edition]=await readEditionCapture(folder,edition);}
    catch(e){report('Rori riverbank disabled for '+edition+' ('+(e.code||e.message)+')');}
  }
  return Object.keys(surveys).length ? Object.freeze(surveys) : undefined;
}
export function studyFor(surveys,edition) {
  if(!editions.includes(edition))return;
  const capture=surveys?.[edition];
  return approved.has(capture) && capture.edition===edition ? capture : undefined;
}
