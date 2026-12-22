#ifdef SWG_TRANSFER_PRESENT
#include "PresentBridge.inc"
#endif
#ifndef SWG_CANVAS
#define SWG_CANVAS "#canvas"
#endif
#include "PerfBlock.inc"
namespace Web {
void callbacks(Gl_api::CallbackFunction *p){
 Gl_api::CallbackFunction list[64];memcpy(list,p,sizeof(list));
 for(auto f:list)if(f)f();
}
void registration(Gl_api::CallbackFunction *p,Gl_api::CallbackFunction f,bool add){
 if(!f){fail("device callback","null");return;}
 int empty=-1;
 for(int i=0;i<64;i++){
  if(p[i]==f){if(!add)p[i]=nullptr;return;}
  if(!p[i]&&empty<0)empty=i;
 }
 if(add&&empty>=0)p[empty]=f;
 else fail("device callback","full or unmatched");
}
bool lostCallback(int,void const*,void*){
 g.lost=true;g.scene=false;g.shader=nullptr;clearBuffers();g.target=nullptr;
#ifdef SWG_GL07_RIVER
 River::release(true);
#endif
#ifdef SWG_CONTACT
 Contact::remove();
#endif
 Gamma::release(true);gradeDrop(true);forgetResources();GlState::forget();callbacks(g.lostList);
 return true;
}
bool restoredCallback(int,void const*,void*){
 // Old object IDs do not survive WebGL context loss. Do not resume
 // submission until scene owners rebuild all resources on a new backend.
 g.reset=true;fail("context restored","requires scene reload");
 callbacks(g.restoreList);
 return true;
}
void identity(GlMatrix4x4&m){
 m={};for(int i=0;i<4;i++)m.matrix[i][i]=1;
}
void inverseCoordinates(float*out,float const*x,float const*y,bool point){
 for(int j=0;j<3;j++){
  out[j]=0;for(int i=0;i<3;i++)out[j]+=x[4*i+j]*(y[i]-(point?x[4*i+3]:0));
 }
}
void product(GlMatrix4x4 &out,GlMatrix4x4 const&a,GlMatrix4x4 const&b){
 for(int i=0;i<4;i++)for(int j=0;j<4;j++){
  float t=0;for(int k=0;k<4;k++)t+=a.matrix[i][k]*b.matrix[k][j];
  out.matrix[i][j]=t;
 }
}
void setTransform(GlMatrix4x4&m,Transform const&t,float x=1,float y=1,float z=1){
 identity(m);
 for(int i=0;i<3;i++)for(int j=0;j<4;j++)m.matrix[i][j]=t.getMatrix()[i][j]*(j==0?x:j==1?y:j==2?z:1);
}
void updateMatrices(){
 GlMatrix4x4 a,b;
 product(a,g.projection,g.view);product(b,a,g.model);
 memcpy(g.vs,b.matrix,64);memcpy(g.vs+4,g.model.matrix,64);
}
void vec(float*v,float x,float y,float z,float w){v[0]=x;v[1]=y;v[2]=z;v[3]=w;}
void argb(float*v,uint32 k){vec(v,(k>>16&255)/255.f,(k>>8&255)/255.f,(k&255)/255.f,(k>>24)/255.f);}
void sceneViewport(int x,int y,int w,int h,real nearZ,real farZ){
 if(!inRange(x,w,g.w)||!inRange(y,h,g.h)||!(nearZ>=0&&nearZ<=farZ&&farZ<=1)){
  fail("viewport","bad range");return;
 }
 glViewport(x,g.target?y:g.h-y-h,w,h);glDepthRangef(nearZ,farZ);
 g.viewportW=w;g.viewportH=h;
 vec(g.vs[9],2.f/w,-2.f/h,-1.f-2.f*x/w,1.f+2.f*y/h);
}
void clip(bool enable,int x,int y,int w,int h){
 if(enable&&(w<0||h<0)){fail("scissor","negative size");return;}
 if(enable)glScissor(x,g.target?y:g.h-y-h,w,h);
 g.scissor=enable;toggle(GL_SCISSOR_TEST,enable);
}
void setCull(GlCullMode mode){
 glFrontFace(g.target?GL_CW:GL_CCW);
 toggle(GL_CULL_FACE,mode!=GCM_none);
 if(mode!=GCM_none)glCullFace(mode==GCM_clockwise?GL_BACK:GL_FRONT);
 g.cull=mode;
}
void clear(bool c,uint32 color,bool depth,real z,bool st,uint32 stencil){
 if(g.lost||!g.handle){fail("clear","no current context");return;}
 float v[4];argb(v,color);
 glClearColor(v[0],v[1],v[2],v[3]);glClearDepthf(z);glClearStencil(stencil);
 if(c)glColorMask(1,1,1,1);if(depth)glDepthMask(1);if(st)glStencilMask(~0u);
 // D3D Clear is viewport restricted, independent of prior write masks.
 GLint rect[4],before[4];glGetIntegerv(GL_VIEWPORT,rect);
 if(g.scissor)glGetIntegerv(GL_SCISSOR_BOX,before);
 glEnable(GL_SCISSOR_TEST);glScissor(rect[0],rect[1],rect[2],rect[3]);
 glClear((c?GL_COLOR_BUFFER_BIT:0)|(depth?GL_DEPTH_BUFFER_BIT:0)|(st?GL_STENCIL_BUFFER_BIT:0));
 if(g.scissor)glScissor(before[0],before[1],before[2],before[3]);else glDisable(GL_SCISSOR_TEST);
}
void resetViewport(int w,int h){
 g.w=w;g.h=h;clip(false,0,0,0,0);sceneViewport(0,0,w,h,0,1);setCull(g.cull);
}
void detachTarget(){
 g.target=nullptr;
 if(g.handle&&!g.lost){
  glBindFramebuffer(GL_FRAMEBUFFER,0);
  resetViewport(g.width,g.height);
 }
}
void bindTarget(Tex *t,CubeFace face,int level){
 if(!t){detachTarget();return;}
 if(!t->valid||t->active||t->compressed||t->type==GL_TEXTURE_3D||level<0||level>=t->levels||
   (t->type==GL_TEXTURE_CUBE_MAP&&unsigned(face)>=6)){fail("bind target","invalid target");return;}
 int w=mipDim(t->w,level),h=mipDim(t->h,level);
 if(!t->fbo)glGenFramebuffers(1,&t->fbo);
 glBindFramebuffer(GL_FRAMEBUFFER,t->fbo);
 glFramebufferTexture2D(GL_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,t->face(face),t->id,level);
 if(!t->depthBuffer)glGenRenderbuffers(1,&t->depthBuffer);
 glBindRenderbuffer(GL_RENDERBUFFER,t->depthBuffer);
 if(t->dw!=w||t->dh!=h){
  glRenderbufferStorage(GL_RENDERBUFFER,GL_DEPTH24_STENCIL8,w,h);t->dw=w;t->dh=h;
 }
 glFramebufferRenderbuffer(GL_FRAMEBUFFER,GL_DEPTH_STENCIL_ATTACHMENT,GL_RENDERBUFFER,t->depthBuffer);
 if(glCheckFramebufferStatus(GL_FRAMEBUFFER)!=GL_FRAMEBUFFER_COMPLETE||!glCheck("bind target")){
  detachTarget();fail("bind target","incomplete framebuffer");return;
 }
 g.target=t;g.targetFace=int(face);g.targetMip=level;
 resetViewport(w,h);
}
bool copyFromTarget(){
 // WebGL2 directly renders to ordinary color textures as well. The
 // non-render-target copy in Direct3d9_RenderTarget.cpp is already complete.
 if(!g.target||!g.target->valid)return fail("copy target","no current texture");
 return glCheck("copy target");
}
void resize(int w,int h){
 if(g.target||g.lock||w<=0||h<=0||w>16384||h>16384){fail("resize","busy or invalid size");return;}
 int actualW=0,actualH=0;
 emscripten_webgl_get_drawing_buffer_size(g.handle,&actualW,&actualH);
 if(w!=actualW||h!=actualH){
  if(emscripten_set_canvas_element_size(SWG_CANVAS,w,h)!=EMSCRIPTEN_RESULT_SUCCESS){fail("resize","canvas rejected");return;}
  emscripten_webgl_get_drawing_buffer_size(g.handle,&actualW,&actualH);
 }
 if(actualW!=w||actualH!=h){fail("resize","size mismatch");return;}
#ifdef SWG_CONTACT
 if(g.width!=w||g.height!=h)Contact::release();
#endif
 g.width=w;g.height=h;resetViewport(w,h);
}
// Direct3d9.cpp updateWindowSettings (windowed branch; this renderer is always windowed) and its remove(): the
// engine-owned window gets the windowed style, a client area of the render size centred on the monitor, and is
// shown with SetWindowPos(SWP_SHOWWINDOW), which activates it and gives it the keyboard focus as on Windows;
// remove() hides it again. Without this the window is never visible, so never active, and no WM_CHAR reaches it.
static HWND s_window=0;static bool s_engineOwnsWindow=false;
static void updateWindowSettings(Gl_install const*p){
 s_window=p->window;s_engineOwnsWindow=p->engineOwnsWindow;
 if(!s_engineOwnsWindow||!s_window)return;
 DWORD const windowed=WS_CAPTION|WS_SYSMENU|WS_MINIMIZEBOX|WS_BORDER|WS_CLIPCHILDREN|WS_CLIPSIBLINGS;
 DWORD const borderless=WS_POPUP|WS_CLIPCHILDREN|WS_CLIPSIBLINGS;
 DWORD const style=p->borderlessWindow?borderless:windowed;
 RECT rect={0,0,p->width,p->height};
 SetWindowLong(s_window,GWL_STYLE,static_cast<LONG>(style));
 AdjustWindowRect(&rect,style,FALSE);
 MONITORINFO mi;memset(&mi,0,sizeof(mi));mi.cbSize=sizeof(mi);
 GetMonitorInfo(MonitorFromWindow(s_window,MONITOR_DEFAULTTOPRIMARY),&mi);
 int x=p->windowX,y=p->windowY;
 if(p->borderlessWindow){x=mi.rcMonitor.left;y=mi.rcMonitor.top;}
 else if(x==INT_MAX||y==INT_MAX){x=mi.rcMonitor.left+((mi.rcMonitor.right-mi.rcMonitor.left)-p->width)/2;y=mi.rcMonitor.top+((mi.rcMonitor.bottom-mi.rcMonitor.top)-p->height)/2;}
 if(!SetWindowPos(s_window,HWND_NOTOPMOST,x,y,rect.right-rect.left,rect.bottom-rect.top,SWP_NOCOPYBITS|SWP_SHOWWINDOW))fail("install","SetWindowPos failed");
}
void remove(){
#ifdef SWG_GL07_RIVER
 River::release(g.lost||!g.handle);
#endif
 Gamma::release(g.lost||!g.handle);
 clearBuffers();
 if(s_engineOwnsWindow&&s_window)SetWindowPos(s_window,HWND_BOTTOM,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOCOPYBITS|SWP_HIDEWINDOW);
 s_window=0;s_engineOwnsWindow=false;
 if(!g.handle)return;
#ifdef SWG_CONTACT
 Contact::remove();
#endif
#ifdef SWG_TRANSFER_PRESENT
 SwgScreen::detach();
#endif
 emscripten_set_webglcontextlost_callback(SWG_CANVAS,nullptr,false,nullptr);
 emscripten_set_webglcontextrestored_callback(SWG_CANVAS,nullptr,false,nullptr);
 free(g.lock);g.lock=nullptr;
 if(!g.lost){
  gradeDrop(false);disposeShaders();
  if(g.vao)glDeleteVertexArrays(1,&g.vao);
  if(g.remap)glDeleteBuffers(1,&g.remap);
  if(g.quad)glDeleteBuffers(1,&g.quad);
 }
 forgetResources();
 if(g.owns)emscripten_webgl_destroy_context(g.handle);
 GlState::forget();g=Context{};
}
bool install(Gl_install*p){
 if(!p||g.handle||p->width<=0||p->height<=0)return fail("install","invalid parameters");
 g.handle=emscripten_webgl_get_current_context();g.owns=!g.handle;
 if(!g.handle){
  EmscriptenWebGLContextAttributes cfg;emscripten_webgl_init_context_attributes(&cfg);
  cfg.majorVersion=2;cfg.minorVersion=0;cfg.alpha=false;cfg.antialias=false;cfg.depth=true;cfg.stencil=true;
  cfg.premultipliedAlpha=false;
  g.handle=emscripten_webgl_create_context(SWG_CANVAS,&cfg);
 }
 if(!g.handle||emscripten_webgl_make_context_current(g.handle)!=EMSCRIPTEN_RESULT_SUCCESS){
  remove();return fail("install","WebGL2 canvas unavailable");
 }
 GlState::forget();
 GLint lights=0,count=0;
 glGetIntegerv(GL_MAX_TEXTURE_IMAGE_UNITS,&lights);glGetIntegerv(GL_MAX_VERTEX_ATTRIBS,&count);
 if(lights<16||count<13){remove();return fail("install","device below WebGL2 minimum");}
 updateWindowSettings(p);
 emscripten_set_webglcontextlost_callback(SWG_CANVAS,nullptr,false,lostCallback);
 emscripten_set_webglcontextrestored_callback(SWG_CANVAS,nullptr,false,restoredCallback);
 g.floatRT=emscripten_webgl_enable_extension(g.handle,"EXT_color_buffer_float");
 g.s3tc=emscripten_webgl_enable_extension(g.handle,"WEBGL_compressed_texture_s3tc");
 g.anisotropy=emscripten_webgl_enable_extension(g.handle,"EXT_texture_filter_anisotropic");
 if(g.anisotropy)glGetFloatv(0x84ff,&g.maxAnisotropy);
 glGenVertexArrays(1,&g.vao);glBindVertexArray(g.vao);GlState::mainVertexArray(g.vao);
 glPixelStorei(GL_PACK_ALIGNMENT,1);glPixelStorei(GL_UNPACK_ALIGNMENT,1);
 p->windowed=true;p->colorBufferBitDepth=24;
 glGetIntegerv(GL_ALPHA_BITS,&p->alphaBufferBitDepth);
 glGetIntegerv(GL_DEPTH_BITS,&p->zBufferBitDepth);
 glGetIntegerv(GL_STENCIL_BITS,&p->stencilBufferBitDepth);
 identity(g.rigidModel);identity(g.view);identity(g.projection);identity(g.model);
 updateMatrices();
 for(int i=0;i<3;i++)g.vs[49+i][i]=1;
 resize(p->width,p->height);
#ifdef SWG_GL07_RIVER
 River::install();
#endif
 if(!g.width||!glCheck("install")){remove();return fail("install","GL initialization");}
#ifdef SWG_TRANSFER_PRESENT
 if(!SwgScreen::attach()){remove();return fail("install","screen transfer unavailable");}
#endif
 if(!p->skipInitialClearViewport)clear(true,0xff000000,true,1,true,0);
#ifdef SWG_CONTACT
 Contact::configure();
#endif
 return true;
}
void begin(){
 if(!g.handle||g.scene||g.lost){fail("begin scene","invalid state");return;}
 g.scene=true;g.draws=g.triangles=0;g.reset=false;g.frameError=false;
#if defined(SWG_GRADE_PROVIDER) && defined(SWG_CONTACT)
 Grade::begin();
#endif

#ifdef SWG_GL07_RIVER
 River::begin();
#endif
#ifdef SWG_CONTACT
 Contact::begin();
#endif
}
void end(){
 if(!g.scene){fail("end scene","no scene active");return;}
 g.scene=false;g.lastDraws=g.draws;glCheck("end scene");
}
bool present(){
 GlState::newFrame(g.vao);
 if(!g.handle||g.scene||g.target||g.lost||g.lock)return fail("present","invalid state");
 PerfBlock::begin();
 Gamma::apply(g.width,g.height);
 glFlush();
 // GFX-001 (GFX-PRESENT patch 02, 2aa46f6c, merged by hand around R2-GFX-06): a non-fatal fault earlier in the
 // frame (g.frameError, a GL error) is recorded in g.errors/g.error but no longer withholds the whole frame.
 // Native Direct3d9 present() shows the frame regardless and only returns false for a lost device.
 glCheck("present");
#ifdef SWG_TRANSFER_PRESENT
 if(!SwgScreen::send()){Gamma::restore();PerfBlock::end();return fail("present","screen transfer failed");}
#endif
#ifdef SWG_TRANSFER_PRESENT
 Gamma::restore();   // R2-GFX-06: the transferred frame is corrected, the kept backbuffer is not
#endif
 PerfBlock::end();
 return true;
}
bool lockBack(Gl_pixelRect&r,RECT const*rect){
 if(g.lock||g.target||!g.handle)return fail("backbuffer","not readable");
 int x=rect?rect->left:0,y=rect?rect->top:0;
 int w=rect?rect->right-x:g.width,h=rect?rect->bottom-y:g.height;
 if(!inRange(x,w,g.width)||!inRange(y,h,g.height)||size_t(w)*h>64000000)return fail("backbuffer","bad range");
 auto *p=static_cast<unsigned char*>(malloc(size_t(w)*h*4));
 if(!p)return fail("backbuffer","allocation");
 glReadPixels(x,g.height-y-h,w,h,GL_RGBA,GL_UNSIGNED_BYTE,p);
 if(!glCheck("backbuffer")){free(p);return false;}
 for(int i=0;i<h;i++)for(int j=0;j<w;j++){
  int a=(i*w+j)*4;Byte b=p[a];p[a]=p[a+2];p[a+2]=b;
 }
 for(int i=0;i<h/2;i++)for(int j=0;j<w*4;j++){
  int a=i*w*4+j,b=(h-1-i)*w*4+j;Byte c=p[a];p[a]=p[b];p[b]=c;
 }
 g.lock=p;r.pixels=p;r.pitch=w*4;r.colorBits=24;r.alphaBits=8;return true;
}
bool unlockBack(){
 if(!g.lock)return fail("backbuffer","unlock without lock");
 free(g.lock);g.lock=nullptr;return true;
}
}
