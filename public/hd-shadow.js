// Shadow reception for measured exterior lights. The diffuse and material
// response still comes from the native ramps, not Three's lighting model.
export const shadowVertexPars=/* glsl */`
  vec3 inverseTransformDirection(vec3 eyeNormal,mat4 worldToEye){
    return normalize(transpose(mat3(worldToEye))*eyeNormal);
  }
  #include <shadowmap_pars_vertex>
`;
export const shadowVertex=/* glsl */`
  #include <shadowmap_vertex>
`;
export const shadowFragmentPars=/* glsl */`
  uniform bool receiveShadow;
  #include <packing>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
`;
export function receiveHDShadow(THREE,material){
  const uniforms=THREE.UniformsUtils.clone(THREE.UniformsLib.lights);
  // Keep shared phase and cube uniforms by reference.
  material.uniforms=Object.assign(uniforms,material.uniforms);
  material.lights=true;
  return material;
}

// Only the terrain samples this depth map. The large directional map can
// remain cached while the pilot walks. The two visibility terms compete for
// the same key light, so a tree never darkens the same shadow twice.
export const pilotFragment=/* glsl */`
  #ifdef RORI_PILOT
    uniform highp sampler2DShadow pilotDepth;
    uniform mat4 pilotView;
    uniform vec4 pilotCenter;
    float pilotVisibility(vec3 positionWS){
      vec3 d=positionWS-pilotCenter.xyz;
      float range2=dot(d,d);
      if(pilotCenter.w<=0. || range2>=196.)return 1.;
      vec3 uvz=(pilotView*vec4(positionWS,1.)).xyz*.5+.5;
      if(any(lessThanEqual(uvz,vec3(0.)))||any(greaterThanEqual(uvz,vec3(1.))))return 1.;
      // Linear depth comparison plus four rotated taps. Widen in world
      // units along long, low-angle shadows. Bias is 8 mm over this frustum.
      uvz.z-=.008/21.9;
      float r=pilotCenter.w*(1.+min(.085*range2,1.4));
      vec3 u=vec3(.85,.35,0.)*r;
      vec3 v=vec3(-u.y,u.x,0.);
      float vis=.25*(texture(pilotDepth,uvz+u)+texture(pilotDepth,uvz-u)+
                     texture(pilotDepth,uvz+v)+texture(pilotDepth,uvz-v));
      return mix(vis,1.,smoothstep(144.,196.,range2));
    }
  #endif
`;

// Borrow the live skeleton and geometry without reparenting the actor.
// Keep cutouts and transparent materials off the solid depth path.
export function pilotShadow(THREE,renderer,player,sun,receiver,profile){
  const caps=renderer?.capabilities;
  if(!player || !profile?.hd || !profile.directionalShadows || (profile.shadowSize??2048)<1536 ||
     !caps?.isWebGL2 || !(caps.maxTextures>=12) || caps.precision!=='highp' ||
     receiver?.name!=='Rori HD layers' || !receiver.defines?.OFEN_FANS)return;
  const size=(profile.shadowSize??2048)>=2048?192:128;
  const depth=new THREE.DepthTexture(size,size,THREE.UnsignedShortType);
  depth.minFilter=depth.magFilter=THREE.LinearFilter;
  depth.compareFunction=THREE.LessEqualCompare;
  const target=new THREE.WebGLRenderTarget(size,size,{depthTexture:depth});
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1.6,1.6,1.6,-1.6,.1,22);
  const depthOnly=new THREE.MeshDepthMaterial({side:THREE.DoubleSide,colorWrite:false});
  depthOnly.name='HD pilot depth';
  const view=new THREE.Matrix4(),center=new THREE.Vector4(0,0,0,0);
  const toSun=new THREE.Vector3(),focus=new THREE.Vector3();
  const uniforms=receiver.uniforms;
  receiver.defines.RORI_PILOT=1;
  Object.assign(uniforms,{pilotDepth:{value:null},pilotView:{value:view},pilotCenter:{value:center}});
  let body,closed=false;
  const draws=[];
  function bind(){
    scene.clear();
    draws.length=0;
    body=player.body;
    body?.traverse(mesh=>{
      const m=mesh.material;
      if(!mesh.isSkinnedMesh || !mesh.skeleton || !m?.visible || m.transparent ||
         m.alphaTest>0 || !m.depthWrite || mesh.bindMode!==THREE.AttachedBindMode)return;
      const copy=new THREE.SkinnedMesh(mesh.geometry,depthOnly);
      copy.bind(mesh.skeleton,mesh.bindMatrix);
      copy.matrixAutoUpdate=false;
      copy.frustumCulled=false;
      draws.push({mesh,copy});
      scene.add(copy);
    });
  }
  function update(){
    if(closed)return;
    center.w=0;
    if(body!==player.body)bind();
    if(!draws.length || !player.visible || !body.visible)return;
    toSun.subVectors(sun.position,sun.target.position).normalize();
    if(!(toSun.y>.12))return;
    player.updateMatrixWorld(true);
    let any=false;
    for(const {mesh,copy} of draws){
      copy.visible=mesh.visible && mesh.material.visible;
      if(!copy.visible)continue;
      copy.matrix.copy(mesh.matrixWorld);
      copy.matrixWorldNeedsUpdate=true;
      any=true;
    }
    if(!any)return;
    focus.set(0,.9,0).applyMatrix4(player.matrixWorld);
    camera.position.copy(focus).addScaledVector(toSun,5);
    camera.lookAt(focus);
    camera.updateMatrixWorld(true);
    view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel();
    const enabled=renderer.shadowMap.enabled;
    try{
      renderer.shadowMap.enabled=false;
      renderer.setRenderTarget(target);
      if(!renderer.autoClear || !renderer.autoClearDepth)renderer.clearDepth();
      renderer.render(scene,camera);
    }finally{
      renderer.setRenderTarget(previous,face,level);
      renderer.shadowMap.enabled=enabled;
    }
    center.set(focus.x,focus.y,focus.z,1/size);
    uniforms.pilotDepth.value=depth;
  }
  function dispose(){
    if(closed)return;
    closed=true;
    scene.clear();
    draws.length=0;
    body=undefined;
    center.w=0;
    uniforms.pilotDepth.value=null;
    depthOnly.dispose();
    target.dispose();
  }
  return {update,dispose};
}
