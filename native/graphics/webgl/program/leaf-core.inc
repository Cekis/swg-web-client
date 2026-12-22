static unsigned char leafIndex(char const*name,char const*base,char const*normal,char const*program,unsigned role){
 if(role==2){
  unsigned char id=treeIndex(name,base,normal,program);
  if(id)return id;
 }
 return role?classify(name,base,normal,program):0;
}
static void leafValue(float*pixel,unsigned char index){
 if(!index)return;
 if(index>=treeFirst){
  int kind=trees[index-treeFirst].kind;
  pixel[0]=kind==1?1.f:0.f;
  pixel[1]=kind==2?1.f:0.f;
  pixel[2]=kind==3?1.f:0.f;
  pixel[3]=-38.f;
 }else pixel[3]=-37.f;
}
