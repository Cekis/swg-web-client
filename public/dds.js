// Decode the top mip of the local DDS texture. This works even when the
// browser does not expose the optional compressed texture extensions.
export function decodeDDS(bytes) {
  const data = new DataView(bytes);
  if (bytes.byteLength < 128 || data.getUint32(0,true) !== 0x20534444) throw Error('Invalid DDS');
  const width = data.getUint32(16,true), height = data.getUint32(12,true);
  const format = String.fromCharCode(...new Uint8Array(bytes,84,4));
  if (!width || !height || width > 4096 || height > 4096) throw Error('Invalid texture size');
  const pixels = new Uint8Array(width*height*4);
  const block = format === 'DXT1' ? 8 : 16;
  if (!['DXT1','DXT3','DXT5'].includes(format)) throw Error('Unsupported texture');
  const palette = new Uint8Array(16);
  const alpha = new Uint8Array(8);
  for (let y=0, offset=128; y<height; y+=4) {
    for (let x=0; x<width; x+=4, offset+=block) {
      const colors = offset + block - 8;
      const a = data.getUint16(colors,true), b = data.getUint16(colors+2,true);
      for (let k=0; k<2; k++) {
        const rgb = k ? b : a;
        palette[4*k] = Math.round((rgb >> 11)*255/31);
        palette[4*k+1] = Math.round(((rgb >> 5)&63)*255/63);
        palette[4*k+2] = Math.round((rgb&31)*255/31);
      }
      const transparent = block === 8 && a<=b;
      for (let k=0;k<3;k++) {
        const u=palette[k], v=palette[k+4];
        palette[k+8] = transparent ? (u+v)/2 : (2*u+v)/3;
        palette[k+12] = transparent ? 0 : (u+2*v)/3;
      }
      if (format === 'DXT5') {
        const u = alpha[0] = data.getUint8(offset);
        const v = alpha[1] = data.getUint8(offset+1);
        const n = u>v ? 7 : 5;
        for (let i=1; i<n; i++) alpha[i+1] = ((n-i)*u+i*v)/n;
        if (u<=v) { alpha[6]=0; alpha[7]=255; }
      }
      let indices = data.getUint32(colors+4,true);
      for (let j=0; j<16; j++,indices>>>=2) {
        const px=x+(j&3), py=y+(j>>2);
        if (px>=width || py>=height) continue;
        const k=(indices&3)*4, dst=4*(py*width+px);
        pixels[dst]=palette[k]; pixels[dst+1]=palette[k+1]; pixels[dst+2]=palette[k+2];
        let opacity = transparent && k===12 ? 0 : 255;
        if (format==='DXT3') opacity = ((data.getUint8(offset+(j>>1))>>((j&1)*4))&15)*17;
        if (format==='DXT5') opacity = alpha[(data.getUint16(offset+2+((j*3)>>3),true)>>((j*3)&7))&7];
        pixels[dst+3] = opacity;
      }
    }
  }
  return { pixels, width, height };
}
