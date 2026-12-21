// Capture one immutable renderer profile when the world opens. Do not inherit
// toggles from an earlier viewport. Source defaults and operator-accessible
// remaster choices have separate values, even on the same WebGL2 device.
const historical = Object.freeze({
  edition: 'historical', hd: false, antialias: false, maxAnisotropy: 1,
  contactShadow: false, contactRays: 0, canopyNormals: false, alphaCoverage: false,
  radialSpacing: 1, radialStart: 20, radialEnd: 32, radialClip: 34,
  planarReflection: false, mirrorLimit: 0, mirrorRipplePercent: 0, waterTransmission: false, cloudRelief: false, skyHighlights: false,
  terrainRelief: false, directionalShadows: false, horizontalFov: 60
});
const remaster = Object.freeze({
  edition: 'hd', hd: true, antialias: true, maxAnisotropy: 16,
  contactShadow: true, contactRays: 8, canopyNormals: true, alphaCoverage: true,
  radialSpacing: .6, radialStart: 33, radialEnd: 44, radialClip: 46,
  planarReflection: true, mirrorLimit: 1440, mirrorRipplePercent: 18, waterTransmission: true, cloudRelief: true, skyHighlights: true,
  terrainRelief: true, directionalShadows: true, horizontalFov: 0
});

// Capture a preview choice once, before materials start loading. Values
// constrain only the HD preview. Never change an active session's edition.
const balanced=Object.freeze({...remaster,contactRays:5,maxAnisotropy:8,mirrorLimit:1024,
  pixelLimit:2560*1440,edgeLimit:2560,textureLimit:1024,shadowSize:1536});
const economy=Object.freeze({...remaster,contactRays:0,maxAnisotropy:4,mirrorLimit:768,
  pixelLimit:1920*1080,edgeLimit:1920,textureLimit:512,shadowSize:1024,terrainSize:512});

// The outdoor preview draws continuously into a multisampled backbuffer.
// Keep the presented image through asynchronous compositing. Restrict the
// extra storage to the affected path, including at reduced preview scales.
export function sceneContext(profile,outdoorPreview) {
  const options={antialias:profile.antialias,alpha:false};
  if(outdoorPreview && profile.hd && profile.antialias)options.preserveDrawingBuffer=true;
  return options;
}

export function visualProfile(edition,previewQuality) {
  if(edition!=='hd')return historical;
  return previewQuality==='economy'?economy:previewQuality==='balanced'?balanced:remaster;
}

// Choose a maximum render size separately from the artwork tier. A new
// preset restores its display budget. An override leaves materials, shadows,
// the HUD and the camera alone. No live or Historical view uses this path.
export function previewProfile(edition,quality,limit){
  const base=visualProfile(edition,quality);
  if(!base.hd)return base;
  const preset=base===economy?1080:base===balanced?1440:2160;
  const lines=Number.isInteger(limit)&&limit>=720&&limit<=2160&&limit%120===0?limit:preset;
  const edge=Math.round(lines*16/9);
  return Object.freeze({...base,lines,edgeLimit:edge,pixelLimit:edge*lines});
}

// Bound both the long edge and the total number of pixels, including on
// portrait and ultrawide displays. The HUD and lens use full CSS dimensions.
export function previewRatio(profile,width,height,dpr) {
  // On a 2x desktop a 1920 × 1080 CSS canvas can fill a UHD panel.
  // Only the explicit bounded preview bypasses the original 1.6x guard.
  const ratio=Number.isFinite(dpr)&&dpr>0?(profile?.lines?dpr:Math.min(1.6,dpr)):1;
  if(!profile?.pixelLimit||!(width>0&&height>0))return ratio;
  return Math.min(ratio,profile.edgeLimit/Math.max(width,height),
    Math.sqrt(profile.pixelLimit/(width*height)));
}

// Legacy Camera uses fovY = fovX * height / width. Match its projection
// on desktop. On narrower windows retain the 4:3 vertical framing and crop
// horizontally, avoiding an impossible vertical angle in portrait mode.
export function projectView(camera, aspect, profile, lock) {
  const ratio = Math.max(.1, aspect || 1);
  const degree = Math.PI / 180;
  camera.aspect = ratio;
  if (lock) {
    camera.fov = 2 * Math.atan(Math.tan(lock.horizontal * degree / 2) / ratio) / degree;
  } else if (profile.horizontalFov) {
    camera.fov = profile.horizontalFov / Math.max(4/3, ratio);
    const scale = Math.tan(profile.horizontalFov * degree / 2) / Math.tan(camera.fov * degree / 2);
    camera.aspect = scale * Math.min(1, ratio / (4/3));
  } else {
    camera.fov = 71;
  }
  camera.updateProjectionMatrix();
}

// camera/freechasecamera.iff in patch_33_client_00.tre. No user.cfg
// zoom multiplier. Index zero is first person.
export const chaseStops = Object.freeze([0, .5, .75, 1.25, 2, 3, 4, 5, 6, 7.25, 8.5, 9.75, 11, 12.5, 14]);
export const fallbackChase=Object.freeze({
  stops:chaseStops, start:3, first:.5, anchor:Object.freeze([.4,1.7,0])
});
export function nextChase(index,delta,stops=chaseStops) {
  return Math.max(0, Math.min(stops.length-1, index + Math.sign(delta)));
}

// Original client moves to the shoulder first, then pitches and moves
// backwards along the local lens axis. Coordinates here use Three's -Z.
export function chasePoint(yaw,pitch,distance,[right,height,forward]) {
  const back=distance*Math.cos(pitch)-forward;
  return [right*Math.cos(yaw)-back*Math.sin(yaw),height-distance*Math.sin(pitch),
          right*Math.sin(yaw)+back*Math.cos(yaw)];
}
export function chaseZoom(from,to) {
  const value=from+.2*(to-from);
  return Math.abs(to-value)<.0001?to:value;
}


// The two instrumented Source lab views are optional calibrated comparisons,
// isolated from the unmodified stock lens and the remaster chase camera.
// Positions relative to the measured 6328,75,6422 grid centre in SWG axes.
export const bankViews = Object.freeze([
  { label:'Canopy', position:[-2.342285,1.834,.020508],
    forward:[.99072552,-.02254984,-.13399409], horizontal:75 },
  { label:'Waterline', position:[-3.837891,2.018997,1.799316],
    forward:[.87713534,-.00366955,-.48022923], horizontal:71.4 }
]);
export function applyBankView(camera,view) {
  const [x,y,z]=view.position, [fx,fy,fz]=view.forward;
  camera.position.set(x,y,-z);
  camera.rotation.set(Math.atan2(fy,Math.hypot(fx,fz)),-Math.atan2(fx,fz),0,'YXZ');
}
