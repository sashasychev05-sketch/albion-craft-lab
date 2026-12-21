(function (root) {
  'use strict';

  const { ALBION_DATA: data, MASTERY_DATA: mastery, MasteryMath, CraftEngine, CraftJournalMath, CatalogMath } = root;
  const methods = ['craft', 'craftStudy', 'buyStudy'];
  const branches = new Map();
  const related = new Map();
  const journals = new Map();
  // UnlockTier in the CRAFT_BASE and FARM_BASE game templates (achievements.json).
  const unlocks = [[1, 4], [10, 5], [30, 6], [60, 7], [100, 8]];

  function nodesFor(recipe) {
    const base = recipe.id.split('@')[0];
    if (!related.has(base)) {
      related.set(base, Object.values(mastery.nodes).filter(node => MasteryMath.matches(base, node.patterns)));
    }
    return related.get(base);
  }

  function preferredNode(recipe, nodes = nodesFor(recipe)) {
    return nodes.find(n => n.template === 'REFINE_T' + recipe.tier)
      || nodes.find(n => n.kind === 'specialization') || nodes[0];
  }

  function unlockedTier(level) {
    return unlocks.findLast(([required]) => level >= required)?.[1] || 3;
  }

  function recipesFor(node) {
    if (!branches.has(node.id)) {
      const recipes = data.recipes.filter(r => MasteryMath.matches(r.id.split('@')[0], node.patterns));
      branches.set(node.id, recipes);
    }
    return branches.get(node.id);
  }

  function journalFor(recipe) {
    if (!journals.has(recipe.id)) {
      journals.set(recipe.id, CraftJournalMath.eligible(recipe, root.ECONOMY_DATA)[0] || null);
    }
    return journals.get(recipe.id);
  }

  function variants(recipe, node, config) {
    const family = CatalogMath.family(recipe.id);
    return recipesFor(node).filter(r =>
      (config.scope === 'branch' || CatalogMath.family(r.id) === family)
      && r.tier <= config.maxTier
      && (config.enchantment === 'all' || r.ench === Number(config.enchantment)));
  }

  function marketIds(recipes, withJournals) {
    const ids = new Set();
    for (const recipe of recipes) {
      ids.add(recipe.id);
      for (const m of recipe.mats) ids.add(m.id);
      const journal = withJournals && journalFor(recipe);
      if (journal) {
        ids.add(journal.id + '_EMPTY');
        ids.add(journal.id + '_FULL');
      }
    }
    return [...ids];
  }

  function problem(node, c) {
    if (!node) return 'Для этого предмета нет мастерства в базе.';
    if (c.method !== 'auto' && !methods.includes(c.method)) return 'Выберите способ прокачки.';
    if (c.budget != null && !(Number.isFinite(c.budget) && c.budget > 0 && c.budget <= 1e15))
      return 'Укажите бюджет больше нуля или оставьте поле пустым.';
    if (![c.from, c.to].every(Number.isInteger) || c.from < 0 || c.to > node.maxLevel || c.to <= c.from)
      return 'Укажите целые уровни от 0 до ' + node.maxLevel + '. Цель должна быть выше начального уровня.';
    if (!(c.progress >= 0 && c.progress <= 100)) return 'Укажите прогресс от 0 до 100%.';
    if (c.progress === 100 && c.to === c.from + 1) return 'Цель уже достигнута. Выберите следующий уровень.';
    if (![c.station, c.bonus, c.dailyBonus, c.studyFee, c.tax, c.setup, c.craftSpeed, c.studySpeed, c.productionBonus]
        .every(v => Number.isFinite(v) && v >= 0 && v <= 1e9))
      return 'Проверьте тариф, бонусы, комиссии и скорость. Нужны неотрицательные числа.';
    if (c.tax + (c.saleMode === 'sell' ? c.setup : 0) >= 100)
      return 'Сумма налога и комиссии должна быть меньше 100%.';
    if (c.rrrOverride != null && !(c.rrrOverride >= 0 && c.rrrOverride <= 95))
      return 'Укажите возврат от 0 до 95% или оставьте поле пустым.';
    return '';
  }

  function priceReader(quote, config) {
    const cache = new Map();
    return (id, city, action) => {
      const key = [id, city, action].join('|');
      if (!cache.has(key)) {
        const value = quote(id, city, action) || {};
        const price = Number.isFinite(value.price) && value.price > 0 ? value.price : 0;
        cache.set(key, { ...value, id, action, price, city: value.city || city || config.city });
      }
      return cache.get(key);
    };
  }

  function estimate(recipe, node, method, config, read) {
    const c = config;
    // Observations from a station describe only the exact tier and enchantment.
    const options = { ...c, method, ...c.observations?.[recipe.id] };
    const plan = MasteryMath.train(recipe, node, options, mastery);
    if (!plan.valid) return { recipe, method, plan };
    if (!Number.isSafeInteger(plan.quantity) || plan.quantity <= 0 || plan.quantity > 1e8)
      return { recipe, method, plan: { valid: false, reason: 'Проверьте славу и размер партии.', rows: [] } };

    const buying = method === 'buyStudy';
    const selling = method === 'craft';
    if (selling && c.sellCity === 'Black Market' && recipe.kind !== 'bags' && !recipe.blackMarket)
      return {recipe, method, plan:{valid:false,reason:'Этот предмет нельзя продать на Чёрном рынке.',rows:[]}};
    const saleAction = c.saleMode === 'buy' ? 'bid' : 'sell';
    const sale = selling ? read(recipe.id, c.sellCity, saleAction) : null;
    const purchase = buying ? read(recipe.id, c.buyCity, 'buy') : null;
    const journalCity = c.sellCity === 'Black Market' ? c.city : c.sellCity;
    const journal = !buying && c.withJournals && journalFor(recipe);
    const journalBuyCity = c.buyCity || (journal && read(journal.id + '_EMPTY', '', 'buy').city) || c.city;
    const craft = {
      quantity: plan.quantity, volumeMode: 'quantity', focus: c.focus, premium: c.premium,
      craftCity: c.city, craftPlace: 'city', dailyBonus: c.productionBonus,
      manualReturn: c.rrrOverride != null,
      rrr: c.rrrOverride ?? CraftEngine.returnRate(recipe.kind, c.city, c.focus, recipe.category, 'city', c.productionBonus),
      unitFee: recipe.fee300, station: c.station, buffer: 0, chain: false, heartMode: 'standard', ensureFirstCraft: true,
      quality: 1, saleMode: c.saleMode, salePrice: sale?.price || 0, sellCity: c.sellCity,
      tax: c.tax, setup: c.setup, characters: 0, withJournals: c.withJournals,
      journalBuyCity, journalCity
    };
    if (c.focus && !buying) {
      craft.focusSource = 'levels';
      craft.masteryLevels = c.levels;
      craft.focusOverrides = c.focusOverrides;
    }
    const inputs = [];
    function materialPrice(id, material) {
      if (material?.purpose === 'journal-sale') return read(id, journalCity, saleAction);
      if (material?.purpose === 'journal-buy') return read(id, craft.journalBuyCity, 'buy');
      return read(id, c.buyCity, 'buy');
    }
    const cost = buying ? null : CraftEngine.calculate(recipe, craft, data, materialPrice);
    if (cost?.planErrors.length)
      return { recipe, method, plan: { valid: false, reason: cost.planErrors[0].message, rows: [] } };
    if (buying) {
      inputs.push({ ...purchase, buy: plan.quantity, cost: plan.quantity * purchase.price });
    } else {
      for (const line of cost.bill) inputs.push({ ...materialPrice(line.id, line), ...line });
    }

    const book = cost?.journals;
    const sales = [];
    if (selling) sales.push({ ...sale, quantity: plan.quantity });
    if (book?.count > 0) sales.push({ ...read(book.full, journalCity, saleAction), quantity: book.count });
    const studyCost = plan.studied * c.studyFee;
    const ready = inputs.every(x => x.price > 0);
    const upfront = ready ? (buying ? plan.quantity * purchase.price : cost.cost) + studyCost : null;
    const proceeds = sales.every(x => x.price > 0)
      ? sales.reduce((sum, x) => sum + x.quantity * x.price, 0) * root.SaleMath.retained(c.tax, c.saleMode === 'sell' ? c.setup : 0)
      : null;
    const net = ready && proceeds !== null ? upfront - proceeds : null;
    const time = (!plan.craftOperations || c.craftSpeed > 0) && (!plan.studied || c.studySpeed > 0)
      ? (buying ? 0 : plan.quantity / c.craftSpeed) + (selling ? 0 : plan.studied / c.studySpeed)
      : null;
    const quotes = [...inputs, ...sales];
    return {
      recipe, method, plan, craft, cost, inputs, sales, sale, studyCost, upfront, proceeds, net, time,
      missing: quotes.filter(x => !x.price), stale: quotes.some(x => x.price > 0 && x.age > 24),
      overBudget: c.budget != null && upfront != null && upfront > c.budget
    };
  }

  function compare(recipe, node, config, quote) {
    const c = {
      scope: 'family', enchantment: 'all', maxTier: 8, method: 'craft', objective: 'net',
      from: 0, to: 100, progress: 0, premium: true, bonus: 0, dailyBonus: 0, studyFee: 0,
      city: 'Lymhurst', buyCity: '', station: 300, productionBonus: 0, focus: false, levels: {},
      saleMode: 'sell', tax: 4, setup: 2.5, withJournals: true, craftSpeed: 0, studySpeed: 0,
      ...config
    };
    c.sellCity ||= c.city;
    if (c.sellCity === 'Black Market') c.saleMode = 'buy';
    const reason = problem(node, c);
    if (reason) return { reason, tiers: [], rows: [], alternatives: [], selected: null };
    const read = priceReader(quote, c);
    const objective = c.objective === 'upfront' ? 'upfront' : 'net';
    // Keep an over-budget option visible, but never recommend spending silver the player doesn't have.
    const rank = x => x[objective] == null ? 2 : x.overBudget ? 1 : 0;
    const ranking = (a, b) => rank(a) - rank(b)
      || (a[objective] ?? Infinity) - (b[objective] ?? Infinity)
      || (a.upfront ?? Infinity) - (b.upfront ?? Infinity)
      || a.recipe.tier - b.recipe.tier || a.recipe.ench - b.recipe.ench
      || a.plan.quantity - b.plan.quantity || a.recipe.id.localeCompare(b.recipe.id);
    const alternativesFor = r => methods.map(method => estimate(r, node, method, c, read));
    function choose(options) {
      if (c.method !== 'auto') return options.find(x => x.method === c.method);
      const possible = options.filter(x => x.plan.valid).sort(ranking);
      if (!possible.length) return options[0];
      // The editor must also offer the other sides of the market, even when only one method is priced.
      const lines = new Map();
      for (const x of possible) {
        for (const line of [...x.inputs, ...x.sales]) lines.set([line.id, line.city, line.action].join('|'), line);
      }
      return { ...possible[0], priceLines: [...lines.values()], methods: possible.length,
        pricedMethods: possible.filter(option => option[objective] != null).length };
    }
    const alternatives = alternativesFor(recipe);
    const selected = choose(alternatives);
    const candidates = variants(recipe, node, c);
    const rows = [];
    for (const variant of candidates) {
      const entry = variant.id === recipe.id ? selected
        : c.method === 'auto' ? choose(alternativesFor(variant)) : estimate(variant, node, c.method, c, read);
      if (entry?.plan.valid) rows.push(entry);
    }
    rows.sort(ranking);
    const groups = new Map();
    for (const row of rows) {
      if (!groups.has(row.recipe.tier)) groups.set(row.recipe.tier, []);
      groups.get(row.recipe.tier).push(row);
    }
    const tiers = [...groups.values()];
    const priced = rows.filter(row => row[objective] != null);
    const affordable = priced.filter(x => !x.overBudget);
    const best = affordable[0] || null;
    const nextTier = affordable.find(x => x.recipe.tier !== best.recipe.tier);
    const savings = nextTier ? nextTier[objective] - best[objective] : null;
    return { selected, alternatives, tiers, rows, best, nextTier, savings, priced: priced.length,
      methods: rows.reduce((sum,row) => sum + (row.methods ?? 1),0),
      pricedMethods: rows.reduce((sum,row) => sum + (row.pricedMethods ?? Number(row[objective]!=null)),0),
      affordable: affordable.length, objective };
  }

  root.TrainingPlanner = { nodesFor, preferredNode, unlockedTier, recipesFor, variants, marketIds, journalFor, compare };
})(typeof window !== 'undefined' ? window : globalThis);
