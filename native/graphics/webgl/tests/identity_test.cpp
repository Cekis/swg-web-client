// Identity.h: the published SHA-256 examples, and matches() against a file that is right, wrong in any one byte, too short,
// too long, cut off while reading, or missing.
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>
static std::vector<unsigned char> disk;
static bool present=true;
static int readable=-1, opened=0, closed=0;
struct OsFile{
 static OsFile *open(char const *){if(!present)return 0; ++opened; return new OsFile;}
 ~OsFile(){++closed;}
 int length()const{return int(disk.size());}
 int read(void *to,int n){int m=n<length()?n:length(); if(readable>=0&&readable<m)m=readable; if(m)std::memcpy(to,disk.data(),size_t(m)); return m;}
};
#include "../source/Identity.h"
using namespace Web::Identity;
static int bad=0;
static void check(bool ok,char const *what){if(!ok){++bad; std::printf("FAIL %s\n",what);}}
static std::string text(Sum const &s){std::string r; char b[3]; for(unsigned char c:s.bytes){std::snprintf(b,3,"%02x",c); r+=b;} return r;}
static std::string of(std::string const &s){return text(sha256(reinterpret_cast<unsigned char const*>(s.data()),s.size()));}
int main(int argc,char **argv){
 if(argc==2){ // the sum of a file, for a comparison with sha256sum
  FILE *f=std::fopen(argv[1],"rb"); if(!f)return 2;
  std::string s; int c; while((c=std::fgetc(f))!=EOF)s+=char(c); std::fclose(f);
  std::printf("%s\n",of(s).c_str()); return 0;
 }
 check(of("")=="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855","empty");
 check(of("abc")=="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad","abc");
 check(of("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")=="248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1","two blocks");
 check(of(std::string(1000000,'a'))=="cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0","a million");
 enum{N=8540};
 disk.resize(N); for(int i=0;i!=N;++i)disk[size_t(i)]=static_cast<unsigned char>(i*7+i/251);
 Sum const sum=sha256(disk.data(),N); std::vector<unsigned char> const good=disk;
 check(matches<N>("x",sum),"the right file");
 int wrong=0;
 for(int i=0;i!=N;++i){disk[size_t(i)]^=static_cast<unsigned char>(1<<i%8); wrong+=!matches<N>("x",sum); disk=good;}
 check(wrong==N,"one wrong byte, at every place");
 disk.pop_back(); check(!matches<N>("x",sum),"one byte short"); disk=good;
 disk.push_back(0); check(!matches<N>("x",sum),"one byte long"); disk=good;
 disk.clear(); check(!matches<N>("x",sum),"empty file"); disk=good;
 readable=N-1; check(!matches<N>("x",sum),"cut off while reading"); readable=-1;
 present=false; check(!matches<N>("x",sum),"missing"); present=true;
 check(matches<N>("x",sum),"the right file again");
 check(opened==closed,"every file closed");
 std::printf("identity: %s, %d wrong files refused\n",bad?"FAILED":"ok",wrong+5);
 return bad!=0;
}
