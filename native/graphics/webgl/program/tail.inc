extern "C" GLuint swg_program_link(const char* vn,const void* v,size_t nv,const char* pn,const void* p,size_t np){
 return swgLinkInternal(vn,v,nv,pn,p,np,nullptr,0,false);
}
extern "C" GLuint swg_material_link(const char* vn,const void* v,size_t nv,const char* pn,const void* p,size_t np,unsigned mode,bool trace){
 using namespace NativeMaterial;
 const Case* mismatch=nullptr;
 const Case* pick=NativeMaterial::select(pn,p,np,mode,mismatch);
 if(pick){
  unsigned attempt=mode;
  do {
   GLuint result=swgLinkInternal(vn,v,nv,pn,p,np,pick,attempt,trace);
   Policies p=policy(*pick,attempt);
   if(result){
    if(trace) note("created",*pick,attempt,result);
    return result;
   }
   // Native retry order: remove projected lobe, then canopy. No new fallbacks.
   if(p.sheetLobe){attempt&=~512u;continue;}
   if(p.canopy){attempt&=~256u;continue;}
   if(trace)note("fallback",*pick,attempt,0);
   break;
  }while(true);
 }else if(mismatch&&trace)note("mismatch",*mismatch,mode,0);
 return swg_program_link(vn,v,nv,pn,p,np);
}

extern "C" unsigned swg_leaf_role(GLuint id){
 for(Program *r=head;r;r=r->next)if(r->id==id)return r->role;
 return 0;
}
