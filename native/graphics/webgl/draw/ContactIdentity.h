#pragma once
#include "sharedFile/OsFile.h"
#include <cstring>

namespace Web { namespace Contact {
// The shader was translated from exactly this SM3 program. Compare once
// during renderer setup, through the same native file path as the grade pair.
static bool hasContactKernel(){
 static unsigned char const expected[]={
#include "ContactBytes.inc"
 };
 static_assert(sizeof(expected)==8540,"unexpected contact program");
 OsFile *file=OsFile::open("shaders_nextgen/gl07_parity/ssao_fast_ps30.cso");
 if(!file)return false;
 unsigned char bytes[sizeof(expected)];
 bool const matched=file->length()==int(sizeof(bytes)) &&
                    file->read(bytes,int(sizeof(bytes)))==int(sizeof(bytes)) &&
                    std::memcmp(bytes,expected,sizeof(bytes))==0;
 delete file;
 return matched;
}
}}
