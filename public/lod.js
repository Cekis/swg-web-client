// Browser-safe, pure helper. Level indices run from nearest to farthest.
// Input rows need authored near/far in metres and an opaque model key.
// The caller measures camera distance to the transformed sphere center
// (object origin for PIVT), and keeps selection history per instance.
export function treeBands(rows,{bias=1,stretch=10,overlap=0.1,cap=25}={}) {
  if(!Array.isArray(rows)||!rows.length||rows.length>16||
     ![bias,stretch,overlap,cap].every(Number.isFinite)||bias<=0||
     stretch<0||overlap<0||overlap>0.5||cap<0)return [];
  const bands=rows.map(r=>({...r})).sort((a,b)=>a.far-b.far);
  for (let i=0;i<bands.length;i++){
    const {near,far}=bands[i];
    if(!Number.isFinite(near)||!Number.isFinite(far)||near<0||far<=near||
       (i>0&&bands[i-1].far>=far))return [];
  }
  // DetailAppearanceTemplate averages the boundaries from near to far.
  for(let i=1;i<bands.length;i++){
    const join=(bands[i-1].far+bands[i].near)/2;
    bands[i].near=join;
    bands[i-1].far=join;
  }
  const margin=bands.map(b=>Math.min(cap*0.5,overlap*(b.far-b.near)));
  return bands.map((b,i)=>({...b,
    near:(b.near-(margin[i-1]??0))*bias,
    far:(b.far+(margin[i+1]??0)+stretch)*bias
  }));
}

export function treeLevel(bands,distance,current=-1) {
  if(!bands.length||!Number.isFinite(distance)||distance<0)return -1;
  let i=Number.isInteger(current)&&current>=0&&current<bands.length?current:bands.length-1;
  while(i>0 && distance<bands[i].near)i--;
  while(i+1<bands.length && distance>bands[i].far)i++;
  return i;
}

// Use the coarser neighbour first on equal-distance misses. Keep the desired
// index for loading even if a temporary fallback is already being displayed.
export function loadedLevel(bands,target,ready) {
  if(!Number.isInteger(target)||target<0||target>=bands.length)return -1;
  if(ready(bands[target]))return target;
  for(let step=1;step<bands.length;step++){
    if(target+step<bands.length&&ready(bands[target+step]))return target+step;
    if(target>=step&&ready(bands[target-step]))return target-step;
  }
  return -1;
}
