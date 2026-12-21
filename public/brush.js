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

export function brushStand(THREE,{brush,model,signal,redraw,hd,forceFlora=false,lensCoverage=false}) {
  if(!brush)return;
  const {range,items}=brush;
  if((hd ? range!==96 && range!==192 : range!==64)||!items?.length)
    throw Error('Invalid static flora range');
  const root=new THREE.Group();
  let lensCamera,clearance=0;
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
    for(const {model:key} of levels)capacity.set(key,(capacity.get(key)||0)+1);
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
      for(const part of sources.get(key).children){
        const material=brushMaterial(THREE,part,fade);
        // Never illuminate an unsupported subset with a default light or
        // turn its texture into a billboard for the historical pass.
        if(!material)continue;
        const member=new THREE.InstancedMesh(part.geometry,material,capacity.get(key));
        // Keep opaque brush in the depth pass. A per-sample fade affects
        // only the main multisampled surface. Neither mirrored water nor
        // the depth-only shadow renderer should look through the plant.
        if(hd && forceFlora && lensCoverage && !material.transparent){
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
      batches.set(id,{members,rows:[]});
    }
    return batches.get(id);
  }
  const tint=new THREE.Color();
  const lastEye=new THREE.Vector3(NaN,NaN,NaN),lastHere=lastEye.clone();
  const ready=entry=>sources.has(entry.model);
  function update(camera,here,follow=0) {
    if(closed||signal.aborted)return false;
    lensCamera=camera;
    clearance=Number.isFinite(follow) && follow>0 && camera.isPerspectiveCamera ? Math.min(follow,3.4) : 0;
    const eye=camera.position;
    if(!dirty&&eye.equals(lastEye)&&here.equals(lastHere))return false;
    lastEye.copy(eye);lastHere.copy(here);dirty=false;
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
    for(const {members,rows} of batches.values()){
      rows.sort((a,b)=>b.order-a.order);
      for(const member of members){
        member.count=rows.length;
        member.visible=rows.length>0;
        if(!member.visible)continue;
        for(let i=0;i<rows.length;i++){
          member.setMatrixAt(i,rows[i].matrix);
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
