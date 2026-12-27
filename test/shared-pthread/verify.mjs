// Check the three raw #proof textContent records saved by the isolated driver.
// Keep the HTML samples independent of any automation/browser dependencies.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function accepted(row) {
  assert.equal(row.ok,true,row.error || row.phase);
  assert.equal(row.phase,'done');
  assert.equal(row.error,undefined);
}
function zero(stats) {
  for (const key of ['savedBytes','uniqueBytes','logicalBytes','activeObjects','witnessBytes'])
    if (key in stats) assert.equal(stats[key],0,'residual '+key);
}
function rgba(actual,expected) {
  assert.equal(actual.length,4);
  for (let i=0;i<4;i++) assert.ok(Number.isInteger(actual[i]) && Math.abs(actual[i]-expected[i])<=1);
}
function staticUploads(r) {
  accepted(r);
  assert.equal(r.fixture,'classic-webgl2-engine-static-v2');
  assert.deepEqual(r.checkpoints.map(s=>s.savedBytes),[
    0,0,163840,327680,262144,163840,327680,229376,65536,0,0]);
  assert.equal(r.checkpoints[3].activeRefs,6);
  assert.equal(r.checkpoints.at(-1).activeRefs,0);
  zero(r.checkpoints.at(-1));
  assert.deepEqual(r.retired,['A','B','A2','C']);
  assert.deepEqual(r.samples.map(s=>s.client),['A','B','C','A','B','C','B','A2','A2','B','C','A2','C']);
  const colors={A:[213,97,43,255],B:[97,43,213,255],C:[43,213,97,255],A2:[213,97,43,255]};
  for (const [i,s] of r.samples.entries()) {
    const expected=i===3?[21,154,232,255]:i===8?[17,31,41,255]:colors[s.client];
    rgba(s.center,expected); rgba(s.display,expected);
    rgba(s.edge,i===8?expected:colors[s.client]);
  }
  return {threeClientPeak:r.checkpoints[3].savedBytes};
}
function workers(r,n) {
  accepted(r);
  assert.equal(r.fixture,'classic-pthread-host-v5');
  assert.equal(r.size,n);
  assert.equal(r.owners,1);
  assert.equal(r.cancelRecovered,true);
  assert.equal(r.returnedToStart,true);
  assert.equal(r.clients.length,n+1);
  assert.equal(r.meter.draws,'1/'+n+' drawing');
  assert.equal(r.meter.background,'false');
  assert.equal(r.meter.shared,n===2?'Est. 160 KiB shared':'Est. 1.1 MiB shared');
  const names=r.clients.map(c=>c.name);
  assert.deepEqual(names,Array.from({length:n+1},(_,i)=>'client-'+(i+1)));
  for (const [i,c] of r.clients.entries()) {
    assert.equal(c.planet,i%2?'naboo':'rori');
    assert.equal(c.boundByHost,true); assert.equal(c.staleRejected,true);
    assert.equal(c.detached,true);
    assert.equal(c.presentations,2+r.turns.filter(t=>t.selected===c.name).length);
  }
  assert.deepEqual(r.turns.map(t=>t.selected),[
    ...names.slice(0,n),null,names[n/2-1],names[n],names[n-1]]);
  for (const [i,t] of r.turns.entries()) {
    assert.equal(t.topFocus,true); assert.equal(t.visible,'visible');
    assert.equal(t.requested,n); assert.equal(t.samples.length,n);
    assert.deepEqual(t.actualFocus,t.selected?[t.selected]:[]);
    const live=names.slice(0,n);
    if (i>=n+2) live[n/2-1]=names[n];
    assert.deepEqual(t.samples.map(c=>c.client).sort(),live.sort());
    for (const s of t.samples) {
      const active=s.client===t.selected;
      assert.equal(s.active,active); assert.equal(s.nativeHidden,!active);
      assert.equal(s.draws,Number(active)); assert.equal(s.frames,Number(active));
    }
  }
  const counts=[
    ...Array.from({length:n},(_,i)=>i+1),
    ...Array(n+2).fill(n),n-1,n,n,n,...Array.from({length:n},(_,i)=>n-i-1)
  ];
  assert.deepEqual(r.checks.map(c=>c.count),counts);
  for (const c of r.checks) {
    assert.equal(c.contexts,1); assert.equal(c.refs,c.count*2);
    assert.equal(c.savedBytes,Math.max(0,c.count-1)*163840);
    assert.equal(c.uniqueBytes,c.count?163840:0);
  }
  zero(r.checks.at(-1));
  return {size:n,turns:r.turns.length,peak:Math.max(...r.checks.map(c=>c.savedBytes))};
}

const args=process.argv.slice(2);
assert.equal(args.length,3,'node verify.mjs static.json pair.json scale.json');
const [direct,pair,scale]=args.map(file=>JSON.parse(readFileSync(file,'utf8')));
console.log(JSON.stringify({ok:true,static:staticUploads(direct),pair:workers(pair,2),scale:workers(scale,8)}));
