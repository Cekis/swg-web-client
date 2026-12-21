// The static rabbit in the cage is a bind-pose mesh, not a live actor.
// Resolve the first authored standing idle frame once in the asset worker.
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {characterModel} from './characters.js';

const localRequire=createRequire(import.meta.url);
const template='object/static/creature/shared_corellia_durni.iff';
const idle='appearance/animation/rabbit_idl_stand_breathe.ans';
const files=new Map([
  [template,'868ea97be9c77f0c0fac86ac0b69ec9e42a14b92926d899ab3f6a1b34e0d184f'],
  ['appearance/durni_hue.sat','7210a30f7b87dda45a0ed4a18a6cca94d9f3474d59ac5a3ea1ca687315f3ee1e'],
  ['appearance/mesh/durni_hue.lmg','c496c7228b026bc11bd2d975e7dcb38c808ec5e48b3da2b509f9b093850aaf42'],
  ['appearance/skeleton/rabbit.skt','ed8039a60e94b3457f25f341da13bbc40bc5fe10c0d4256f02eb133b9f820e44'],
  ['appearance/lat/rabbit.lat','2769e6371c1c9775ed611862d4323dadbaf024c7afaffc753667141b83e1327c'],
  [idle,'f8730273422aa1b88178ae82190231ff1b628c49fb273dc513eb0a27e4d68f9a']
]);
const hash=b=>createHash('sha256').update(b).digest('hex');

// This is the same joint basis as prepareRig. The pinned clip begins
// with one transform for every bone and no interpolated start keys.
function frameZero(T,joints,clip){
  if(joints?.length!==36 || clip?.tracks?.length!==joints.length)return;
  const tracks=new Map(clip.tracks.map(t=>[t.bone,t]));
  const rest=[],posed=[],offsets=[],one=new T.Vector3(1,1,1);
  const quaternion=v=>new T.Quaternion().fromArray(v).normalize();
  for(const [i,j] of joints.entries()){
    const t=tracks.get(i);
    if(t?.times[0]!==0 || t.values.length<4 || t.offsets.some(o=>o.t[0]!==0))return;
    const left=quaternion(j.post),right=quaternion(j.bind).multiply(quaternion(j.pre));
    const p=new T.Vector3().fromArray(j.t);
    const bind=new T.Matrix4().compose(p,left.clone().multiply(right),one);
    for(const {axis,v} of t.offsets)p.setComponent(axis,j.t[axis]+v[0]);
    const q=left.multiply(quaternion(t.values)).multiply(right).normalize();
    const current=new T.Matrix4().compose(p,q,one);
    if(j.parent>=0){
      bind.premultiply(rest[j.parent]);
      current.premultiply(posed[j.parent]);
    }
    rest.push(bind);posed.push(current);
    offsets.push(current.clone().multiply(bind.clone().invert()));
  }
  return offsets;
}

export function standingRabbit(read,mesh,part){
  if(!part?.sector?.basis || part.skin || part.sector.family!=='h_color2_bump')return;
  try{
    const sources=new Map([['appearance/mesh/durni_hue_l0.mgn',mesh]]);
    for(const [name,proof] of files){
      const file=read(name);
      if(!Buffer.isBuffer(file) || hash(file)!==proof)return;
      sources.set(name,file);
    }
    if(!sources.get('appearance/lat/rabbit.lat').includes(idle))return;
    const data=characterModel(name=>sources.get(name),name=>name,template);
    const [rig]=data.parts;
    if(data.parts.length!==1 || rig?.texture!=='shader/w2m_durni_hue_hc8.sht' ||
       rig.v!==part.v || rig.i!==part.i || !rig.skin)return;
    const skin=Buffer.from(rig.skin,'base64');
    if(hash(skin)!=='70097ece726ab641a1a3a75a88da1964f57772223f1f848a12474d0ca3d8e5d7')return;
    // Resolve the same math module shipped for the browser. The portable
    // distribution omits Three's npm metadata and CommonJS entry point.
    const T=localRequire('../node_modules/three/build/three.core.js');
    const frames=frameZero(T,data.joints,data.clips.idle);
    const vertices=Buffer.from(rig.v,'base64'),basis=Buffer.from(part.sector.basis,'base64');
    const count=4349;
    if(!frames || vertices.length!==24*count || skin.length!==8*count || basis.length!==7*count)return;
    const transform=new T.Matrix4(),point=new T.Vector3(),normal=new T.Vector3(),tangent=new T.Vector3();
    const store=(i,v)=>{
      for(let axis=0;axis<3;axis++)basis.writeInt8(Math.round(v.getComponent(axis)*127),i+axis);
    };
    for(let i=0;i<count;i++){
      const b=i*7,v=i*24,w=i*8;
      const elements=transform.elements;
      elements.fill(0);
      for(let j=0;j<4;j++){
        const weight=skin[w+4+j]/255;
        if(!weight)continue;
        const matrix=frames[skin[w+j]].elements;
        for(let k=0;k<16;k++)elements[k]+=weight*matrix[k];
      }
      // Three's local vertex and basis reflect Z. Only XYZ returns to
      // the packed SWG layout. UV, colour and handedness stay untouched.
      point.set(vertices.readFloatLE(v),vertices.readFloatLE(v+4),-vertices.readFloatLE(v+8)).applyMatrix4(transform);
      normal.set(basis.readInt8(b),basis.readInt8(b+1),basis.readInt8(b+2)).transformDirection(transform);
      tangent.set(basis.readInt8(b+3),basis.readInt8(b+4),basis.readInt8(b+5)).transformDirection(transform);
      tangent.addScaledVector(normal,-normal.dot(tangent)).normalize();
      if(!(point.lengthSq()<4 && transform.determinant()>0 && normal.lengthSq()>.999 && tangent.lengthSq()>.999))return;
      vertices.writeFloatLE(point.x,v);vertices.writeFloatLE(point.y,v+4);vertices.writeFloatLE(-point.z,v+8);
      store(b,normal);store(b+3,tangent);
    }
    return {v:vertices.toString('base64'),basis:basis.toString('base64')};
  }catch{
    // Keep the validated static material and original placement on failure.
  }
}
