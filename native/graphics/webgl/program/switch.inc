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
