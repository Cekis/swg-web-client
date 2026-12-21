import {rasterFloor} from './interior-floor.js';

self.onmessage=({data:{id,input}})=>{
  const output=rasterFloor(input);
  self.postMessage({id,output},output?[output.pixels.buffer]:[]);
};
