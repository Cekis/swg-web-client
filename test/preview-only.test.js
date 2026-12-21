import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { gateway } from '../server.js';

async function start(t, options){
  const game={requireAssets:async()=>({edition:'historical'}),status:async()=>({ready:true,edition:'historical'})};
  const server=gateway({host:'127.0.0.1',port:41002},game,options);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  const post=(route,body={},edition='historical')=>fetch(origin+'/api/'+route,{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Visual-Edition':edition},
    body:JSON.stringify(body),
  });
  return {post,target:async()=>await (await fetch(origin+'/api/target')).json()};
}
test('a preview-only gateway cannot request a server connection or forward an action',async t=>{
  const {post,target}=await start(t,{previewOnly:true});
  assert.deepEqual(await target(),{host:'',port:'',previewOnly:true,survey:false});
  for(const operation of ['check','login','enter','action']){
    const r=await post(operation,{server:{host:'127.0.0.1',port:41002}});
    assert.equal(r.status,404);
    assert.deepEqual(await r.json(),{error:'missing'});
  }
  assert.equal((await post('game-files',{action:'status'})).status,200);
  assert.equal((await post('preview',{scene:'survey'})).status,400);
  assert.equal((await post('preview',{scene:'fixtures'})).status,400);
  assert.equal((await post('preview',{scene:'rori'})).status,400);
  assert.equal((await post('preview',{scene:'rori',survey:'client value'})).status,400);
  assert.equal((await post('preview',{scene:'rori'},'hd')).status,409);
});
test('unverified local surveys stay disabled and private',async t=>{
  const survey={filename:'private',origin:[0,0,0]};
  const offline=await start(t,{previewOnly:true,survey});
  assert.deepEqual(await offline.target(),{host:'',port:'',previewOnly:true,survey:false});
  const normal=await start(t,{survey});
  assert.deepEqual(await normal.target(),{host:'127.0.0.1',port:41002});
  assert.equal((await normal.post('preview',{scene:'survey'})).status,400);
  assert.equal((await normal.post('preview',{scene:'fixtures'})).status,400);
});
