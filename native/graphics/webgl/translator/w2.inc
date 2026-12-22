  if(!strcmp(vn,"vertex_program/w2_c_simple_bump_vs20.vsh")&&!strcmp(pn,"pixel_program/a_simple_bump_ps20.psh")){
   float V[68*4]={},P[32*4]={};
   for(int j=0;j<4;j++)V[j*4+j]=V[16+j*4+j]=1.f;
   V[41*4+2]=1;
   for(int i=0;i<5;i++)V[(i==0?26:27+i*3)*4]=1.f;
   // Distinct ambient, vertex color, primary, tangent and back response.
   // W2 uses the supplied baked color in place of vc16, never multiplied twice.
   float baked[3]={.125f,.25f,.375f};
   for(int k=0;k<3;k++){V[64+k]=.8;P[4+k]=.5f;P[12+k]=-.2f;P[16+k]=.125f;}
   P[11]=.75f;
   GLuint t[2],buf;
   glGenTextures(2,t);glGenBuffers(1,&buf);
   const unsigned char base[12]={160,120,208,128,2,48,10,12,19,23,120,22};
   const unsigned char norm[12]={128,128,0,255,128,128,128,24,128,128,255,95};
   for(int k=0;k<2;k++){
    glActiveTexture(GL_TEXTURE0+k);glBindTexture(GL_TEXTURE_2D,t[k]);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MIN_FILTER,GL_NEAREST);
    glTexParameteri(GL_TEXTURE_2D,GL_TEXTURE_MAG_FILTER,GL_NEAREST);
    glTexImage2D(GL_TEXTURE_2D,0,GL_RGBA8,3,1,0,GL_RGBA,GL_UNSIGNED_BYTE,k?norm:base);
   }
   glBindBuffer(GL_ARRAY_BUFFER,buf);
   glVertexAttribPointer(0,3,GL_FLOAT,GL_FALSE,0,nullptr);glEnableVertexAttribArray(0);
   glVertexAttrib3f(1,0,0,1);glVertexAttrib4f(2,baked[2],baked[1],baked[0],.5);
   glVertexAttrib2f(4,.1f,.5f);glVertexAttrib4f(6,1,0,0,1);
   glDisable(GL_DITHER);glClearColor(0,0,0,1);
   float model[]={-1,-1,.5,3,-1,.5,-1,3,.5};
   glBufferData(GL_ARRAY_BUFFER,sizeof model,model,GL_STATIC_DRAW);
   swg_program_tests(0,0,0,0);swg_program_target(0);swg_program_opacity(1);
   for(int j=0;j<3;++j){
    glVertexAttrib2f(5,(float(j)+.5f)/3.f,.5f);
    MUST(swg_program_bind(id,V,68,P,32));
    glClear(GL_COLOR_BUFFER_BIT);glDrawArrays(GL_TRIANGLES,0,3);
    unsigned char rgba[4];glReadPixels(4,3,1,1,GL_RGBA,GL_UNSIGNED_BYTE,rgba);MUST(!glGetError());
    float d=float(norm[j*4+2])/127.5f-1.f;
    for(int k=0;k<4;k++){
     float val=k==3?255.f*.75f:base[k]*(baked[k]+.3f+(d>0?.2f:.125f)*d);
     int delta=abs(int(rgba[k])-int(roundf(val)));
     if(delta>1){char err[200];snprintf(err,sizeof err,"FAIL W2 orientation %d k%d measured %d expected %.3f",j,k,int(rgba[k]),val);result(err);return 1;}
     errsum+=delta;
    }
    sentinels++;
   }
   glDisableVertexAttribArray(0);glDeleteTextures(2,t);glDeleteBuffers(1,&buf);
  }
