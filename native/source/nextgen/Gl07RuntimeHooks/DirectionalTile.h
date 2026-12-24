#ifndef AKHD_DIRECTIONAL_TILE_H
#define AKHD_DIRECTIONAL_TILE_H

#include <cmath>
#include <cstdlib>
#include <float.h>
#include <cstddef>
#include <algorithm>
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
#include <wasm_simd128.h>
#endif

// Single-frame, single-cascade CPU depth producer. No GPU state or scene pointers retained.
namespace AkShadow {
inline bool isFiniteValue(float f) {
#if defined(_WIN32)
    return _finite(f)!=0; // MSVC + legacy STLport.
#else
    return std::isfinite(f);
#endif
}
struct V {
    float x,y,z;
    V(float a=0,float b=0,float c=0):x(a),y(b),z(c){}
    V operator-(V b) const {return V(x-b.x,y-b.y,z-b.z);}
    V operator*(float f) const {return V(x*f,y*f,z*f);}
    float dot(V b) const {return x*b.x+y*b.y+z*b.z;}
    V cross(V b) const {return V(y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x);}
    bool validNumbers() const {return isFiniteValue(x)&&isFiniteValue(y)&&isFiniteValue(z);}
    bool normalize() {
        if(!validNumbers()) return false;
        float d=dot(*this);
        if(!(d>1e-8f && d<1e12f)) return false;
        *this=*this*(1.f/static_cast<float>(::sqrt(static_cast<double>(d)))); return true;
    }
};
// Discrete light-space grids keep the texel pitch constant through small
// camera motions. Schmitt thresholds prevent flutter at the two boundaries.
inline unsigned chooseSpan(unsigned previous,float separation2,float clearance) {
    if(!(separation2>=0.f && separation2<1.e10f)) separation2=0.f;
    if(!(clearance>=0.f && clearance<1.e5f)) clearance=0.f;
    if(separation2>=60.f*60.f || clearance>=36.f ||
        (previous==4 && (separation2>=52.f*52.f || clearance>=30.f))) return 4;
    if(separation2>=32.f*32.f || clearance>=18.f ||
        (previous>1 && (separation2>=27.f*27.f || clearance>=14.f))) return 2;
    return 1;
}
class Tile {
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
    friend struct Projection41;
    friend struct CasterProbe41;
#endif
public:
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
    // The browser fill skips empty box texels, so tested texels no longer stand
    // for time. The old limits dropped a whole building 25 m away in every
    // recorded Mos Eisley frame. These are guards against runaway input only.
    enum { Size = 512, Width = 48, Length = 80, MaxTriangles = 262144,
           MaxSamples = 128*1024*1024 };
#else
    enum { Size = 512, Width = 48, Length = 80, MaxTriangles = 65536,
           MaxSamples = 4*1024*1024 };
#endif
    enum State { Off, Unsafe, Building, Ready, Empty, OverBudget };
    Tile():onCard(false),state(Off),span(1),triangles(0),samples(0),writes(0),side(0),depth(0)
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
        ,scalar(false)
#endif
        {}
    ~Tile() { std::free(depth); }
    static unsigned sizeForIndex(int index) {
        return index>=0 && index<=4 ? (256u<<index) : unsigned(Size);
    }
    static unsigned sizeFromCount(unsigned count) {
        for(unsigned n=256;n<=4096;n*=2) if(count==n*n) return n;
        return 0;
    }
    unsigned size() const { return side; }
    unsigned sampleLimit() const {
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
        if(!scalar) return unsigned(MaxSamples);
        return side<=512 ? 4194304u : side==1024 ? 8388608u : 16777216u;
#endif
        // Keep the default cap. At high resolution admit at most one full
        // 4096 grid's worth of tests. Mesh and projection caps stay fixed.
        return side<=512 ? unsigned(MaxSamples) : side==1024 ? 2u*MaxSamples : 4u*MaxSamples;
    }
    // One call per world frame even on invalid input. False always invalidates the last map.
    // card: only place the grid. The renderer draws the map, no texels are kept here.
    bool begin(bool enabled, V receiver, V toSun,unsigned scale=1,unsigned requested=Size,bool card=false) {
        onCard=card;
        state=enabled?Unsafe:Off;
        triangles=samples=writes=0;
        span=scale;
        if(scale!=1 && scale!=2 && scale!=4) return false;
        if(!enabled || !receiver.validNumbers() || receiver.dot(receiver)>1e11f ||
           !toSun.normalize() || toSun.y<0.05f) return false;
        if(requested<256 || requested>4096 || (requested&(requested-1))) return false;
        if(card) {
            if(requested!=side) {std::free(depth);depth=0;side=requested;}
        } else if(requested!=side || !depth) {
            std::free(depth);
            depth=0;
            side=0;
            for(unsigned n=requested;n>=256;n/=2) {
                depth=static_cast<float *>(std::malloc(std::size_t(n)*n*sizeof(float)));
                if(depth) { side=n; break; }
            }
            if(!depth) return false;
        }
        // World Z cannot coincide with valid positive elevation sun. Avoid a zenith basis flip.
        u=V(0,0,1).cross(toSun);
        if(!u.normalize()) return false;
        v=toSun.cross(u); w=toSun*(-1.f);
        u=u*(1.f/width()); v=v*(1.f/width()); w=w*(1.f/length());
        offsets=V(.5f-snap(u.dot(receiver)),.5f-snap(v.dot(receiver)),.5f-w.dot(receiver));
        if(!card) std::fill(depth,depth+side*side,1.f);
        state=Building; return true;
    }
    float width() const {return float(Width*span);}
    float length() const {return float(Length*span);}
    State status() const {return state;}
    bool abort() {state=Unsafe; return false;}
    bool exhausted() {state=OverBudget; return false;}
    unsigned submitted() const {return triangles;}
    unsigned tested() const {return samples;}
    unsigned fragments() const {return writes;}
    // Three hardware constant rows. dot(float4(Pworld,1), row) -> u,v,linearZ.
    bool rows(float (&out)[3][4]) const {
        if(state!=Ready) return false;
        const V axis[3]={u,v,w};
        const float bias[3]={offsets.x,offsets.y,offsets.z};
        for(int i=0;i<3;++i) {
            out[i][0]=axis[i].x; out[i][1]=axis[i].y; out[i][2]=axis[i].z; out[i][3]=bias[i];
        }
        return true;
    }
    // Flatten the view-to-shadow transform for the optional C ABI.
    bool viewRows(V eye,V right,V up,V forward,float (&out)[12]) const {
        if(state!=Ready || !sane(eye) || !right.validNumbers() || !up.validNumbers() || !forward.validNumbers())
            return false;
        V axes[3]={u,v,w};
        float shift[3]={offsets.x,offsets.y,offsets.z};
        for(int i=0;i<3;++i) {
            out[4*i+0]=axes[i].dot(right);
            out[4*i+1]=axes[i].dot(up);
            out[4*i+2]=axes[i].dot(forward);
            out[4*i+3]=axes[i].dot(eye)+shift[i];
        }
        return true;
    }
    const float *pixels() const {return state==Ready&&!onCard?depth:0;}
    bool finishCard(unsigned casters) {
        if(state!=Building || !onCard) return false;
        state=casters?Ready:Empty; return state==Ready;
    }
    // Model space straight to map u,v,depth in 0..1. In double: the big world offsets cancel here
    // instead of in the card's 32-bit arithmetic. Matrix is the engine's 3x4 object-to-world.
    template<class Matrix> void modelRows(Matrix const &m,V scale,float (&out)[12]) const {
        V const axis[3]={u,v,w};
        double const bias[3]={offsets.x,offsets.y,offsets.z},size[3]={scale.x,scale.y,scale.z};
        for(int i=0;i<3;++i) for(int j=0;j<4;++j) {
            double const sum=double(axis[i].x)*m[0][j]+double(axis[i].y)*m[1][j]+double(axis[i].z)*m[2][j];
            out[4*i+j]=float(j<3?sum*size[j]:sum+bias[i]);
        }
    }
    bool finish() {
        if(state!=Building) return false;
        state=writes?Ready:Empty; return state==Ready;
    }
    bool overlaps(V center,float radius) const {
        if(state!=Building || !sane(center) || !(radius>=0.f)) return false;
        V p=project(center);
        float r=radius*side/width();
        return p.x>=-r && p.x<side+r && p.y>=-r && p.y<side+r &&
               p.z>=-radius/length() && p.z<1.f+radius/length();
    }
    bool triangle(V a,V b,V c) {return processTriangle(a,b,c,0);}
    // Dry run and rasterization share the projection and clipped sample bounds.
    // Insufficient dry-run budget leaves the last complete caster intact.
    bool fits(V a,V b,V c,unsigned &remaining) {return processTriangle(a,b,c,&remaining);}
    // Same mesh, same dry run. Never carry a projection across material
    // parts or across frames. Retain exact sample bounds and edge ordering.
    struct Scratch {
        struct Face {
            V a,e,f;
            float d;
            unsigned short x0,y0,x1,y1;
        };
        enum { Slots=2048 };
        struct Entry { std::size_t index; unsigned epoch; V value; };
        Entry vertex[Slots];
        Face faces[MaxTriangles];
        unsigned epoch,used,misses,hits;
        Scratch():epoch(0),used(0),misses(0),hits(0) {
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
            all=0; room=0; allEpoch=0; allUsable=false;
#endif
            for(unsigned i=0;i<Slots;++i) vertex[i].epoch=0;
        }
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
        // Every vertex of one part on the map: x, y, depth, 0. Made when its first index list is read.
        float *all;
        std::size_t room;
        unsigned allEpoch;
        bool allUsable;
        ~Scratch() {std::free(all);}
#endif
        void beginPart() {
            if(++epoch==0) {
                for(unsigned i=0;i<Slots;++i) vertex[i].epoch=0;
                epoch=1;
            }
        }
    };
    bool checkedProjection(V world,V &result) {
        if(!sane(world)) return abort();
        result=project(world);
        return true;
    }
    bool stageProjected(V a,V b,V c,unsigned &remaining,Scratch &scratch) {
        if(state!=Building) return false;
        return processProjected<true>(a,b,c,&remaining,&scratch);
    }
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
    // Browser build: the dry run of stageProjected, a whole index list at a time. Same arithmetic in the same order on
    // each number, so the same faces, bounds and budgets. False: not done here, take the loop, nothing has changed.
    bool wide() const {return !scalar && state==Building;}
    template<class Matrix> bool projectAll(float const *points,std::size_t count,Matrix const &m,V scale,Scratch &s) const {
        if(s.allEpoch==s.epoch) return s.allUsable;
        s.allEpoch=s.epoch;
        s.allUsable=false;
        if(!count || count>4000000u) return false;
        if(count>s.room) {
            std::free(s.all);
            s.room=0;
            s.all=static_cast<float *>(std::malloc(count*4*sizeof(float)));
            if(!s.all) return false;
            s.room=count;
        }
        v128_t const mx=wasm_f32x4_make(m[0][0],m[1][0],m[2][0],0.f), my=wasm_f32x4_make(m[0][1],m[1][1],m[2][1],0.f);
        v128_t const mz=wasm_f32x4_make(m[0][2],m[1][2],m[2][2],0.f), mt=wasm_f32x4_make(m[0][3],m[1][3],m[2][3],0.f);
        v128_t const ux=wasm_f32x4_make(u.x,v.x,w.x,0.f), uy=wasm_f32x4_make(u.y,v.y,w.y,0.f), uz=wasm_f32x4_make(u.z,v.z,w.z,0.f);
        v128_t const shift=wasm_f32x4_make(offsets.x,offsets.y,offsets.z,0.f), grid=wasm_f32x4_make(float(side),float(side),1.f,1.f);
        v128_t const sx=wasm_f32x4_splat(scale.x), sy=wasm_f32x4_splat(scale.y), sz=wasm_f32x4_splat(scale.z);
        v128_t far_=wasm_f32x4_const_splat(0.f);
        for(std::size_t i=0;i<count;++i) {
            float const *const p=points+3*i;
            v128_t const px=wasm_f32x4_mul(wasm_v128_load32_splat(p),sx), py=wasm_f32x4_mul(wasm_v128_load32_splat(p+1),sy);
            v128_t const pz=wasm_f32x4_mul(wasm_v128_load32_splat(p+2),sz);
            v128_t const q=wasm_f32x4_add(wasm_f32x4_add(wasm_f32x4_add(wasm_f32x4_mul(mx,px),wasm_f32x4_mul(my,py)),wasm_f32x4_mul(mz,pz)),mt);
            far_=wasm_f32x4_max(far_,wasm_f32x4_abs(q)); // keeps what is not a number
            v128_t const qx=wasm_i32x4_shuffle(q,q,0,0,0,0), qy=wasm_i32x4_shuffle(q,q,1,1,1,1), qz=wasm_i32x4_shuffle(q,q,2,2,2,2);
            v128_t const at=wasm_f32x4_add(wasm_f32x4_add(wasm_f32x4_mul(ux,qx),wasm_f32x4_mul(uy,qy)),wasm_f32x4_mul(uz,qz));
            wasm_v128_store(s.all+4*i,wasm_f32x4_mul(wasm_f32x4_add(at,shift),grid));
        }
        // sane() of every point, with room to spare. Otherwise the loop decides point by point.
        return s.allUsable=wasm_i32x4_all_true(wasm_f32x4_lt(far_,wasm_f32x4_const_splat(500000.f)));
    }
    // All faces of one index list. checks and remaining go down as in the loop. Callers check the face count first.
    template<class Index> bool stageAll(Index const *ix,std::size_t faces,std::size_t count,unsigned &checks,unsigned &remaining,Scratch &s) {
        v128_t const half=wasm_f32x4_const_splat(.5f), low=wasm_f32x4_const(0.f,0.f,-FLT_MAX,0.f);
        v128_t const high=wasm_f32x4_make(float(side)-1.f,float(side)-1.f,FLT_MAX,0.f);
        // In depth: all three behind 0, or all three at 1 and beyond.
        v128_t const nearest=wasm_f32x4_const(-FLT_MAX,-FLT_MAX,0.f,-FLT_MAX), farthest=wasm_f32x4_const(FLT_MAX,FLT_MAX,1.f,FLT_MAX);
        v128_t const across=wasm_i32x4_const(-1,-1,0,0);
        for(std::size_t j=0;j<faces;++j) {
            std::size_t const ia=std::size_t(ix[3*j]),ib=std::size_t(ix[3*j+1]),ic=std::size_t(ix[3*j+2]);
            if(ia>=count||ib>=count||ic>=count) {checks-=unsigned(j);return abort();}
            v128_t const a=wasm_v128_load(s.all+4*ia),b=wasm_v128_load(s.all+4*ib),c=wasm_v128_load(s.all+4*ic);
            v128_t const small_=wasm_f32x4_min(a,wasm_f32x4_min(b,c)), large=wasm_f32x4_max(a,wasm_f32x4_max(b,c));
            v128_t const from=wasm_f32x4_max(wasm_f32x4_ceil(wasm_f32x4_sub(small_,half)),low);
            v128_t const to=wasm_f32x4_min(wasm_f32x4_floor(wasm_f32x4_sub(large,half)),high);
            v128_t const none=wasm_v128_or(wasm_v128_and(wasm_f32x4_gt(from,to),across),
                wasm_v128_or(wasm_f32x4_lt(large,nearest),wasm_f32x4_ge(small_,farthest)));
            if(wasm_v128_any_true(none)) continue;
            if(!processProjected<true>(point(a),point(b),point(c),&remaining,&s)) {checks-=unsigned(j)+1u;return false;}
        }
        checks-=unsigned(faces);
        return true;
    }
#endif
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
    struct Audit41 {
        unsigned start[1024],written[1024];
    };
#endif
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
    bool commitProjected(Scratch const &scratch,unsigned left,Audit41 *measure=0,unsigned parts=0) {
#else
    bool commitProjected(Scratch const &scratch,unsigned left) {
#endif
        unsigned const expected=scratch.used;
        if(state!=Building || expected>MaxTriangles-triangles ||
           left>sampleLimit()-samples) return abort();
        triangles+=expected;
        samples=sampleLimit()-left;
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
        // Same face order, comparisons, counters and budget. This path only observes
        // a complete partition, from the current dry run or a byte-exact restore.
        if(measure && parts>0u && parts<=1024u && measure->start[0]==0u) {
            bool valid=true;
            for(unsigned j=0;j<parts;++j) {
                measure->written[j]=0;
                if(measure->start[j]>expected || (j && measure->start[j]<measure->start[j-1])) valid=false;
            }
            if(valid) {
                for(unsigned j=0;j<parts;++j) {
                    unsigned const stop=j+1<parts ? measure->start[j+1] : expected;
                    unsigned const prior=writes;
                    for(unsigned k=measure->start[j];k<stop;++k) {
                        Scratch::Face const &p=scratch.faces[k];
                        raster(p.a,p.e,p.f,p.d,p.x0,p.y0,p.x1,p.y1);
                    }
                    measure->written[j]=writes-prior;
                }
                return true;
            }
        }
#endif
        for(unsigned i=0;i<expected;++i) {
            Scratch::Face const &p=scratch.faces[i];
            raster(p.a,p.e,p.f,p.d,p.x0,p.y0,p.x1,p.y1);
        }
        return true;
    }
private:
    bool processTriangle(V a,V b,V c,unsigned *remaining) {
        if(state!=Building) return false;
        if(!remaining) {
            if(triangles>=MaxTriangles) return exhausted();
            ++triangles;
        }
        if(!sane(a)||!sane(b)||!sane(c)) return abort();
        return processProjected<false>(project(a),project(b),project(c),remaining,0);
    }
    template<bool recordFace>
    bool processProjected(V a,V b,V c,unsigned *remaining,Scratch *scratch) {
        if((a.z<0&&b.z<0&&c.z<0)||(a.z>=1&&b.z>=1&&c.z>=1)) return true;
        V e=b-a,f=c-a;
        float d=e.x*f.y-f.x*e.y;
        if(std::fabs(d)<1e-6f) return true;
        const int x0=lo(a.x,b.x,c.x), y0=lo(a.y,b.y,c.y);
        const int x1=hi(a.x,b.x,c.x), y1=hi(a.y,b.y,c.y);
        if(x0>x1 || y0>y1) return true;
        unsigned count=unsigned((x1-x0+1)*(y1-y0+1));
        if(remaining) {
            if(count>*remaining) return false;
            *remaining-=count;
            if(recordFace) {
                if(scratch->used>=MaxTriangles) return abort();
                Scratch::Face &p=scratch->faces[scratch->used++];
                p.a=a; p.e=e; p.f=f; p.d=d;
                p.x0=static_cast<unsigned short>(x0); p.y0=static_cast<unsigned short>(y0);
                p.x1=static_cast<unsigned short>(x1); p.y1=static_cast<unsigned short>(y1);
            }
            return true;
        }
        if(count>sampleLimit()-samples) return exhausted();
        samples+=count;
        raster(a,e,f,d,x0,y0,x1,y1);
        return true;
    }
    void raster(V a,V e,V f,float d,int x0,int y0,int x1,int y1) {
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
        if(!scalar) {raster4(a,e,f,d,x0,y0,x1,y1);return;}
#endif
        // Two-sided opaque geometry. Both triangles may own a shared edge, nearest Z wins.
        for(int y=y0;y<=y1;++y) for(int x=x0;x<=x1;++x) {
            float dx=(float(x)+.5f)-a.x, dy=(float(y)+.5f)-a.y;
            float s=(dx*f.y-dy*f.x)/d, t=(dy*e.x-dx*e.y)/d;
            if(s<0 || t<0 || s+t>1.f) continue;
            float z=a.z+s*e.z+t*f.z;
            float &previous=depth[y*side+x];
            if(z>=0 && z<previous) {previous=z; ++writes;}
        }
    }
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
    // Browser build: the same texel arithmetic, four at a time, in the same
    // operation order. Depth words and the write count match the scalar loop.
    // Spans only skip texels that stay outside after every rounding error.
    static void edge(double slope,double value,double slack,double &from,double &to) {
        // Keep dx where slope*dx+value >= -slack.
        if(slope>0) from=(std::max)(from,(-slack-value)/slope);
        else if(slope<0) to=(std::min)(to,(-slack-value)/slope);
        else if(value< -slack) to=from-1.;
    }
    void raster4(V a,V e,V f,float d,int x0,int y0,int x1,int y1) {
        v128_t const zero=wasm_f32x4_const_splat(0.f), one=wasm_f32x4_const_splat(1.f), half=wasm_f32x4_const_splat(.5f);
        v128_t const step=wasm_i32x4_const(0,1,2,3);
        v128_t const ax=wasm_f32x4_splat(a.x), az=wasm_f32x4_splat(a.z), vd=wasm_f32x4_splat(d);
        v128_t const ex=wasm_f32x4_splat(e.x), ey=wasm_f32x4_splat(e.y), ez=wasm_f32x4_splat(e.z);
        v128_t const fx=wasm_f32x4_splat(f.x), fy=wasm_f32x4_splat(f.y), fz=wasm_f32x4_splat(f.z);
        bool const clip=x1-x0>=8;
        double const sign=d<0?-1.:1.;
        double reach=0;
        if(clip) reach=(std::max)(std::fabs(double(x0)+.5-a.x),std::fabs(double(x1)+.5-a.x))*
            (std::fabs(double(e.y))+std::fabs(double(f.y)))+std::fabs(double(d));
        for(int y=y0;y<=y1;++y) {
            float const dy=(float(y)+.5f)-a.y;
            int from=x0,to=x1;
            if(clip) {
                // 2^-20 is eight times the largest accumulated float error.
                double const slack=(reach+std::fabs(double(dy))*(std::fabs(double(e.x))+std::fabs(double(f.x))))*(1./1048576.);
                double l=double(x0)-a.x-1.,r=double(x1)-a.x+2.;
                double const s1=sign*f.y,s0=-sign*dy*f.x,t1=-sign*e.y,t0=sign*dy*e.x;
                edge(s1,s0,slack,l,r);
                edge(t1,t0,slack,l,r);
                edge(-s1-t1,sign*d-s0-t0,slack,l,r);
                if(!(l<=r)) continue;
                from=(std::max)(x0,int(std::floor(l+a.x-.5))-1);
                to=(std::min)(x1,int(std::ceil(r+a.x-.5))+1);
                if(from>to) continue;
            }
            float *const row=depth+std::size_t(y)*side;
            v128_t const vy=wasm_f32x4_splat(dy);
            v128_t const yfx=wasm_f32x4_mul(vy,fx), yex=wasm_f32x4_mul(vy,ex);
            v128_t const low=wasm_i32x4_splat(from), high=wasm_i32x4_splat(to);
            for(int x=from;x<=to;x+=4) {
                // side is at least 256, so four texels always fit in the row.
                int const base=(std::min)(x,int(side)-4);
                v128_t const ix=wasm_i32x4_add(wasm_i32x4_splat(base),step);
                v128_t const dx=wasm_f32x4_sub(wasm_f32x4_add(wasm_f32x4_convert_i32x4(ix),half),ax);
                v128_t const s=wasm_f32x4_div(wasm_f32x4_sub(wasm_f32x4_mul(dx,fy),yfx),vd);
                v128_t const t=wasm_f32x4_div(wasm_f32x4_sub(yex,wasm_f32x4_mul(dx,ey)),vd);
                v128_t const outside=wasm_v128_or(wasm_v128_or(wasm_f32x4_lt(s,zero),wasm_f32x4_lt(t,zero)),
                    wasm_f32x4_gt(wasm_f32x4_add(s,t),one));
                v128_t const z=wasm_f32x4_add(wasm_f32x4_add(az,wasm_f32x4_mul(s,ez)),wasm_f32x4_mul(t,fz));
                v128_t const old=wasm_v128_load(row+base);
                v128_t const keep=wasm_v128_andnot(wasm_v128_and(
                    wasm_v128_and(wasm_i32x4_ge(ix,low),wasm_i32x4_le(ix,high)),
                    wasm_v128_and(wasm_f32x4_ge(z,zero),wasm_f32x4_lt(z,old))),outside);
                unsigned const hits=wasm_i32x4_bitmask(keep);
                if(!hits) continue;
                wasm_v128_store(row+base,wasm_v128_bitselect(z,old,keep));
                writes+=unsigned(__builtin_popcount(hits));
            }
        }
    }
public:
    // One build only: the original loop stays selectable for comparison.
    void scalarFill(bool on) {scalar=on;}
private:
    bool scalar;
#endif
public:
    // Reference nearest-texel receiver. Outside light volume, stale frame or invalid -> lit.
    bool occluded(V p,float biasMetres=.04f) const {
        if(state!=Ready||!sane(p)||!(biasMetres>=0&&biasMetres<=1)) return false;
        V s=project(p);
        if(s.x<0||s.y<0||s.x>=side||s.y>=side||s.z<0||s.z>=1) return false;
        return s.z-biasMetres/length()>depth[int(s.y)*side+int(s.x)];
    }
private:
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
    static V point(v128_t p) {return V(wasm_f32x4_extract_lane(p,0),wasm_f32x4_extract_lane(p,1),wasm_f32x4_extract_lane(p,2));}
#endif
    static bool sane(V p) {return p.validNumbers() && p.dot(p)<1e12f;}
    float snap(float t) const {return std::floor(t*side+.5f)/side;}
    V project(V p) const {return V((u.dot(p)+offsets.x)*side,(v.dot(p)+offsets.y)*side,w.dot(p)+offsets.z);}
    static int lo(float a,float b,float c) {
        return (std::max)(0,int(std::ceil((std::min)(a,(std::min)(b,c))-.5f)));
    }
    int hi(float a,float b,float c) const {
        return (std::min)(int(side)-1,int(std::floor((std::max)(a,(std::max)(b,c))-.5f)));
    }
    bool onCard;
    State state;
    unsigned span,triangles,samples,writes;
    V u,v,w,offsets;
    unsigned side;
    float *depth;
    Tile(Tile const &);
    Tile &operator=(Tile const &);
};
// The V1 packet already carries reciprocal dimensions in its unit-axis
// lengths. Accept only supported, orthogonal frames. No extra rows or ABI.
inline unsigned spanFromViewRows(float const *rows) {
    if(!rows) return 0;
    for(unsigned scale=1;scale<=4;scale*=2) {
        float const width=float(Tile::Width*scale), length=float(Tile::Length*scale);
        V const x=V(rows[0],rows[1],rows[2])*width;
        V const y=V(rows[4],rows[5],rows[6])*width;
        V const z=V(rows[8],rows[9],rows[10])*length;
        if(std::fabs(x.dot(x)-1.f)<.01f && std::fabs(y.dot(y)-1.f)<.01f &&
           std::fabs(z.dot(z)-1.f)<.01f && std::fabs(x.dot(y))<.01f &&
           std::fabs(x.dot(z))<.01f && std::fabs(y.dot(z))<.01f)
            return scale;
    }
    return 0;
}
}
#endif
