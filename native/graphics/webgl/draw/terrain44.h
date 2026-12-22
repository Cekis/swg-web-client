#pragma once
struct TerrainOptions44 {
 bool enabled,landscape,flight,relief,continuity,variance,ground,trace;
 int repeat,filter; unsigned af;
};
static unsigned terrainWorldAF44(int setting,bool available,float cap){
 if(setting<2||!available||!(cap>=2.f))return 1;
 unsigned n=16;while(n>1&&(n>unsigned(setting)||n>cap))n/=2;
 return n;
}
