// SWG uses Y up and local coordinates inside a building. Resolve height on
// the actual floor triangles, including sloped ramps and overlapping levels.
export function floorAt(triangles, x, y, z, tolerance = 0.4) {
  if (triangles.sample) return triangles.sample(x,y,z,tolerance);
  let best, nearest = tolerance;
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of triangles) {
    if (x < Math.min(ax,bx,cx) - 0.001 || x > Math.max(ax,bx,cx) + 0.001 ||
        z < Math.min(az,bz,cz) - 0.001 || z > Math.max(az,bz,cz) + 0.001) continue;
    const det = (bz-cz)*(ax-cx) + (cx-bx)*(az-cz);
    if (Math.abs(det) < 1e-7) continue;
    const a = ((bz-cz)*(x-cx) + (cx-bx)*(z-cz)) / det;
    const b = ((cz-az)*(x-cx) + (ax-cx)*(z-cz)) / det;
    if (a < -0.0001 || b < -0.0001 || a+b > 1.0001) continue;
    const height = ay*a + by*b + cy*(1-a-b);
    if (Math.abs(height - y) <= nearest) { best = height; nearest = Math.abs(height-y); }
  }
  return best;
}

function step(rooms, pose, dx, dz, guard) {
  const [x,y,z] = pose.position;
  const current = rooms[pose.room];
  if (!current) return;
  const near = [current, ...current.links.map(i => rooms[i]).filter(Boolean)];
  const project = (x, z) => {
    for (const r of near) {
      const h = floorAt(r.triangles, x, y, z);
      if (h != null) return { room: r.index, position: [x,h,z] };
    }
  };
  const candidate = project(x+dx, z+dz);
  if (!candidate) return;
  // Leave clearance on the side being approached. Slide along a wall when
  // one axis is blocked instead of allowing the camera to clip through it.
  if (dx && !project(x+dx+Math.sign(dx)*0.22,z+dz)) return;
  if (dz && !project(x+dx,z+dz+Math.sign(dz)*0.22)) return;
  if(guard && !guard.step(pose.position,candidate.position))return;
  return candidate;
}

export function walk(rooms, pose, input, seconds, guard) {
  const { forward, right, yaw } = input;
  const length = Math.hypot(forward, right);
  if (!length) return { ...pose, yaw, speed: 0 };
  const speed = input.run ? 3.8 : 1.75;
  const distance = speed * Math.min(0.15, seconds);
  const count = Math.max(1, Math.ceil(distance / 0.085));
  const factor = distance / (length * count);
  const dx = (Math.sin(yaw)*forward + Math.cos(yaw)*right) * factor;
  const dz = (Math.cos(yaw)*forward - Math.sin(yaw)*right) * factor;
  let result = pose;
  for (let i = 0; i < count; i++) {
    const next = step(rooms, result, dx, dz, guard) || (dx && step(rooms, result, dx, 0, guard)) || (dz && step(rooms, result, 0, dz, guard));
    if (!next) break;
    result = next;
  }
  return { ...result, yaw, speed: result !== pose ? speed : 0, blocked: result === pose };
}

// Noncolliding local preview visuals. The authored collision trigger uses
// radius 32 and DoorObject keeps a hit until 1.5x radius. The browser
// tracks the local pilot only. Never modify floors or the navigation graph.
export function previewDoors(scene,load,redraw){
  const pairs=new Map();
  function place(pair){
    const {matrix:m,leaves,t}=pair;
    const slide=-.9*(1-Math.cos(t*Math.PI))*.5;
    for(let i=0;i<2;i++){
      const sign=i?-1:1,leaf=leaves[i];
      // Reverse local X and Z for the second panel, then convert SWG Z.
      leaf.matrixAutoUpdate=false;
      leaf.matrix.set(
        sign*m[0],m[1],-sign*m[2],m[3]+sign*slide*m[0],
        sign*m[4],m[5],-sign*m[6],m[7]+sign*slide*m[4],
        -sign*m[8],-m[9],sign*m[10],-m[11]-sign*slide*m[8],0,0,0,1);
      leaf.matrixWorldNeedsUpdate=true;
      leaf.visible=pair.clear!==i;
    }
  }
  function step(pose,dt){
    if(!pairs.size||!pose)return false;
    let changed=false;
    for(const p of pairs.values()){
      const m=p.matrix,x=pose.position[0]-m[3],y=pose.position[1]-m[7],z=pose.position[2]-m[11];
      const close=pose.room===p.owner||pose.room===p.other;
      const distance=x*x+y*y+z*z;
      if(close && distance<=32*32)p.open=true;
      if(distance>48*48)p.open=false;
      const u=m[0]*x+m[8]*z,v=m[2]*x+m[10]*z;
      // Fast spawns and corrected poses inside a doorway start clear.
      // Existing floor navigation permits an edge path slightly wider
      // than the authored opening. Suppress just that leaf while crossed.
      const through=close&&Math.abs(v)<1 && Math.abs(u)<1.25;
      const clear=through&&Math.abs(u)>.67 ? (u<0?0:1) : -1;
      const t=through?1:Math.max(0,Math.min(1,p.t+(p.open?dt:-dt)/.15));
      if(p.t===t&&p.clear===clear)continue;
      p.t=t;p.clear=clear;
      if(p.leaves)place(p);
      changed=true;
    }
    return changed;
  }
  function sync(rooms,pose){
    const next=new Map();
    for(const r of rooms.slice().sort((a,b)=>a.index-b.index))for(const d of r.doors||[]){
      const old=pairs.get(d.id);
      if(!next.has(d.id)||old?.owner===r.index)next.set(d.id,{...d,room:r});
    }
    for(const [id,p] of pairs)if(next.get(id)?.room.index!==p.owner){
      if(p.leaves)for(const leaf of p.leaves)scene.remove(leaf);
      pairs.delete(id);
    }
    for(const [id,d] of next){
      if(pairs.has(id))continue;
      const pair={owner:d.room.index,other:d.other,matrix:d.matrix,t:0,open:false,clear:-1};
      pairs.set(id,pair);
      load(d.model,d.room).then(item=>{
        if(pairs.get(id)!==pair || item?.children?.length!==1 ||
           !item.children[0].material?.defines?.AK_CELL_DETAIL)return;
        pair.leaves=[item,item.clone()];
        place(pair);
        for(const leaf of pair.leaves)scene.add(leaf);
        redraw();
      }).catch(()=>{ /* Failed assets must leave the walkable route open. */ });
    }
    step(pose,.15);
  }
  return {sync,step,open:id=>(pairs.get(id)?.t??0)>0};
}

// Renderer-only occupant. No floor, local map, actor or selectable target.
export function portalShell(THREE,scene,doors){
  const meshes=new Map(),planes=new THREE.Frustum(),clip=new THREE.Matrix4();
  function clear(){
    for(const {obj} of meshes.values())if(obj)scene.remove(obj);
    meshes.clear();
  }
  function portalBounds(gate){
    const [x,y,z]=gate.center,[a,b,c]=gate.extent;
    const box=new THREE.Box3();
    box.min.set(x-a,y-b,-z-c);
    box.max.set(x+a,y+b,-z+c);
    return box;
  }
  function attach(obj,room){
    const old=meshes.get(room.index);
    if(old?.obj)scene.remove(old.obj);
    const bounds=portalBounds(room);
    const entry=room.entry && portalBounds(room.entry);
    meshes.set(room.index,{obj,bounds,entry,heldDoor:room.heldDoor});
    scene.add(obj);
  }
  // Gate the first model request as well as later draws. A pending
  // request has no mesh and is dropped when its scene is replaced.
  function defer(room,load){
    if(meshes.has(room.index))return;
    meshes.set(room.index,{bounds:portalBounds(room),entry:portalBounds(room.entry),heldDoor:room.heldDoor,load});
  }
  function update(camera){
    if(!meshes.size)return;
    camera.updateMatrixWorld();
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    planes.setFromProjectionMatrix(clip);
    for(const item of meshes.values()){
      const {obj,bounds,entry}=item;
      // Never request or draw through a shut door. The device can be
      // retired while the view stays active at the release distance.
      const visible=(item.heldDoor==null || doors?.open(item.heldDoor)===true) &&
        planes.intersectsBox(bounds) && (!entry || planes.intersectsBox(entry) ||
        entry.distanceToPoint(camera.position)<=camera.near);
      if(obj)obj.visible=visible;
      else if(visible && item.load){
        const load=item.load;
        item.load=null;
        load();
      }
    }
  }
  return {attach,defer,update,clear,owns:obj=>Array.from(meshes.values()).some(q=>q.obj===obj)};
}

// qualifyWalls pins the cell mesh and shader sequence before assigning
// wall.cell. Transition 5 has one small detail grate at its cave mouth.
// The other detailed surfaces are deeper in the concrete corridor.
export function portalArmPart(room,part,index){
  const wall=part.wall;
  if(!wall || wall.cell!==room.index)return false;
  if(wall.kind==='detail')return room.index===24 && index===3 &&
    !!(wall.uv && wall.detail && part.texture) && !part.cutout && !part.blend;
  return wall.kind==='simple' || wall.kind==='alpha' || wall.kind==='lamp';
}

// These are separate, display-only meshes. Keep whole indexed triangles
// crossing the entrance slab. Never truncate the cached navigable shell.
export function trimPortalArm(THREE,geometry,room){
  const {axis,sign}=room.arm,position=geometry.attributes.position,index=geometry.index;
  const distances=new Float32Array(position.count);
  for(let i=0;i<position.count;i++){
    const v=axis===0?position.getX(i):-position.getZ(i);
    distances[i]=(v-room.center[axis])*sign;
  }
  // Hall 6 flares out behind an open seam. Its last measured rock hit
  // lies 8.44 m inside. Oblique approaches to the other entrances
  // reach 4.52 m, beyond the straight view through the junction.
  const limit=room.index===19?10:5;
  const active=[];
  for(let i=0;i<index.count;i+=3){
    const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
    const u=distances[a],v=distances[b],w=distances[c];
    if(Math.max(u,v,w)>=-.01 && Math.min(u,v,w)<=limit)active.push(a,b,c);
  }
  if(!active.length)return false;
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(active),1));
  return true;
}

// An authored floor can extend beyond the rendered side of a bend. Index
// the visible stationary shell, never the remote shells or moving doors.
// Coordinates in this helper are in rendering space (Z reflected).
export function roomClearance(THREE){
  const active=new Map(),cell=(x,z)=>x*65536+z;
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  const eye=new THREE.Vector3(),prior=new THREE.Vector3(),closest=new THREE.Vector3();
  const tri=new THREE.Triangle(a,b,c),radius=.22;
  function attach(id,root){
    const grid=new Map(),parts=[];
    let refs=0;
    active.delete(id);
    for(const m of root.children){
      const mat=m.material,g=m.geometry;
      if(!m.isMesh || !m.visible || !mat?.uniforms?.wallTexture || mat.transparent ||
         !mat.depthWrite || mat.defines?.CUT || !g?.index || !g.attributes.position)continue;
      const pos=g.attributes.position,index=g.index.array,part=parts.length;
      const xyz=pos.array;
      if(pos.itemSize!==3||pos.normalized||!xyz||index.length%3||index.length>=1<<24||part>127)return;
      parts.push({pos,index});
      for(let i=0;i<index.length;i+=3){
        const u=index[i]*3,v=index[i+1]*3,w=index[i+2]*3;
        const x0=Math.floor(Math.min(xyz[u],xyz[v],xyz[w])-radius);
        const x1=Math.floor(Math.max(xyz[u],xyz[v],xyz[w])+radius);
        const z0=Math.floor(Math.min(xyz[u+2],xyz[v+2],xyz[w+2])-radius);
        const z1=Math.floor(Math.max(xyz[u+2],xyz[v+2],xyz[w+2])+radius);
        // Reject unbounded input before expanding triangle references.
        refs+=(x1-x0+1)*(z1-z0+1);
        if(!(x0>=-32767 && x1<=32767 && z0>=-32767 && z1<=32767 && refs<=1000000))return;
        for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
          const key=cell(x,z);
          let bucket=grid.get(key);
          if(!bucket)grid.set(key,bucket=[]);
          bucket.push((part<<24)|i);
        }
      }
    }
    active.set(id,{grid,parts});
    return refs;
  }
  function clear(x,y,z,escape=false){
    const key=cell(Math.floor(x),Math.floor(z));
    eye.set(x,y,z);
    for(const {grid,parts}of active.values()){
      const bucket=grid.get(key);
      if(!bucket)continue;
      for(let k=0;k<bucket.length;k++){
        const ref=bucket[k],{pos,index}=parts[ref>>>24],i=ref&0xffffff;
        a.fromBufferAttribute(pos,index[i]);
        b.fromBufferAttribute(pos,index[i+1]);
        c.fromBufferAttribute(pos,index[i+2]);
        if((a.y>y+radius && b.y>y+radius && c.y>y+radius) ||
           (a.y<y-radius && b.y<y-radius && c.y<y-radius))continue;
        tri.closestPointToPoint(eye,closest);
        if(closest.distanceToSquared(eye)>=radius*radius)continue;
        // Allow escape from a bad spawn or a newly arrived adjacent
        // mesh, but never step through the surface to its far side.
        if(escape){
          tri.closestPointToPoint(prior,closest);
          closest.sub(prior);
          if(closest.lengthSq()<radius*radius && closest.lengthSq()>1e-12 &&
             (x-prior.x)*closest.x+(y-prior.y)*closest.y+(z-prior.z)*closest.z<=0)continue;
        }
        return false;
      }
    }
    return true;
  }
  function step([x,y,z],[u,v,w]){
    prior.set(x,y+1.62,-z);
    if(!clear(u,v+1.62,-w,true))return false;
    prior.set(x,y+1.05,-z);
    return clear(u,v+1.05,-w,true);
  }
  return {attach,step,clear,remove:id=>active.delete(id),reset:()=>active.clear()};
}
