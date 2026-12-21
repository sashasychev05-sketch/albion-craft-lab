'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const PriceBook = require('../dist/price-book.js');

const w = {};
for (const file of ['data', 'food-focus-data', 'gear-data', 'extras-data', 'accessory-data',
  'mastery-data', 'training-thresholds-data', 'mastery-engine', 'economy-data', 'craft-journal-engine',
  'catalog-engine', 'sale-math', 'extras-engine', 'city-allocation-model', 'engine', 'training-planner']) {
  vm.runInNewContext(fs.readFileSync(__dirname + '/../dist/' + file + '.js', 'utf8'), {window:w});
}
const { TrainingPlanner: planner, MASTERY_DATA: data, MasteryMath: math } = w;
const recipe = id => w.ALBION_DATA.recipes.find(r => r.id === id);
const sword = recipe('T4_MAIN_SWORD');
const spec = data.nodes.CRAFT_SWORDS_SWORD;
const branch = data.nodes.CRAFT_SWORDS;
const goal = {from:0,to:1,maxTier:5,enchantment:'0',rrrOverride:0,station:0,
  tax:0,setup:0,withJournals:false,premium:false};
const prices = (id,city,action) => ({city,price:action === 'sell' ? 1200 : 100});
const run = (options = {}, read = prices) => planner.compare(sword, spec, {...goal, ...options}, read);
const close = (x,y) => assert.ok(Math.abs(x-y)<0.00001,x+' versus '+y);

test('Specialization compares only valid tiers and enchants of one item, common mastery can compare siblings', () => {
  assert.equal(planner.preferredNode(sword), spec);
  const family = run({maxTier:8,enchantment:'all'});
  assert.equal(family.rows.length,25);
  assert.equal(family.tiers.length,5);
  assert.ok(family.rows.every(x=>x.recipe.id.includes('_MAIN_SWORD') && x.plan.required===28848));
  assert.ok(family.tiers.every(x=>x.length===5));
  const all = planner.compare(sword,branch,{...goal,scope:'branch'},prices);
  assert.ok(all.rows.some(x=>x.recipe.id==='T4_2H_CLAYMORE'));
  assert.ok(all.rows.every(x=>math.matches(x.recipe.id,branch.patterns)&&x.recipe.tier<=5&&x.recipe.ench===0));
  const cloth = recipe('T6_CLOTH');
  assert.equal(planner.preferredNode(cloth).template,'REFINE_T6');
  const restricted=planner.compare(cloth,planner.preferredNode(cloth),{...goal,from:1,to:2,maxTier:8},prices);
  assert.ok(restricted.rows.length>0&&restricted.rows.every(x=>x.recipe.tier===6));
  assert.equal(restricted.alternatives.filter(x=>x.plan.valid).length,1);
});

test('Unlock levels, incomplete progress and invalid goals', () => {
  assert.deepEqual([0,1,9,10,29,30,59,60,99,100].map(planner.unlockedTier),[3,4,4,5,5,6,6,7,7,8]);
  for (const bad of [{from:1},{from:0.2},{to:101},{progress:100},{progress:-1},{progress:101},
    {budget:0},{tax:95,setup:5},{station:-1},{rrrOverride:96},{method:'oops'}]) {
    const result = run(bad);
    assert.ok(result.reason && !result.rows.length && !result.best,JSON.stringify(bad));
  }
  assert.equal(run({maxTier:3}).rows.length,0);
  assert.equal(run({progress:50}).selected.plan.required,14424);
  assert.equal(run({progress:50,premium:true}).selected.plan.quantity,18);
});

test('Ranking distinguishes minimum startup investment, net after sale, and a hard silver budget', () => {
  const market = (id,city,action) => {
    const t5=id.startsWith('T5_');
    const price=action==='sell'?(t5?12500:1200):(t5?500:100);
    return {price,city};
  };
  const full = run({},market);
  assert.equal(full.best.recipe.id,'T5_MAIN_SWORD');
  assert.equal(full.best.plan.quantity,14);
  assert.equal(full.best.upfront,168000);
  assert.equal(full.best.net,-7000);
  assert.equal(full.nextTier.recipe.id,'T4_MAIN_SWORD');
  assert.equal(full.savings,71800);
  assert.equal(run({objective:'upfront'},market).best.recipe.id,sword.id);
  const limited=run({budget:129600},market);
  assert.equal(limited.best.recipe.id,sword.id);
  assert.equal(limited.affordable,1);
  assert.equal(limited.savings,null);
  assert.equal(limited.rows[1].overBudget,true);
  assert.equal(run({budget:129599},market).best,null);
});

test('Missing quotes never look like free inputs or free sales, but investment can be ranked without a sale', () => {
  for (const price of [0,null,NaN,Infinity,-20,undefined]) {
    const market=(id,city,action)=>id.includes('METALBAR')?{price}:prices(id,city,action);
    const result=run({},market);
    assert.equal(result.priced,0);
    assert.equal(result.best,null);
    assert.equal(result.selected.upfront,null);
    assert.equal(result.selected.missing.length,1);
  }
  const noSale=(id,city,action)=>action==='sell'?{}:prices(id,city,action);
  assert.equal(run({},noSale).best,null);
  const upfront = run({objective:'upfront'},noSale);
  assert.equal(upfront.best.net,null);
  assert.equal(upfront.best.upfront,33600);
  const zero=(id,city,action)=>id.startsWith('T5_')?{}:prices(id,city,action);
  assert.equal(run({},zero).best.recipe.id,sword.id);
});

test('Journal inputs and proceeds agree with workshop, premiums and study fame do not fill extra books', () => {
  const config={withJournals:true,tax:4,setup:2.5,station:300,rrrOverride:24.81,city:'Lymhurst',buyCity:'Martlock'};
  const row=run(config).selected;
  assert.equal(row.cost.journals.count,8);
  assert.equal(row.inputs.length,3);
  assert.equal(row.inputs[2].id,'T4_JOURNAL_WARRIOR_EMPTY');
  assert.equal(row.inputs[2].city,'Martlock');
  assert.equal(row.sales[1].city,'Lymhurst');
  assert.equal(row.cost.fees,54*sword.fee300);
  close(row.proceeds,(54+8)*1200*0.935);
  close(row.net,-row.cost.profit);
  const withoutFull=(id,...args)=>id.endsWith('_FULL')?null:prices(id,...args);
  assert.equal(run(config,withoutFull).selected.net,null);
  assert.ok(run(config,withoutFull).selected.upfront>0);
  const study=run({...config,method:'craftStudy',studyFee:10,premium:true}).selected;
  assert.equal(study.plan.quantity,10);
  assert.equal(study.sales.length,1);
  assert.equal(study.sales[0].quantity,1);
  assert.equal(study.sales[0].id,'T4_JOURNAL_WARRIOR_FULL');
  close(study.net,study.cost.cost+100-1200*0.935);
});

test('Only purchased items are paid for in buy-to-study, including study fee; selling is impossible', () => {
  const row=run({method:'buyStudy',studyFee:45,focus:true,withJournals:true,studySpeed:10}).selected;
  assert.equal(row.inputs.length,1);
  assert.equal(row.inputs[0].id,sword.id);
  assert.equal(row.sales.length,0);
  assert.equal(row.cost,null);
  assert.equal(row.plan.craftOperations,0);
  assert.equal(row.plan.studied,20);
  assert.equal(row.net,2900);
  assert.equal(row.time,2);
  assert.equal(run({method:'craftStudy'}).selected.plan.studied,15);
});

test('Automatic comparison picks a viable method per recipe and offers all prices in the editor', () => {
  const result=run({method:'auto'});
  assert.equal(result.best.method,'buyStudy');
  assert.equal(result.best.net,500);
  assert.equal(result.best.priceLines.length,4);
  const expensiveReady=(id,city,action)=>action==='buy'&&id.includes('SWORD')?{price:1e6}:prices(id,city,action);
  assert.equal(run({method:'auto'},expensiveReady).best.method,'craftStudy');
  const richSale=(id,city,action)=>action==='sell'?{price:4000}:prices(id,city,action);
  assert.equal(run({method:'auto'},richSale).best.method,'craft');
  assert.equal(run({method:'auto',budget:700},richSale).best.method,'buyStudy');
  assert.equal(run({method:'auto',budget:300},richSale).best,null);
});

test('Station observations affect one exact recipe, a single operation has a full starting kit', () => {
  const observations={T4_MAIN_SWORD:{fameOverride:50000,studyFameOverride:30000}};
  const result=run({observations,rrrOverride:45,focus:true,focusOverrides:{T4_MAIN_SWORD:23}});
  const row=result.selected;
  assert.equal(row.plan.quantity,1);
  assert.equal(row.cost.focus,23);
  assert.equal(row.inputs[0].buy,16);
  assert.equal(row.inputs[1].buy,8);
  assert.equal(result.rows.find(x=>x.recipe.tier===5).plan.quantity,14);
  assert.equal(result.alternatives.find(x=>x.method==='buyStudy').plan.quantity,1);
  const enchanted=run({observations,enchantment:'1'});
  assert.equal(enchanted.rows.find(x=>x.recipe.tier===4).plan.quantity,27);
  const levels={CRAFT_SWORDS:60,CRAFT_SWORDS_SWORD:25};
  assert.ok(math.efficiency(sword,levels,data)>math.efficiency(sword,{},data));
  assert.equal(math.efficiency(sword,levels,data),math.efficiency(recipe('T4_MAIN_SWORD@1'),levels,data));
});

test('Black Market uses a bid, no listing fee, and journal sales stay in the crafting city', () => {
  const row=run({sellCity:'Black Market',city:'Bridgewatch',saleMode:'sell',setup:10,tax:4,withJournals:true}).selected;
  assert.equal(row.sale.action,'bid');
  assert.equal(row.sales[1].city,'Bridgewatch');
  assert.equal(row.craft.saleMode,'buy');
  close(row.proceeds,(54+8)*100*0.96);
  close(row.net,-row.cost.profit);
});

test('Meals use whole batches, share one XP target and preserve the alternate food XP table', () => {
  const meal=recipe('T8_MEAL_STEW');
  const cook=planner.preferredNode(meal);
  const result=planner.compare(meal,cook,{from:0,to:100,method:'craftStudy'},prices);
  assert.equal(result.selected.plan.required,4035884);
  assert.equal(result.selected.plan.quantity,2500);
  for (const x of result.rows) {
    assert.equal(x.plan.quantity%x.recipe.output,0);
    assert.equal(x.plan.quantity,x.plan.rows.at(-1).quantity);
    assert.ok(x.plan.quantity*x.plan.perItem>=x.plan.required-1e-6);
    assert.ok(x.plan.extraFame<x.plan.perOperation);
  }
  const ref = planner.compare(meal,cook,{from:0,to:100,xpMode:'reference'},prices);
  assert.equal(ref.selected.plan.required,4035768);
});

test('Multi-item edits are atomic, server/city specific and only newer market prices take precedence', () => {
  let raw=null,writes=0,broken=false;
  const store={getItem:()=>raw,setItem:(_,s)=>{if(broken)throw Error('storage');writes++;raw=s;}};
  const book=PriceBook.create(store,()=>Date.UTC(2026,1,1,12));
  const row={server:'europe',city:'Lymhurst',quality:1,action:'buy',id:'T4_METALBAR',price:270};
  const other={...row,id:'T4_LEATHER',price:150};
  book.setMany([row,other]);
  assert.equal(writes,1);
  const get=(city='Lymhurst',server='europe')=>book.get(server,row.id,city,1,'buy')?.price;
  assert.equal(get(),270);
  assert.equal(get('Martlock'),undefined);
  assert.equal(get('Lymhurst','east'),undefined);
  assert.throws(()=>book.setMany([{...row,price:900},{...other,price:-1}]));
  assert.equal(get(),270);
  assert.equal(writes,1);
  broken=true;
  assert.throws(()=>book.setMany([{...row,price:900}]));
  assert.equal(get(),270);
  broken=false;
  book.observe([{...row,timestamp:'2026-02-01T11:59:59Z',price:330}],'scanner');
  assert.equal(get(),270);
  book.observe([{...row,timestamp:'2026-02-01T12:00:01Z',price:390}],'scanner');
  assert.equal(get(),390);
  assert.equal(PriceBook.create(store).get('europe',other.id,other.city,1,'buy').price,150);
});
