import * as THREE from './three.module.js';

// Mainswamp, weather 0. Row 2 of rori_global0.tga at columns 22/64/123/192.
// Store RGB8 and authored scale, separate from Three's diffuse light gain.
const highlights={
  morning:[225,203,165,36], noon:[239,219,189,37],
  dusk:[128,78,75,36], night:[99,127,159,37]
};

// One shared water mesh. Texture ownership stays with the caller's cache.
export function stockWater({scene,sun,geometry,maps={},lights}){
  const base=maps.waterBase, normals=maps.waterDetail;
  const uniforms={
    swamp:{value:base||null}, wave:{value:normals||null}, surroundings:{value:null},
    hasCube:{value:false}, fallback:{value:new THREE.Color(0x60777a)},
    keyDir:{value:new THREE.Vector3(0,1,0)}, highlight:{value:new THREE.Vector3()},
    drift:{value:new THREE.Vector4()}, phaseAngle:{value:0},density:{value:0}
  };
  const material=new THREE.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    defines:{SWAMP_BASE:base?1:0,SWAMP_NORMAL:normals?1:0},
    vertexShader:`
      attribute float waterDepth;
      uniform float phaseAngle,density;
      varying float visibility;
      varying vec2 sheet;
      varying float thickness;
      varying vec3 toEye;
      void main(){
        vec3 wp=(modelMatrix*vec4(position,1.)).xyz;
        vec3 eye=cameraPosition-wp;
        toEye=eye*vec3(1.,1.,-1.);
        // SWG X,Z become Three X,-Z. The two-metre texture period
        // aligns at both even-integer survey centre coordinates.
        float d=clamp(dot(eye,eye)*inversesqrt(32.),0.,1.);
        float amp=.03*(1.-pow(d,8.));
        float angle=wp.x-wp.z+phaseAngle;
        vec2 motion=amp*vec2(cos(angle),sin(angle));
        sheet=-.5*wp.xz+motion;
        wp.y+=motion.x;
        thickness=waterDepth+motion.x;
        vec3 dv=cameraPosition-wp;
        visibility=exp(-dot(dv,dv)*density*density);
        gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
      }`,
    fragmentShader:`
      uniform sampler2D swamp,wave;
      uniform samplerCube surroundings;
      uniform bool hasCube;
      uniform vec3 keyDir,highlight,fallback;
      uniform vec4 drift;
      varying float visibility;
      varying vec2 sheet;
      varying float thickness;
      varying vec3 toEye;
      void main(){
        if(thickness<=0.)discard;
        vec2 a=sheet+drift.xy;
        vec3 n=vec3(0.,1.,0.);
        #if SWAMP_NORMAL
          vec3 waves=texture2D(wave,a).rgb+texture2D(wave,sheet+drift.zw).rgb-1.;
          if(dot(waves,waves)>.0001)n=normalize(waves.xzy);
        #endif
        // Evaluate the legacy response in encoded texture space. Return
        // linear RGB once to Three's normal output conversion.
        vec3 sky=sRGBTransferOETF(vec4(fallback,1.)).rgb;
        vec4 pigment=vec4(sky,.5);
        #if SWAMP_BASE
          pigment=sRGBTransferOETF(texture2D(swamp,a));
        #endif
        vec3 ray=reflect(-normalize(toEye),n);
        if(hasCube)sky=sRGBTransferOETF(textureCube(surroundings,ray)).rgb;
        float glint=pow(clamp(dot(keyDir,ray),0.,1.),16.);
        float mask=pigment.a;
        vec3 rgb=(sky+highlight*glint+.5*mask*pigment.rgb)/(2.+mask);
        if(visibility<1.)rgb=mix(sRGBTransferOETF(vec4(fallback,1.)).rgb,rgb,visibility);
        gl_FragColor=sRGBTransferEOTF(vec4(rgb,.5+.5*mask));
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.Mesh(geometry,material);
  let start;
  function setPhase(name,phase){
    if(!Object.hasOwn(highlights,name))return false;
    const [r,g,b,k]=highlights[name];
    uniforms.highlight.value.set(r,g,b).multiplyScalar(k/(255*32));
    const authored=lights?.[phase?.x]?.[2];
    if(authored)uniforms.highlight.value.fromArray(authored);
    // Both surveyed and trail dusk fall inside the native 0.7 day window.
    const cube=name==='night'?maps.waterNight:maps.waterDay;
    uniforms.hasCube.value=!!cube?.isCubeTexture;
    uniforms.surroundings.value=cube?.isCubeTexture?cube:null;
    return true;
  }
  function update(now){
    start??=now;
    const t=(now-start)*.001;
    // Two independent Rori swamp scroll rates. Wrap before GPU upload.
    const slow=-.1233*t%1,fast=.1277*t%1;
    uniforms.drift.value.set(slow,slow,-fast,fast);
    uniforms.phaseAngle.value=(6328+6422+2*t)%(2*Math.PI);
    const light=uniforms.keyDir.value;
    if(sun){
      light.subVectors(sun.position,sun.target.position).normalize();
      light.z=-light.z;
    }
    uniforms.density.value=lights&&scene.fog?.isFogExp2?scene.fog.density:0;
    if(scene.fog)uniforms.fallback.value.copy(scene.fog.color);
  }
  setPhase('noon');
  return {mesh,setPhase,update,dispose(){}};
}
