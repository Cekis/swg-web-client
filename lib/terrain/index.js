// Exact outdoor ground heights from a procedural .trn, as the native client
// computes them: ClientProceduralTerrainAppearance builds each leaf chunk from
// a pole grid and getHeight intersects the chunk's triangle fans.
import {Generator,Reader,child,decodeTga,iffTree} from './generator.js';

const f=Math.fround;
// ClientProceduralTerrainAppearanceTemplate passes legacyMode=false with a
// two-pole pad below and above every chunk.
const ORIGIN_OFFSET=2, UPPER_PAD=2;

// BakedTerrain stores one bit per lot, starting with the low bit of each
// byte. Its grid can be wider than the active map, so use its own offset.
export function waterLots(baked) {
  if (!baked) return;
  const data = child(baked,'DATA')?.data, water = child(baked,'WMAP')?.data;
  if (data?.length !== 16 || !water) throw Error('Missing baked terrain header or water map');
  const size = data.readFloatLE(0), step = data.readFloatLE(4);
  const stride = data.readInt32LE(8), rows = data.readInt32LE(12);
  // Tutorial, Taanab and the Kashyyyk dungeons have a real 0001 form
  // with an entirely empty mask. Keep the landscape usable, but leave
  // waterLot unset so a placement cannot be approved without baked data.
  if (!water.length && data.every(byte=>byte===0)) return;
  const half = Math.trunc(size/step/2);
  if (!(step > 0 && stride > 0 && rows > 0 && half > 0 && half * 2 <= Math.min(stride*8,rows))
      || stride*rows !== water.length) throw Error('Invalid baked water dimensions');
  // Copy the map so the entire procedural archive need not stay resident.
  const bits = Uint8Array.from(water);
  return (cx,cz) => {
    const x = cx + half, z = cz + half;
    return x >= 0 && x < stride*8 && z >= 0 && z < rows &&
      (bits[z*stride + (x>>3)] & (1 << (x & 7))) !== 0;
  };
}

function template(buffer){
  const [root]=iffTree(buffer);
  if(root?.tag!=='PTAT'&&root?.tag!=='MPTA')throw Error('Not a procedural terrain file');
  const body=root.kids[0];
  if(!['0013','0014','0015'].includes(body.tag))throw Error('Unsupported PTAT '+body.tag);
  const r=new Reader(child(body,'DATA').data);
  r.str();
  const info={mapWidth:r.f32(),chunkWidth:r.f32(),tilesPerChunk:r.i32(),useGlobalWater:r.i32()!==0,waterHeight:r.f32()};
  return {info,tgen:child(body,'TGEN'), wet:waterLots(child(body,'0001'))};
}

// readMember(path) resolves a TRE member to a Buffer (or undefined).
export async function loadTerrain(readMember,path){
  const bytes=await readMember(path);
  if(!bytes)throw Error('Missing terrain '+path);
  const {info,tgen,wet}=template(Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength));
  const bitmaps=new Map();
  for(const [id,name] of Generator.bitmapNames(tgen)){
    // BitmapGroup tolerates a missing image: FilterBitmap then passes everything.
    const image=name&&await readMember(name.replaceAll('\\','/').toLowerCase());
    if(image)bitmaps.set(id,decodeTga(Buffer.from(image.buffer,image.byteOffset,image.byteLength)));
  }
  const generator=new Generator(tgen,bitmaps);
  return new Terrain(info,generator,{wet});
}

export class Terrain {
  #cache=new Map();
  constructor(info,generator,{cacheSize=1<<16,wet}={}){
    this.waterLot=wet;
    const tiles=info.tilesPerChunk;
    this.info={...info,tileWidth:info.chunkWidth/tiles,unsupported:[...generator.unsupported]};
    this.generator=generator;
    this.poles=2*tiles+ORIGIN_OFFSET+UPPER_PAD;
    this.spacing=f(f(info.chunkWidth/tiles)*.5);
    this.cacheSize=cacheSize;
  }
  // ProceduralTerrainAppearance::calculateChunkX: zero is not an index, so
  // negative coordinates step down one chunk.
  chunkIndex(v){
    const w=this.info.chunkWidth, q=f(v/w);
    return v>=0?Math.floor(q):Math.ceil(q)-1;
  }
  // Pole heights of one leaf chunk, row-major including the pad poles.
  chunk(cx,cz){
    const key=cx*65536+cz;
    let h=this.#cache.get(key);
    if(h)return h;
    const w=this.info.chunkWidth, d=this.spacing;
    const x0=f(f(cx*w)-f(ORIGIN_OFFSET*d)), z0=f(f(cz*w)-f(ORIGIN_OFFSET*d));
    h=this.generator.generate(x0,z0,this.poles,d,ORIGIN_OFFSET,ORIGIN_OFFSET+2*this.info.tilesPerChunk);
    if(this.#cache.size>=this.cacheSize)this.#cache.delete(this.#cache.keys().next().value);
    this.#cache.set(key,h);
    return h;
  }
  // A chunk contains two intervals per tile. Include its high edges, but
  // never the neighbouring poles in the generator's normal calculation pad.
  lotExtent(cx,cz){
    const half=Math.floor(this.info.mapWidth/this.info.chunkWidth/2);
    if(!Number.isInteger(cx)||!Number.isInteger(cz)||cx < -half||cz < -half||cx>=half||cz>=half)return;
    const h=this.chunk(cx,cz);
    const end=ORIGIN_OFFSET+2*this.info.tilesPerChunk;
    let low=Infinity, high=-Infinity;
    for(let j=ORIGIN_OFFSET;j<=end;j++)for(let i=ORIGIN_OFFSET;i<=end;i++){
      const y=h[j*this.poles+i];
      if(!Number.isFinite(y))return;
      low=Math.min(low,y);
      high=Math.max(high,y);
    }
    return [low,high];
  }

  // World Y at any X/Z. Each tile is a fan around its centre pole: eight
  // triangles to the edge midpoints and corners, as ClientChunk builds it.
  height(x,z){
    const cx=this.chunkIndex(x), cz=this.chunkIndex(z), w=this.info.chunkWidth;
    const tw=this.info.tileWidth, tiles=this.info.tilesPerChunk, n=this.poles;
    const lx=x-cx*w, lz=z-cz*w;
    const tx=Math.min(tiles-1,Math.max(0,Math.floor(lx/tw))), tz=Math.min(tiles-1,Math.max(0,Math.floor(lz/tw)));
    const u=(lx-(tx+.5)*tw)/(tw/2), v=(lz-(tz+.5)*tw)/(tw/2);
    const h=this.chunk(cx,cz);
    const ci=ORIGIN_OFFSET+2*tx+1, cj=ORIGIN_OFFSET+2*tz+1;
    const si=u<0?-1:1, sj=v<0?-1:1, a=Math.min(1,Math.abs(u)), b=Math.min(1,Math.abs(v));
    const at=(i,j)=>h[j*n+i];
    const c=at(ci,cj), k=at(ci+si,cj+sj);
    return a>=b ? (1-a)*c+(a-b)*at(ci+si,cj)+b*k : (1-b)*c+(b-a)*at(ci,cj+sj)+a*k;
  }
}
