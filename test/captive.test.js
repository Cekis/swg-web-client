import assert from 'node:assert/strict';
import test from 'node:test';



import {cp,copyFile,mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';

const game=process.env.RIVERBANK_TEST_GAME;
test('the portable client poses the display with only its packaged Three files',
  {skip:(!game || !process.env.SWG_HD_LIBRARY) &&
    'set RIVERBANK_TEST_GAME to a game folder and SWG_HD_LIBRARY to an HD library file to run this check'},async t=>{
    const root=await mkdtemp(join(tmpdir(),'swg-portable-pose-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const src=file=>new URL('../'+file,import.meta.url);
    const spec=await readFile(src('host/PackageClient.ps1'),'utf8');
    const vendor=[...spec.matchAll(/'(node_modules\/three\/[\w./-]+)'/g)].map(m=>m[1]);
    assert(vendor.includes('node_modules/three/build/three.core.js'));
    await mkdir(join(root,'node_modules/three/build'),{recursive:true});
    for(const file of ['package.json',...vendor]){
      assert(!file.includes('..'));
      await copyFile(src(file),join(root,file));
    }
    for(const dir of ['lib','public'])await cp(src(dir),join(root,dir),{recursive:true});
    const load=file=>import(pathToFileURL(join(root,'lib',file)));
    const {Assets}=await load('assets.js');
    const {previewScene}=await load('scene.js');
    const hd=new Assets(undefined,game,'hd');
    const room=previewScene(hd,18).rooms.find(r=>r.index===18);
    const bodies=room.props.flatMap(p=>p.model?JSON.parse(gunzipSync(hd.resource(p.model).bytes)):[])
      .filter(p=>p.texture && hd.sourceFor(p.texture)==='texture/durni_hue.dds');
    assert.equal(bodies.length,1);
    const [part]=bodies;
    if(hd.overlay.library==='starter'){
      assert(!part.sector);
      return;
    }
    assert.equal(part.sector.family,'h_color2_bump');
    const data=Buffer.from(part.v,'base64');
    assert.equal(data.length,4349*24);
    let top=-Infinity;
    for(let i=4;i<data.length;i+=24)top=Math.max(top,data.readFloatLE(i));
    // Bind pose reaches 0.821 m and sticks through the cage lid.
    assert(Math.abs(top-.498704)<.00001);
  });
