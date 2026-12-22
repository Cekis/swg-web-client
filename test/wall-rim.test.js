import assert from 'node:assert/strict';
import test from 'node:test';
import {gunzipSync} from 'node:zlib';
import {Assets} from '../lib/assets.js';

const game=process.env.RIVERBANK_TEST_GAME;
const installed=game && process.env.SWG_HD_LIBRARY;
const portal='object/building/general/shared_npe_space_dungeon.iff';
const path='appearance/mesh/poi_all_bunker_mad_bio_s01_r28_transition6_mesh_r28.msh';
const shader='shader/w2_bunk_mine_walkgrate_a1_cs8.sht';

test('managed R28 lower walkway is opaque and distinct from the real alpha grate',
  {skip:!installed &&
    'set RIVERBANK_TEST_GAME to a game folder and SWG_HD_LIBRARY to an HD library file to run this check'},()=>{
    const make=()=>new Assets(undefined,game,'hd');
    const hd=make();
    assert(['full','core','starter'].includes(hd.overlay?.library));
    const full=['core','full'].includes(hd.overlay.library);
    function room(a,preview){
      const r=a.building(portal,preview)[28];
      const parts=JSON.parse(gunzipSync(a.resource(r.model).bytes));
      assert.equal(a.sourceFor(parts[8].texture),'texture/bunk_mine_walkgrate_a1.dds');
      return parts;
    }
    const [local,connected]=[room(hd,true),room(hd,false)];
    const clean=p=>assert(!p.wall?.cell && !p.wall?.orm && !p.normal && !p.basis && p.cutout);
    clean(connected[8]);
    if(!full){clean(local[8]);return;}
    const p=local[8];
    assert.equal(p.i,connected[8].i);
    assert.equal(p.v,connected[8].v);
    assert.equal(p.cutout,false);
    assert.equal(p.wall.cell,28);
    assert.equal(p.wall.kind,'simple');
    assert.equal(Buffer.from(p.basis,'base64').length,8*7);
    assert.equal(hd.sourceFor(p.normal),'texture/bunk_mine_walkgrate_a1_w2n.dds');
    if(hd.overlay.library==='full'){
      assert.equal(hd.sourceFor(p.wall.orm),'texture/pbr/orm/bunk_mine_walkgrate_a1_orm.dds');
    }else assert.equal(p.wall.orm,undefined);
    assert.equal(local[2].wall.kind,'alpha');
    assert.equal(local[2].wall.threshold,1);
    for(const key of [path,shader]){
      const a=make(),lookup=a.file.bind(a);
      a.file=n=>{
        const file=lookup(n);
        if(n!==key || !file)return file;
        const modified=Buffer.from(file);
        modified[modified.length-1]^=1;
        return modified;
      };
      clean(room(a,true)[8]);
    }
  });
