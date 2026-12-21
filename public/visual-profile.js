// Capture one immutable renderer profile when the world opens. Do not inherit
// toggles from an earlier viewport. Source defaults and operator-accessible
// remaster choices have separate values, even on the same WebGL2 device.
const historical = Object.freeze({
  edition: 'historical', hd: false, antialias: false, maxAnisotropy: 1,
  contactShadow: false, canopyNormals: false, alphaCoverage: false,
  radialSpacing: 1, radialStart: 20, radialEnd: 32, radialClip: 34,
  planarReflection: false, mirrorLimit: 0, mirrorRipplePercent: 0, waterTransmission: false, cloudRelief: false, skyHighlights: false,
  terrainRelief: false, directionalShadows: false, horizontalFov: 60
});
const remaster = Object.freeze({
  edition: 'hd', hd: true, antialias: true, maxAnisotropy: 16,
  contactShadow: true, canopyNormals: true, alphaCoverage: true,
  radialSpacing: .6, radialStart: 33, radialEnd: 44, radialClip: 46,
  planarReflection: true, mirrorLimit: 1440, mirrorRipplePercent: 18, waterTransmission: true, cloudRelief: true, skyHighlights: true,
  terrainRelief: true, directionalShadows: true, horizontalFov: 0
});

export function visualProfile(edition) {
  return edition === 'hd' ? remaster : historical;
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
