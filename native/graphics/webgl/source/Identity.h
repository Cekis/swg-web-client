#pragma once
// Is a file one of the compiled programs this build may stand for? Compared by length and SHA-256 (FIPS 180-4), so the
// programs themselves do not have to be in the source. Include OsFile.h first.
#include <cstdint>
#include <cstdio>
#include <cstring>

namespace Web { namespace Identity {
struct Sum {unsigned char bytes[32];};

inline uint32_t turn(uint32_t x,int n){return x>>n|x<<(32-n);}

inline void block(uint32_t h[8],unsigned char const *p){
 static uint32_t const k[64]={
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2};
 uint32_t w[64],v[8];
 for(int i=0;i!=16;++i)w[i]=uint32_t(p[4*i])<<24|uint32_t(p[4*i+1])<<16|uint32_t(p[4*i+2])<<8|p[4*i+3];
 for(int i=16;i!=64;++i)
  w[i]=w[i-16]+(turn(w[i-15],7)^turn(w[i-15],18)^w[i-15]>>3)+w[i-7]+(turn(w[i-2],17)^turn(w[i-2],19)^w[i-2]>>10);
 std::memcpy(v,h,sizeof(v));
 for(int i=0;i!=64;++i){
  uint32_t const a=v[7]+(turn(v[4],6)^turn(v[4],11)^turn(v[4],25))+((v[4]&v[5])^(~v[4]&v[6]))+k[i]+w[i];
  uint32_t const b=(turn(v[0],2)^turn(v[0],13)^turn(v[0],22))+((v[0]&v[1])^(v[0]&v[2])^(v[1]&v[2]));
  std::memmove(v+1,v,7*sizeof(*v)); v[4]+=a; v[0]=a+b;
 }
 for(int i=0;i!=8;++i)h[i]+=v[i];
}

inline Sum sha256(unsigned char const *p,size_t n){
 uint32_t h[8]={0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19};
 size_t left=n;
 for(;left>=64;left-=64,p+=64)block(h,p);
 unsigned char last[128]={};
 std::memcpy(last,p,left); last[left]=0x80;
 size_t const end=left<56?64:128;
 uint64_t const bits=uint64_t(n)*8;
 for(int i=0;i!=8;++i)last[end-1-i]=static_cast<unsigned char>(bits>>8*i);
 for(size_t i=0;i!=end;i+=64)block(h,last+i);
 Sum s;
 for(int i=0;i!=32;++i)s.bytes[i]=static_cast<unsigned char>(h[i/4]>>(24-8*(i%4)));
 return s;
}

// One program this build may stand for.
struct Program {int length;Sum sum;};

// May our translation draw? Yes when the file is not there (no pack of ours has it) or is one of the known programs.
// Any other content was put there by the player: then the feature stays off, and the console says why.
inline bool allowed(char const *path,char const *feature,Program const *known,int count){
 OsFile *file=OsFile::open(path);
 if(!file)return true;
 enum {Most=9216};
 unsigned char bytes[Most];
 int const n=file->length();
 bool ok=n>0&&n<=int(Most)&&file->read(bytes,n)==n;
 delete file;
 if(ok){
  Sum const sum=sha256(bytes,size_t(n));
  ok=false;
  for(int i=0;i!=count;++i)ok=ok||(known[i].length==n&&std::memcmp(sum.bytes,known[i].sum.bytes,32)==0);
 }
 if(!ok)std::fprintf(stderr,"%s off: file %s in the game folder was changed\n",feature,path);
 return ok;
}
}}
