#ifndef AKHD_SOURCE_CASTERS_H
#define AKHD_SOURCE_CASTERS_H
// Include from clientGame after FirstClientGame.h. Call on scene thread, outdoors only.
#include "DirectionalTile.h"
#include <vector>
#include <new>
#include <functional>
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
#include <cstdio>
#include <cstring>
#include <xmmintrin.h>
#include "clientGraphics/Graphics.h"
#include "sharedFoundation/ConfigFile.h"
#endif
#include <string.h>
#if defined(AKHD_MOCK_SCENE) && !defined(AKHD_MOCK_LARGE)
#define AKHD_MOCK_LARGE false
#endif
#ifndef AKHD_MOCK_SCENE
#include "clientGame/ClientWorld.h"
#include "clientGraphics/ShaderPrimitiveSetTemplate.h"
#include "clientGraphics/ShaderTemplate.h"
#include "clientObject/DetailAppearance.h"
#include "clientObject/ComponentAppearance.h"
#include "sharedObject/ObjectList.h"
#include "clientObject/MeshAppearance.h"
#include "clientObject/MeshAppearanceTemplate.h"
#include "sharedMath/IndexedTriangleList.h"
#include "sharedMath/Sphere.h"
#include "sharedMath/Transform.h"
#include "sharedMath/Vector.h"
#include "sharedObject/Appearance.h"
#include "sharedObject/Object.h"
#include "sharedObject/World.h"
#if defined(__EMSCRIPTEN__)
#include "clientGraphics/Shader.h"
#include "clientGraphics/ShaderPrimitiveSet.h"
#include "sharedFoundation/ConfigFile.h"
#include "sharedObject/CellProperty.h"
#endif
#endif

class StaticShader;
namespace AkShadow {
inline V vec(Vector const &p) {return V(p.x,p.y,p.z);}
inline V world(Transform const &tr, Vector const &scale, Vector const &p) {
    return vec(tr.rotateTranslate_l2p(Vector(p.x*scale.x,p.y*scale.y,p.z*scale.z)));
}
// Reuse exact dry-run sample bounds. A zero-cost triangle cannot write a
// texel. Retain whole-mesh admission for every potentially writing triangle.
struct Coverage {
    unsigned char bits[(Tile::MaxTriangles+7)/8];
    unsigned recorded,accepted,cursor;
    bool replay;
    void begin() {recorded=accepted=cursor=0; replay=false;}
    void record(bool draws) {
        unsigned const byte=recorded>>3, bit=recorded&7;
        if(!bit) bits[byte]=0;
        if(draws) {
            bits[byte]|=static_cast<unsigned char>(1u<<bit);
            ++accepted;
        }
        ++recorded;
    }
    bool next() {
        unsigned const i=cursor++;
        return (bits[i>>3]&(1u<<(i&7)))!=0;
    }
};
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
// Opt-in x64 scene-thread experiment, included in AkShadow before Admission.
// Only collision values and projected faces survive. A fresh tile is mandatory.
struct Projection41 {
    enum { Slots=256, KeyBytes=4194304 };
    struct Signature {
        unsigned side,span,fp;
        float rows[12];
    };
    struct Block {
        unsigned offset,bytes,raw,first,count,samples,misses,hits,partStart,partCount;
    };
    struct Bank {
        Signature signature;
        unsigned char key[KeyBytes];
        Block block[Slots];
        unsigned starts[Tile::MaxTriangles];
        Tile::Scratch::Face faces[Tile::MaxTriangles];
    };
    struct Pair { Bank bank[2]; };
    struct Owner {
        Pair *pair;
        unsigned frame,front;
        bool published;
        Owner():pair(0),frame(0),front(0),published(false) {
            void *storage=std::malloc(sizeof(Pair));
            if(storage) pair=new(storage) Pair;
        }
        ~Owner() {
            if(pair) {
                pair->~Pair();
                std::free(pair);
            }
        }
    private:
        Owner(Owner const &);
        Owner &operator=(Owner const &);
    };
    Owner *owner;
    Bank *dst;
    Bank const *src;
    unsigned frame,bytes,charged,faces,index,cursor,asked,matched,avoided,cutUsed,parts;
    bool valid;
    static void bind(Tile const &t,Signature &s) {
        s.side=t.side; s.span=t.span;
        // x64 floating point control, excluding sticky exception flags.
        s.fp=_mm_getcsr()&0xffc0u;
        V const a[4]={t.u,t.v,t.w,t.offsets};
        for(unsigned k=0;k<4;++k) {
            s.rows[3*k]=a[k].x;
            s.rows[3*k+1]=a[k].y;
            s.rows[3*k+2]=a[k].z;
        }
    }
    explicit Projection41(Tile const &tile,bool active):
        owner(0),dst(0),src(0),frame(0),bytes(0),charged(0),faces(0),
        index(0),cursor(0),asked(0),matched(0),avoided(0),cutUsed(0),parts(0),valid(false) {
        static_assert(sizeof(Vector)==3*sizeof(float),"require packed xyz");
        static_assert(sizeof(Signature)==60,"signature must not have padding");
        static_assert(sizeof(Pair)<=15u*1024u*1024u,"bounded memory");
        static bool const enabled=ConfigFile::getKeyBool("NextGen/PostProcessing","sceneExactProjection41",false);
        if(!active || !enabled) return;
        static Owner store;
        if(!store.pair) return;
        owner=&store;
        frame=static_cast<unsigned>(Graphics::getFrameNumber());
        dst=&store.pair->bank[1u-store.front];
        bind(tile,dst->signature);
        Bank const &last=store.pair->bank[store.front];
        if(store.published && frame>store.frame && frame-store.frame==1u &&
            std::memcmp(&last.signature,&dst->signature,sizeof(Signature))==0) src=&last;
        store.published=false;
        std::memset(dst->block,0,sizeof(dst->block));
    }
    void put(void const *p,std::size_t len) {
        if(!valid) return;
        if(len>KeyBytes-charged || len>KeyBytes-cursor) {valid=false;return;}
        std::memcpy(dst->key+cursor,p,len);
        cursor+=static_cast<unsigned>(len);
        charged+=static_cast<unsigned>(len);
    }
    template<class Values> void append(unsigned tag,Values const &v) {
        if(!valid) return;
        if(v.size()>KeyBytes/sizeof(v[0])) {valid=false;return;}
        unsigned const header[]={tag,static_cast<unsigned>(sizeof(v[0])),static_cast<unsigned>(v.size())};
        put(header,sizeof(header));
        if(!v.empty()) put(&v[0],sizeof(v[0])*v.size());
    }
    void begin(std::size_t slot,Transform const &tr,Vector const &scale,unsigned n) {
        parts=n;
        valid=dst && slot<Slots && charged<KeyBytes && n<=1024 && n<=Tile::MaxTriangles-cutUsed;
        if(!valid) return;
        index=static_cast<unsigned>(slot);
        cursor=bytes;
        auto const &m=tr.getMatrix();
        float values[15];
        for(int i=0;i<3;++i) for(int j=0;j<4;++j) values[4*i+j]=m[i][j];
        values[12]=scale.x; values[13]=scale.y; values[14]=scale.z;
        put(values,sizeof(values));
    }
    bool restore(unsigned raw,unsigned &checks,unsigned &remaining,Tile::Scratch &s,Tile::Audit41 &audit) {
        if(!valid || !src || !raw || raw>checks || cursor<=bytes) return false;
        Block const &old=src->block[index];
        if(old.raw!=raw || old.samples>remaining || old.bytes!=cursor-bytes ||
           old.partCount!=parts || old.partStart>Tile::MaxTriangles-parts ||
           old.hits+old.misses!=3u*raw || !parts || old.bytes>KeyBytes ||
           old.offset>KeyBytes-old.bytes || old.count>Tile::MaxTriangles ||
           old.first>Tile::MaxTriangles-old.count) return false;
        if(std::memcmp(src->key+old.offset,dst->key+bytes,old.bytes)) return false;
        unsigned const *const limits=src->starts+old.partStart;
        if(limits[0]!=0) return false;
        for(unsigned j=0;j<parts;++j)
            if(limits[j]>old.count || (j && limits[j]<limits[j-1])) return false;
        std::memcpy(audit.start,limits,parts*sizeof(unsigned));
        // Preserve the counterfactual cold path's decisions, including zero bounds.
        checks-=raw;
        remaining-=old.samples;
        if(old.count) std::memcpy(s.faces,src->faces+old.first,old.count*sizeof(s.faces[0]));
        s.used=old.count;
        // Existing caster-reuse.tsv counters describe logical work, including hits.
        s.misses=old.misses;
        s.hits=old.hits;
        ++matched;
        avoided+=raw;
        return true;
    }
    void save(unsigned raw,unsigned samples,Tile::Scratch const &s,Tile::Audit41 const &audit) {
        if(!valid || !raw || cursor<=bytes || s.used>Tile::MaxTriangles-faces) return;
        if(!parts || parts>Tile::MaxTriangles-cutUsed || s.misses+s.hits!=3u*raw) return;
        std::memcpy(dst->starts+cutUsed,audit.start,parts*sizeof(unsigned));
        Block const b={bytes,cursor-bytes,raw,faces,s.used,samples,s.misses,s.hits,cutUsed,parts};
        cutUsed+=parts;
        dst->block[index]=b;
        if(s.used) std::memcpy(dst->faces+faces,s.faces,s.used*sizeof(s.faces[0]));
        faces+=s.used;
        bytes=cursor;
    }
    void publish(Tile const &tile) {
        if(!owner || tile.status()!=Tile::Building || !tile.fragments()) return;
        owner->front=1u-owner->front;
        owner->frame=frame;
        owner->published=true;
    }
};
#endif
struct Admission {
    unsigned triangles, samples;
    unsigned *checks;
    Coverage *coverage;
    Tile::Scratch *scratch;
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
    Projection41 *record41;
    Tile::Audit41 *audit41;
#endif
};
// Only the prioritized, compact scene-thread path can request storage.
// One bounded attempt, no frame allocations and no scene object references.
struct ProjectionStats {
    unsigned active,allocationFallback,projectedVertices,vertexHits,committedFaces,fallbackMeshes;
};
class ProjectionStorage {
public:
    ProjectionStorage():data(0) {
        void *const storage=std::malloc(sizeof(Tile::Scratch));
        if(storage) data=new(storage) Tile::Scratch;
    }
    ~ProjectionStorage() {
        if(data) data->~Scratch();
        std::free(data);
    }
    Tile::Scratch *data;
private:
    ProjectionStorage(ProjectionStorage const &);
    ProjectionStorage &operator=(ProjectionStorage const &);
};
template<typename Vertices>
inline bool projectedVertex(Tile &tile,Tile::Scratch &scratch,Transform const &tr,Vector const &scale,
                            Vertices const &points,std::size_t index,V &out) {
    Tile::Scratch::Entry &entry=scratch.vertex[index&(Tile::Scratch::Slots-1)];
    if(entry.epoch!=scratch.epoch || entry.index!=index) {
        if(!tile.checkedProjection(world(tr,scale,points[index]),entry.value)) return false;
        entry.index=index;
        entry.epoch=scratch.epoch;
        ++scratch.misses;
    } else ++scratch.hits;
    out=entry.value; // Copy before another index can replace the same slot.
    return true;
}
template<typename Vertices, typename Indices>
inline bool submitIndices(Tile &tile, Transform const &tr, Vector const &scale, Vertices const &p, Indices const &ix, Admission *plan) {
    if(ix.size()%3) return tile.abort();
    bool const replay=plan && plan->coverage && plan->coverage->replay;
    if(replay) {
        if(ix.size()/3>plan->coverage->recorded-plan->coverage->cursor) return tile.abort();
    } else if(plan) {
        if(ix.size()/3>plan->triangles) {plan->triangles=0; return false;}
        plan->triangles-=static_cast<unsigned>(ix.size()/3);
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
        if(!plan->checks && plan->record41) plan->record41->append(2u,ix);
#endif
        if(!plan->checks) return true; // count all parts before projecting any
    } else if(ix.size()/3>Tile::MaxTriangles-tile.submitted()) return tile.exhausted();

    if(plan && plan->scratch) {
        // Keep the original dry run and replay loops branch-free for fallback.
        Tile::Scratch &scratch=*plan->scratch;
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
        static_assert(sizeof(p[0])==3*sizeof(float),"packed points");
        if(tile.wide() && !p.empty() && !ix.empty() && ix.size()/3<=*plan->checks &&
           tile.projectAll(&p[0].x,p.size(),tr.getMatrix(),vec(scale),scratch))
            return tile.stageAll(&ix[0],ix.size()/3,p.size(),*plan->checks,plan->samples,scratch);
#endif
        for(std::size_t j=0;j<ix.size();j+=3) {
            std::size_t const a=ix[j],b=ix[j+1],c=ix[j+2];
            if(a>=p.size()||b>=p.size()||c>=p.size()) return tile.abort();
            if(!*plan->checks) return false;
            --*plan->checks;
            V u,v,w;
            if(!projectedVertex(tile,scratch,tr,scale,p,a,u) ||
               !projectedVertex(tile,scratch,tr,scale,p,b,v) ||
               !projectedVertex(tile,scratch,tr,scale,p,c,w) ||
               !tile.stageProjected(u,v,w,plan->samples,scratch)) return false;
        }
        return true;
    }
    for(std::size_t j=0;j<ix.size();j+=3) {
        if(replay && !plan->coverage->next()) continue;
        std::size_t a=ix[j],b=ix[j+1],c=ix[j+2];
        if(a>=p.size()||b>=p.size()||c>=p.size()) return tile.abort();
        if(plan && !replay) {
            unsigned const prior=plan->samples;
            if(!*plan->checks) return false;
            --*plan->checks;
            if(!tile.fits(world(tr,scale,p[a]),world(tr,scale,p[b]),world(tr,scale,p[c]),plan->samples)) return false;
            if(plan->coverage) plan->coverage->record(plan->samples<prior);
        } else if(!tile.triangle(world(tr,scale,p[a]),world(tr,scale,p[b]),world(tr,scale,p[c]))) return false;
    }
    return true;
}
struct Counts {
    unsigned visited,components,missingLod,meshes,nearby,opaque,baked,empty,casters,bucketed;
    unsigned triangleSkips,sampleSkips,workSkips,zeroSampleFaces;
    unsigned fixtureInputs,fixtureCandidates,fixtureCasters,fixtureTriangles,fixtureWrites;
};
// The plan is stack-local to buildWorldTile. No scene pointer survives the frame.
struct Candidate {
    Object const *object;
    MeshAppearance const *mesh;
    MeshAppearanceTemplate const *appearance;
    ShaderPrimitiveSetTemplate const *set;
    V center;
    float radius,range,distance2;
    bool fixture;
};
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
// Caster telemetry. Included inside AkShadow after Candidate is defined.
// Enabled only in the explicit Windows x64 telemetry permutation.
struct CasterProbe41 {
    enum { Rows=256, Parts=512, Windows=128 };
    enum Event { Tail, Oversize, Ineligible, Work, Budget, EmptyBounds, FaceLimit, Raster };
    struct Result { Event event; unsigned faces,writes; };
    Result result[Rows];
    int first[Rows];
    unsigned collected,partFaces[Parts],partWrites[Parts];
    void capture(std::size_t i,Tile::Audit41 const &audit,unsigned submitted,int n) {
        if(!on || i>=Rows || n<0 || unsigned(n)>Parts-collected) return;
        first[i]=int(collected);
        for(int j=0;j<n;++j) {
            unsigned const stop=j+1<n ? audit.start[j+1] : submitted;
            partFaces[collected]=stop-audit.start[j];
            partWrites[collected++]=audit.written[j];
        }
    }
    unsigned frame;
    bool on;
    static unsigned &used() {static unsigned n=0;return n;}
    static char const *text(char const *s) {
        if(!s || !*s || std::strpbrk(s,"\r\n\t") || std::strlen(s)>=160u) return "?";
        return s;
    }
    explicit CasterProbe41(bool active):collected(0),frame(0),on(false) {
        static bool const enable=ConfigFile::getKeyBool("NextGen/PostProcessing","sceneCasterProbe41",false);
        if(!active || !enable || used()>=Windows) return;
        frame=static_cast<unsigned>(Graphics::getFrameNumber());
        if(!frame || frame%31u) return;
        on=true;
        for(unsigned i=0;i<Rows;++i) {first[i]=-1;mark(i,Tail);}
    }
    void mark(std::size_t i, Event why, unsigned faces=0, unsigned writes=0) {
        if(!on || i>=Rows) return;
        Result const r={why,faces,writes};
        result[i]=r;
    }
    void finish(std::vector<Candidate> const &objects,unsigned checksLeft,Tile const &tile,Projection41 const &memo) const {
        if(!on || !tile.fragments() || tile.status()!=Tile::Building || used()>=Windows) return;
        ++used();
        static bool started=false;
        FILE *out=std::fopen("caster-probe41.tsv",started?"a":"w");
        if(!out) return;
        started=true;
        unsigned const total=static_cast<unsigned>(objects.size());
        unsigned lines=0,missing=0;
        std::fprintf(out,"B\t%u\t%u\t%u\t%u\t%u\t%u\t%u\n",frame,total,checksLeft,
            tile.submitted(),tile.tested(),tile.fragments(),tile.size());
        // Full tile fingerprint at supported sizes. Logging is never used for timing.
        unsigned const words=tile.size()<=1024u ? tile.size()*tile.size() : 0u;
        unsigned signature=2166136261u;
        for(unsigned i=0;i<words;++i) {
            unsigned word=0;
            std::memcpy(&word,tile.depth+i,sizeof(word));
            signature=(signature^word)*16777619u;
        }
        std::fprintf(out,"T\t%u\t%u\t%u\t%u\t%u\t%u\t%u\t%u\t%u\t%u\t%u\t%08x\n",
            frame,unsigned(memo.dst!=0),unsigned(memo.src!=0),memo.asked,memo.matched,memo.avoided,
            memo.charged,memo.bytes,memo.faces,memo.cutUsed,words,signature);
        for(unsigned i=0;i<total && i<Rows;++i) {
            Candidate const &c=objects[i];
            Result const &r=result[i];
            int const n=c.set->getNumberOfShaderPrimitiveTemplates();
            std::fprintf(out,"M\t%u\t%u\t%d\t%d\t%u\t%u\t%d\t%.6f\t%.6f\t%.6f\t%s\n",
                frame,i,int(c.fixture),int(r.event),r.faces,r.writes,n,
                c.center.x,c.center.y,c.center.z,text(c.appearance->getName()));
            if(n<0 || n>1024) {++missing;continue;}
            for(int j=0;j<n;++j) {
                if(lines==Parts) {missing+=static_cast<unsigned>(n-j);break;}
                auto const &part=c.set->getShaderPrimitiveTemplate(j);
                ShaderTemplate const *s=part.getShaderTemplate();
                bool const casts=s && s->castsShadows(), solid=s && s->isOpaqueSolid();
                bool const baked=s && s->containsPrecalculatedVertexLighting();
                IndexedTriangleList const *cpu=s && casts && solid && !baked ? part.getCollisionIndexedTriangleList() : 0;
                unsigned refs=0;
                if(cpu) {
                    refs=static_cast<unsigned>(cpu->getIndices().size());
                    if(!refs) for(int k=0;k<9;++k) {
                        auto const *ix=part.getCollisionBucketIndices(k);
                        if(ix) refs+=static_cast<unsigned>(ix->size());
                    }
                }
                // -1 means ineligible or null. Never imply CPU data was missing there.
                int const available=casts && solid && !baked ? int(cpu!=0) : -1;
                int const p=first[i]<0 || unsigned(first[i]+j)>=collected ? -1 : first[i]+j;
                int const f41=r.event==Raster ? (p<0?-1:int(partFaces[p])) : 0;
                int const w41=r.event==Raster ? (p<0?-1:int(partWrites[p])) : 0;
                std::fprintf(out,"P\t%u\t%u\t%d\t%d\t%d\t%d\t%d\t%u\t%d\t%d\t%s\n",
                    frame,i,j,int(casts),int(solid),int(baked),available,refs,f41,w41,
                    s ? text(s->getName().getString()) : "?");
                ++lines;
            }
        }
        // Drop this period in the reader on overflow, a partial line, or no closing record.
        std::fprintf(out,"E\t%u\t%u\t%u\t%u\n",frame,lines,missing,total>Rows?total-Rows:0u);
        std::fclose(out);
    }
};
#endif
struct NearFirst {
    bool operator()(Candidate const &a,Candidate const &b) const {
        if(a.range!=b.range) return a.range<b.range;
        if(a.distance2!=b.distance2) return a.distance2<b.distance2;
        if(a.center.x!=b.center.x) return a.center.x<b.center.x;
        if(a.center.y!=b.center.y) return a.center.y<b.center.y;
        if(a.center.z!=b.center.z) return a.center.z<b.center.z;
        if(a.radius!=b.radius) return a.radius>b.radius;
        if(a.object->getNetworkId()!=b.object->getNetworkId())
            return a.object->getNetworkId()<b.object->getNetworkId();
        // Some standalone scenery has no network id. Use placement and
        // asset identity rather than pointers or insertion order for ties.
        char const *an=a.appearance->getName(), *bn=b.appearance->getName();
        int const name=strcmp(an?an:"",bn?bn:"");
        if(name) return name<0;
        Vector const &sa=a.mesh->getScale(), &sb=b.mesh->getScale();
        if(sa.x!=sb.x) return sa.x<sb.x;
        if(sa.y!=sb.y) return sa.y<sb.y;
        if(sa.z!=sb.z) return sa.z<sb.z;
        auto const &ma=a.object->getTransform_o2w().getMatrix();
        auto const &mb=b.object->getTransform_o2w().getMatrix();
        for(int i=0;i!=3;++i) for(int j=0;j!=4;++j)
            if(ma[i][j]!=mb[i][j]) return ma[i][j]<mb[i][j];
        return false;
    }
};
// Most things in the world lists are far outside the box or inside a building, and stay so. They are not looked at
// again for a few pictures. How long is safe follows from the distance: the box turns with the view and moves with
// the eye, so a thing that does not move itself rests only while no eye position can have brought the box to it.
// A thing that does move gets Own metres; it is looked at again after at most `pictures` pictures in any case.
struct Rest {
    enum { Own=12 };
    struct Entry { Object const *object; unsigned until; double travel; };
    std::vector<Entry> entries[3];
    V eye;
    double travel;   // metres the eye has moved since the start, summed up
    unsigned picture,pictures,span;
    float slack;     // of the object being looked at: metres until the box can reach it. Below 0: look again next time
    Rest():travel(0),picture(0),pictures(0),span(0),slack(-1.f) {}
    void begin(V now,unsigned scale,unsigned length) {
        V const step=now-eye;
        double const moved=::sqrt(double(step.dot(step)));
        if(!picture || scale!=span || length!=pictures || !(moved<1.e4)) for(int l=0;l<3;++l) entries[l].clear();
        else travel+=moved;
        eye=now; span=scale; pictures=length; ++picture;
    }
    bool resting(int list,int index,Object const *object) const {
        std::vector<Entry> const &e=entries[list];
        if(std::size_t(index)>=e.size()) return false;
        Entry const &x=e[std::size_t(index)];
        return x.object==object && int(x.until-picture)>0 && travel<=x.travel;
    }
    void looked(int list,int index,Object const *object) {
        std::vector<Entry> &e=entries[list];
        if(std::size_t(index)>=e.size()) e.resize(std::size_t(index)+1,Entry());
        Entry &x=e[std::size_t(index)];
        // The first rests differ in length, so that not all come back in the same picture.
        bool const first=x.object!=object;
        x.object=object;
        x.until=slack>0.f ? picture+(first ? 1u+unsigned(index)%pictures : pictures) : picture;
        x.travel=travel+slack;
    }
    // Same box as Tile::overlaps, which adds the radius on each axis: corner distance, any direction of view and sun.
    void mesh(V center,float radius) {
        V const d=center-eye;
        float const reach=float(span)*(16.f+52.5f)+1.f+1.7321f*radius+float(Own);
        float const left=static_cast<float>(::sqrt(static_cast<double>(d.dot(d))))-reach;
        if(!(left>=slack)) slack=left;
    }
};
struct Selection {
    V receiver;
    std::vector<Candidate> candidates;
    Rest *rest;
    Selection():rest(0) {}
};
// With outline shadows switched on, objects already darken the ground. The map then
// keeps only the parts ShadowVolume refuses (more than 65536 generated indices).
inline bool &outlinesDrawn() {static bool on=false;return on;}
// ShadowVolume.cpp reads the same key. With it on, no part is refused, and the map must not darken a second time.
inline bool outlinesLarge() {
#ifndef AKHD_MOCK_SCENE
    static bool const on=ConfigFile::getKeyBool("ClientObject","outlineLargeParts",false);
    return on;
#else
    return AKHD_MOCK_LARGE;
#endif
}
template<typename Part>
inline bool outlineCovers(Part const &part,IndexedTriangleList const &tris) {
    if(!outlinesDrawn()) return false;
    if(outlinesLarge()) return true;
    std::size_t n=tris.getIndices().size();
    if(!n) for(int bucket=0;bucket<9;++bucket)
        if(auto const *indices=part.getCollisionBucketIndices(bucket)) n+=indices->size();
    return n*6<=65536;
}
inline bool submitMesh(Tile &tile,Transform const &tr,Vector const &scale,ShaderPrimitiveSetTemplate const *set,
                       Counts &counts,Admission *plan) {
    unsigned const before=tile.submitted();
    int n=set->getNumberOfShaderPrimitiveTemplates();
    if(n<0 || n>1024) return tile.exhausted();
    for(int i=0;i<n;++i) {
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
        if(plan && plan->scratch && plan->audit41) plan->audit41->start[i]=plan->scratch->used;
#endif
        auto const &part=set->getShaderPrimitiveTemplate(i);
        ShaderTemplate const *shader=part.getShaderTemplate();
        if(!shader || !shader->castsShadows() || !shader->isOpaqueSolid()) continue;
        ++counts.opaque;
        if(shader->containsPrecalculatedVertexLighting()) {++counts.baked;continue;}
        IndexedTriangleList const *tris=part.getCollisionIndexedTriangleList();
        if(!tris) {++counts.empty;continue;}
        if(outlineCovers(part,*tris)) continue;
        if(plan && plan->scratch) plan->scratch->beginPart();
        auto const &p=tris->getVertices();
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
        if(plan && !plan->checks && plan->record41) plan->record41->append(4u*unsigned(i)+1u,p);
#endif
        auto const &ix=tris->getIndices();
        if(!ix.empty()) {
            if(!submitIndices(tile,tr,scale,p,ix,plan)) return false;
            continue;
        }
        // Primitives above 64 faces store their only surviving indices in
        // nine direction buckets. Upward-only data would miss walls and eaves.
        bool found=false;
        for(int bucket=0;bucket<9;++bucket) {
            auto const *indices=part.getCollisionBucketIndices(bucket);
            if(!indices || indices->empty()) continue;
            found=true;
            if(!submitIndices(tile,tr,scale,p,*indices,plan)) return false;
        }
        if(found) ++counts.bucketed;
        else ++counts.empty;
    }
    if(before!=tile.submitted()) ++counts.casters;
    return true;
}

inline bool submitObject(Tile &tile, Object const *obj, Counts &counts, int nesting, Selection *selection, bool fixture=false) {
    if(++counts.visited>16384 || nesting>5) return tile.exhausted();
    Rest *const rest=selection ? selection->rest : 0;
    if(!obj || !obj->isInWorld() || !obj->isActive() || !obj->isInWorldCell()) return true;
    Appearance const *ap=obj->getAppearance();
    if(!ap) return true;
    // Avoid DetailAppearance::isLoaded(), which instantiates level 0. The active LOD
    // has a non-null appearance by DetailAppearance::alter()'s invariant.
    if(DetailAppearance const *detail=ap->asDetailAppearance()) {
        int level=detail->getCurrentDetailLevel();
        if(level<0 || level>=detail->getDetailLevelCount()) {++counts.missingLod;if(rest) rest->slack=-1.f;return true;}
        ap=detail->getAppearance(level);
    }
    // ComponentAppearance::setOwner attaches child objects with local transforms.
    // Query their actual world transform instead of the parent's stale draw transform.
    if(ap && ap->asComponentAppearance()) {
        ++counts.components;
        ObjectList const &parts=ap->asComponentAppearance()->getObjectList();
        int const count=parts.getNumberOfObjects();
        for(int child=0;child<count;++child)
            if(!submitObject(tile,parts.getObject(child),counts,nesting+1,selection,fixture)) return false;
        return true;
    }
    MeshAppearance const *mesh=dynamic_cast<MeshAppearance const *>(ap);
    if(!mesh) return true;
    if(!mesh->isLoaded()) {if(rest) rest->slack=-1.f;return true;}
    ++counts.meshes;
    Vector const &scale=mesh->getScale();
    Transform const &tr=obj->getTransform_o2w(); // Appearance transform may be stale offscreen.
    V center=world(tr,scale,mesh->getSphere().getCenter());
    float size=(std::max)(std::fabs(scale.x),(std::max)(std::fabs(scale.y),std::fabs(scale.z)));
    float radius=size*mesh->getSphere().getRadius();
    if(!center.validNumbers() || !isFiniteValue(radius) || radius<0.f) return tile.abort();
    if(rest) rest->mesh(center,radius);
    if(!tile.overlaps(center,radius)) return true;
    ++counts.nearby;
    MeshAppearanceTemplate const *mt=dynamic_cast<MeshAppearanceTemplate const *>(mesh->getAppearanceTemplate());
    if(!mt || !mt->isLoaded()) return true;
    ShaderPrimitiveSetTemplate const *set=mt->getShaderPrimitiveSetTemplate();
    if(!set) return true;
    if(!selection) return submitMesh(tile,tr,scale,set,counts,0);
    V const delta=center-selection->receiver;
    float const distance2=delta.dot(delta);
    if(!isFiniteValue(distance2) || !vec(scale).validNumbers()) return tile.abort();
    auto const &matrix=tr.getMatrix();
    for(int i=0;i!=3;++i) for(int j=0;j!=4;++j)
        if(!isFiniteValue(matrix[i][j])) return tile.abort();
    float const range=(std::max)(0.f,static_cast<float>(::sqrt(static_cast<double>(distance2)))-radius);
    if(fixture) {
        // Components can also appear as attached children. Enroll a mesh only once.
        for(std::size_t i=0;i<selection->candidates.size();++i)
            if(selection->candidates[i].object==obj) return true;
        ++counts.fixtureCandidates;
    }
    Candidate const candidate={obj,mesh,mt,set,center,radius,range,distance2,fixture};
    selection->candidates.push_back(candidate);
    return true;
}
// Every part the software map would draw, as the buffers it was drawn with in the world.
// Same casting rule per part as submitMesh. No triangle or texel budget: the card has none.
#if defined(__EMSCRIPTEN__) && !defined(AKHD_MOCK_SCENE)
// Off by default. In the original no part with holes in its picture casts: leaves, fences, nets, grates.
// The renderer looks at the picture; it leaves out what is see-through instead of cut out.
// 1: pictures with hard edges. 2: also soft-edged ones, which most leaves use; there half and more of the alpha counts.
inline int cutOutMode() {
    static int const mode=ConfigFile::getKeyInt("NextGen/PostProcessing","webShadowCutouts",0);
    return mode;
}
inline StaticShader const *cutOut(Candidate const &c,int part) {
    if(cutOutMode()<=0) return 0;
    ShaderPrimitiveSet const *set=c.mesh->getShaderPrimitiveSet();
    if(!set || part>=set->getNumberOfShaders()) return 0;
    Shader const *shader=set->getShader(part);
    return shader ? shader->getStaticShader() : 0;
}
#elif !defined(AKHD_MOCK_CUT)
inline int cutOutMode() {return 0;}
inline StaticShader const *cutOut(Candidate const &,int) {return 0;}
#endif
template<typename Out>
inline void cardParts(Tile const &tile,Candidate const &c,Counts &counts,Out &out) {
    int const n=c.set->getNumberOfShaderPrimitiveTemplates();
    if(n<0 || n>1024) return;
    std::size_t const before=out.size();
    typename Out::value_type item;
    tile.modelRows(c.object->getTransform_o2w().getMatrix(),vec(c.mesh->getScale()),item.rows);
    for(int i=0;i<n;++i) {
        auto const &part=c.set->getShaderPrimitiveTemplate(i);
        ShaderTemplate const *shader=part.getShaderTemplate();
        if(!shader) continue;
        item.cut=0;
        if(!shader->isOpaqueSolid()) {
            item.cut=cutOut(c,i);
            item.blended=cutOutMode()>1;
            if(!item.cut || shader->containsPrecalculatedVertexLighting() || !part.getVertexBuffer() || !part.getIndexBuffer()) continue;
            item.vertices=part.getVertexBuffer();
            item.indices=part.getIndexBuffer();
            out.push_back(item);
            continue;
        }
        if(!shader->castsShadows()) continue;
        ++counts.opaque;
        if(shader->containsPrecalculatedVertexLighting()) {++counts.baked;continue;}
        IndexedTriangleList const *tris=part.getCollisionIndexedTriangleList();
        if(!tris || !part.getVertexBuffer() || !part.getIndexBuffer()) {++counts.empty;continue;}
        if(outlineCovers(part,*tris)) continue;
        item.vertices=part.getVertexBuffer();
        item.indices=part.getIndexBuffer();
        out.push_back(item);
    }
    if(before!=out.size()) ++counts.casters;
}
struct CardOrder {
    // Copies of one mesh together, so its buffers are bound once.
    template<typename T> bool operator()(T const &a,T const &b) const {
        if((a.cut!=0)!=(b.cut!=0)) return !a.cut; // one change of program
        if(a.indices!=b.indices) return std::less<void const *>()(a.indices,b.indices);
        if(a.vertices!=b.vertices) return std::less<void const *>()(a.vertices,b.vertices);
        return memcmp(a.rows,b.rows,sizeof(a.rows))<0;
    }
};
inline bool rasterNear(Tile &tile,Selection &selection,Counts &counts,bool compact=false,bool reuse=false,ProjectionStats *stats=0) {
    Tile::Scratch *scratch=0;
    if(compact && reuse && !selection.candidates.empty()) {
        static ProjectionStorage storage;
        scratch=storage.data;
        if(stats) {
            stats->active=scratch?1u:0u;
            stats->allocationFallback=scratch?0u:1u;
        }
    }
#if defined(__EMSCRIPTEN__) && defined(__wasm_simd128__)
    static Coverage coverage; // 32 KB here, too much for the scene thread's stack
#else
    Coverage coverage={};
#endif
    std::vector<Candidate> &objects=selection.candidates;
    std::sort(objects.begin(),objects.end(),NearFirst());
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
    Projection41 memo41(tile,scratch!=0);
    CasterProbe41 probe41(scratch!=0);
    Tile::Audit41 ledger41;
#endif
    // Limit speculative work too. A rejected full-screen caster may contain
    // many thousands of triangles. Never let repeated rejects multiply cost.
    unsigned checks=unsigned(Tile::MaxTriangles)*2u, parts=Tile::MaxTriangles;
    for(std::size_t i=0;i<objects.size();++i) {
        if(!checks || tile.submitted()==Tile::MaxTriangles || tile.tested()==tile.sampleLimit()) {
            counts.workSkips+=static_cast<unsigned>(objects.size()-i);
            break;
        }
        Candidate const &c=objects[i];
        int const n=c.set->getNumberOfShaderPrimitiveTemplates();
        if(n<0 || n>1024) return tile.exhausted();
        if(static_cast<unsigned>(n)>parts) {
            counts.workSkips+=static_cast<unsigned>(objects.size()-i);
            break;
        }
        parts-=static_cast<unsigned>(n);
        Transform const &tr=c.object->getTransform_o2w();
        Vector const &scale=c.mesh->getScale();
        // Whole meshes only, including every directional bucket. Rejecting
        // an oversized near mesh still allows smaller farther meshes to fit.
        unsigned const available=Tile::MaxTriangles-tile.submitted();
        unsigned const maximum=compact ? static_cast<unsigned>(Tile::MaxTriangles) : available;
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
        Admission plan={maximum,tile.sampleLimit()-tile.tested(),0,0,0,0,0};
        if(memo41.dst) {
            memo41.begin(i,tr,scale,unsigned(n));
            if(memo41.valid) plan.record41=&memo41;
        }
#else
        Admission plan={maximum,tile.sampleLimit()-tile.tested(),0,0,0};
#endif
        if(!submitMesh(tile,tr,scale,c.set,counts,&plan)) {
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
            probe41.mark(i,CasterProbe41::Oversize);
#endif
            if(tile.status()!=Tile::Building) return false;
            ++counts.triangleSkips;
            continue;
        }
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
        if(plan.triangles==maximum) probe41.mark(i,CasterProbe41::Ineligible);
        unsigned const raw41=maximum-plan.triangles,samples41=plan.samples;
        plan.record41=0;
        if((memo41.dst && memo41.valid) || probe41.on) plan.audit41=&ledger41;
#endif
        if(plan.triangles==maximum) continue;
        if(compact) {
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
            if(maximum-plan.triangles>checks) probe41.mark(i,CasterProbe41::Work);
#endif
            if(maximum-plan.triangles>checks) {++counts.workSkips;continue;}
            if(scratch) {
                scratch->used=0;
                scratch->hits=scratch->misses=0;
                plan.scratch=scratch;
            } else {
                coverage.begin();
                plan.coverage=&coverage;
            }
        }
        Counts ignored={};
        plan.triangles=maximum;
        plan.checks=&checks;
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
        if(scratch) ++memo41.asked;
        bool const hit41=scratch && memo41.dst && memo41.restore(raw41,checks,plan.samples,*scratch,ledger41);
        if(hit41) plan.triangles=maximum-raw41;
        bool const fitsMesh=hit41 || submitMesh(tile,tr,scale,c.set,ignored,&plan);
#else
        bool const fitsMesh=submitMesh(tile,tr,scale,c.set,ignored,&plan);
#endif
        if(stats) {
            if(scratch) {
                stats->projectedVertices+=scratch->misses;
                stats->vertexHits+=scratch->hits;
            } else ++stats->fallbackMeshes;
        }
        if(!fitsMesh) {
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
            probe41.mark(i,checks?CasterProbe41::Budget:CasterProbe41::Work);
#endif
            if(tile.status()!=Tile::Building) return false;
            if(!checks) ++counts.workSkips;
            else ++counts.sampleSkips;
            continue;
        }
        if(scratch) {
            counts.zeroSampleFaces+=maximum-plan.triangles-scratch->used;
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
            if(memo41.dst && scratch->used<=available)
                memo41.save(raw41,samples41-plan.samples,*scratch,ledger41);
            if(!scratch->used) probe41.mark(i,CasterProbe41::EmptyBounds);
            if(scratch->used>available) probe41.mark(i,CasterProbe41::FaceLimit);
#endif
            if(!scratch->used) continue;
            if(scratch->used>available) {++counts.triangleSkips;continue;}
        } else if(compact) {
            counts.zeroSampleFaces+=coverage.recorded-coverage.accepted;
            if(!coverage.accepted) continue;
            if(coverage.accepted>available) {++counts.triangleSkips;continue;}
            coverage.replay=true;
        }
        unsigned const before=tile.submitted(), writes=tile.fragments();
        if(scratch) {
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
            if(!tile.commitProjected(*scratch,plan.samples,probe41.on ? &ledger41 : 0,unsigned(n))) return false;
            if(probe41.on) {
                probe41.mark(i,CasterProbe41::Raster,tile.submitted()-before,tile.fragments()-writes);
                probe41.capture(i,ledger41,scratch->used,n);
            }
#else
            if(!tile.commitProjected(*scratch,plan.samples)) return false;
#endif
            if(stats) stats->committedFaces+=scratch->used;
        } else {
            if(!submitMesh(tile,tr,scale,c.set,ignored,compact?&plan:0)) return false;
            if(compact && (coverage.cursor!=coverage.recorded ||
               tile.submitted()-before!=coverage.accepted)) return tile.abort();
        }
        if(c.fixture) {
            ++counts.fixtureCasters;
            counts.fixtureTriangles+=tile.submitted()-before;
            counts.fixtureWrites+=tile.fragments()-writes;
        }
        ++counts.casters;
    }
#if defined(_WIN64) && defined(_M_X64) && !defined(AKHD_MOCK_SCENE)
    if(probe41.on) probe41.finish(objects,checks,tile,memo41);
    memo41.publish(tile);
#endif
    return true;
}

#if defined(__EMSCRIPTEN__) && !defined(AKHD_MOCK_SCENE)
inline bool castAttached() {
    static bool const on=ConfigFile::getKeyBool("NextGen/PostProcessing","webShadowAttached",false);
    return on;
}
#elif !defined(AKHD_MOCK_ATTACHED)
inline bool castAttached() {return false;}
#endif
// The world lists leave out child objects: signs, lamps, flags, door parts, mounted equipment.
// Component parts are attached without being children, and submitObject walks them itself.
inline bool submitChildren(Tile &tile,Object const *parent,Counts &counts,int nesting,Selection &selection) {
    if(!parent || nesting>5 || !parent->isInWorld() || !parent->isActive() || !parent->isInWorldCell()) return true;
    Appearance const *ap=parent->getAppearance();
    if(ap && ap->asSkeletalAppearance2()) return true; // carried by a body: MeshAppearance::render adds it when drawn
    int const n=parent->getNumberOfChildObjects();
    for(int i=0;i<n;++i) {
        Object const *child=parent->getChildObject(i);
        if(!child || !child->isChildObject() || child->getCellProperty()) continue; // rooms are not casters
        if(!submitObject(tile,child,counts,nesting,&selection)) return false;
        if(!submitChildren(tile,child,counts,nesting+1,selection)) return false;
    }
    return true;
}
inline bool gatherWorld(Tile &tile,Selection &selection,Counts &counts) {
    bool const attached=castAttached();
    int const lists[]={WOL_Tangible,WOL_TangibleNotTargetable,WOL_TangibleFlora};
    int remaining=8192;
    selection.candidates.reserve(64);
    for(int l=0;l<3;++l) {
        int const n=ClientWorld::getNumberOfObjects(lists[l]);
        if(n<0 || n>remaining) return tile.exhausted();
        remaining-=n;
        for(int i=0;i<n;++i)
        {
            Object const *object=ClientWorld::getConstObject(lists[l],i);
            Rest *const rest=selection.rest;
            if(rest) {
                if(rest->resting(l,i,object)) continue;
                rest->slack=1.e6f;
            }
            if(!submitObject(tile,object,counts,0,&selection)) return false;
            if(attached && !submitChildren(tile,object,counts,1,selection)) return false;
            if(rest) rest->looked(l,i,object);
        }
    }
    return true;
}
struct NoBodies {};
template<typename Out> inline void cardBodies(Tile const &,NoBodies const *,Out &) {}
template<typename Bodies,typename Out>
inline void cardBodies(Tile const &tile,Bodies const *bodies,Out &out) {
    if(!bodies) return;
    for(std::size_t i=0;i<bodies->size();++i) {
        auto const &body=(*bodies)[i];
        // A body reaches about 3 m; big creatures more. Outside the box the card clips it anyway.
        if(!tile.overlaps(vec(body.objectToWorld.getPosition_p()),16.f)) continue;
        typename Out::value_type item;
        tile.modelRows(body.objectToWorld.getMatrix(),vec(body.scale),item.rows);
        item.vertices=body.vertices; item.indices=body.indices;
        item.first=body.first; item.count=body.count; item.strip=body.strip;
        out.push_back(item);
    }
}
// Places the grid like buildWorldTile and lists the casters for the card instead of filling texels.
template<typename Out,typename Bodies>
inline bool buildWorldCard(Tile &tile,Vector const &receiver,Vector const &toSun,Counts &counts,Out &out,unsigned span,unsigned resolution,Bodies const *bodies,Rest *rest=0) {
    counts=Counts();
    out.clear();
    if(!tile.begin(true,vec(receiver),vec(toSun),span,resolution,true)) return false;
    if(!ClientWorld::isInstalled()) return tile.abort();
    Selection selection;
    selection.receiver=vec(receiver);
    selection.rest=rest;
    if(!gatherWorld(tile,selection,counts)) return false;
    for(std::size_t i=0;i<selection.candidates.size();++i) cardParts(tile,selection.candidates[i],counts,out);
    cardBodies(tile,bodies,out);
    std::sort(out.begin(),out.end(),CardOrder());
    return tile.finishCard(static_cast<unsigned>(out.size()));
}
inline bool buildWorldTile(Tile &tile, Vector const &receiver, Vector const &toSun, bool enabled=false,Counts *trace=0,bool prioritize=false,
                           Object const *const *fixtures=0, int fixtureCount=0,bool compact=false,unsigned span=1,unsigned resolution=Tile::Size,bool reuse=false,ProjectionStats *stats=0) {
    Counts fallback={};
    Counts &counts=trace?*trace:fallback;
    counts=Counts();
    if(stats) *stats=ProjectionStats();
    if(!tile.begin(enabled,vec(receiver),vec(toSun),span,resolution)) return false;
    if(!ClientWorld::isInstalled()) return tile.abort();
    // World lists include offscreen, non-targetable buildings missed by findObjectsInRange.
    int const lists[]={WOL_Tangible,WOL_TangibleNotTargetable,WOL_TangibleFlora};
    int remaining=8192;
    Selection selection;
    selection.receiver=vec(receiver);
    if(prioritize) selection.candidates.reserve(64);
    for(int l=0;l<3;++l) {
        int n=ClientWorld::getNumberOfObjects(lists[l]);
        if(n<0 || n>remaining) return tile.exhausted();
        remaining-=n;
        for(int i=0;i<n;++i)
            if(!submitObject(tile,ClientWorld::getConstObject(lists[l],i),counts,0,prioritize?&selection:0)) return false;
    }
    // Same-frame borrowed pointers. Never register lab artwork as gameplay objects.
    // Keep all meshes under the same nearest-first triangle and sample budgets.
    if(prioritize && fixtures && fixtureCount>0 && fixtureCount<=256) {
        for(int i=0;i<fixtureCount;++i) {
            if(!fixtures[i]) continue;
            ++counts.fixtureInputs;
            if(!submitObject(tile,fixtures[i],counts,0,&selection,true)) return false;
        }
    }
    if(prioritize && !rasterNear(tile,selection,counts,compact,reuse,stats)) return false;
    return tile.finish();
}
}
#endif
