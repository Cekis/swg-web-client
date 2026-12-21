import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { gunzipSync } from 'node:zlib';
import { Assets } from './assets.js';
import { loadRoriExhibit } from './rori-exhibit.js';

// File access, rig construction and compression can take several game ticks
// on a cold drive. Keep them off the thread handling network timestamps.
export class VisualAssets extends Assets {
  #worker;
  #folders;
  #riverbank;
  get riverbank() { return this.#riverbank; }
  get overlay() {
    return this.#riverbank ? {...super.overlay, riverbank:true} : super.overlay;
  }

  constructor(data, client, edition) {
    super(data, client, edition);
    this.#folders = { data, client, edition:this.edition };
  }
  #pending=new Map();

  // Exercise the same model reader that serves the browser before enabling play.
  async prepare() {
    const { model, ...report } = this.verifyInstallation();
    if (report.issue) return report;
    let timer;
    try {
      const resource = await Promise.race([
        this.resource(model),
        new Promise(resolve => { timer = setTimeout(resolve, 20000); }),
      ]);
      if (!resource || !JSON.parse(gunzipSync(resource.bytes)).length) return { issue: 'reader' };
      if (this.riverbankPath) this.#riverbank = await loadRoriExhibit(this.riverbankPath);
      return report;
    } finally { clearTimeout(timer); }
  }

  #start() {
    // Eval-only flags such as --input-type break file-backed worker modules.
    const worker=new Worker(new URL(import.meta.url), { workerData: this.#folders, execArgv: [] });
    this.#worker=worker;
    worker.on('message',({key,resource})=>{
      if(worker!==this.#worker)return;
      this.#pending.get(key)?.resolve(resource);
      this.#pending.delete(key);
    });
    const stop=()=>{
      if(worker!==this.#worker)return;
      this.#worker=undefined;
      for(const request of this.#pending.values())request.resolve();
      this.#pending.clear();
    };
    worker.on('error',stop);
    worker.on('exit',stop);
    worker.unref();
  }

  resource(key) {
    if(typeof key!=='string' || !/^[a-f0-9]{24}$/.test(key))return;
    if(this.#pending.has(key))return this.#pending.get(key).promise;
    if(!this.#worker)this.#start();
    const request=Promise.withResolvers();
    this.#pending.set(key,request);
    this.#worker.postMessage({key,source:this.sourceFor(key)});
    return request.promise;
  }

  close() {
    return this.#worker?.terminate();
  }
}

if(!isMainThread){
  const assets=new Assets(workerData.data, workerData.client, workerData.edition);
  parentPort.on('message',({key,source})=>{
    try{
      // Only the gateway can supply a source. Textures have no source in
      // the gateway and must have been registered by a model in this worker.
      if(typeof source==='string')assets.register(source);
      else if(source)assets.character(source.template,source.wearables,source.values,source.wardrobe);
      parentPort.postMessage({key,resource:assets.resource(key)});
    }catch{
      parentPort.postMessage({key});
    }
  });
}
