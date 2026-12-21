import {roriHDLights,surveyAir,surveyAirFragment} from './rori-sky.js';
import {pilotFragment} from './hd-shadow.js';
import {horizonGeometry} from './horizon.js';
import * as THREE from './three.module.js';
import {priority} from './visual-loader.js';
import {decodeDDSMipmaps} from './dds.js';

// Native blend1..3 stores mask rotations per tile. Keep the existing mesh
// and collision triangles. Only feed the historical shader its missing poles.
// The additional shader uses explicit gradients and the exact measured fan
// UVs. Keep non-survey worlds, mirrored lighting and previous profiles isolated.
export function surveyControls(field,profile,renderer){
  const grid=field?.survey,input=grid?.layers,bank=input?.bank;
  if(!bank||input.v!==2||profile?.edition!=='hd'||!profile.hd||!profile.terrainRelief||
     grid.water!==0||!Array.isArray(grid.origin)||grid.origin.join(',')!=='6328,75,6422'||field.sky?.planet!=='rori'||
     field.sky.family!=='mainswamp'||field.sky.weather!==0||
     ![1,2,3,4].includes(bank.mode))return;
  const near=input.horizon?.local;
  if(!Number.isInteger(near)||near<3||near>20||!Array.isArray(bank.ids)||bank.ids.length!==3||
     new Set(bank.ids).size!==3||
     !bank.ids.every(i=>Number.isInteger(i)&&i>0&&i<=near&&input.materials[i-1]?.length===3&&input.materials[i-1].every(Boolean)))return;
  const hw=renderer?.capabilities;
  if(!hw?.isWebGL2||hw.precision!=='highp'||!(hw.maxTextures>=12&&hw.maxVaryings>=14&&
     hw.maxTextureSize>=1024&&Number.isFinite(hw.getMaxAnisotropy?.())&&hw.getMaxAnisotropy()>=4&&
     Number.isFinite(profile.maxAnisotropy)&&profile.maxAnisotropy>=4))return;
  const af=Math.min(hw.getMaxAnisotropy(),profile.maxAnisotropy,16);
  const valid=Array.isArray(bank.orm)&&bank.orm.length===3&&new Set(bank.orm).size===3&&
    bank.orm.every(key=>typeof key==='string'&&/^[a-f0-9]{24}$/.test(key))&&
    ![...input.materials.flat(),...input.masks].some(key=>bank.orm.includes(key));
  return {ids:bank.ids,mode:bank.mode,af,orm:valid?bank.orm:null};
}

const vertexShader=(hd,bank)=>`
  ${bank?`varying vec4 bankPole;
  varying vec3 bankLocal;
  `:''}attribute vec3 poleColor,poleNormal;
  varying vec3 bankLight,bankColor,bankDirection,bankEye,bankHalf;
  varying vec2 bankXZ;
  #ifdef OFEN_FANS
    flat varying int bankIndex;
    varying vec2 nativeUV;
  #endif
  uniform vec3 sunDir,ambientRamp,fillRamp,bounceRamp;
  ${hd?`varying vec4 airToSurface;
  vec3 inverseTransformDirection(vec3 eyeNormal,mat4 worldToEye){
    return normalize(transpose(mat3(worldToEye))*eyeNormal);
  }
  #include <shadowmap_pars_vertex>
  `:''}uniform float fogDensity;
  varying float bankVisibility;
  void main(){
    vec3 n=normalize(poleNormal*vec3(2.,2.,-2.)-vec3(1.,1.,-1.));
    vec3 t=normalize(vec3(n.y,-n.x,0.));
    vec3 b=cross(t,n);
    mat3 basis=transpose(mat3(t,b,n));
    vec3 eye=normalize(cameraPosition-position);
    bankEye=basis*eye;
    bankDirection=basis*sunDir;
    bankHalf=basis*(sunDir+eye);${bank?`
    // Mirror rendering uses the virtual eye below the measured water level.
    // Keep its transform and the distant field on the existing basis.
    vec3 swgNormal=n*vec3(1.,1.,-1.);
    bankPole=vec4(swgNormal,length(cameraPosition-position));
    int pole=gl_VertexID%9;
    const vec2 coords[9]=vec2[9](vec2(.5),vec2(0,.5),vec2(0,0),vec2(.5,0),
      vec2(1,0),vec2(1,.5),vec2(1,1),vec2(.5,1),vec2(0,1));
    bankLocal=vec3(coords[pole],position.y);
    if(cameraPosition.y>0. && bankPole.w<64.){
      vec3 j=cross(swgNormal,vec3(1,0,0));
      vec3 i=cross(j,swgNormal);
      mat3 nativeBasis=transpose(mat3(i,j,swgNormal))*mat3(1.,0.,0.,0.,1.,0.,0.,0.,-1.);
      float blend=1.-smoothstep(48.,64.,bankPole.w);
      bankEye=mix(bankEye,nativeBasis*eye,blend);
      bankDirection=mix(bankDirection,normalize(nativeBasis*sunDir),blend);
      bankHalf=mix(bankHalf,nativeBasis*(sunDir+eye),blend);
    }`:''}
    #ifdef OFEN_FANS
      bankIndex=gl_VertexID/9;
      nativeUV=uv;
    #endif
    bankXZ=position.xz*vec2(1.,-1.)+192.;
    bankColor=poleColor;
    vec3 fill=normalize(vec3(0.,1.,-1.));
    vec3 indirect=ambientRamp+fillRamp*max(0.,dot(fill,n))+bounceRamp*max(0.,dot(-sunDir,n));
    bankLight=min(vec3(1.),indirect)*poleColor;
    vec4 mvPosition=modelViewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*mvPosition;
    ${hd?`vec3 transformedNormal=normalMatrix*n;
    vec4 worldPosition=modelMatrix*vec4(position,1.);
    airToSurface=vec4(worldPosition.xyz-cameraPosition,gl_Position.w);
    #include <shadowmap_vertex>
    `:''}bankVisibility=exp(-dot(mvPosition.xyz,mvPosition.xyz)*fogDensity*fogDensity);
  }`;

const bankSurface=/* glsl */`
  // Native fans carry one continuous world UV set plus one ALP set per
  // additional layer. Derive the latter at the vertices to avoid wrapping
  // a boundary sample to the opposite edge of its mask.
  varying vec4 bankPole;
  varying vec3 bankLocal;
  uniform ivec3 shoreIds;
  uniform vec4 shoreControls;
  #ifdef RORI_ORM
    uniform highp sampler2DArray shoreMaps;
  #endif

  vec2 tileOffset(vec2 p){
    vec2 h=fract(p.x*vec2(.17137,.83779)+p.y*vec2(.53983,.27917));
    return fract((h+.371)*(13.79+dot(h,vec2(7.33,11.03))));
  }
  struct Ground {
    vec2 a,b,c,dx,dy,grain,broad,bx,by,sideX,sideZ,axis;
    vec3 taps,T,B;
    float transition,support,nearMix,farMix,unresolved,preserve,range,flight;
  };
  Ground groundAt(vec2 uv,vec2 dx,vec2 dy){
    Ground f;
    f.dx=dx;f.dy=dy;
    vec2 q=.89*vec2(uv.x-.577350269*uv.y,1.154700538*uv.y);
    vec2 k=floor(q),h=q-k;
    float d=1.-h.x-h.y;
    vec3 w=vec3(abs(d),d>=0.?h:1.-h.yx);
    f.taps=w*w;
    f.a=uv+tileOffset(d>=0.?k:k+1.);
    f.b=uv+tileOffset(k+vec2(1,0));
    f.c=uv+tileOffset(k+vec2(0,1));
    w=f.taps/dot(f.taps,vec3(1));
    vec2 phase=w.x*(f.a-uv)+w.y*(f.b-uv)+w.z*(f.c-uv)-.5;
    f.transition=1.55*phase.x;
    f.grain=.32*vec2(uv.y,-uv.x)+.04*phase;
    mat2 macro=mat2(.17,-.08,.08,.17);
    f.broad=macro*uv;f.bx=macro*dx;f.by=macro*dy;

    vec3 n=normalize(bankPole.xyz);
    float elevation=.25*(bankLocal.z+75.);
    f.sideX=vec2(elevation,uv.y);f.sideZ=vec2(uv.x,elevation);
    f.B=vec3(0,n.z,-n.y)*inversesqrt(max(.015625,n.y*n.y+n.z*n.z));
    f.T=cross(f.B,n);
    vec2 s=n.xz*n.xz;
    float slope=smoothstep(.16,.76,s.x+s.y);
    f.axis=slope*s*s/max(.0001,dot(s,s));
    float xx=dot(dx,dx),yy=dot(dy,dy),xy=dot(dx,dy);
    float major=.5*(xx+yy+sqrt((xx-yy)*(xx-yy)+4.*xy*xy));
    float area=dx.x*dy.y-dx.y*dy.x;
    float width2=max(major*shoreControls.z,area*area/max(major,1e-14));
    f.unresolved=clamp((65536.*width2-1.)/15.,0.,1.);
    f.flight=smoothstep(28.,310.,bankPole.w);
    f.preserve=1.-.5*f.flight;
    f.range=clamp(.08*bankPole.w,0.,1.);
    f.nearMix=clamp(1.-bankPole.w/64.,0.,1.)*(1.-slope)*(1.-f.unresolved);
    f.farMix=(.25+.32*f.flight)*(1.-slope)+.24*f.range*f.nearMix;
    f.support=clamp(50.*bankLocal.z,0.,1.);
    return f;
  }

  float groundMask(float a,float phase){
    a=clamp(a+a*(1.-a)*phase,0.,1.);
    return mix(a,a*a*(3.-2.*a),.42);
  }
  vec2 turnGrain(vec2 v){return vec2(v.y,-v.x);}
  vec4 groundMap(float slice,vec2 uv,vec2 dx,vec2 dy){
    return textureGrad(pigments,vec3(uv,slice),dx,dy);
  }
  float glossAt(int slot,vec2 uv,vec2 dx,vec2 dy){
    return textureGrad(reflections,vec3(uv,float(slot>>2)),dx,dy)[slot&3];
  }

  // Keep the same geometric footprint for the stochastic samples, material
  // masks and the optional ORM. Only the Dath substrate gets the bank film
  // and the close detail sample. Upper layers retain their own normal maps.
  vec3 groundLayer(Ground f,int slot,int substrate,float shadow,vec2 heightGrad){
    float base=float(2*slot),relief=base+1.;
    float fineScale=substrate<0?0.:shoreControls.y*f.support*f.nearMix;
    float farMix=f.farMix*(1.-.70*fineScale);
    vec3 h=vec3(groundMap(relief,f.a,f.dx,f.dy).a,groundMap(relief,f.b,f.dx,f.dy).a,
                groundMap(relief,f.c,f.dx,f.dy).a);
    vec3 w=f.taps*(.68+h*.64);w/=dot(w,vec3(1));
    vec2 cx=8.*f.dx,cy=8.*f.dy;
    vec3 delta=h-vec3(groundMap(relief,f.a,cx,cy).a,groundMap(relief,f.b,cx,cy).a,
                      groundMap(relief,f.c,cx,cy).a);
    float top=1.-f.axis.x-f.axis.y;
    float recess=clamp(-dot(delta,w)*3.,0.,1.)*top*(1.-farMix);
    float tangentScale=inversesqrt(max(.015625,dot(bankPole.yz,bankPole.yz)/dot(bankPole.xyz,bankPole.xyz)));
    vec3 unitFrame=vec3(tangentScale,tangentScale,1.);
    vec3 eye=normalize(bankEye*unitFrame),key=normalize(bankDirection*unitFrame);
    vec2 parallax=.02*eye.xy;
    vec2 a=f.a+delta.x*parallax,b=f.b+delta.y*parallax,c=f.c+delta.z*parallax;
    float footprint=1.65-.24*(1.-f.range)+.25*f.nearMix;
    vec2 dx=f.dx*footprint,dy=f.dy*footprint;
    vec3 albedo=w.x*groundMap(base,a,dx,dy).rgb+w.y*groundMap(base,b,dx,dy).rgb+w.z*groundMap(base,c,dx,dy).rgb;
    vec3 normal=w.x*groundMap(relief,a,f.dx,f.dy).rgb+w.y*groundMap(relief,b,f.dx,f.dy).rgb+w.z*groundMap(relief,c,f.dx,f.dy).rgb;
    vec3 broadN=groundMap(relief,f.broad,f.bx,f.by).rgb*2.-1.;
    broadN.xy=.904819*broadN.xy+vec2(-.425797,.425797)*broadN.yx;
    float bias=exp2(.60+.64*f.nearMix);
    vec2 bx=f.bx*bias,by=f.by*bias;
    vec3 broad=groundMap(base,f.broad,bx,by).rgb;
    vec2 gx=turnGrain(f.dx),gy=turnGrain(f.dy);
    vec2 grain=groundMap(relief,f.grain,.32*gx,.32*gy).xy;
    vec3 fine=groundMap(base,f.grain,.8*gx,.8*gy).rgb;
    if(fineScale>0.){
      vec2 closeUV=2.75*vec2(f.sideX.y,-f.sideZ.x);
      vec2 ex=gx*(2.75*exp2(.35)),ey=gy*(2.75*exp2(.35));
      fine=mix(fine,groundMap(base,closeUV,ex,ey).rgb,.90*fineScale);
      grain=mix(grain,groundMap(relief,closeUV,ex,ey).xy,.90*fineScale);
    }
    vec3 center=textureLod(pigments,vec3(.5,.5,base),16.).rgb;
    vec3 luma=vec3(.2126,.7152,.0722);
    float contrast=dot(fine-broad,luma);
    vec3 mean=center*(1.-min(.08,1.55*contrast*contrast)*f.nearMix*f.preserve);
    float amount=(.24+.16*f.range)*f.nearMix;
    albedo=clamp(mix(albedo,broad,farMix)+amount*clamp(fine-mean,-.25,.25),0.,1.);
    float spec=w.x*glossAt(slot,a,dx,dy)+w.y*glossAt(slot,b,dx,dy)+w.z*glossAt(slot,c,dx,dy);
    spec=mix(spec,glossAt(slot,f.broad,bx,by),farMix);
    vec3 gradient=vec3(0);float sideVariance=0.,sideN=0.;
    if(top<1.){
      vec2 ux=vec2(heightGrad.x,f.dx.y),uy=vec2(heightGrad.y,f.dy.y);
      vec2 vx=vec2(f.dx.x,heightGrad.x),vy=vec2(f.dy.x,heightGrad.y);
      vec3 sx=2.*groundMap(relief,f.sideX,ux,uy).xyz-1.,sz=2.*groundMap(relief,f.sideZ,vx,vy).xyz-1.;
      sideVariance=dot(f.axis,clamp(.995-vec2(dot(sx,sx),dot(sz,sz)),0.,1.));
      sideN=dot(f.axis,vec2(sx.z,sz.z));
      gradient=vec3(0,sx.x,-sx.y)*f.axis.x+vec3(sz.xy,0)*f.axis.y;
      ux*=exp2(.72);uy*=exp2(.72);vx*=exp2(.72);vy*=exp2(.72);
      albedo=top*albedo+f.axis.x*groundMap(base,f.sideX,ux,uy).rgb+f.axis.y*groundMap(base,f.sideZ,vx,vy).rgb;
      spec=top*spec+f.axis.x*glossAt(slot,f.sideX,ux,uy)+f.axis.y*glossAt(slot,f.sideZ,vx,vy);
    }
    float energy=(dot(w,w)*(1.-farMix)*(1.-farMix)+farMix*farMix+amount*amount)*top*top+dot(f.axis,f.axis);
    float boost=.8*f.preserve*(min(1.55,inversesqrt(max(.25,energy)))-1.);
    vec3 residual=albedo-mean;
    float y=dot(residual,luma);
    albedo+=clamp(boost*((.24+.24*f.nearMix)*y-.52*(residual-y)),-.6*albedo,.6*(1.-albedo));
    if(f.flight>0.){
      vec2 uv=f.broad.yx*.25+vec2(.02,-.02)*f.sideX.x;
      vec2 mx=f.bx.yx*.25+vec2(.02,-.02)*heightGrad.x,my=f.by.yx*.25+vec2(.02,-.02)*heightGrad.y;
      vec2 m=groundMap(relief,uv,mx,my).xy*2.-1.;
      gradient+=.32*f.flight*vec3(.904819*m.y-.425797*m.x,.425797*(m.x-m.y),-.904819*m.x-.425797*m.y);
      albedo=clamp(albedo+.42*f.flight*clamp(groundMap(base,uv,mx,my).rgb-center,-.25,.25),0.,1.);
    }
    vec3 raw=mix(2.*normal-1.,broadN,farMix);
    float variance=max(clamp(1.-dot(raw,raw),0.,1.),.04*f.unresolved)*top+sideVariance;
    float shallow=clamp(1.-4.*dot(raw.xy,raw.xy),0.,1.);
    raw.xy*=1.+.28*shallow*shallow*(1.-f.unresolved);
    vec2 upper=(raw.xy-.24*f.nearMix*turnGrain(2.*grain-1.))*top;
    gradient.xz+=vec2(upper.x,-upper.y);
    normal=normalize(vec3(dot(gradient,f.T),dot(gradient,f.B),max(.28,raw.z*top+sideN)));
    float nl=dot(normal,key);
    float sun=shadow*clamp(mix(key.z,nl,.72),0.,1.)*clamp(1.+5.*key.z,0.,1.);
    vec3 sky=mix(tangentRamp*tangentRamp,backRamp*backRamp,clamp(-key.z,0.,1.));
    vec3 direct=mix(sky,keyRamp*keyRamp,sun);
    vec3 tint=bankColor*(1.-.32*recess*(1.-clamp(nl,0.,1.)));
    vec3 ambient=bankLight*(1.-.25*recess);
    float power=16.;
    vec3 specColor=specRamp;
    #ifdef RORI_ORM
    if(substrate>=0){
      float slotId=float(substrate);
      vec3 orm=w.x*textureGrad(shoreMaps,vec3(a,slotId),dx,dy).rgb
              +w.y*textureGrad(shoreMaps,vec3(b,slotId),dx,dy).rgb
              +w.z*textureGrad(shoreMaps,vec3(c,slotId),dx,dy).rgb;
      // AO and albedo are correlated here. Only add unmatched indirect
      // occlusion. Keep the authored gloss mask as the specular amplitude.
      ambient*=1.-.22*max(0.,1.-orm.r-recess);
      float rough=clamp(orm.g,.28,.85);
      power=clamp(2./(rough*rough*rough*rough)-2.,4.,64.);
      specColor*=mix(vec3(1.),albedo,min(orm.b,.10));
    }
    #endif
    vec3 color=albedo*sqrt(ambient*ambient+direct*tint*tint);
    if(substrate>=0){
      float film=f.support*shoreControls.x*clamp(1.-2.85714286*bankLocal.z,0.,1.)*min(1.,2.*f.nearMix);
      float g=1.-clamp(dot(normal,eye),0.,1.);
      color+=film*(.82+.18*recess)*(ambient*(.04+.32*g*g*g*g)-color*vec3(.32,.29,.26));
    }
    float filtered=power/(1.+.33*power*variance);
    float nh=clamp(dot(normal,normalize(bankHalf*unitFrame)),0.,1.);
    color+=specColor*spec*sun*(filtered+2.)/(power+2.)*(1.-.55*recess)*pow(nh,filtered);
    float peak=max(color.r,max(color.g,color.b)),over=max(0.,peak-.76);
    return color*((peak-over+over/(1.+over/.24))/max(.00001,peak));
  }
`;

const bankBlend=/* glsl */`
    // Derivatives precede all nonuniform branches. Limit the high sample
    // count to the close atlas and cross-fade back to distant rendering.
    vec2 heightGrad=.25*vec2(dFdx(bankLocal.z),dFdy(bankLocal.z));
    float fade=cameraPosition.y>0. && all(lessThanEqual(ids,ivec4(shoreControls.w)))?
      1.-smoothstep(48.,64.,bankPole.w):0.;
    vec3 rgb=vec3(0.);
    if(fade>0.){
      Ground f=groundAt(uv,dx,dy);
      int substrate=ids.x==shoreIds.x?0:(ids.x==shoreIds.y?1:(ids.x==shoreIds.z?2:-1));
      if(ids.w!=0)substrate=-1;
      rgb=groundLayer(f,ids.x-1,substrate,shade,heightGrad);
      for(int k=1;k<4;k++){
        if(ids[k]==0)break;
        int r=turns[k]>>2;
        vec2 tc=rotateUV(bankLocal.xy-.5,r)+.5;
        float a=textureGrad(masks,vec3(tc,0.),rotateUV(dx,r)*(4./span),rotateUV(dy,r)*(4./span))[(turns[k]&3)-1];
        a=groundMask(a,f.transition);
        if(a>0.)rgb=mix(rgb,groundLayer(f,ids[k]-1,-1,shade,heightGrad),a);
      }
    }
    if(fade<1.){
      vec3 original=lit(ids.x,uv,dx,dy,shade);
      for(int k=1;k<4;k++){
        if(ids[k]==0)break;
        int r=turns[k]>>2;
        vec2 tc=rotateUV(local-.5,r)+.5;
        float a=textureGrad(masks,vec3(tc,0.),rotateUV(dx,r)*(4./span),rotateUV(dy,r)*(4./span))[(turns[k]&3)-1];
        original=mix(original,lit(ids[k],uv,dx,dy,shade),a);
      }
      rgb=mix(original,rgb,fade);
    }`;

// Distant terrain shares the low sky's authored ramp. Above the eye,
// integrate the same vertical density falloff as resolveSurveyAir, so a
// ridge above the marsh is not extinguished like ground at sea level.
// Stay in the source encoded domain until the final surface conversion.
const elevatedAir=/* glsl */`
  uniform sampler2D horizonRamp;
  void upland(inout vec3 haze,inout float visibility){
    vec3 ray=airToSurface.xyz;
    float d2=dot(ray,ray);
    if(airSurvey<=0. || d2<=512.*512. || ray.y<=0. || fogDensity<=0.)return;
    float fade=smoothstep(512.,1024.,sqrt(d2));
    float k=min(7.,ray.y*.018);
    float column=k<.02?1.-.5*k:(1.-exp(-k))/k;
    // Match the sky dome's halved local Y and V=1-originalY.
    float v=1.-normalize(ray*vec3(1.,2.,1.)).y;
    vec3 sky=textureLod(horizonRamp,vec2(.5,v),0.).rgb;
    haze=mix(haze,sky,(1.-column)*fade);
    visibility=mix(visibility,pow(clamp(visibility,0.,1.),column),fade);
  }
`;

const fragmentShader=(hd,bank,elevated)=>`
  uniform highp sampler2DArray pigments,masks;
  uniform sampler2D cells;
  #ifdef OFEN_NEAR
    uniform highp sampler2DArray distantPigments,distantReflections;
  #endif
  vec4 layer(vec2 uv,float slice,vec2 dx,vec2 dy,bool distant){
    #ifdef OFEN_NEAR
      if(distant)return textureGrad(distantPigments,vec3(uv,slice),dx,dy);
    #endif
    return textureGrad(pigments,vec3(uv,slice),dx,dy);
  }
  uniform vec3 keyRamp,specRamp,tangentRamp,backRamp;
  varying vec3 bankLight,bankColor,bankDirection,bankEye,bankHalf;
  varying vec2 bankXZ;
  #ifdef OFEN_FANS
    flat varying int bankIndex;
    varying vec2 nativeUV;
  #endif
  ${hd?`uniform highp sampler2DArray reflections;
  uniform float fogDensity;
  uniform vec3 sunDir;
  ${surveyAirFragment}
  ${pilotFragment}
  uniform bool receiveShadow;
  #include <packing>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  `:''}${elevated?elevatedAir:''}uniform vec3 bankFog;
  varying float bankVisibility;
  vec2 rotateUV(vec2 tc,int r){
    if(r==1)return vec2(-tc.y,tc.x);
    if(r==2)return -tc;
    if(r==3)return vec2(tc.y,-tc.x);
    return tc;
  }
  ${bank?bankSurface:''}vec3 lit(int id,vec2 uv,vec2 dx,vec2 dy${hd?',float shadow':''}){
    bool detail=id<128;
    int item=(id&127)-1;
    bool distant=false;
    #ifdef OFEN_NEAR
      distant=item>=OFEN_NEAR;
      if(distant)item-=OFEN_NEAR;
    #endif
    float first=float(item)*${hd?2:3}.;
    vec3 n=vec3(0.,0.,1.);
    float power=0.;
    if(detail){
      float height=layer(uv,first+1.,dx,dy,distant).a;
      uv+=normalize(bankEye).xy*((height-.5)*.02);
      n=normalize(layer(uv,first+1.,dx,dy,distant).rgb*2.-1.);
      #ifdef OFEN_NEAR
        if(distant)power=textureGrad(distantReflections,vec3(uv,float(item>>2)),dx,dy)[item&3];
        else
      #endif
      power=${hd?'textureGrad(reflections,vec3(uv,float(item>>2)),dx,dy)[item&3]':'textureGrad(pigments,vec3(uv,first+2.),dx,dy).r'};
    }
    vec3 diffuse=layer(uv,first,dx,dy,distant).rgb;
    float d=dot(normalize(bankDirection),n);
    vec3 key=tangentRamp+max(d,0.)*${hd?'shadow*':''}(keyRamp-tangentRamp)+min(d,0.)*(tangentRamp-backRamp);
    vec3 highlight=specRamp*power*${hd?'shadow*':''}pow(clamp(dot(normalize(bankHalf),n),0.,1.),16.);
    return diffuse*clamp(bankLight+bankColor*key,0.,1.)+highlight;
  }
  void main(){
    #ifdef OFEN_FANS
    ivec2 cell=ivec2(bankIndex%256,bankIndex/256);
    #else
    ivec2 cell=ivec2(clamp(floor(bankXZ*.5),vec2(0.),vec2(191.)));
    #endif
    cell.x*=2;
    ivec4 ids=ivec4(texelFetch(cells,cell,0)*255.+.5);
    ivec4 turns=ivec4(texelFetch(cells,cell+ivec2(1,0),0)*255.+.5);
    float span=exp2(float(turns.x));
    vec2 world=bankXZ+vec2(6136.,6230.);
    #ifdef OFEN_FANS
    vec2 uv=nativeUV;
    #else
    vec2 uv=world*vec2(.25,-.25);
    #endif
    vec2 dx=dFdx(uv),dy=dFdy(uv);
    vec2 local=fract(world/span);local.y=1.-local.y;
    ${hd?`float shade=getShadowMask();
    #ifdef RORI_PILOT
      shade=min(shade,pilotVisibility(airToSurface.xyz+cameraPosition));
    #endif
    `:''}${bank?bankBlend:`vec3 rgb=lit(ids[0],uv,dx,dy${hd?',shade':''});
    for(int k=1;k<4;k++){
      if(ids[k]==0)break;
      int r=turns[k]>>2;
      vec2 tc=rotateUV(local-.5,r)+.5;
      vec3 key=vec3(tc,${hd?'0.':'float((turns[k]&3)-1)'});
      float a=textureGrad(masks,key,rotateUV(dx,r)*(4./span),rotateUV(dy,r)*(4./span))${hd?'[(turns[k]&3)-1]':'.a'};
      rgb=mix(rgb,lit(ids[k],uv,dx,dy${hd?',shade':''}),a);
    }`}
    // Native fog is evaluated per vertex over the radial eye distance.
    // Blend the ramp and terrain in their common stored color space. The
    // render target can be either the main canvas or the reflection buffer.
    ${elevated?`vec3 haze=bankFog;
    float visibility=bankVisibility;
    upland(haze,visibility);
    rgb=mix(haze,clamp(rgb,0.,1.),visibility);
    rgb=resolveSurveyAir(rgb,haze,sunDir,fogDensity);`:`rgb=mix(bankFog,clamp(rgb,0.,1.),bankVisibility);${hd?'rgb=resolveSurveyAir(rgb,bankFog,sunDir,fogDensity);':''}`}
    gl_FragColor=sRGBTransferEOTF(vec4(rgb,1.));
    #include <colorspace_fragment>
  }`;

function bytes(text,length){
  if(typeof text!=='string'||text.length!==4*Math.ceil(length/3))throw Error('Terrain packet size');
  const b=atob(text);
  if(b.length!==length)throw Error('Terrain packet length');
  const data=new Uint8Array(length);
  for(let i=0;i<b.length;i++)data[i]=b.charCodeAt(i);
  return data;
}

function stack(maps,repeat){
  // Three's RGBA CompressedArrayTexture branch accepts predecoded level
  // bytes for every layer. DataArrayTexture only uploads its base level.
  const levels=[];
  for(let i=0;i<9;i++){
    const width=256>>i,length=4*width*width,data=new Uint8Array(length*maps.length);
    for(let j=0;j<maps.length;j++){
      const mip=maps[j]?.mipmaps?.[i];
      if(!mip||mip.width!==width||mip.height!==width||mip.data?.length!==length)
        throw Error('Missing authored terrain mip');
      data.set(mip.data,length*j);
    }
    levels.push({data,width,height:width});
  }
  const texture=new THREE.CompressedArrayTexture(levels,256,256,maps.length,THREE.RGBAFormat);
  if(repeat)texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;
  texture.needsUpdate=true;
  return texture;
}

// Only the view-only outer palette may drop levels. Bound magnification
// over the entire walk square, including the chase eye and mirrored eye.
// Gutters reduce mirror scale and its oblique plane changes only clip Z.
// The tangent-plane screen scale at the worst corner is at most 3500
// pixels/radian for the preview's 4K cap, 71° vertical and 71.4°/75°
// horizontal locks. With 4 m UVs the long footprint is >= d/(4*3500*s),
// where d is range and s the measured slope stretch. Reserve the full
// anisotropy factor even at extreme display aspects. Keep High unchanged.
function outerLevel(geometry,cells,near,profile){
  const af=profile.maxAnisotropy;
  const level=af===4?3:2;
  const required=4*3500*af/(1024>>level);
  const {position,uv}=geometry.attributes;
  const index=geometry.index.array;
  let any=false;
  for(let at=0;at<index.length;at+=3){
    const a=index[at],b=index[at+1],c=index[at+2],cell=Math.floor(a/9)*8;
    if(Math.max(cells[cell],cells[cell+1],cells[cell+2],cells[cell+3])<=near)continue;
    any=true;
    for(let j=at;j<at+3;j++){
      const v=index[j];
      if(uv.getX(v)!==(6328+position.getX(v))*.25 ||
         uv.getY(v)!==(position.getZ(v)-6422)*.25)return 1;
    }
    const x=position.getX(a),z=position.getZ(a),y=position.getY(a);
    const bx=position.getX(b),bz=position.getZ(b),cx=position.getX(c),cz=position.getZ(c);
    const dx=Math.max(0,Math.min(x,bx,cx)-192,-Math.max(x,bx,cx)-192);
    const dz=Math.max(0,Math.min(z,bz,cz)-192,-Math.max(z,bz,cz)-192);
    const range=Math.hypot(dx,dz)-16;
    const u=bx-x,v=position.getY(b)-y,w=bz-z,r=cx-x,s=position.getY(c)-y,t=cz-z;
    const ny=w*r-u*t;
    if(!ny || !(range*Math.abs(ny)>required*Math.hypot(v*t-w*s,ny,u*s-v*r)))return 1;
  }
  return any?level:1;
}

// Existing near-only surveys keep the fixed 13-stack allocation. Native
// horizon captures supply the complete palette, with distant-only entries
// segregated into a second atlas. Never resize a near or gloss layer.
// Fill each level directly from the archive. No generated lower levels and
// no cached duplicate DataTexture for every terrain map.
async function packHD(input,resource,signal,anisotropy,bank,outer=1){
  const {materials,masks,mipBudget:size}=input;
  const near=input.horizon?input.horizon.local:13,far=materials.length-near;
  if((size!==512&&size!==1024)||!resource||!Number.isInteger(near)||near<1||near>20||far<0||
      !materials.every(m=>Array.isArray(m)&&m.length===3&&m[0]&&m[1]&&(m[2]||input.horizon&&m[2]===null))||
      (!input.horizon&&(far||new Set([...materials.flat(),...masks]).size!==42)))
    throw Error('Unsupported terrain atlas layout');
  function levels(width,layers){
    const chain=[];
    for(let w=width;w;w>>=1)chain.push({width:w,height:w,data:new Uint8Array(w*w*4*layers)});
    return chain;
  }
  const combined=levels(size,near*2),gloss=levels(size/2,Math.ceil(near/4)),coverage=levels(size,1);
  const distant=far&&levels(1024>>outer,far*2),farGloss=far&&levels(256,Math.ceil(far/4));
  async function copy(key,chain,index,channel,companion=false){
    const skip=chain===distant?outer:(companion||chain===farGloss||size===512?1:0);
    if(signal?.aborted)throw Error('Terrain cancelled');
    const bytes=await resource(key,'texture',priority.room);
    if(signal?.aborted)throw Error('Terrain cancelled');
    const header=ArrayBuffer.isView(bytes)?
      new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength):new DataView(bytes);
    const source=chain[0].width<<skip;
    if(header.getUint32(12,true)!==source||header.getUint32(16,true)!==source||
       header.getUint32(28,true)!==chain.length+skip)throw Error('Unexpected terrain dimensions');
    if(companion&&(bytes.byteLength!==1398256||header.getUint32(84,true)!==0x35545844))throw Error('Invalid ORM payload');
    const input=decodeDDSMipmaps(bytes,skip);
    if(input.length!==chain.length||input[0].width!==chain[0].width||input[0].height!==chain[0].height)
      throw Error('Invalid terrain mip chain');
    for(let k=0;k<chain.length;++k){
      const {width,data}=chain[k],rgba=input[k].pixels;
      if(rgba.length!==4*width*width)throw Error('Incomplete terrain mip');
      if(channel===undefined)data.set(rgba,index*rgba.length);
      else{
        let offset=(index>>2)*rgba.length+(index&3);
        for(let j=channel;j<rgba.length;j+=4,offset+=4)data[offset]=rgba[j];
      }
    }
  }
  for(let i=0;i<materials.length;i++){
    const [main,normal,spec]=materials[i];
    const j=i<near?i:i-near,stack=i<near?combined:distant;
    await copy(main,stack,j*2);
    await copy(normal,stack,j*2+1);
    // A diffuse/normal-only effect carries no specular contribution.
    if(spec)await copy(spec,i<near?gloss:farGloss,j,0);
  }
  for(let i=0;i<3;i++)await copy(masks[i],coverage,i,3);
  function atlas(chain,depth,repeat){
    const w=chain[0].width;
    const map=new THREE.CompressedArrayTexture(chain,w,w,depth,THREE.RGBAFormat);
    if(repeat)map.wrapS=map.wrapT=THREE.RepeatWrapping;
    map.minFilter=THREE.LinearMipmapLinearFilter;
    map.magFilter=THREE.LinearFilter;
    map.anisotropy=Math.max(1,Math.min(16,anisotropy||1));
    map.needsUpdate=true;
    return map;
  }
  // Each companion is a complete 1024-square DDS. Retain the authored
  // 512..1 levels (4 MiB for the whole set), in linear data space.
  let auxiliary;
  if(bank?.orm){
    const chain=levels(512,3);
    try{
      for(let i=0;i<3;i++)await copy(bank.orm[i],chain,i,undefined,true);
      auxiliary=chain;
    }catch(error){
      if(signal?.aborted)throw error;
      // No partially filled map may contribute to material response.
    }
  }
  const textures={pigments:atlas(combined,near*2,true),blend:atlas(coverage,1,false),
    reflections:atlas(gloss,Math.ceil(near/4),true)};
  if(far){
    textures.distantPigments=atlas(distant,far*2,true);
    textures.distantReflections=atlas(farGloss,Math.ceil(far/4),true);
  }
  if(auxiliary)textures.shoreMaps=atlas(auxiliary,3,true);
  return textures;
}

export async function terrainLayers({field,terrain,texture,resource,profile,signal,renderer,horizonRamp}){
  const input=field?.survey?.layers;
  if(!input||signal?.aborted)return;
  const hd=input.v===2&&profile?.edition==='hd'&&profile.hd;
  if(!hd&&(input.v!==1||profile?.edition!=='historical'||profile.hd))return;
  const geometry=terrain.geometry,prior=terrain.material;
  const fans=input.horizon;
  if(geometry?.attributes?.position?.count!==193*193||!field.sky?.phases?.noon)return;
  const owned=[];
  function release(){for(const t of owned.splice(0))t.dispose()}
  try{
    const {materials,masks,lights}=input;
    if(!materials.length||materials.length>(fans?72:64)||masks.length!==3)return;
    const colors=fans?null:bytes(input.colors,193*193*3),normals=fans?null:bytes(input.normals,colors.length);
    if(fans&&(!Number.isInteger(fans.count)||fans.count<1||fans.count>65536))return;
    const cols=fans?256:192,rows=fans?Math.ceil(fans.count/cols):192;
    const used=fans?fans.count:rows*cols;
    const cellBytes=bytes(input.cells,cols*rows*8);
    for(let i=0;i<used*8;i+=8){
      if(!cellBytes[i]||cellBytes[i+4]<2||cellBytes[i+4]>(fans?13:9))return;
      for(let j=i;j<i+4;j++){
        const id=cellBytes[j];if(!id)break;
        if(id>materials.length)return;
        if(hd&&j>i&&(!(cellBytes[j+4]&3)||cellBytes[j+4]>15))return;
        if(!materials[id-1][1])cellBytes[j]|=128;
      }
    }
    const bank=hd&&surveyControls(field,profile,renderer);
    let actual;
    let pigments,blend,reflections,distantPigments,distantReflections,shoreMaps;
    if(hd){
      const selected=profile.terrainSize===512&&input.mipBudget===1024?{...input,mipBudget:512}:input;
      let outer=1;
      if(bank && field.coverRadius===64 && fans?.far===1536 && fans.local<materials.length &&
         field.survey.size===193 && field.survey.step===2 && profile.horizontalFov===0 &&
         profile.outerMips!==false && Number.isInteger(profile.lines) && profile.lines>=720 &&
         profile.lines<=2160 && profile.edgeLimit===Math.round(profile.lines*16/9) &&
         profile.pixelLimit===profile.edgeLimit*profile.lines &&
         ((profile.textureLimit===512 && profile.maxAnisotropy===4) ||
          (profile.textureLimit===1024 && profile.maxAnisotropy===8))){
        actual=horizonGeometry(fans,bytes);
        owned.push(actual);
        outer=outerLevel(actual,cellBytes,fans.local,profile);
      }
      ({pigments,blend,reflections,distantPigments,distantReflections,shoreMaps}=await packHD(selected,resource,signal,profile.maxAnisotropy,bank,outer));
      if(shoreMaps)owned.push(shoreMaps);
      owned.push(pigments,blend,reflections);
      if(distantPigments)owned.push(distantPigments,distantReflections);
      if(signal?.aborted){release();return;}
    }else{
      const load=id=>texture(id,priority.room);
      const [surface,transitions]=await Promise.all([
        Promise.all(materials.flatMap(([base,norm,spec])=>[base,norm||base,spec||base]).map(load)),
        Promise.all(masks.map(load))
      ]);
      if(signal?.aborted||surface.includes(null)||transitions.includes(null))return;
      pigments=stack(surface,true);
      owned.push(pigments);
      blend=stack(transitions,false);
      owned.push(blend);
    }
    const cells=new THREE.DataTexture(cellBytes,2*cols,rows,THREE.RGBAFormat);
    cells.needsUpdate=true;
    owned.push(cells);
    const uniforms={...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      pigments:{value:pigments},masks:{value:blend},cells:{value:cells},sunDir:{value:new THREE.Vector3()}};
    if(hd)Object.assign(uniforms,THREE.UniformsUtils.clone(THREE.UniformsLib.lights),{reflections:{value:reflections}});
    const keys=['ambientRamp','keyRamp','specRamp','fillRamp','bounceRamp','backRamp','tangentRamp'];
    for(const k of keys)uniforms[k]={value:new THREE.Vector3()};
    if(hd)uniforms.airSurvey={value:0};
    uniforms.bankFog={value:new THREE.Color()};
    function setLight(phase,sunPosition){
      const authored=lights[phase?.x];
      const values=(hd&&roriHDLights(authored,phase?.raw))||authored;
      if(!values || !Array.isArray(phase.fog) || phase.fog.length!==3 || !phase.fog.every(Number.isFinite))return false;
      if(hd)uniforms.airSurvey.value=surveyAir(field,profile,phase);
      uniforms.bankFog.value.setRGB(...phase.fog).convertLinearToSRGB();
      for(let i=0;i<keys.length;i++)uniforms[keys[i]].value.fromArray(values[i]);
      if(phase.keyDirection)uniforms.sunDir.value.fromArray(phase.keyDirection).normalize();
      else uniforms.sunDir.value.copy(sunPosition).normalize();
      return true;
    }
    if(!setLight(field.sky.phases.noon))throw Error('No terrain lighting');
    const defines=fans?{OFEN_FANS:1}:{};
    // Borrow the 128-byte live sky ramp. Do not own or duplicate it.
    const elevated=bank && profile.horizonAir!==false && fans?.far===1536 &&
      renderer.capabilities.maxTextures>=13 && horizonRamp?.isDataTexture &&
      horizonRamp.image?.width===1 && horizonRamp.image.height===32 &&
      horizonRamp.image.data instanceof Uint8Array && horizonRamp.image.data.length===128 &&
      horizonRamp.colorSpace===THREE.NoColorSpace && horizonRamp.magFilter===THREE.LinearFilter &&
      horizonRamp.minFilter===THREE.LinearFilter;
    if(elevated){
      defines.RORI_UPLAND=1;
      uniforms.horizonRamp={value:horizonRamp};
    }
    if(distantPigments){
      defines.OFEN_NEAR=fans.local;
      Object.assign(uniforms,{distantPigments:{value:distantPigments},distantReflections:{value:distantReflections}});
    }
    if(bank){
      const {ids,af,mode}=bank;
      uniforms.shoreIds={value:new THREE.Vector3(...ids)};
      uniforms.shoreControls={value:new THREE.Vector4(mode&1,(mode>>1)&1,1/(af*af),fans.local)};
      if(shoreMaps){
        defines.RORI_ORM=1;
        uniforms.shoreMaps={value:shoreMaps};
      }
    }
    const mat=new THREE.ShaderMaterial({name:hd?'Rori HD layers':'Rori stock layers',fog:true,toneMapped:false,
      defines,lights:!!hd,uniforms,vertexShader:vertexShader(hd,bank),fragmentShader:fragmentShader(hd,bank,elevated)});
    owned.push(mat);
    if(fans){
      if(!actual){
        actual=horizonGeometry(fans,bytes);
        owned.push(actual);
      }
      terrain.geometry=actual;
    }else{
      geometry.setAttribute('poleColor',new THREE.BufferAttribute(colors,3,true));
      geometry.setAttribute('poleNormal',new THREE.BufferAttribute(normals,3,true));
    }
    terrain.material=mat;
    function dispose(){
      if(actual&&terrain.geometry===actual)terrain.geometry=geometry;
      if(terrain.material===mat){
        terrain.material=prior;
        if(!actual){
          geometry.deleteAttribute('poleColor');
          geometry.deleteAttribute('poleNormal');
        }
      }
      release();
    }
    return {setLight,dispose};
  }catch{release();return;}
}
