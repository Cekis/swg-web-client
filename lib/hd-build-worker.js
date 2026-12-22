// Builds the small effects pack in its own thread: it reads, checksums and flushes to disk without a break, and the
// gateway's thread carries the running game's network traffic.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { buildFromRecipe } from './hd-recipe.js';

export const buildAside = options => new Promise((done, failed) => {
  const worker = new Worker(new URL(import.meta.url), { workerData: { hdBuild: options }, execArgv: [] });
  worker.unref();   // the gateway may close meanwhile; an unfinished build starts again
  worker.once('message', ({ made, error }) => made ? done(made) : failed(Object.assign(Error(error.message), error)));
  worker.once('error', failed);
  worker.once('exit', () => failed(Error('The build ended early.')));
});

if (!isMainThread && workerData?.hdBuild) {
  let answer;
  try { answer = { made: await buildFromRecipe(workerData.hdBuild) }; }
  catch (error) { answer = { error: { message: String(error?.message), code: error?.code, files: error?.files } }; }
  parentPort.postMessage(answer);
}
