// Private broker isolation tests. A deliberately small GL state ledger,
// with no real browser context, GPU, account, gameplay or network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSharedGl } from '../public/native/shared-gl.mjs';

function context() {
  const maps=new Map(), buffers=new Map(), elements=new Map(), pixel=new Map();
  const errors=[], hits={read:0,errors:0,uniform:0,draw:0};
  let attr=null, unit=0, program=null, seq=100000;
  const GL={
    canvas:new EventTarget(),NO_ERROR:0,INVALID_OPERATION:0x502,INVALID_ENUM:0x500,INVALID_VALUE:0x501,
    TEXTURE_2D:0x0de1,TEXTURE_CUBE_MAP:0x8513,TEXTURE0:0x84c0,TEXTURE_BINDING_2D:0x8069,
    TEXTURE_BINDING_CUBE_MAP:0x8514,RGBA8:0x8058,RGBA:0x1908,UNSIGNED_BYTE:0x1401,
    STATIC_DRAW:0x88e4,ARRAY_BUFFER:0x8892,ELEMENT_ARRAY_BUFFER:0x8893,PIXEL_UNPACK_BUFFER:0x88ec,
    PIXEL_UNPACK_BUFFER_BINDING:0x88ef,COPY_WRITE_BUFFER:0x8f37,COPY_WRITE_BUFFER_BINDING:0x8f37,
    ELEMENT_ARRAY_BUFFER_BINDING:0x8895,ARRAY_BUFFER_BINDING:0x8894,UNPACK_ALIGNMENT:0x0cf5,
    UNPACK_ROW_LENGTH:0x0cf2,UNPACK_IMAGE_HEIGHT:0x806e,UNPACK_SKIP_ROWS:0x0cf3,
    UNPACK_SKIP_IMAGES:0x806d,UNPACK_SKIP_PIXELS:0x0cf4,UNPACK_COLORSPACE_CONVERSION_WEBGL:0x9243,
    UNPACK_FLIP_Y_WEBGL:0x9240,UNPACK_PREMULTIPLY_ALPHA_WEBGL:0x9241,BROWSER_DEFAULT_WEBGL:0x9244,
    getError() { ++hits.errors; return errors.shift() ?? 0; }, isContextLost() {return false;},
    checkFramebufferStatus() {return gl.FRAMEBUFFER_COMPLETE;},
    activeTexture(n) {
      if(n < gl.TEXTURE0 || n >= gl.TEXTURE0+8) { errors.push(gl.INVALID_ENUM); return; }
      unit=n-gl.TEXTURE0;
    },
    bindTexture(t,v) {
      if(v && v.target && v.target!==t){errors.push(gl.INVALID_OPERATION);return;}
      if(v)v.target=t;
      maps.set(unit+':'+t,v);
    },
    texSubImage2D(t,l,x,y,w,h,f,c,b) {
      const handle=maps.get(unit+':'+t);
      if (!handle) { errors.push(gl.INVALID_OPERATION);return; }
      handle.pixels=b.slice();
    },
    getParameter(n) {
      ++hits.read;
      if(n===gl.TEXTURE_BINDING_2D)return maps.get(unit+':'+gl.TEXTURE_2D)??null;
      if(n===gl.TEXTURE_BINDING_CUBE_MAP)return maps.get(unit+':'+gl.TEXTURE_CUBE_MAP)??null;
      if(n===gl.ELEMENT_ARRAY_BUFFER_BINDING)return elements.get(attr)??null;
      if(n===gl.ARRAY_BUFFER_BINDING)return buffers.get(gl.ARRAY_BUFFER)??null;
      if(n===gl.COPY_WRITE_BUFFER_BINDING)return buffers.get(gl.COPY_WRITE_BUFFER)??null;
      if(n===gl.PIXEL_UNPACK_BUFFER_BINDING)return buffers.get(gl.PIXEL_UNPACK_BUFFER)??null;
      if(n===gl.CURRENT_PROGRAM)return program;
      if(n===gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS)return 8;
      if(n===gl.ACTIVE_TEXTURE)return gl.TEXTURE0+unit;
      return pixel.get(n)??0;
    },
    pixelStorei(k,v){
      if (k === gl.UNPACK_ALIGNMENT && ![1,2,4,8].includes(v)) {errors.push(gl.INVALID_VALUE);return;}
      pixel.set(k,v);
    },
    drawArrays(){++hits.draw;},
    getUniformLocation(p,key){return {kind:'UniformLocation',p,key};},
    uniform1i(location){ if(location?.p!==program) errors.push(gl.INVALID_OPERATION); else ++hits.uniform; },
    attachShader(p,s){ p.attached??=[];p.attached.push(s); },
    getAttachedShaders(p){ return p.attached ?? []; },
    getUniform(p,location){ return location?.p === p ? 4 : 0; },
    bindVertexArray(v){ attr=v; },
    bindBuffer(t,v){ if(t===gl.ELEMENT_ARRAY_BUFFER)elements.set(attr,v);else buffers.set(t,v); },
    bufferData(t,data){ (t===gl.ELEMENT_ARRAY_BUFFER?elements.get(attr):buffers.get(t)).contents=data.slice(); },
    bufferSubData(t,index,data){ (t===gl.ELEMENT_ARRAY_BUFFER?elements.get(attr):buffers.get(t)).contents.set(data,index); },
    useProgram(v){program=v;},
  };
  const gl=new Proxy(GL,{get(o,k){
    if(k in o) return o[k];
    if(typeof k!=='string')return undefined;
    if(/^[A-Z0-9_]+$/.test(k)) return o[k]=++seq;
    if(k.startsWith('create'))return o[k]=()=>({kind:k.slice(6),id:++seq});
    if(k.startsWith('delete'))return o[k]=v=>{if(v)v.deleted=true;};
    if(k.startsWith('is'))return o[k]=v=>v && v.kind===k.slice(2)&&!v.deleted;
    return o[k]=()=>{};
  }});
  const hub=createSharedGl(gl);
  const realms = [];
  function attach() {
    const realm={Array, WebGLTexture:class {}, WebGLBuffer:class {}, WebGLProgram:class {},
      WebGLShader:class {}, WebGLUniformLocation:class {}, WebGLSync:class {}};
    realms.push(realm);
    const session=hub.attach({width:64,height:64,ownerDocument:{defaultView:realm},getContext:()=>({})},{});
    session.setPlanet('rori');
    return session.context;
  }
  const a=attach(), b=attach();
  return {a,b,gl,hub,hits,realms};
}
function texture(g) {
  const t=g.createTexture();
  g.bindTexture(g.TEXTURE_2D,t);g.swgMarkStatic('texture');
  g.texStorage2D(g.TEXTURE_2D,1,g.RGBA8,1,1);
  g.texSubImage2D(g.TEXTURE_2D,0,0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,Uint8Array.of(3,4,5,6));
  return t;
}
function geometry(g) {
  const buf=g.createBuffer();
  g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,buf);
  g.swgMarkStatic('buffer');
  g.bufferData(g.ELEMENT_ARRAY_BUFFER,Uint8Array.of(1,2,3,4),g.STATIC_DRAW);
  return buf;
}
function check(label,fn) {
  test(label, () => {
    const ctx=context();
    try { fn(ctx); }
    finally { ctx.hub.dispose(); }
  });
}
check('failed cube-to-2D bind cannot redirect later writes into the sibling texture',({a,b,gl,hub})=>{
  texture(a);const original=gl.getParameter(gl.TEXTURE_BINDING_2D);
  texture(b);assert.equal(hub.stats().savedBytes,4,'fixture needs identical pooled 2D texture');
  const wrong=b.createTexture();
  b.bindTexture(b.TEXTURE_CUBE_MAP,wrong);
  b.bindTexture(b.TEXTURE_2D,wrong);
  assert.equal(b.getError(),gl.INVALID_OPERATION,'invalid cube-to-2D bind must fail');
  b.texSubImage2D(b.TEXTURE_2D,0,0,0,1,1,b.RGBA,b.UNSIGNED_BYTE,Uint8Array.of(9,9,9,9));
  assert.deepEqual([...original.pixels],[3,4,5,6],'a rejected bind corrupted the sibling texture');
});
check('invalid activeTexture cannot suppress copy-on-write for the previously bound unit',({a,b,gl,hub})=>{
  texture(a);const original=gl.getParameter(gl.TEXTURE_BINDING_2D);
  texture(b);assert.equal(hub.stats().savedBytes,4);
  b.activeTexture(gl.TEXTURE0+8);
  assert.equal(b.getError(),gl.INVALID_ENUM);
  b.texSubImage2D(b.TEXTURE_2D,0,0,0,1,1,b.RGBA,b.UNSIGNED_BYTE,Uint8Array.of(9,9,9,9));
  assert.deepEqual([...original.pixels],[3,4,5,6],'invalid activeTexture corrupted the sibling texture');
});
check('index copy-on-write via COPY_WRITE_BUFFER preserves unrelated current VAO',({a,b,hub})=>{
  geometry(a);const source=geometry(b);
  assert.equal(hub.stats().savedBytes,4,'fixture needs shared indices');
  const v=b.createVertexArray();b.bindVertexArray(v);
  const other=b.createBuffer();
  b.bindBuffer(b.ELEMENT_ARRAY_BUFFER,other);
  b.bufferData(b.ELEMENT_ARRAY_BUFFER,Uint8Array.of(8,7,6,5),b.STATIC_DRAW);
  b.bindBuffer(b.COPY_WRITE_BUFFER,source);
  b.bufferSubData(b.COPY_WRITE_BUFFER,0,Uint8Array.of(7));
  assert.equal(b.getParameter(b.ELEMENT_ARRAY_BUFFER_BINDING),other,'index replay overwrote unrelated VAO element binding');
});
check('attachment replay does not leave a hidden binding on a previously untouched unit',({a,b,hub})=>{
  texture(a);const t=texture(b);assert.equal(hub.stats().savedBytes,4);
  const fb=b.createFramebuffer(); b.bindFramebuffer(b.FRAMEBUFFER,fb);
  b.activeTexture(b.TEXTURE0+5);
  assert.equal(b.getParameter(b.TEXTURE_BINDING_2D),null);
  b.framebufferTexture2D(b.FRAMEBUFFER,b.COLOR_ATTACHMENT0,b.TEXTURE_2D,t,0);
  assert.equal(b.getParameter(b.TEXTURE_BINDING_2D),null,'framebuffer COW left a texture bound on a fresh unit');
});
check('programs, shaders, uniform locations and returned names stay in their own realm',({a,b,gl,hits,realms})=>{
  const p=a.createProgram(), q=b.createProgram();
  assert.ok(p instanceof realms[0].WebGLProgram);
  assert.ok(!(p instanceof realms[1].WebGLProgram));
  p.name=q.name=17;
  a.useProgram(p); b.useProgram(q);
  assert.equal(a.getParameter(a.CURRENT_PROGRAM),p);
  assert.equal(b.getParameter(b.CURRENT_PROGRAM),q);
  b.useProgram(p);
  assert.equal(b.getError(),gl.INVALID_OPERATION);
  assert.equal(b.getParameter(b.CURRENT_PROGRAM),q);
  const shader=a.createShader(a.VERTEX_SHADER);
  b.attachShader(q,shader); assert.equal(b.getError(),gl.INVALID_OPERATION);
  a.attachShader(p,shader);
  assert.equal(a.getAttachedShaders(p)[0],shader);
  const loc=a.getUniformLocation(p,'paint');
  assert.ok(loc instanceof realms[0].WebGLUniformLocation);
  a.uniform1i(loc,4); assert.equal(a.getUniform(p,loc),4);
  b.uniform1i(loc,4); assert.equal(b.getError(),gl.INVALID_OPERATION);
  assert.equal(hits.uniform,1);
  a.currentProgram=p; b.currentProgram=q;
  assert.equal(a.currentProgram,p); assert.equal(b.currentProgram,q);
  b.deleteProgram(p); assert.equal(b.getError(),gl.INVALID_OPERATION);
  assert.equal(a.isProgram(p),true); assert.equal(b.isProgram(p),false);
  a.deleteProgram(p); a.deleteProgram(p); assert.equal(a.getError(),gl.NO_ERROR);
});
check('virtual texture handles and numeric SDK names never escape to a sibling',({a,b,gl,realms,hub})=>{
  const one=texture(a), two=texture(b);
  one.name=4; two.name=9;
  assert.ok(one instanceof realms[0].WebGLTexture);
  assert.equal(hub.stats().savedBytes,4);
  assert.equal(b.getParameter(b.TEXTURE_BINDING_2D).name,9);
  assert.equal(a.getParameter(a.TEXTURE_BINDING_2D).name,4);
  assert.equal(a.isTexture(two),false);
  a.bindTexture(a.TEXTURE_2D,two); assert.equal(a.getError(),gl.INVALID_OPERATION);
  assert.equal(a.getParameter(a.TEXTURE_BINDING_2D),one);
  a.deleteTexture(two); assert.equal(a.getError(),gl.INVALID_OPERATION);
  assert.equal(b.isTexture(two),true);
});
check('rejected pixel-store alignment never enters another session or a later restore',({a,b,gl})=>{
  a.pixelStorei(a.UNPACK_ALIGNMENT,1);
  a.pixelStorei(a.UNPACK_ALIGNMENT,3);
  assert.equal(a.getError(),gl.INVALID_VALUE);
  assert.equal(b.getParameter(b.UNPACK_ALIGNMENT),4);
  assert.equal(a.getParameter(a.UNPACK_ALIGNMENT),1);
  assert.equal(a.getError(),gl.NO_ERROR);
});
check('pre-attached textures stay private even if later marked as static storage',({a,b,hub})=>{
  for (const g of [a,b]) {
    const t=g.createTexture();
    g.bindTexture(g.TEXTURE_2D,t);
    g.bindFramebuffer(g.FRAMEBUFFER,g.createFramebuffer());
    g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,t,0);
    g.swgMarkStatic('texture');
    g.texStorage2D(g.TEXTURE_2D,1,g.RGBA8,1,1);
    g.texSubImage2D(g.TEXTURE_2D,0,0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,Uint8Array.of(3,4,5,6));
  }
  assert.equal(hub.stats().activeRefs,0);
});
check('ordinary texture, element and vertex binds and draw calls do not synchronize with the driver',({a,hits})=>{
  const t=texture(a), ib=geometry(a), vb=a.createBuffer();
  const ubo=a.createBuffer();
  a.bindBuffer(a.UNIFORM_BUFFER,ubo);
  a.bufferData(a.UNIFORM_BUFFER,new Uint8Array(256),a.STREAM_DRAW);
  const before={...hits};
  for (let i=0;i<100;i++){
    a.activeTexture(a.TEXTURE0);
    a.bindTexture(a.TEXTURE_2D,t);
    a.bindBuffer(a.ELEMENT_ARRAY_BUFFER,ib);
    a.bindBuffer(a.ARRAY_BUFFER,vb);
    a.bindBuffer(a.UNIFORM_BUFFER,ubo);
    a.bufferSubData(a.UNIFORM_BUFFER,0,Uint8Array.of(i,0,0,0));
    a.bindBufferRange(a.UNIFORM_BUFFER,0,ubo,0,256);
    a.drawArrays(a.TRIANGLES,0,3);
  }
  assert.deepEqual(hits,{...before,draw:100});
});

check('a mark does not follow a different binding or promote a second allocation',({a,b,hub})=>{
  for (const g of [a,b]) {
    const first=g.createBuffer(), next=g.createBuffer();
    g.bindBuffer(g.ARRAY_BUFFER,first);
    g.swgMarkStatic('buffer');
    g.bindBuffer(g.ARRAY_BUFFER,next);
    g.bufferData(g.ARRAY_BUFFER,Uint8Array.of(1,2,3,4),g.STATIC_DRAW);
    g.swgMarkStatic('buffer');
    g.bufferData(g.ARRAY_BUFFER,Uint8Array.of(1,2,3,4),g.STATIC_DRAW);
  }
  assert.equal(hub.stats().activeRefs,0);
});
