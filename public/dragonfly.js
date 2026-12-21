// The recorded world-space PEFT/EMTR 0012. No generated sprites or
// playback fallback. The manager supplies root transforms, not RNG state.
import {priority} from './visual-loader.js';

const sample=([v,hi,lo],u)=>v-lo+u*(hi+lo);
function length(v){
  const x=Math.abs(v.x),y=Math.abs(v.y),z=Math.abs(v.z);
  const a=Math.min(x,y,z),c=Math.max(x,y,z);
  return c+11/32*(x+y+z-a-c)+.25*a;
}
function scaleAt(points,u,t){
  const i=t<points[1][0]?0:1,a=points[i],b=points[i+1];
  const f=Math.min(1,(t-a[0])/(b[0]-a[0]));
  const low=a[1]-a[3]+u*(a[2]+a[3]),high=b[1]-b[3]+u*(b[2]+b[3]);
  return low+(high-low)*f;
}

export function dragonflyStand(THREE,{brush,model,height,signal,redraw,random=Math.random}){
  if(!brush?.flock)return;
  const {profile:q,anchors,key}=brush.flock;
  const {range}=brush;
  if(!key||q.limit!==3||q.period!==30||q.rate!==1||!anchors.length||anchors.length>brush.count)
    throw Error('Invalid measured emitter');
  const root=new THREE.Group();
  root.name='Rori airborne mesh emitters';
  const v=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
  const basis=a=>v(a[0],a[1],-a[2]);
  const states=anchors.map(a=>{
    const o=v(a.x,a.y,-a.z);
    const s=a.scale;
    return {s,o,center:o.clone().addScaledVector(basis(a.up),q.height*s),
      i:basis(a.right),k:basis(a.forward),age:0,debt:0,nodes:[]};
  });
  const av=v(),ap=v(),d=v(),target=v(),axis=v(0,1,0),orient=new THREE.Matrix4();
  let closed=false,last;
  function release(p){
    p.retired=true;
    if(p.actor){root.remove(p.actor);p.actor.release();p.actor=null;}
  }
  function spawn(f){
    const angle=(2*random()-1)*Math.PI;
    const vel=f.i.clone().multiplyScalar(Math.cos(angle)).addScaledVector(f.k,Math.sin(angle));
    const pos=f.center.clone().addScaledVector(vel,f.s*q.shape);
    const terrain=height(pos.x,-pos.z);
    if(!Number.isFinite(terrain))return;
    pos.y=terrain+q.snap;
    vel.multiplyScalar(f.s*sample(q.speed,random()));
    const p={vel,pos,age:0,life:sample(q.life,random()),sizeSeed:random()};
    f.nodes.push(p);
    // Existing model loader caches geometry and clips, creates new bones.
    model(key,priority.prop).then(actor=>{
      if(closed||signal.aborted||p.retired||!actor?.animate||!actor.release||
        !actor.children.some(m=>m.isSkinnedMesh&&m.material?.userData?.dragonfly)){
        actor?.release?.();
        return;
      }
      // Select a conservative clip-aware local sphere. Do not cull
      // against just the current camera since the mirror has its own view.
      for(const mesh of actor.children)if(mesh.isSkinnedMesh){
        mesh.boundingSphere=new THREE.Sphere(v(),mesh.material.userData.dragonfly);
        mesh.frustumCulled=true;
      }
      p.actor=actor;
      actor.visible=false;
      root.add(actor);
      redraw();
    }).catch(()=>{}); // No image, skeleton or geometry substitute.
    return p;
  }
  function move(f,p,dt){
    const {pos,vel,actor}=p;
    p.age+=dt;
    pos.addScaledVector(vel,dt);
    if(actor){
      actor.visible=true;
      actor.position.copy(pos);
      actor.scale.setScalar(f.s*scaleAt(q.size,p.sizeSeed,p.age/p.life));
      // Native +K becomes -Z after the public mesh reader's Z reflection.
      orient.lookAt(pos,target.copy(pos).add(vel),axis);
      actor.quaternion.setFromRotationMatrix(orient);
      actor.animate(dt,0);
    }
    // ParticleEmitter::updateSingleParticle (air, soft, rectangular).
    vel.addScaledVector(d.subVectors(ap,pos),q.cohesion*dt);
    vel.addScaledVector(d.subVectors(av,vel),q.alignment*dt);
    let near,best=q.distance*q.distance;
    for(const peer of f.nodes)if(peer!==p){
      const r=peer.pos.distanceToSquared(pos);
      if(r<=best&&(!near||r<best)){near=peer;best=r;}
    }
    if(near)vel.addScaledVector(d.subVectors(pos,near.pos),q.repulsion*dt);
    d.subVectors(pos,f.center);
    // Source recomputes magnitude after each axis, in X Z Y order.
    if(Math.abs(d.x)>q.width)vel.x-=Math.sign(d.x)*vel.lengthSq()*dt;
    if(Math.abs(d.z)>q.width)vel.z-=Math.sign(d.z)*vel.lengthSq()*dt;
    if(d.y>q.ceiling)vel.y-=vel.lengthSq()*dt;
    else if(d.y<0)vel.y+=vel.lengthSq()*dt;
    vel.setLength(2*f.s*sample(q.speed,random()));
  }
  function advance(f,eye,dt){
    f.age+=dt;
    ap.set(0,0,0);av.set(0,0,0);
    let distance=length(d.subVectors(f.center,eye));
    // Use live centres for the nearest-flock distance approximation.
    for(const p of f.nodes){
      ap.add(p.pos);av.add(p.vel);
      distance=Math.min(distance,length(d.subVectors(p.pos,eye)));
    }
    if(f.nodes.length>1){
      ap.divideScalar(f.nodes.length);av.divideScalar(f.nodes.length);
    }
    for(const p of f.nodes)move(f,p,dt);
    if(f.age>=q.period){f.debt=0;f.age=0;}
    else{
      // Global defaults 20..200 from ConfigClientParticle. No first burst.
      f.debt+=dt*q.rate*Math.min(1,Math.max(0,(200-distance/f.s)/180*q.lodBias));
      if(f.debt>=1){
        f.debt--;
        if(f.nodes.length<q.limit){
          const p=spawn(f);
          if(p)move(f,p,dt*random());
        }
      }
    }
    for(let i=f.nodes.length-1;i>=0;--i)if(f.nodes[i].age>=f.nodes[i].life)
      release(f.nodes.splice(i,1)[0]);
  }
  function reset(f){
    for(const p of f.nodes)release(p);
    f.nodes.length=0;
    f.debt=f.age=0;
  }
  function update(camera,here,now){
    if(closed||signal.aborted||!Number.isFinite(now))return;
    const dt=last==null?0:Math.min(.25,(now-last)/1000);
    last=now;
    if(dt<=0)return;
    const steps=Math.ceil(dt*30);
    for(const f of states){
      if((here.x-f.o.x)**2+(here.z-f.o.z)**2>range*range){reset(f);continue;}
      for(let i=0;i<steps;i++)advance(f,camera.position,dt/steps);
    }
  }
  function dispose(){
    if(closed)return;
    closed=true;
    for(const f of states)reset(f);
    signal.removeEventListener('abort',dispose);
    root.clear();
  }
  signal.addEventListener('abort',dispose,{once:true});
  return {root,update,dispose};
}
