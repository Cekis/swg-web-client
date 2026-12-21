import {chunks} from './iff.js';

// Extract only the named Rori star parameters from the original environment.
// The night points are driven by a 1-row artist palette and count, not the
// remaster sky shader or a synthetic noise field.
export function starPalette(assets) {
  try {
    let count;
    chunks(assets.file('terrain/environment/rori.iff'), (tag, data, parents)=>{
      if(tag!=='STAR'||parents.join('/')!=='ENVM/0000')return;
      const stop=data.indexOf(0);
      if(stop<1 || data.length!==stop+5 || data.toString('ascii',0,stop)!=='terrain/colorramp/stars_tato.tga')return;
      count=data.readInt32LE(stop+1);
    });
    if(!Number.isInteger(count)||count<1||count>65536)return;
    const data=assets.file('terrain/colorramp/stars_tato.tga');
    const width=data.readUInt16LE(12);
    if(!width||width>256||data.readUInt16LE(14)!==1||data[1]!==0||data[2]!==2||data[16]!==32||
        (data[17]&16)||data.length<18+data[0]+width*4)return;
    const palette=[];
    for(let i=0;i<width;i++){
      const at=18+data[0]+4*i;
      palette.push([data[at+2],data[at+1],data[at],data[at+3]]);
    }
    return {count,palette};
  }catch{ return undefined; }
}
