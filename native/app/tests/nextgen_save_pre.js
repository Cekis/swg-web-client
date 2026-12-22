// nextgen_save_test page side (node): mount the writable game folder at /swg as the page does, staging the native
// unit test's stock preset (NEXTGEN_STOCK_CFG) as a page input.
Module.preRun = (Module.preRun || []).concat([() => {
  addRunDependency('userfs');
  const stock = require('fs').readFileSync(process.env.NEXTGEN_STOCK_CFG);
  Module.SWGUSERFS.attach({ mountpoint: '/swg', namespace: 'nextgen-save-test',
                            inputs: [['nextgen_stock_safe.cfg', new Uint8Array(stock)]] })
    .then(r => { FS.chdir('/swg'); console.log('[userfs] attached ' + JSON.stringify(r)); removeRunDependency('userfs'); },
          e => { console.error('[userfs] attach failed', e); throw e; });
}]);
