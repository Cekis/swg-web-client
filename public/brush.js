// The noncollidable static manager owns a different population from the
// two radial card managers. A snapshot has a finite footprint. Keep its
// original roots, ground scale and tilt. Only HD may opt into varied reed yaw.
import {treeBands,treeLevel,loadedLevel} from './lod.js';
import {priority} from './visual-loader.js';

export function brushFade(distance,range) {
  if(!Number.isFinite(distance)||!Number.isFinite(range)||range<=0||distance<0)return 0;
  const t=Math.min(1,Math.max(0,(range-distance)/(.375*range)));
  return t*t*(3-2*t);
}

export function brushTransform(THREE,pose) {
  // Source left-handed world to a reflected right-handed local frame.
  const {right:i,up:j,forward:k,scale:s}=pose;
  return new THREE.Matrix4().set(
    s*i[0],s*j[0],-s*k[0],pose.x,
    s*i[1],s*j[1],-s*k[1],pose.y,
    -s*i[2],-s*j[2],s*k[2],-pose.z,
    0,0,0,1);
}

// Source uses yaw(x+z), locking clumps to diagonal bands. Hash the native
// coordinate, never slot, mesh detail, eye or time. Rotate about the captured
// local up axis. The renderer reflects SWG Z, reversing the rotation sign.
function reedAngle(x,z){
  const i=Math.round((x+6328)*2048),j=Math.round((z+6422)*2048);
  let h=Math.imul(i,0x9e3779b1)^Math.imul(j,0x85ebca77)^0x87dcc41b;
  h=Math.imul(h^(h>>>16),0x7feb352d);
  h=Math.imul(h^(h>>>15),0x846ca68b);
  return (((h^(h>>>16))>>>0)/4294967296-.5)*(2*Math.PI);
}

function brushMaterial(THREE,source,fade){
  const m=source.material;
  if(!m.userData?.exteriorFixture)return;
  // Keep the live exterior uniforms. Cloning them would copy the current
  // time of day into each batch and detach it from subsequent lighting.
  const blend=m.transparent||fade;
  const result=new THREE.ShaderMaterial({
    name:'Static flora '+m.name,
    vertexShader:m.vertexShader,fragmentShader:m.fragmentShader,
    defines:{...m.defines,FIX_BRUSH:1},uniforms:m.uniforms,lights:m.lights,
    toneMapped:false,side:m.side,depthWrite:!blend,transparent:blend
  });
  if(m.map){result.map=m.map;result.alphaTest=m.alphaTest;}
  return result;
}

// Keep the opaque reed planted and size its whole
// clump from the closest original triangle, never from a previous frame.
// The enclosing near-plane sphere keeps turning in place from pumping it.
// Work in local metres, using the survey's rigid axes and uniform scale.
function reedPassage(THREE) {
  const tri=new THREE.Triangle(),point=new THREE.Vector3(),hit=new THREE.Vector3();
  const inverse=new THREE.Matrix4(),adjusted=new THREE.Matrix4(),scale=new THREE.Vector3();
  const center=new THREE.Vector3();
  return (geometry,node,eye,radius)=>{
    const {matrix,origin}=node;
    if(!geometry.boundingSphere)geometry.computeBoundingSphere();
    const {center:c,radius:r}=geometry.boundingSphere;
    center.copy(c).applyMatrix4(matrix);
    const unit=matrix.getMaxScaleOnAxis();
    if(!(unit>0&&center.distanceToSquared(eye)<(r*unit+radius)**2))return matrix;
    point.copy(eye).applyMatrix4(inverse.copy(matrix).invert());
    const a=geometry.attributes.position,index=geometry.index;
    let closest=(radius/unit)**2;
    for(let k=0;k<index.count;k+=3){
      tri.setFromAttributeAndIndices(a,index.getX(k),index.getX(k+1),index.getX(k+2));
      tri.closestPointToPoint(point,hit);
      closest=Math.min(closest,point.distanceToSquared(hit));
    }
    const d=Math.sqrt(closest)*unit;
    if(!(d<radius))return matrix;
    const t=Math.min(1,(1-d/radius)*2);
    // Put the highest tip below eye level, retaining shape, normals,
    // cutouts, shadow participation and submerged parts in every pass.
    const top=center.y-origin.y+r*unit;
    const target=THREE.MathUtils.clamp((eye.y-origin.y-radius)/top,.2,1);
    if(!(target<1))return matrix;
    return adjusted.copy(matrix).scale(scale.setScalar(1-(1-target)*t*t*(3-2*t)));
  };
}

export function brushStand(THREE,{brush,model,signal,redraw,hd,forceFlora=false,lensCoverage=false}) {
  if(!brush)return;
  const {range,items}=brush;
  if((hd ? range!==96 && range!==192 : range!==64)||!items?.length)
    throw Error('Invalid static flora range');
  const root=new THREE.Group();
  let lensCamera,clearance=0,lastRadius=0;
  const reeds=hd&&forceFlora?new Map():null,passage=reeds&&reedPassage(THREE);
  root.name='Noncollidable vegetation';
  const sources=new Map(),loading=new Set(),failed=new Set(),capacity=new Map(),batches=new Map();
  let dirty=true,closed=false;
  const marsh=brush.marsh;
  if(marsh&&(!hd||range!==96||marsh.frame!==brush.frame||marsh.range!==48||
     marsh.slots!==729||!Array.isArray(marsh.items)||marsh.count!==marsh.items.length||
     !(marsh.count>0&&marsh.count<=729)))throw Error('Invalid bank understory');
  // Share resident geometry and materials. Membership is specific to each
  // manager, even when an identical mesh is present in both populations.
  const nodes=(marsh?items.concat(marsh.items):items).map((row,index)=>{
    const matrix=brushTransform(THREE,row);
    const origin=new THREE.Vector3().setFromMatrixPosition(matrix),centre=origin.clone();
    if(!row.pivot)centre.set(row.center[0],row.center[1],-row.center[2]).applyMatrix4(matrix);
    // Keep the measured centre for LOD selection and the same root for fade.
    if(hd && row.varyReed===true)
      matrix.multiply(new THREE.Matrix4().makeRotationY(-reedAngle(row.x,row.z)));
    const levels=treeBands(row.levels);
    if(!levels.length)throw Error('Missing plant detail levels');
    for(const {model:key} of levels){
      capacity.set(key,(capacity.get(key)||0)+1);
      // A shared batch must consist entirely of known cattail clumps.
      reeds?.set(key,reeds.get(key)!==false && row.lensReed===true);
    }
    return {matrix,origin,centre,levels,reach:index<items.length?range:48,fades:row.consumesAlpha===true,desired:-1,alpha:1,order:0};
  });
  function request(key,distance) {
    if(closed||signal.aborted||loading.has(key)||sources.has(key)||failed.has(key))return;
    loading.add(key);
    model(key,distance<32?priority.adjacent:priority.prop,hd&&forceFlora).then(group=>{
      if(closed||signal.aborted)return;
      if(group?.children?.length)sources.set(key,group);
      else failed.add(key);
    }).catch(()=>failed.add(key)).finally(()=>{
      loading.delete(key);
      if(!closed&&!signal.aborted){dirty=true;redraw();}
    });
  }
  function batch(key,fade) {
    const id=key+(fade?'-edge':'-core');
    if(!batches.has(id)){
      const members=[];
      let reed=false;
      for(const part of sources.get(key).children){
        const material=brushMaterial(THREE,part,fade);
        // Never illuminate an unsupported subset with a default light or
        // turn its texture into a billboard for the historical pass.
        if(!material)continue;
        // Eligible only for the archive-identified, opaque single-sheet
        // cattails. Shared, alpha-tested or mixed batches cannot opt in.
        reed=Boolean(reeds?.get(key) && sources.get(key).children.length===1 &&
          !material.transparent && !material.alphaTest && !material.defines.FIX_PUNCH &&
          part.geometry.attributes.position?.itemSize===3 &&
          part.geometry.index?.count>0 && part.geometry.index.count%3===0);
        const member=new THREE.InstancedMesh(part.geometry,material,capacity.get(key));
        // Keep opaque brush in the depth pass. A per-sample fade affects
        // only the main multisampled surface. Neither mirrored water nor
        // the depth-only shadow renderer should look through the plant.
        if(hd && forceFlora && lensCoverage && !material.transparent && !(marsh && reed)){
          const amount={value:0};
          material.defines.FIX_BRUSH_LENS=1;
          material.uniforms={...material.uniforms,brushClearance:amount};
          member.onBeforeRender=(renderer,scene,camera)=>{
            const next=camera===lensCamera && renderer.getRenderTarget()===null ? clearance : 0;
            if(amount.value===next)return;
            amount.value=next;
            material.alphaToCoverage=next>0;
            material.uniformsNeedUpdate=true;
          };
          // Three derives its next shadow material from alphaToCoverage.
          // Restore the source's ordinary depth behavior before that pass.
          member.onAfterRender=()=>{
            if(!amount.value)return;
            amount.value=0;
            material.alphaToCoverage=false;
            material.uniformsNeedUpdate=true;
          };
        }
        member.count=0;
        member.frustumCulled=false;
        member.receiveShadow=part.receiveShadow;
        member.castShadow=part.castShadow&&!fade;
        // The HD ground leaves are single-sided cards. Three's default
        // front-to-back reversal drops their sun-facing shadow polygons.
        // Only the depth pass needs both faces of the same cutout.
        if(hd&&forceFlora&&member.castShadow&&!material.transparent&&
           material.defines.FIX_PUNCH===1&&material.side===THREE.FrontSide&&
           material.map&&material.alphaTest===.5)material.shadowSide=THREE.DoubleSide;
        member.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        root.add(member);
        members.push(member);
      }
      batches.set(id,{members,rows:[],reed});
    }
    return batches.get(id);
  }
  const tint=new THREE.Color(),probe=new THREE.Vector3();
  let lastInset=0;
  const lastEye=new THREE.Vector3(NaN,NaN,NaN),lastHere=lastEye.clone();
  const ready=entry=>sources.has(entry.model);
  function update(camera,here,follow=0,firstPerson=false,bankPreset=false) {
    if(closed||signal.aborted)return false;
    lensCamera=camera;
    const boom=Number.isFinite(follow) && follow>0 && camera.isPerspectiveCamera ? Math.min(follow,3.4) : 0;
    clearance=bankPreset?0:boom;
    const eye=camera.position;
    // Centre a sphere a third of the way toward the pilot. Its diameter
    // covers the eye and fades before the pilot using the lens ramp's
    // outer fraction. Bound it by the player camera's 5 m zoom limit.
    // Depth, reflections and shadows all see the same rooted scale.
    let radius=boom && reeds && marsh && !firstPerson ? .66*Math.min(5,follow) : 0;
    const inset=radius ? .33 : 0;
    if(reeds&&firstPerson===true&&follow===0&&camera.isPerspectiveCamera&&camera.near>0&&camera.near<=.25){
      const p=camera.projectionMatrix.elements;
      if(p[0]>0&&p[5]>0)radius=camera.near*Math.min(2,Math.hypot(1,1/p[0],1/p[5]));
    }
    if(!dirty&&radius===lastRadius&&inset===lastInset&&eye.equals(lastEye)&&here.equals(lastHere))return false;
    if(radius)probe.copy(eye).lerp(here,inset);
    lastInset=inset;
    lastRadius=radius;lastEye.copy(eye);lastHere.copy(here);dirty=false;
    for(const list of batches.values())list.rows.length=0;
    // The reference object drives the moving XZ disk. Only the raw
    // MeshAppearance consumes setAlpha. DetailAppearance inherits the
    // empty Appearance method. Never multiply all leaf alphas by distance.
    for(const node of nodes){
      const dx=here.x-node.origin.x,dz=here.z-node.origin.z;
      const distance2=dx*dx+dz*dz;
      if(node.reach===48 ? distance2>=48*48 : distance2>range*range)continue;
      node.alpha=node.fades ? Math.trunc(255*brushFade(here.distanceTo(node.origin),node.reach))/255 : 1;
      if(!node.alpha)continue;
      const {levels,centre}=node;
      const distance=centre.distanceTo(eye);
      const target=node.desired=hd&&forceFlora?0:treeLevel(levels,distance,node.desired);
      if(target<0)continue;
      request(levels[target].model,distance);
      if(failed.has(levels[target].model))for(const l of levels)request(l.model,distance);
      const index=loadedLevel(levels,target,ready);
      if(index<0)continue;
      node.order=distance;
      batch(levels[index].model,node.alpha<1).rows.push(node);
    }
    for(const {members,rows,reed} of batches.values()){
      rows.sort((a,b)=>b.order-a.order);
      for(const member of members){
        member.count=rows.length;
        member.visible=rows.length>0;
        if(!member.visible)continue;
        for(let i=0;i<rows.length;i++){
          member.setMatrixAt(i,reed&&radius ? passage(member.geometry,rows[i],probe,radius) : rows[i].matrix);
          member.setColorAt(i,tint.setScalar(rows[i].alpha));
        }
        member.instanceMatrix.needsUpdate=true;
        member.instanceColor.needsUpdate=true;
        // Keep blend sorting meaningful between batches as the pilot moves.
        member.computeBoundingSphere();
      }
    }
    return true;
  }
  function dispose(){
    if(closed)return;
    closed=true;
    for(const {members} of batches.values())for(const member of members){
      member.material.dispose();
      member.dispose();
    }
    root.clear();
    batches.clear();sources.clear();
  }
  return {root,update,dispose};
}
