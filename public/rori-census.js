// Match lib/radial.js. One decoded point contains twenty float32 values.
const maxCards=43884;

export function decodeCards(set){
  if(!Number.isInteger(set.count)||set.count<1||set.count>maxCards||
      typeof set.points!=='string'||set.points.length!==4*Math.ceil(set.count*80/3))
    throw Error('Invalid HD radial block');
  const raw=atob(set.points);
  if(raw.length!==80*set.count)throw Error('Invalid HD radial size');
  const data=Uint8Array.from(raw,c=>c.charCodeAt(0));
  const floats=new Float32Array(data.buffer);
  if(!floats.every(Number.isFinite))throw Error('Invalid HD radial values');
  return floats;
}

// The near count changes when the player steps. Validate each submitted
// layer against its own authenticated frame, including the binary payload.
export function radialCountsMatch({sets,layers}){
  if(!Array.isArray(layers)||layers.length!==2||!Array.isArray(sets)||sets.length>8)return false;
  const counts=[0,0];
  for(const {index,count,points} of sets){
    if((index!==0&&index!==1)||!Number.isInteger(count)||count<1||count>maxCards||
       typeof points!=='string'||points.length!==Math.ceil(count*80/3)*4)return false;
    counts[index]+=count;
  }
  return counts[0]+counts[1]<=maxCards &&
    counts.every((count,i)=>count>0&&count===layers[i]?.count);
}
