'use strict';
// Isolated profile for verifying both development and packaged application.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { once } = require('node:events');
async function run(window, updates, folder, shopping, offlineAttempts = [], avalon, sessionServices) {
  window.webContents.setBackgroundThrottling(false);
  const timeout = setTimeout(() => { console.error('Diagnostics timed out'); require('electron').app.exit(1); }, 1500000);
  const errors = [];
  window.webContents.on('console-message', event => { if (event.level === 'error') { errors.push(event.message); if(process.argv.includes('--avalon-only'))console.log('Renderer error '+event.sourceId+':'+event.lineNumber+' '+event.message); fs.writeFileSync(path.resolve(folder, 'renderer-errors.json'), JSON.stringify(errors)); } });
  await once(window.webContents, 'did-finish-load');
  const result = await window.webContents.executeJavaScript(`(() => {
    const snapshot = CraftApp.snapshot();
    return { title: document.title, button: document.getElementById('app-update')?.textContent,
      modes: [...document.querySelectorAll('button.nav[data-mode]')].map(b => b.dataset.mode),
      masteryNodes: Object.keys(MASTERY_DATA.nodes).length, snapshot: Boolean(snapshot),
      nodeExposed: typeof require !== 'undefined', desktopBridge: Boolean(window.DesktopApp), actionsInitiallyCollapsed: !document.getElementById('craft-actions').open, noDefaultProfitGoal: CraftApp.snapshot().config.goalTarget === null };
  })()`);
  assert.equal(result.button, 'Проверить обновления');
  assert.equal(result.masteryNodes, 344);
  assert.equal(result.nodeExposed, false);
  assert.equal(result.desktopBridge, true);
  assert.equal(result.actionsInitiallyCollapsed, true);
  assert.equal(result.noDefaultProfitGoal, true);
  assert.equal(result.modes.length, 18, JSON.stringify(errors));
  if (process.argv.includes('--training-only')) {
    result.training = await require('./training-diagnostics.cjs').run(window, folder);
    assert.deepEqual(errors.filter(error => !error.startsWith('Failed to load resource')), []);
    fs.writeFileSync(path.join(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    clearTimeout(timeout);
    return;
  }
  if(process.argv.includes('--session-only')) {
    result.gameSession=await require('./session-diagnostics.cjs').run(window,folder,sessionServices);
    assert.deepEqual(errors,[]);fs.writeFileSync(path.join(folder,'diagnostics.json'),JSON.stringify({result,errors},null,2));clearTimeout(timeout);return;
  }
  if(process.argv.includes('--sat-only')) {
    const state=()=>window.webContents.executeJavaScript(`DesktopApp.statistics.action('state')`);
    await window.webContents.executeJavaScript(`DesktopApp.statistics.action('open')`);
    const end=Date.now()+240000;
    let current;
    do { await new Promise(r=>setTimeout(r,1000));current=await state(); if(!current.running)throw Error(current.message); } while(!current.ready&&Date.now()<end);
    assert.equal(current.ready,true);
    const host=require('electron').BaseWindow.getAllWindows().find(w=>w.webContents?.getURL().endsWith('/sat-host.html'));
    assert.ok(host);host.setSize(1100,800);
    await new Promise(r=>setTimeout(r,1000));
    fs.writeFileSync(path.resolve(folder,'sat-diagnostics.json'),JSON.stringify({ready:current,hostSize:host.getSize(),errors},null,2));
    if(process.argv.includes('--sat-inspect'))await new Promise(r=>setTimeout(r,240000));
    await window.webContents.executeJavaScript(`DesktopApp.statistics.action('stop')`);
    assert.equal((await state()).running,false);
    fs.writeFileSync(path.resolve(folder,'sat-diagnostics.json'),JSON.stringify({ready:current,closed:true,hostSize:[1100,800],errors},null,2));
    clearTimeout(timeout);return;
  }
  if(process.argv.includes('--market-only')) {
    window.showInactive();
    const market=await window.webContents.executeJavaScript(`(async()=>({panel:!!document.querySelector('.market-scanner'),resolve:typeof PriceBook.resolve,state:await DesktopApp.marketScanner.action('state')}))()`);
    assert.equal(market.panel,true);assert.equal(market.resolve,'function');assert.equal(market.state.running,false);
    await window.webContents.executeJavaScript(`(async()=>{document.querySelector('.market-scanner').showModal();await new Promise(r=>setTimeout(r,300))})()`);
    if(process.argv.includes('--market-engine')){
      await window.webContents.executeJavaScript(`document.querySelector('.market-scanner [data-toggle]').click()`);
      let active;for(let attempt=0;attempt<20;attempt++){await new Promise(r=>setTimeout(r,500));active=await window.webContents.executeJavaScript(`DesktopApp.marketScanner.action('state')`);if(Object.hasOwn(active.telemetry||{},'capture'))break;}
      assert.equal(active.running,true);assert.equal(Object.hasOwn(active.telemetry,'capture'),true);market.embeddedEngine=true;
      await window.webContents.executeJavaScript(`document.querySelector('.market-scanner [data-toggle]').click()`);
      await new Promise(r=>setTimeout(r,300));assert.equal((await window.webContents.executeJavaScript(`DesktopApp.marketScanner.action('state')`)).running,false);
    }
    if(process.argv.includes('--market-overlay')){
      await window.webContents.executeJavaScript(`DesktopApp.marketScanner.action('overlay')`);
      const overlay=require('electron').BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/market-overlay.html'));assert.ok(overlay);assert.equal(overlay.isAlwaysOnTop(),true);assert.equal(overlay.isFocused(),false);
      const fixture={running:true,server:'europe',orders:15,session:{added:12,updated:3},quotes:[{server:'europe',item:'T4_BAG',city:'Caerleon',quality:1,ask:250,bid:200,askTime:Date.now(),bidTime:Date.now()},{server:'europe',item:'T4_CLOTH',city:'Lymhurst',quality:1,ask:150,askTime:Date.now()}]};overlay.webContents.send('market-overlay:state',fixture);await new Promise(r=>setTimeout(r,700));
      assert.equal(await overlay.webContents.executeJavaScript(`document.querySelectorAll('article').length`),2);assert.equal(await overlay.webContents.executeJavaScript(`document.getElementById('prices').textContent`),'3 цен');
      await overlay.webContents.executeJavaScript(`window.__marketFirst=document.querySelector('article')`);overlay.webContents.send('market-overlay:state',{...fixture,quotes:fixture.quotes.map((r,i)=>i===0?{...r,ask:260}:r)});await new Promise(r=>setTimeout(r,200));assert.equal(await overlay.webContents.executeJavaScript(`window.__marketFirst===document.querySelector('article')`),true);
      await overlay.webContents.executeJavaScript(`document.getElementById('pause').click()`);overlay.webContents.send('market-overlay:state',{...fixture,quotes:[]});await new Promise(r=>setTimeout(r,300));assert.equal(await overlay.webContents.executeJavaScript(`document.querySelectorAll('article').length`),2);
      fs.writeFileSync(path.resolve(folder,'market-overlay.png'),(await overlay.webContents.capturePage()).toPNG());overlay.close();market.overlay={alwaysOnTop:true,noFocusSteal:true,prices:true,pausedList:true};
    }
    const visible=await window.webContents.executeJavaScript(`(()=>{const d=document.querySelector('.market-scanner');return {open:d.open,visible:d.checkVisibility(),height:d.getBoundingClientRect().height}})()`);assert.equal(visible.open,true);assert.equal(visible.visible,true);assert.ok(visible.height>100);
    fs.writeFileSync(path.resolve(folder,'market-scanner.png'),(await window.webContents.capturePage()).toPNG());
    fs.writeFileSync(path.resolve(folder,'diagnostics.json'),JSON.stringify({result,market,errors},null,2));assert.deepEqual(errors,[]);clearTimeout(timeout);return;
  }
  if (process.argv.includes('--avalon-only')) {
    result.avalon = await require('./avalon-diagnostics.cjs').run(window, folder, avalon, shopping);
    result.errors = errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message));
    assert.deepEqual(result.errors, []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Avalon checks completed');clearTimeout(timeout);return;
  }
  if (process.argv.includes('--offline-assets-only')) {
    result.offlineAssets = await require('./offline-assets-diagnostics.cjs').run(window, folder);
    result.offlineNetwork = { blocked: offlineAttempts.length, artworkRequests: offlineAttempts.filter(url => /render\.albiononline\.com/.test(url)).length };
    assert.equal(result.offlineNetwork.artworkRequests, 0);
    result.errors = errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message));
    assert.deepEqual(result.errors, []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Offline calculation and bundled artwork checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--shopping-overlay-only')) {
    result.shoppingOverlay = await require('./shopping-overlay-diagnostics.cjs').run(window, folder, shopping);
    result.errors = process.argv.includes('--offline-network') ? errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)) : errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Shopping overlay checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--batch-operations-only')) {
    result.batchOperations = await require('./batch-operations-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Shared procurement and trip checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--batch-cards-only')) {
    result.batchCards = await require('./batch-cards-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Batch cards checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--release-update-only')) {
    const app = require('electron').app;
    const updater = require('electron-updater').autoUpdater;
    assert.equal(app.isPackaged, true);
    assert.equal(app.getVersion(), '1.8.0');
    updater.currentVersion = new (require('semver').SemVer)('1.7.0');
    const checked = await updates.action();
    assert.equal(checked.phase, 'available', JSON.stringify(checked));
    assert.equal(checked.version, app.getVersion());
    assert.equal(updater.autoDownload, false);
    assert.equal(updater.autoInstallOnAppQuit, false);
    result.releaseCheck = { installedVersion: app.getVersion(), simulatedSourceVersion: '1.7.0', availableVersion: checked.version, phase: checked.phase, automaticDownload: updater.autoDownload, automaticInstall: updater.autoInstallOnAppQuit };
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Published patch update check completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--trading-tail-only')) {
    await window.webContents.executeJavaScript("Workspace.changeServer('east');CraftApp.cancelMarket();");
    result.cityAllocation = await require('./city-allocation-diagnostics.cjs').run(window, folder);
    result.procurementAuto = await require('./procurement-auto-diagnostics.cjs').run(window, folder);
    result.shippingOrdersHistory = await require('./shipping-orders-history-diagnostics.cjs').run(window, folder);
    result.csp = await window.webContents.executeJavaScript("fetch(location.href).then(r => r.headers.get('content-security-policy'))");
    assert.ok(result.csp.includes("script-src 'self'"));
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Trading tail checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--audit-only') || process.argv.includes('--audit-observe-only')) {
    result.audit = await require('./audit-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Audit checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--trading-regressions-only')) {
    result.gameUI = await require('./game-ui-diagnostics.cjs').run(window, folder);
    result.cityAllocation = await require('./city-allocation-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Existing trading and history regressions completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--shipping-orders-history-only')) {
    result.shippingOrdersHistory = await require('./shipping-orders-history-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Shipping, orders and history checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--procurement-auto-only')) {
    result.procurementAuto = await require('./procurement-auto-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Automatic procurement checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--city-allocation-only')) {
    result.cityAllocation = await require('./city-allocation-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('City allocation checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--settings-search-only')) {
    result.settingsSearch = await require('./settings-search-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Settings search checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--procurement-focus-only')) {
    result.procurementFocus = await require('./procurement-focus-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Procurement focus checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--views-only')) {
    result.screenViews = await require('./screen-views-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Screen view checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--summaries-only')) {
    result.blockSummaries = await require('./block-summary-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Block summary checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--layout-only')) {
    result.screenLayout = await require('./screen-layout-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Screen layout checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--header-only')) {
    result.header = await require('./compact-header-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Compact header checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--procurement-only')) {
    result.procurement = await require('./compact-procurement-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Compact procurement checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--missing-data-only')) {
    result.missingData = await require('./missing-data-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Missing data checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--quick-navigation-only')) {
    result.quickNavigation = await require('./quick-navigation-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Quick navigation checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--advanced-only')) {
    result.advanced = await require('./advanced-settings-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Additional settings checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--command-search-only')) {
    result.catalogSearch = await require('./catalog-search-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Command search checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--catalog-only')) {
    result.onDemandCatalog = await require('./on-demand-catalog-diagnostics.cjs').run(window, folder);
    result.catalogSearch = await require('./catalog-search-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Catalog checks completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--interface-only')) {
    result.interface = await require('./interface-regressions.cjs').run(window, folder);
    result.compact = await require('./compact-result-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Interface regressions completed');
    clearTimeout(timeout);
    return;
  }
  if (process.argv.includes('--ingredients-only')) {
    result.ingredients = await require('./ingredient-tree-diagnostics.cjs').run(window, folder);
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('Ingredient suite completed');
    clearTimeout(timeout);
    return;
  }
  result.layout = [];
  for (const width of process.argv.includes('--fast-diagnostics') ? [1440] : [1440, 800, 1920]) {
    for (const zoom of process.argv.includes('--fast-diagnostics') ? [1] : [1, 1.25, 1.5]) {
    window.webContents.setZoomFactor(zoom);
    window.setSize(width, 960);
    for (const mode of result.modes) {
      await window.webContents.executeJavaScript(`document.querySelector('button.nav[data-mode="${mode}"]').click()`);
      await new Promise(resolve => setTimeout(resolve, 100));
      const layout = await window.webContents.executeJavaScript(`(() => {
        const r = document.getElementById('header-more').getBoundingClientRect();
        return { activeMode: document.querySelector("button.nav.active").dataset.mode, width: innerWidth, scrollWidth: document.documentElement.scrollWidth, left: r.left, right: r.right, buttonWidth: r.width, screenVisible: !document.getElementById(['food','potions','gear','refine'].includes(document.querySelector('button.nav.active').dataset.mode)?'craft-content':document.querySelector('button.nav.active').dataset.mode+'-content').hidden };
      })()`);
      assert.equal(layout.activeMode, mode);
      assert.equal(layout.screenVisible, true, mode);
      assert.ok(layout.buttonWidth > 0 && layout.left >= 0 && layout.right <= layout.width, mode + ': ' + JSON.stringify(layout));
      assert.ok(layout.scrollWidth <= layout.width + 1, mode + ': ' + JSON.stringify(layout));
      result.layout.push({ mode, ...layout });
    }
  }
  }
  window.webContents.setZoomFactor(1);
  window.setSize(1440, 960);
  if (process.argv.includes('--smoke-only')) {
    result.csp = await window.webContents.executeJavaScript("fetch(location.href).then(r => r.headers.get('content-security-policy'))");
    assert.ok(result.csp.includes("script-src 'self'"));
    result.errors = errors;
    assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
    fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
    console.log('All section smoke checks completed');
    clearTimeout(timeout);
    return;
  }
  console.log("Checking scenarios");
  await window.webContents.executeJavaScript("Workspace.tabAction(Workspace.snapshot().active, 'others')");
  result.scenarios = await require('./scenario-diagnostics.cjs').run(window, folder);
  console.log("Checking profiles");
  await window.webContents.executeJavaScript("Workspace.tabAction(Workspace.snapshot().active, 'others')");
  result.profiles = await require('./profile-diagnostics.cjs').run(window, folder);
  console.log("Checking islands");
  await window.webContents.executeJavaScript("Workspace.tabAction(Workspace.snapshot().active, 'others')");
  result.islands = await require('./island-diagnostics.cjs').run(window, folder);
  console.log("Checking economy");
  await window.webContents.executeJavaScript("Workspace.tabAction(Workspace.snapshot().active, 'others')");
  result.economy = await require('./economy-diagnostics.cjs').run(window, folder);
  console.log("Checking gameUI");
  await window.webContents.executeJavaScript("Workspace.tabAction(Workspace.snapshot().active, 'others')");
  result.gameUI = await require('./game-ui-diagnostics.cjs').run(window, folder);
  console.log("Checking characterPicker");
  await window.webContents.executeJavaScript("Workspace.tabAction(Workspace.snapshot().active, 'others')");
  result.characterPicker = await require('./character-picker-diagnostics.cjs').run(window, folder);
  console.log("Checking searchSale");
  await window.webContents.executeJavaScript("Workspace.tabAction(Workspace.snapshot().active, 'others')");
  result.searchSale = await require('./search-sale-diagnostics.cjs').run(window, folder);
  console.log("Checking blockFolds");
  await window.webContents.executeJavaScript("Workspace.tabAction(Workspace.snapshot().active, 'others')");
  result.blockFolds = await require('./block-folds-diagnostics.cjs').run(window, folder);
  console.log("Checking transmutationFees");
  await window.webContents.executeJavaScript("Workspace.tabAction(Workspace.snapshot().active, 'others')");
  result.transmutationFees = await require('./transmutation-fees-diagnostics.cjs').run(window, folder);
  console.log("Checking qualityFeatures");
  await window.webContents.executeJavaScript("Workspace.tabAction(Workspace.snapshot().active, 'others')");
  result.qualityFeatures = await require('./quality-features-diagnostics.cjs').run(window, folder);
  console.log("Checking themes");
  await window.webContents.executeJavaScript("Workspace.tabAction(Workspace.snapshot().active, 'others')");
  result.themes = await require('./theme-diagnostics.cjs').run(window, folder);
  console.log("Checking workspace");
  result.workspace = await require("./workspace-diagnostics.cjs").run(window, folder);
  result.onDemandCatalog = await require('./on-demand-catalog-diagnostics.cjs').run(window, folder);
  result.catalogSearch = await require('./catalog-search-diagnostics.cjs').run(window, folder);
  result.interface = await require('./interface-regressions.cjs').run(window, folder);
  result.compact = await require('./compact-result-diagnostics.cjs').run(window, folder);
  result.advanced = await require('./advanced-settings-diagnostics.cjs').run(window, folder);
  result.missingData = await require('./missing-data-diagnostics.cjs').run(window, folder);
  result.quickNavigation = await require('./quick-navigation-diagnostics.cjs').run(window, folder);
  result.ingredients = await require('./ingredient-tree-diagnostics.cjs').run(window, folder);
  result.procurement = await require('./compact-procurement-diagnostics.cjs').run(window, folder);
  result.header = await require('./compact-header-diagnostics.cjs').run(window, folder);
  result.screenLayout = await require('./screen-layout-diagnostics.cjs').run(window, folder);
  result.blockSummaries = await require('./block-summary-diagnostics.cjs').run(window, folder);
  result.screenViews = await require('./screen-views-diagnostics.cjs').run(window, folder);
  result.procurementFocus = await require('./procurement-focus-diagnostics.cjs').run(window, folder);
  result.settingsSearch = await require('./settings-search-diagnostics.cjs').run(window, folder);
  result.cityAllocation = await require('./city-allocation-diagnostics.cjs').run(window, folder);
  result.procurementAuto = await require('./procurement-auto-diagnostics.cjs').run(window, folder);
  result.shippingOrdersHistory = await require('./shipping-orders-history-diagnostics.cjs').run(window, folder);
  result.batchCards = await require('./batch-cards-diagnostics.cjs').run(window, folder);
  result.batchOperations = await require('./batch-operations-diagnostics.cjs').run(window, folder);
  result.csp = await window.webContents.executeJavaScript("fetch(location.href).then(r => r.headers.get('content-security-policy'))");
  assert.ok(result.csp.includes("script-src 'self'"));
  await window.webContents.executeJavaScript("localStorage.setItem('desktop-diagnostics', 'persisted'); document.querySelector('button.nav[data-mode=character]').click();");
  const character = await window.webContents.executeJavaScript("!document.getElementById('character-content').hidden");
  assert.equal(character, true);
  const loaded = once(window.webContents, 'did-finish-load'); window.webContents.reload(); await loaded;
  assert.equal(await window.webContents.executeJavaScript("localStorage.getItem('desktop-diagnostics')"), 'persisted');
  await window.webContents.executeJavaScript("localStorage.removeItem('desktop-diagnostics'); document.querySelector('button.nav[data-mode=character]').click();");
  if (process.argv.includes('--check-release')) {
    const state = await updates.action();
    assert.ok(['current', 'available'].includes(state.phase), JSON.stringify(state));
    result.releaseCheck = state;
    if (state.phase === 'current') {
      await new Promise(resolve => setTimeout(resolve, 4200));
      result.updateNoticeDismissed = await window.webContents.executeJavaScript("document.getElementById('app-update-status').hidden");
      assert.equal(result.updateNoticeDismissed, true);
    }
  }
  if (process.argv.includes('--download-release')) {
    const { autoUpdater } = require('electron-updater');
    if (updates.snapshot().phase !== 'available') {
      autoUpdater.currentVersion = new (require('semver').SemVer)('0.0.0');
      assert.equal((await updates.action()).phase, 'available');
    }
    result.releaseDownload = await updates.action();
    assert.equal(result.releaseDownload.phase, 'ready');
    assert.equal(autoUpdater.autoInstallOnAppQuit, false);
  }
  // Return to the food page for a consistent screenshot of the update control.
  await window.webContents.executeJavaScript("document.querySelector('button.nav[data-mode=food]').click()");
  await new Promise(resolve => setTimeout(resolve, 1000));
  const screenshot = await window.webContents.capturePage();
  fs.writeFileSync(path.resolve(folder, 'desktop.png'), screenshot.toPNG());
  result.errors = errors;
  assert.deepEqual(errors.filter(message => !/Failed to load resource.*(net::|status of)/.test(message)), []);
  fs.writeFileSync(path.resolve(folder, 'diagnostics.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  clearTimeout(timeout);
}
module.exports = { run };
