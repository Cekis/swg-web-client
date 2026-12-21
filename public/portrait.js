import * as THREE from './three.module.js';

// Reuse the room's geometry, materials and texture cache. The dressing room
// gets its own pose and camera, so rotating it cannot turn the actual player.
export function portrait({signal,model,host,status,left,right}) {
  let canvas,renderer,actor,visible=false,key,serial=0,frame,last=0,angle=Math.PI-0.27,drag;
  const scene=new THREE.Scene();
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,0.1,20);
  const keyLight=new THREE.DirectionalLight(0xffebd3,2.15);
  keyLight.position.set(4,6,4);
  const rim=new THREE.DirectionalLight(0x9fdaff,2.6);
  rim.position.set(-3,4,-2);
  scene.add(new THREE.HemisphereLight(0xecf6ff,0x9b8881,2.1),keyLight,rim);
  let height=2,width=1;
  function resize() {
    if (!visible || !renderer) return;
    const w=host.clientWidth,h=host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w,h,false);
    const aspect=w/h, span=Math.max(height*0.56,width*0.53/aspect);
    Object.assign(camera,{left:-span*aspect,right:span*aspect,top:span,bottom:-span});
    camera.updateProjectionMatrix();
  }
  const observer=new ResizeObserver(resize);
  function render(now) {
    if (!visible || !renderer) return;
    frame=requestAnimationFrame(render);
    if (!actor || (now-last<30 && !drag)) return;
    actor.rotation.y=angle;
    actor.animate?.(Math.min(0.06,(now-last)/1000),0);
    last=now;
    renderer.render(scene,camera);
  }
  function init() {
    canvas=document.createElement('canvas');
    canvas.setAttribute('aria-label','Character model. Drag to rotate.');
    const context=canvas.getContext('webgl2',{antialias:true,alpha:true});
    if (!context) return;
    renderer=new THREE.WebGLRenderer({canvas,context,alpha:true,antialias:true});
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    host.replaceChildren(canvas);
    observer.observe(host);
    canvas.addEventListener('pointerdown',e=>{
      if (e.button!==0) return;
      canvas.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,start:e.clientX,angle};
    },{signal});
    canvas.addEventListener('pointermove',e=>{
      if (drag?.id===e.pointerId) angle=drag.angle+(e.clientX-drag.start)*0.017;
    },{signal});
    canvas.addEventListener('lostpointercapture',()=>{drag=undefined;},{signal});
  }
  async function show(next) {
    if (!visible) {
      visible=true;
      if (!renderer) {
        try { init(); } catch { renderer=undefined; }
      }
      if (!renderer) { status.textContent='Model preview unavailable'; return; }
      resize();
      frame=requestAnimationFrame(render);
    }
    if (!renderer) return;
    if (!next) {status.textContent='Waiting for character data…';return;}
    if (next===key) return;
    key=next;
    const request=++serial;
    status.textContent='Loading outfit…';
    const body=await model(next).catch(()=>null);
    if (signal.aborted || request!==serial) {body?.release?.();return;}
    if (!body) {
      status.textContent=actor?'New outfit unavailable. Showing the previous model.':'Model unavailable';
      key=undefined;
      return;
    }
    if (actor) {scene.remove(actor);actor.release?.();}
    actor=body;
    scene.add(body);
    const bounds=new THREE.Box3().setFromObject(body);
    const size=bounds.getSize(new THREE.Vector3()), center=bounds.getCenter(new THREE.Vector3());
    height=size.y || 2;
    width=Math.max(size.x,size.z,0.5);
    camera.position.set(0,center.y,5);
    camera.lookAt(0,center.y,0);
    status.textContent='';
    resize();
  }
  function hide() {
    visible=false;
    drag=undefined;
    cancelAnimationFrame(frame);
  }
  function clear() {
    hide();
    ++serial;
    key=undefined;
    if (actor) {scene.remove(actor);actor.release?.();actor=undefined;}
    renderer?.clear();
    status.textContent='';
  }
  left.addEventListener('click',()=>{angle-=Math.PI/4;},{signal});
  right.addEventListener('click',()=>{angle+=Math.PI/4;},{signal});
  signal.addEventListener('abort',()=>{
    clear();
    observer.disconnect();
    renderer?.dispose();
    renderer?.forceContextLoss();
    host.replaceChildren();
  },{once:true});
  return {show,hide,clear};
}
