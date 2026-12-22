#ifndef AKHD_TILE_UPLOAD_H
#define AKHD_TILE_UPLOAD_H

#include "DirectionalTile.h"
#include <cstring>
#ifndef AKHD_MOCK_D3D
#include <d3d9.h>
#endif

namespace AkShadow {
// Render-thread resource, owned inside Direct3d9 only. Call reset before device reset.
// Pass only a transient pointer to the current frame's pixels and rows across the DLL.
class Upload {
public:
    Upload():texture(0),owner(0),published(false),serial(0),side(0) {}
    ~Upload(){reset();}
    void reset() {
        published=false;
        if(texture) texture->Release();
        texture=0; owner=0; side=0;
    }
    // Returns a borrowed texture for this frame only. No device/render state bindings.
    IDirect3DTexture9 *get(unsigned frame) const {
        return published && serial==frame?texture:0;
    }
    bool update(IDirect3DDevice9 *device, unsigned frame, float const *pixels, unsigned count) {
        published=false;
        unsigned const n=Tile::sizeFromCount(count);
        if(!device || !pixels || !n) {reset();return false;}
        if(owner!=device || side!=n) reset();
        if(!texture) {
            if(FAILED(device->CreateTexture(n,n,1,D3DUSAGE_DYNAMIC,
                D3DFMT_R32F,D3DPOOL_DEFAULT,&texture,0)) || !texture) {reset();return false;}
            owner=device; side=n;
        }
        D3DLOCKED_RECT rect={};
        if(FAILED(texture->LockRect(0,&rect,0,D3DLOCK_DISCARD))) {reset();return false;}
        int const rowBytes=n*sizeof(float);
        // A one-channel row may have driver padding. Reject pathological strides.
        bool valid=rect.pBits && rect.Pitch>=rowBytes && rect.Pitch<=1024*1024;
        if(valid) {
            for(unsigned i=0;i<n;++i)
                std::memcpy(static_cast<unsigned char *>(rect.pBits)+std::size_t(i)*rect.Pitch,
                    pixels+i*n,rowBytes);
        }
        if(FAILED(texture->UnlockRect(0)) || !valid) {reset();return false;}
        serial=frame; published=true; return true;
    }
private:
    Upload(Upload const &);
    Upload &operator=(Upload const &);
    IDirect3DTexture9 *texture;
    IDirect3DDevice9 *owner;
    bool published;
    unsigned serial,side;
};
}
#endif
