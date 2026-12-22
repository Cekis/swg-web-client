// persist_probe page side: ?phase=write|read&ng=<nextgen.cfg input text>. Attaches the folder like the page.
var q = new URLSearchParams(location.search);
Module.arguments = [q.get('phase') || 'read'];
Module.print = t => { console.log(t); (globalThis.__out ||= []).push(t); };
Module.printErr = t => console.error(t);
Module.preRun = [() => {
  addRunDependency('userfs');
  globalThis.__written = [];
  Module.SWGUSERFS.onFileWritten = p => globalThis.__written.push(p);
  Module.SWGUSERFS.attach({ mountpoint: '/swg', namespace: 'swg-v1-probe-0123abcd',
                            inputs: { 'custom.cfg': new TextEncoder().encode('[ClientGame]\n'),   // boot.mjs object form
                                     'nextgen.cfg': new TextEncoder().encode(q.get('ng') || '[NextGen]\nfolder=1\n') } })
    .then(r => { globalThis.__attach = r; FS.chdir('/swg'); removeRunDependency('userfs'); },
          e => { globalThis.__done = { error: String(e) }; });
}];
Module.onExit = code => Module.SWGUSERFS.flush().then(
  () => { globalThis.__done = { code, attach: globalThis.__attach, out: globalThis.__out, written: globalThis.__written,
                                list: Module.SWGUSERFS.list(), stats: Module.SWGUSERFS.mounts[0].stats }; },
  e => { globalThis.__done = { code, error: String(e) }; });
