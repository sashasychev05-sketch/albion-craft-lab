'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');

async function run(window, folder) {
  const execute = code => window.webContents.executeJavaScript(code);
  const settle = () => execute('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  const screenshot = async name => {
    await settle();
    await new Promise(resolve => setTimeout(resolve,130));
    fs.writeFileSync(path.join(folder, name + '.png'), (await window.webContents.capturePage()).toPNG());
  };
  const inject = () => execute(`
    window.trainingTest = {
      field: name => document.getElementById('train-' + name),
      set(name, value) {
        const input = this.field(name);
        if (input.type === 'checkbox') input.checked = value;
        else input.value = value;
        input.dispatchEvent(new Event('change', {bubbles:true}));
      },
      result: () => ActivityViews.training.result().comparison,
      best: () => ActivityViews.training.result().comparison.best?.recipe.id || null
    };
    true
  `);
  await inject();
  if (process.argv.includes('--live-market')) {
    // Optional real AODP check. Never makes assertions about which tier is cheapest.
    const live = await execute(`(async () => {
      const t = trainingTest;
      CraftApp.navigate('training');
      Workspace.selectItem('T4_MAIN_SWORD','training');
      t.set('from',25);
      t.set('to',35);
      t.set('enchant','0');
      t.set('city','Lymhurst');
      t.set('destination','');
      t.set('sale-mode','sell');
      const view = ActivityViews.training;
      view.refresh(true);
      const status = t.field('market-status');
      const deadline = Date.now() + 100000;
      while (/Обновляю|Загружено позиций/.test(status.textContent) && Date.now() < deadline)
        await new Promise(resolve => setTimeout(resolve,200));
      const summary=()=>({best:t.best(),coverage:t.result().priced,tiers:t.result().rows.map(r=>({
        id:r.recipe.id,net:r.net,upfront:r.upfront,method:r.method,
        missing:r.missing.map(x=>[x.id,x.action,x.reason])}))});
      const withJournals=summary();
      t.set('sort','upfront');
      const investment=summary();
      t.set('sort','net');
      t.set('method','auto');
      const methods=summary();
      t.field('goal').scrollIntoView({block:'start',behavior:'instant'});
      const quotes = ['T4_LEATHER','T4_METALBAR','T4_MAIN_SWORD'].map(id=>{
        const q=view.market.row('europe',id,'Lymhurst',1);
        return [id,q?.sell_price_min,q?.sell_price_min_date];
      });
      return {status:status.textContent,withJournals,investment,methods,quotes};
    })()`);
    await screenshot('live-market');
    assert.ok(live.quotes.some(([,p])=>p>0),live.status);
    return {live};
  }
  const entry = await execute(`(() => {
    MasteryUI.setLevel('CRAFT_SWORDS', 60);
    MasteryUI.setLevel('CRAFT_SWORDS_SWORD', 25);
    CraftApp.open('T4_MAIN_SWORD', {craftCity:'Lymhurst',craftPlace:'city',station:300,focus:false,
      premium:true,withJournals:true,sellCity:'Lymhurst',saleMode:'sell',quantity:123});
    CraftApp.cancelMarket();
    const button = document.getElementById('craft-training');
    const visible = button.checkVisibility();
    button.click();
    const t = trainingTest;
    document.querySelector('[data-train-add="10"]').click();
    return {visible,mode:Workspace.activeMode(),from:t.field('from').value,to:t.field('to').value,
      node:t.field('node').value,tiers:t.result().tiers.length,ranked:t.result().priced};
  })()`);
  assert.deepEqual(entry, {visible:true,mode:'training',from:'25',to:'35',node:'CRAFT_SWORDS_SWORD',tiers:4,ranked:0});
  await screenshot('no-prices');
  const ready = await execute(`(() => {
    const t=trainingTest;
    for(const [tier,metal,leather,sale] of [[4,300,250,4500],[5,900,740,14600],[6,2900,2600,39000],[7,7300,6700,79000]]) {
      for(const [item,action,price] of [['METALBAR','buy',metal],['LEATHER','buy',leather],['MAIN_SWORD','sell',sale],
        ['JOURNAL_WARRIOR_EMPTY','buy',100*tier],['JOURNAL_WARRIOR_FULL','sell',180*tier]]) {
        PriceBook.set('europe','T'+tier+'_'+item,'Lymhurst',1,action,price);
      }
    }
    document.dispatchEvent(new Event('pricebookchange'));
    return {winner:t.best(),priced:t.result().priced,net:t.result().best.net,amount:t.result().best.plan.quantity};
  })()`);
  assert.equal(ready.priced, 4);
  assert.equal(ready.winner,'T5_MAIN_SWORD');
  await screenshot('comparison');
  await execute(`document.querySelector('[data-train-expand="5"]').click();true`);
  await screenshot('expanded');
  const edited = await execute(`(() => {
    document.querySelector('[data-train-price="T5_MAIN_SWORD@1"]').click();
    const inputs=[...document.querySelectorAll('#train-price-lines input')];
    return {open:document.querySelector('.train-price-editor').open,inputs:inputs.length};
  })()`);
  assert.ok(edited.open && edited.inputs >= 3);
  await screenshot('manual-prices');
  const recorded = await execute(`(() => {
    const t=trainingTest;
    const chooser=t.field('price-recipe');
    if(!chooser.checkVisibility() || !chooser.selectedOptions[0].text.includes('T5.1'))throw Error('Incorrect price editor tier');
    document.querySelector('#train-price-lines input').value=1700;
    t.set('price-recipe','T6_MAIN_SWORD@1');
    document.querySelector('#train-price-lines input').value=3500;
    t.set('price-recipe','T5_MAIN_SWORD@1');
    if(document.querySelector('#train-price-lines input').value!=='1700')throw Error('Switched tier lost pending price');
    document.querySelector('.train-price-editor form').requestSubmit();
    if(PriceBook.get('europe','T6_METALBAR_LEVEL1@1','Lymhurst',1,'buy')?.price!==3500)throw Error('Second tier not saved');
    return PriceBook.get('europe','T5_METALBAR_LEVEL1@1','Lymhurst',1,'buy')?.price;
  })()`);
  assert.equal(recorded, 1700);
  const strategy = await execute(`(() => {
    const t=trainingTest;
    t.set('budget',500);
    const noChoice=!t.best()&&t.field('advice').textContent.includes('не хватает');
    t.field('advice').querySelector('[data-train-clear-budget]').click();
    const restored=t.best();
    t.set('budget',1500000);
    t.set('method','auto');
    const discounted=t.result().best?.method;
    const within=t.result().best?.upfront<=1500000;
    PriceBook.set('europe','T5_MAIN_SWORD','Lymhurst',1,'buy',1000);
    document.dispatchEvent(new Event('pricebookchange'));
    const chosen=t.result().best?.method;
    const total=t.result().best?.net;
    const counts=[t.result().pricedMethods,t.result().methods];
    t.set('method','craft');
    t.set('budget','');
    t.set('to',25);
    const invalid=!t.best()&&t.field('apply').disabled&&t.field('bill').rows.length===0;
    t.set('to',35);
    return {noChoice,restored,discounted,within,chosen,total,counts,invalid};
  })()`);
  assert.ok(strategy.noChoice && strategy.within && strategy.invalid, JSON.stringify(strategy));
  assert.equal(strategy.restored,ready.winner);
  assert.equal(strategy.discounted,'craftStudy');
  assert.equal(strategy.chosen,'buyStudy');
  assert.equal(strategy.total,92000);
  assert.deepEqual(strategy.counts,[9,60]);
  const selection = await execute(`(() => {
    const t=trainingTest;
    t.field('advice').querySelector('[data-train-plan]').click();
    return {id:Workspace.selectedItem(),cost:t.result().selected.net,rows:t.field('bill').rows.length,
      quantity:t.result().selected.plan.quantity,from:t.field('from').value,node:t.field('node').value};
  })()`);
  assert.equal(selection.id,ready.winner);
  assert.equal(selection.cost,ready.net);
  assert.equal(selection.rows,3);
  assert.equal(selection.from,'25');
  assert.ok(await execute("trainingTest.field('bill').textContent.includes('Журнал кузнеца T5')"));
  await screenshot('bill');
  const transferred = await execute(`(() => {
    const trainingTab=Workspace.snapshot().active;
    trainingTest.field('apply').click();
    CraftApp.cancelMarket();
    const {recipe,result,config}=CraftApp.snapshot();
    return {trainingTab,mode:Workspace.activeMode(),id:recipe.id,quantity:result.amount,net:-result.profit,buffer:config.buffer,missing:result.missing};
  })()`);
  assert.equal(transferred.mode,'gear');
  assert.equal(transferred.id,selection.id);
  assert.equal(transferred.quantity,selection.quantity);
  assert.equal(transferred.missing,false);
  assert.ok(Math.abs(transferred.net - ready.net)<0.001);
  assert.equal(transferred.buffer,0);
  await screenshot('workshop');
  const contexts = await execute(`(() => {
    const t=trainingTest;
    Workspace.activate(${JSON.stringify(transferred.trainingTab)});
    const before=t.best();
    Workspace.changeServer('east');
    const east=t.best();
    Workspace.changeServer('europe');
    const europe=t.best();
    t.set('method','buyStudy');
    const purchase={rows:t.field('bill').rows.length,applyHidden:t.field('apply').hidden};
    t.set('method','craft');
    window.scrollTo({top:0,behavior:'instant'});
    return {before,east,europe,purchase};
  })()`);
  assert.deepEqual(contexts,{before:ready.winner,east:null,europe:ready.winner,purchase:{rows:1,applyHidden:true}});
  const reloaded = once(window.webContents,'did-finish-load');
  window.webContents.reload();
  await reloaded;
  await inject();
  assert.equal(await execute('trainingTest.best()'), ready.winner);
  const widths = [];
  for (const width of [1220, 800]) {
    window.setContentSize(width, 880);
    await new Promise(resolve => setTimeout(resolve,300));
    if(width === 800)await execute("document.getElementById('navigation-close').click();true");
    await execute("trainingTest.field('advice').scrollIntoView({block:'start',behavior:'instant'});true");
    await screenshot('comparison-' + width);
    const layout = await execute('({width:innerWidth,page:document.documentElement.scrollWidth,table:trainingTest.field("ranking").scrollWidth,container:trainingTest.field("ranking").clientWidth})');
    assert.ok(layout.page <= layout.width + 1, JSON.stringify(layout));
    widths.push(layout);
  }
  window.setContentSize(1440,960);
  await execute("document.getElementById('sidebar-toggle').click();true");
  const branch = await execute(`(() => {
    CraftApp.navigate('character');
    document.querySelector('[data-character-category="weapons"]').click();
    document.querySelector('[data-train-node="CRAFT_SWORDS"]').click();
    const t=trainingTest;
    t.set('enchant','0');
    return {mode:Workspace.activeMode(),node:t.field('node').value,from:t.field('from').value,
      whole:t.field('branch').checked,items:t.result().rows.length};
  })()`);
  assert.equal(branch.mode,'training');
  assert.equal(branch.node,'CRAFT_SWORDS');
  assert.equal(branch.from,'60');
  assert.ok(branch.whole && branch.items>5);
  await screenshot('branch');
  const focus = await execute(`(() => {
    const t=trainingTest;
    const r=ALBION_DATA.recipes.find(x=>x.id==='T4_MAIN_SWORD');
    const eff=MasteryMath.efficiency(r,MasteryUI.levels(),MASTERY_DATA);
    CharacterProfiles.observeFocus(r.id,39,eff);
    ActivityViews.training.use(r,'CRAFT_SWORDS_SWORD');
    t.set('to',26);
    t.set('focus',true);
    t.set('fame',1000000);
    const initial=t.result().selected;
    t.set('tier',5);
    const another=t.result().selected;
    t.set('tier',4);
    const remembered=t.field('fame').value;
    t.field('apply').click();
    CraftApp.cancelMarket();
    const {result}=CraftApp.snapshot();
    return {one:initial.plan.quantity,focus:initial.cost.focus,other:another.plan.quantity,remembered,
      transferred:result.focus,items:result.bill.map(x=>x.buy),consistent:Math.abs(initial.net+result.profit)<0.001};
  })()`);
  assert.ok(focus.other>1 && focus.consistent,JSON.stringify(focus));
  assert.equal(focus.one,1);
  assert.equal(focus.remembered,'1000000');
  assert.equal(focus.focus,39);
  assert.equal(focus.transferred,39);
  assert.deepEqual(focus.items,[16,8]);
  const catalog=await execute(`(() => {
    const t=trainingTest;
    CraftApp.navigate('training');
    t.set('from',18);
    t.set('to',28);
    t.set('budget',5000000);
    t.set('method','auto');
    CatalogPanel.sync();
    CatalogPanel.show();
    CatalogPanel.choose('T6_MAIN_SWORD@1');
    CatalogPanel.hide();
    const preserved=[Workspace.selectedItem(),t.field('from').value,t.field('to').value,
      t.field('budget').value,t.field('method').value,t.field('fame').value];
    CraftApp.navigate('prices');
    PriceBookUI.select('T5_JOURNAL_WARRIOR_EMPTY');
    const city=document.getElementById('book-city');
    city.value='Lymhurst';
    city.dispatchEvent(new Event('change',{bubbles:true}));
    const empty=document.querySelector('[data-book-item="T5_JOURNAL_WARRIOR_EMPTY"][data-book-action="buy"]')?.value;
    PriceBookUI.select('T5_JOURNAL_WARRIOR_FULL');
    const full=document.querySelector('[data-book-item="T5_JOURNAL_WARRIOR_FULL"][data-book-action="sell"]')?.value;
    return {preserved,empty,full};
  })()`);
  assert.deepEqual(catalog.preserved,['T6_MAIN_SWORD@1','18','28','5000000','auto','']);
  assert.equal(catalog.empty,'500');
  assert.equal(catalog.full,'900');
  return {entry,ready,edited,recorded,strategy,selection,transferred,contexts,widths,branch,focus,catalog};
}

module.exports = {run};
