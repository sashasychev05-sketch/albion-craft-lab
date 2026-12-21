(function () {
  'use strict';

  const byId = id => document.getElementById(id);
  const el = key => byId('train-' + key);
  const planner = window.TrainingPlanner;
  const nodes = window.MASTERY_DATA.nodes;
  const recipes = new Map(window.ALBION_DATA.recipes.map(r => [r.id, r]));
  const methods = { craft: 'Крафт и продажа', craftStudy: 'Крафт и изучение', buyStudy: 'Покупка и изучение' };
  const journalNames = new Map();
  const cities = ['Lymhurst', 'Bridgewatch', 'Fort Sterling', 'Martlock', 'Thetford', 'Caerleon', 'Brecilien'];
  const tier = r => 'T' + r.tier + '.' + r.ench;
  const itemName = r => r.label || r.name;
  const icon = (r, size = 36) => window.ItemIcons.image(r.id, 1, size);
  const canSellBlack = r => r.kind === 'bags' || r.kind === 'gear' && r.blackMarket;
  const value = key => el(key).value;
  const numeric = key => Number(value(key));
  const optional = key => value(key) === '' ? null : numeric(key);
  const checked = key => el(key).checked;
  const toggle = (id, label, on = false) => `<label class="train-toggle"><input type="checkbox" id="train-${id}" ${on ? 'checked' : ''}>${label}</label>`;

  function create({view, number, select, opt, chart, csv, esc, fmt, name: fallbackName}) {
    function name(id) {
      const journal = id.match(/^(T\d+_JOURNAL_.+)_(EMPTY|FULL)$/);
      if (!journal) return fallbackName(id);
      if (!journalNames.has(journal[1]) && window.PRICE_CATALOG) {
        const label = window.PRICE_CATALOG.find(x => x.id === journal[1])?.name;
        journalNames.set(journal[1], label || 'Ремесленный журнал');
      }
      const title = journalNames.get(journal[1]) || 'Ремесленный журнал';
      return title.split(' (')[0] + ' ' + id.split('_')[0] + (journal[2] === 'EMPTY' ? ' · пустой' : ' · заполненный');
    }
    const cityOptions = cities.map(city => opt(city)).join('');
    const methodOptions = Object.entries(methods).map(([id, label]) => opt(id, label)).join('');
    const training = view('training', `
      <div class="train-layout">
        <div class="flow-steps">
          <section class="step-card" id="train-goal">
            <h2>Цель прокачки</h2>
            ${select('Предмет', 'train-product', '')}
            ${select('Что прокачиваем', 'train-node', '')}
            <div class="train-level-inputs">
              ${number('С уровня', 'train-from', 0, 'max="100" step="1" required')}
              ${number('До уровня', 'train-to', 100, 'max="100" step="1" required')}
              ${number('Прогресс, %', 'train-progress', 0, 'max="100" step="any" title="Прогресс текущего уровня"')}
            </div>
            <div class="train-shortcuts">
              <button type="button" class="train-link" id="train-profile"></button>
              <button type="button" data-train-add="1">+1</button>
              <button type="button" data-train-add="10">+10</button>
              <button type="button" data-train-add="100">До 100</button>
            </div>
            ${select('Способ', 'train-method', methodOptions + opt('auto', 'Сравнить все способы'))}
            <div class="train-pair">
              ${select('Город станка', 'train-city', cityOptions)}
              ${select('Доступные тиры', 'train-limit', opt('auto', 'По персонажу') + opt('all', 'Все тиры') + [3,4,5,6,7,8].map(t => opt(t, 'До T' + t)).join(''))}
            </div>
            <div class="train-options">
              ${toggle('premium', 'Премиум', true)}
              ${toggle('focus', 'Фокус')}
              ${toggle('journals', 'Журналы', true)}
            </div>
            <p class="hint" id="train-unlocks"></p>
          </section>
          <details class="fold advanced-settings" id="train-settings">
            <summary>Цены, станок и бонусы</summary>
            <div class="fold-body">
              ${select('Где покупать', 'train-source', opt('', 'Дешевле по городам') + opt('local', 'В городе станка') + cityOptions)}
              ${select('Где продавать', 'train-destination', opt('', 'В городе станка') + cityOptions + opt('Black Market', 'Чёрный рынок'))}
              ${select('Как продавать', 'train-sale-mode', opt('sell', 'Ордер на продажу') + opt('buy', 'Мгновенно'))}
              <div class="train-pair">
                ${number('Налог, %', 'train-tax', 4, 'max="100" step="any"')}
                ${number('Комиссия, %', 'train-setup', 2.5, 'max="100" step="any"')}
              </div>
              ${number('Тариф за 100 питания', 'train-station', 300, 'step="any"')}
              ${number('Бонус производства, %', 'train-production', 0, 'step="any"')}
              ${number('Возврат ресурсов, %', 'train-rrr', '', 'max="95" step="any" placeholder="По городу и фокусу"')}
              ${number('Бонус славы, %', 'train-bonus', 0, 'step="any"')}
              ${number('Суточный бонус изучения, %', 'train-daily', 0, 'max="100" step="any"')}
              ${number('Плата за изучение, серебра за шт.', 'train-study-fee', 0, 'step="any"')}
              ${select('Опыт специализаций еды', 'train-xp', opt('game','Игра · 4 035 884') + opt('reference','Таблица · 4 035 768'))}
              ${number('Крафт, шт. в минуту', 'train-craft-speed', '', 'step="any" placeholder="Для оценки времени"')}
              ${number('Изучение, шт. в минуту', 'train-study-speed', '', 'step="any" placeholder="Для оценки времени"')}
              <p class="hint">Тариф станка и плата за изучение общие для сравниваемых тиров. Премиум даёт +50% славы. Фокус применяется при крафте. Перевозка и очки обучения в расчёт не входят.</p>
            </div>
          </details>
        </div>
        <div class="train-results">
          <div class="train-advice" role="status" id="train-advice"></div>
          <section class="train-comparison">
            <div class="train-title">
              <h2>Сравнение тиров</h2>
              <div class="train-sort">
                ${select('Сравнить по', 'train-sort', opt('net', 'Итогу после продажи') + opt('upfront', 'Вложениям'))}
                ${select('Зачарование', 'train-enchant', opt('all', 'Любое') + [0,1,2,3,4].map(n => opt(n, '.' + n)).join(''))}
              </div>
            </div>
            <div class="train-scope">
              ${toggle('branch', 'Вся ветка')}
              <span class="hint" id="train-coverage"></span>
              <label class="train-budget">Бюджет на партию
                <input id="train-budget" type="number" min="1" step="1" max="1000000000000000" placeholder="Без лимита" aria-label="Бюджет на партию в серебре">
              </label>
            </div>
            <div id="train-ranking"></div>
            <p class="hint" id="train-comparison-note"></p>
            <div class="train-market"><span id="train-market-status" class="hint"></span><button type="button" class="train-link" id="train-prices">Уточнить цены</button></div>
          </section>
        </div>
      </div>
      <section class="panel train-plan" id="train-plan" tabindex="-1">
        <h2>План и список закупок</h2>
        <div class="train-plan-heading">
          <div id="train-chosen"></div>
          <div class="train-pair">
            ${select('Тир партии', 'train-tier', '')}
            ${select('Зачарование', 'train-ench', '')}
          </div>
          <div class="train-plan-actions">
            <button type="button" class="button primary" id="train-apply">Открыть партию в крафте</button>
            <button type="button" class="button" id="train-export">Скачать CSV</button>
          </div>
        </div>
        <button type="button" class="train-link" id="train-adopt" hidden></button>
        <p id="train-result"></p>
        <div id="train-stats" class="train-stats"></div>
        <div class="train-bill-heading">
          <h3 id="train-quantity"></h3>
          <button type="button" class="train-link" id="train-edit-prices">Цены партии</button>
        </div>
        <div class="table-scroll"><table data-search-ready="true"><thead><tr><th>Купить</th><th>Город</th><th>Шт.</th><th>Цена за шт.</th><th>Сумма</th></tr></thead><tbody id="train-bill"></tbody></table></div>
        <p class="hint" id="train-breakdown"></p>
        <details class="fold" id="train-observed">
          <summary>Уточнить славу и цены выбранного предмета</summary>
          <div class="fold-body">
            <div class="grid2">
              ${number('Базовая слава крафта за шт.', 'train-fame', '', 'step="any" placeholder="Без премиума и бонусов"')}
              ${number('Слава изучения за шт. со всеми бонусами', 'train-study-fame', '', 'step="any" placeholder="По данным станка"')}
              ${number('Покупка готового за шт.', 'train-buy', '', 'step="any" placeholder="Рыночная цена"')}
              ${number('Продажа готового за шт.', 'train-sell', '', 'step="any" placeholder="Рыночная цена"')}
            </div>
            <p class="hint" id="train-observation-note"></p>
          </div>
        </details>
      </section>
      <section class="panel" id="train-method-panel">
        <h2>Способы прокачки выбранной вещью</h2>
        <div id="train-methods"></div>
        <p class="hint">При изучении вещь уничтожается. За изучение начисляется 275% базовой славы с учётом бонусов. У еды за основу берётся блюдо без зачарования. Журналы заполняются только во время крафта.</p>
      </section>
      <details class="fold wide-fold" id="train-milestones">
        <summary>Сколько предметов нужно к каждому уровню</summary>
        <div class="fold-body"><div id="train-chart"></div>
          <div class="table-scroll"><table><thead><tr><th>Уровень</th><th>Слава на переход</th><th>Операций всего</th><th>Предметов всего</th></tr></thead><tbody id="train-levels"></tbody></table></div>
        </div>
      </details>`);

    let recipe, relatedNodes, result, config;
    let observations = {};
    let refreshTimer, requestNumber = 0, requestKey = '';
    const expandedTiers = new Set();
    const money = n => n == null ? '—' : fmt(n);
    const total = n => n < 0 ? fmt(-n) + ' прибыли' : money(n);
    const labelOf = r => tier(r) + ' · ' + itemName(r);
    const titleOf = r => esc(labelOf(r));
    const node = () => nodes[value('node')];
    const rowById = id => result?.rows.find(x => x.recipe.id === id);
    const isInBranch = (r, n) => n && window.MasteryMath.matches(r.id.split('@')[0], n.patterns);

    function nodeTitle(n) {
      if (n.kind !== 'mastery') return n.name + ' · специализация';
      const category = window.GEAR_META.categories.find(c => c.id === recipe.category);
      const group = recipe.kind === 'gear' ? category?.name : null;
      return (group || n.name.replace(/^Мастерство:?\s*/i, '')) + ' · общее мастерство';
    }

    function setStart() {
      const current = window.MasteryUI.levels()[value('node')] || 0;
      el('from').value = current;
      if (numeric('to') <= current) el('to').value = 100;
      el('progress').value = 0;
      el('limit').value = 'auto';
    }

    function setRecipe(next, targetNode, keepGoal = false) {
      recipe = next;
      relatedNodes = planner.nodesFor(recipe);
      const wanted = relatedNodes.find(n => n.id === targetNode) || planner.preferredNode(recipe, relatedNodes);
      el('product').replaceChildren(new Option(recipe.name, recipe.id));
      el('node').innerHTML = relatedNodes.map(n => opt(n.id, nodeTitle(n))).join('');
      el('node').value = wanted?.id || '';
      const family = window.CatalogMath.family(recipe.id);
      const variants = window.ALBION_DATA.recipes.filter(r => window.CatalogMath.family(r.id) === family);
      const tiers = [...new Set(variants.map(r => r.tier))].sort((a,b) => a-b);
      el('tier').innerHTML = tiers.map(n => opt(n, 'T' + n)).join('');
      el('tier').value = recipe.tier;
      el('ench').innerHTML = variants.filter(r => r.tier === recipe.tier).sort((a,b) => a.ench-b.ench)
        .map(r => opt(r.ench, '.' + r.ench)).join('');
      el('ench').value = recipe.ench;
      const seen = observations[recipe.id];
      el('fame').value = seen?.fameOverride ?? '';
      el('study-fame').value = seen?.studyFameOverride ?? '';
      el('buy').value = '';
      el('sell').value = '';
      if (!canSellBlack(recipe) && value('destination') === 'Black Market') el('destination').value = '';
      if (!keepGoal) {
        setStart();
        expandedTiers.clear();
        el('branch').checked = wanted?.kind === 'mastery';
        el('enchant').value = 'all';
        if (recipe.kind === 'refine') el('method').value = 'craft';
      }
    }

    function readConfig() {
      const current = node();
      const mastery = relatedNodes.find(n => n.kind === 'mastery');
      const levels = window.MasteryUI.levels();
      const knownLevel = current?.kind === 'mastery' ? numeric('from') : levels[mastery?.id];
      const available = knownLevel > 0 ? planner.unlockedTier(knownLevel) : null;
      const limit = value('limit');
      const maxTier = limit === 'auto' ? available || 8 : Number(limit) || 8;
      el('limit').options[0].text = available ? 'До T' + available + ' · авто' : 'Все · авто';
      el('unlocks').textContent = !mastery ? '' : limit === 'auto' && !available
        ? 'Уровень ветки не указан. Выберите доступный тир, чтобы исключить закрытые рецепты.'
        : available && maxTier > available ? 'Сейчас открыто до T' + available + '. В сравнении есть будущие тиры.'
        : 'Ограничение действует на всю партию. Возврат и тариф учитываются отдельно для каждого рецепта.';
      el('profile').textContent = 'Из профиля · ' + (levels[value('node')] || 0) + ' ур.';
      el('xp').closest('label').hidden = !current?.id.startsWith('FARM_COOK_');
      el('destination').querySelector('[value="Black Market"]').disabled = !canSellBlack(recipe);
      const blackMarket = value('destination') === 'Black Market' && canSellBlack(recipe);
      const buying = value('method') === 'buyStudy';
      const saleMode = blackMarket ? 'buy' : value('sale-mode');
      const canUseJournals = recipe.kind === 'gear' || recipe.kind === 'bags';
      for (const id of ['focus','station','production','rrr']) el(id).closest('label').hidden = buying;
      el('journals').closest('label').hidden = buying || !canUseJournals;
      el('branch').closest('label').hidden = !current || !planner.recipesFor(current).some(
        r => window.CatalogMath.family(r.id) !== window.CatalogMath.family(recipe.id));
      el('sale-mode').closest('label').hidden = blackMarket;
      el('setup').disabled = saleMode === 'buy';
      el('sort').disabled = buying;
      el('sort').options[0].text = buying ? 'Стоимости изучения' : 'Итогу после продажи';
      const seen = { fameOverride: optional('fame'), studyFameOverride: optional('study-fame') };
      if (seen.fameOverride == null && seen.studyFameOverride == null) delete observations[recipe.id];
      else observations[recipe.id] = seen;
      const source = value('source');
      return {
        from: el('from').valueAsNumber, to: el('to').valueAsNumber, progress: numeric('progress'),
        maxTier, scope: checked('branch') ? 'branch' : 'family', enchantment: value('enchant'),
        premium: checked('premium'), bonus: numeric('bonus'), method: value('method'), xpMode: value('xp'),
        dailyBonus: numeric('daily'), studyFee: numeric('study-fee'), observations,
        city: value('city'), station: numeric('station'), buyCity: source === 'local' ? value('city') : source,
        sellCity: blackMarket ? 'Black Market' : value('destination') || value('city'),
        saleMode, tax: numeric('tax'), setup: numeric('setup'), objective: buying ? 'net' : value('sort'),
        withJournals: canUseJournals && checked('journals'), focus: checked('focus'), levels, budget: optional('budget'),
        focusOverrides: checked('focus') && !buying ? window.MasteryUI.focusOverrides() : undefined,
        productionBonus: numeric('production'), rrrOverride: optional('rrr'),
        craftSpeed: numeric('craft-speed'), studySpeed: numeric('study-speed')
      };
    }

    function quote(id, city, action) {
      const server = training.state.server;
      const best = city ? training.market.quote(server, id, city, 1, action === 'bid', action !== 'buy')
        : training.market.cheapest(server, id);
      const location = city || (best.price > 0 ? best.city : config.city);
      const override = id === recipe.id && optional(action === 'buy' ? 'buy' : 'sell');
      return override > 0 ? {price: override, city: location, manual: true} : {...best, city: location};
    }

    function risk(row) {
      const warnings = [];
      if (row.stale) warnings.push('Есть сохранённые цены старше суток.');
      if (row.sale?.price && row.sale.daily > 0 && row.plan.quantity > row.sale.daily)
        warnings.push('В городе продаётся около ' + fmt(row.sale.daily) + ' шт. в день. Партия больше суточного оборота.');
      if (row.sale?.price && !row.sale.daily) warnings.push('Нет данных об объёме продаж.');
      if (row.cost?.focus > 30000) warnings.push('Понадобится ' + fmt(row.cost.focus) + ' фокуса. Разделите партию.');
      return warnings.join(' ');
    }

    function renderAdvice() {
      const {best, objective, nextTier, savings, rows, priced} = result;
      el('coverage').textContent = rows.length ? 'Рассчитано ' + result.pricedMethods + ' из ' + result.methods
        + (config.budget && priced ? ' · в бюджете ' + result.affordable : '') : '';
      el('comparison-note').textContent = rows.length ?
        (config.method === 'auto' ? 'В каждом тире выбран самый дешёвый из доступных способов. При изучении предметы уничтожаются. ' : '')
        + (result.pricedMethods < result.methods ? 'Варианты с неполными ценами исключены из рекомендации. ' : '')
        + (config.budget ? 'Бюджет ограничивает вложения до продажи.' : '') : '';
      el('prices').disabled = !rows.length;
      el('advice').classList.toggle('is-ready', !!best);
      if (!best) {
        if (priced > 0) {
          const lowest = Math.min(...rows.filter(x => x[objective] != null).map(x => x.upfront));
          el('advice').innerHTML = `<div><h3>На всю партию не хватает серебра</h3>
            <p>Для вариантов с известной стоимостью нужно от ${fmt(Math.ceil(lowest))}. Уменьшите цель или увеличьте бюджет.</p></div>
            <button type="button" class="button" data-train-clear-budget>Снять лимит</button>`;
          return;
        }
        const possible = rows.find(row => row.upfront != null);
        const reason = possible ? 'Расходы на крафт известны. Для расчёта итога укажите цену продажи вещи или полных журналов.'
          : 'Обновите рынок или укажите свои цены. Пропущенные суммы исключены из сравнения.';
        let action = possible
          ? '<button type="button" class="button" data-train-upfront>Сравнить вложения</button>'
          : '<button type="button" class="button" data-train-fill>Ввести цены</button>';
        if (config.method === 'craft' && recipe.kind !== 'refine') {
          action += '<button type="button" class="train-link" data-train-method="auto">Сравнить все способы</button>';
        }
        el('advice').innerHTML = rows.length
          ? `<div><h3>Нужны цены для сравнения</h3><p>${reason}</p></div>${action}`
          : `<div><h3>Проверьте цель</h3><p>${esc(result.reason || result.selected?.plan.reason || 'Нет подходящих рецептов. Измените ограничение тира или зачарования.')}</p></div>`;
        return;
      }
      const upfront = objective === 'upfront';
      const difference = nextTier && savings >= 1 ? 'Экономия ' + fmt(savings) + ' по сравнению с ' + tier(nextTier.recipe) + '.'
        : nextTier ? 'Затраты сопоставимы с ' + tier(nextTier.recipe) + '.' : 'Единственный тир с расчётом в рамках условий.';
      const purchase = best.method === 'buyStudy' ? best.inputs[0] : null;
      const location = purchase ? purchase.city + ' · покупка по ' + fmt(purchase.price,2) + ' за шт.' :
        new Set(best.inputs.map(x => x.city)).size > 1 ? 'Закупки в нескольких городах. Перевозка не учтена.' : '';
      const assessment = upfront ? 'Меньше всего вложений' : best.net < 0 ? 'Ожидаемая прибыль' : 'Минимальные затраты';
      const amount = Math.abs(best[objective]);
      el('advice').innerHTML = `<div class="train-winner">
        ${icon(best.recipe, 56)}
        <div><span class="train-kicker">${assessment} · ${methods[best.method].toLowerCase()}</span><h3>${titleOf(best.recipe)}</h3>
        <p>${fmt(best.plan.quantity)} шт. · ${fmt(best.plan.required)} славы до ур. ${best.plan.to}</p></div>
        </div><div class="train-win-amount"><strong>${fmt(amount)} <small>серебра</small></strong>
        <span>${upfront ? 'Итог · ' + total(best.net) : 'Вложить · ' + money(best.upfront)}</span></div>
        <div class="train-advice-foot"><p>${difference} ${esc(location)} ${esc(risk(best))}</p>
          <button type="button" class="button primary" data-train-plan="${esc(best.recipe.id)}">К закупкам ↓</button></div>`;
    }

    function rankRow(row, group) {
      const {recipe: r, plan, upfront, net} = row;
      const best = row === result.best;
      const open = expandedTiers.has(r.tier);
      const fold = group?.length > 1
        ? `<button type="button" data-train-expand="${r.tier}" aria-expanded="${open}" aria-label="Варианты T${r.tier}">${open ? '−' : '+'}${group.length-1}</button>` : '';
      const missing = row.missing.map(x => name(x.id)).join(', ');
      const cost = row[result.objective];
      const unit = cost == null ? '—' : (cost < 0 ? '+' : '') + fmt(1000 * Math.abs(cost) / plan.required, 2);
      const action = cost == null ? 'price' : 'plan';
      const warning = (row.stale ? ' · цены старше суток' : '') + (row.overBudget ? ' · выше бюджета' : '');
      return `<tr class="${best ? 'train-best' : ''} ${group ? '' : 'train-other'}" data-item="${esc(r.id)}">
        <td><div class="train-row-item">${icon(r, 32)}<div><b>${tier(r)}</b>${fold}
          <small>${esc(itemName(r))}${warning}</small>${config.method === 'auto' ? '<small>' + methods[row.method] + '</small>' : ''}</div></div></td>
        <td>${fmt(plan.quantity)}</td><td>${money(upfront)}</td>
        <td class="${net < 0 ? 'is-profit' : ''}">${net < 0 ? '+' + money(-net) + '<small>прибыль</small>' : money(net)}</td>
        <td class="train-unit">${unit}</td>
        <td><button type="button" class="train-link" data-train-${action}="${esc(r.id)}"
          aria-label="${cost == null ? 'Уточнить цены' : 'Открыть план'} ${titleOf(r)}"
          title="${esc(cost == null ? 'Нужны цены: ' + missing : 'Показать закупки и подробности')}">${cost == null ? 'Цены' : 'План ↓'}</button></td>
      </tr>`;
    }

    function renderRanking() {
      const groups = result.tiers;
      if (!groups.length) {
        el('ranking').replaceChildren();
        return;
      }
      const rows = groups.map(group => rankRow(group[0], group)
        + (expandedTiers.has(group[0].recipe.tier) ? group.slice(1).map(row => rankRow(row)).join('') : ''));
      el('ranking').innerHTML = `<div class="table-scroll"><table data-search-ready="true" class="train-ranks" data-sort="${result.objective}">
        <thead><tr><th>Тир и вещь</th><th>Шт.</th><th>Вложить</th><th>Затраты</th>
        <th class="train-unit" title="По выбранному критерию, в серебре за 1 000 требуемой славы">За 1 тыс.<br>славы</th><th></th></tr></thead>
        <tbody>${rows.join('')}</tbody></table></div>`;
    }

    function renderMethods() {
      const renderRow = ({method, plan, upfront, net, time}) => {
        if (!plan.valid) return `<tr><td>${methods[method]}</td><td colspan="5">${esc(plan.reason)}</td></tr>`;
        const label = method === result.selected?.method ? `<b>${methods[method]}</b>` :
          `<button class="train-link" type="button" data-train-method="${method}">${methods[method]}</button>`;
        return `<tr><td>${label}</td><td>${fmt(plan.craftOperations ? plan.quantity : 0)}</td>
          <td>${fmt(plan.studied)}</td><td>${money(upfront)}</td><td>${total(net)}</td>
          <td>${time === null ? '—' : fmt(time, 1)}</td></tr>`;
      };
      el('methods').innerHTML = `<div class="table-scroll"><table data-search-ready="true" class="study-comparison">
        <thead><tr><th>Способ</th><th>Создать</th><th>Изучить</th><th>Вложить</th><th>Итоговые затраты</th><th>Минут</th></tr></thead>
        <tbody>${result.alternatives.map(renderRow).join('')}</tbody></table></div>`;
    }

    function renderMilestones() {
      if (!el('milestones').open) return;
      const rows = result.selected?.plan.rows || [];
      el('levels').innerHTML = rows.map(r => `<tr><td>${r.level}</td><td>${fmt(r.required)}</td>
        <td>${fmt(r.operations)}</td><td>${fmt(r.quantity)}</td></tr>`).join('');
      const subset = rows.filter((r,i) => rows.length <= 20 || !i || i === rows.length-1 || r.level % 10 === 0);
      el('chart').innerHTML = chart(subset.map(r => ({label: 'К уровню ' + r.level, value: r.quantity})), 'Предметов к каждому уровню');
    }

    function renderPlan() {
      const row = result.selected;
      const valid = row?.plan.valid;
      const method = row?.method || config.method;
      el('adopt').hidden = !result.best || result.best.recipe.id === recipe.id;
      if (!el('adopt').hidden) {
        el('adopt').textContent = 'Перейти к рекомендации · ' + labelOf(result.best.recipe);
        el('adopt').dataset.trainPlan = result.best.recipe.id;
      }
      el('chosen').innerHTML = icon(recipe, 44) + `<div><b>${titleOf(recipe)}</b><small>${methods[method] || 'Сравнение способов'}</small></div>`;
      el('apply').disabled = !valid || !row.plan.craftOperations;
      el('apply').hidden = method === 'buyStudy';
      el('apply').textContent = method === 'craftStudy' ? 'Открыть только крафт' : 'Открыть партию в крафте';
      el('export').disabled = !valid;
      el('edit-prices').disabled = !valid;
      el('observation-note').textContent = 'Для ' + tier(recipe) + ' · ' + recipe.name + '. Цены сохраняются в «Мои цены» при подтверждении ввода.';
      const purchase = result.alternatives.find(x => x.method === 'buyStudy')?.inputs?.[0];
      const sale = result.alternatives.find(x => x.method === 'craft')?.sale;
      el('buy').placeholder = purchase?.price ? fmt(purchase.price, 2) + ' · ' + purchase.city : 'Рыночная цена';
      el('sell').placeholder = sale?.price ? fmt(sale.price, 2) + ' · ' + sale.city : 'Рыночная цена';
      el('method-panel').hidden = !result.alternatives.length;
      el('milestones').hidden = !valid;
      el('bill').closest('.table-scroll').hidden = !valid;
      if (!valid) {
        el('result').textContent = result.reason || row?.plan.reason || 'Выберите другой предмет.';
        for (const id of ['quantity', 'stats', 'breakdown', 'bill']) el(id).replaceChildren();
        return;
      }
      const {plan, cost, net, upfront, proceeds} = row;
      const operation = plan.craftOperations ? fmt(plan.craftOperations) + ' крафтов по ' + recipe.output + ' шт.' : 'Купить готовыми';
      const studying = plan.studied ? ' · изучить ' + fmt(plan.studied) + ' шт.' : '';
      const outside = !rowById(recipe.id) ? 'Выбранная партия вне фильтров сравнения. ' :
        row.overBudget ? 'Выше бюджета на ' + fmt(Math.ceil(upfront - config.budget)) + ' серебра. ' : '';
      el('result').textContent = outside + operation + studying + ' · ' + fmt(plan.perItem, 2) + ' славы за шт. · сверх цели ' + fmt(plan.extraFame, 2) + ' славы.';
      const stats = [['Слава до цели', fmt(plan.required)], ['Вложения', money(upfront)], ['Выручка после комиссий', money(proceeds)],
        [net < 0 ? 'Прибыль' : 'Чистые затраты', net == null ? '—' : fmt(Math.abs(net))]];
      if (cost && config.focus) stats.push(['Фокус', fmt(cost.focus)]);
      if (row.time != null) stats.push(['Минут', fmt(row.time, 1)]);
      if (!row.sale) stats.push(['Предметы уничтожаются', fmt(plan.studied) + ' шт.']);
      el('stats').innerHTML = stats.map(([label, amount]) => `<div><small>${label}</small><strong>${amount}</strong></div>`).join('');
      el('quantity').textContent = 'Закупки на ' + fmt(plan.quantity) + ' шт.';
      el('bill').innerHTML = row.inputs.map(line => `<tr>
        <td><div class="train-row-item">${icon(line, 32)}<span>${esc(name(line.id))}</span></div></td>
        <td>${esc(line.city)}</td><td>${fmt(line.buy)}</td>
        <td>${line.price ? fmt(line.price, 2) : 'Нет цены'}</td><td>${line.price ? fmt(line.cost) : '—'}</td></tr>`).join('');
      const details = [];
      if (cost) {
        details.push('Станок ' + fmt(cost.fees) + ' серебра. Ожидаемый возврат ' + fmt(row.craft.rrr, 2) + '%. Для первого крафта нужен полный рецепт.');
        if (row.sale && !cost.missing && cost.breakEven != null) details.push('Безубыточность от ' + fmt(Math.ceil(cost.breakEven)) + ' за шт.');
        if (cost.journals?.count) details.push('Заполнится журналов ' + fmt(cost.journals.count) + '.');
      }
      if (plan.studied) details.push('Изучение обойдётся в ' + fmt(row.studyCost) + ' серебра.');
      if (row.sale?.price) details.push('Продажа в ' + row.sale.city + ' по ' + fmt(row.sale.price, 2) + ' за шт.');
      if (row.missing.length) details.push('Укажите цены для расчёта — ' + row.missing.map(x => name(x.id)).join(', ') + '.');
      details.push(risk(row));
      el('breakdown').textContent = details.join(' ');
    }

    const editor = document.createElement('dialog');
    editor.className = 'train-price-editor';
    editor.setAttribute('aria-labelledby', 'train-price-title');
    editor.innerHTML = `<form>
      <div class="train-title"><h2 id="train-price-title">Цены для сравнения</h2><button class="train-link" type="button" id="train-close-editor">Закрыть</button></div>
      <label class="field">Рецепт<select id="train-price-recipe" data-native-select></select></label>
      <p class="hint">Вводите стоимость одной штуки. Изменения попадут в «Мои цены» для указанного города и сервера.</p>
      <div id="train-price-lines"></div><p id="train-price-status" role="status" class="hint"></p>
      <div class="train-plan-actions"><button type="submit" class="button primary">Сохранить цены</button>
        <button type="button" class="button" id="train-next-price">Сохранить и перейти к следующему</button></div>
    </form>`;
    document.body.append(editor);
    let editorRows, editorServer, editorIndex;
    const pending = new Map();
    const linesFor = row => row.priceLines || [...row.inputs, ...row.sales];
    const lineKey = line => [line.id, line.city, line.action].join('|');
    function editorOptions() {
      el('price-recipe').innerHTML = editorRows.map(row => {
        const count = linesFor(row).filter(line => !line.price && !pending.has(lineKey(line))).length;
        return opt(row.recipe.id, labelOf(row.recipe) + (count ? ' · нет цен ' + count : ''));
      }).join('');
    }
    function openEditor(id) {
      const entries = new Map(result.rows.map(row => [row.recipe.id, row]));
      if (result.selected?.plan.valid) entries.set(recipe.id, result.selected);
      editorRows = [...entries.values()].sort((a,b) => a.recipe.tier - b.recipe.tier
        || a.recipe.ench - b.recipe.ench || a.recipe.name.localeCompare(b.recipe.name, 'ru'));
      if (!editorRows.length) return;
      editorServer = training.state.server;
      pending.clear();
      editorOptions();
      const missing = editorRows.find(row => linesFor(row).some(line => !line.price));
      el('price-recipe').value = id || (missing || editorRows[0]).recipe.id;
      editor.showModal();
      showEditorRow();
    }

    function showEditorRow() {
      editorIndex = el('price-recipe').selectedIndex;
      const lines = linesFor(editorRows[editorIndex]);
      const actionLabels = {buy: 'Покупка', sell: 'Продажа ордером', bid: 'Мгновенная продажа'};
      el('price-lines').innerHTML = lines.map((line, i) => {
        const source = line.sourceLabel || (line.price ? 'Рынок' : line.reason || 'Нет цены');
        return `<label class="train-price-line">${icon(line)}
          <span>${esc(name(line.id))}<small>${actionLabels[line.action]} · ${esc(line.city)}</small>
          <small>${esc(source)}</small></span><input type="number" min="0.01" max="1000000000000" step="any"
            data-price-line="${i}" value="${pending.get(lineKey(line))?.price ?? ''}" placeholder="${line.price || 'Цена'}" aria-label="${esc(name(line.id) + ' · ' + actionLabels[line.action])}"></label>`;
      }).join('');
      el('price-status').textContent = byId('server').selectedOptions[0].textContent + ' · обычное качество'
        + (pending.size ? ' · несохранённых цен ' + pending.size : '');
      el('next-price').hidden = editorRows.length < 2;
      const first = lines.findIndex(line => !line.price && !pending.has(lineKey(line)));
      el('price-lines').querySelectorAll('input')[Math.max(first, 0)]?.focus();
    }

    // Changing the tier in the editor must not discard prices typed for the previous one.
    function stagePrices() {
      if (!editor.querySelector('form').reportValidity()) return false;
      const lines = linesFor(editorRows[editorIndex]);
      for (const input of editor.querySelectorAll('input[data-price-line]')) {
        const line = lines[Number(input.dataset.priceLine)];
        const key = lineKey(line);
        if (input.value === '') pending.delete(key);
        else pending.set(key, {server:editorServer, id:line.id, city:line.city, quality:1, action:line.action, price:input.valueAsNumber});
      }
      return true;
    }

    function saveEditor(next) {
      if (!stagePrices()) return;
      const changes = [...pending.values()];
      try {
        if (changes.length) {
          if (!window.PriceBook) throw Error(window.PriceBookError || 'Хранилище цен недоступно.');
          window.PriceBook.setMany(changes);
          pending.clear();
          for (const change of changes) {
            if (change.id === recipe.id) el(change.action === 'buy' ? 'buy' : 'sell').value = '';
          }
          document.dispatchEvent(new Event('pricebookchange'));
        }
      } catch (error) {
        el('price-status').textContent = error.message;
        return;
      }
      if (!next) return editor.close();
      editorRows = editorRows.map(r => rowById(r.recipe.id) || result.selected);
      editorOptions();
      el('price-recipe').selectedIndex = (editorIndex + 1) % editorRows.length;
      showEditorRow();
    }
    el('close-editor').onclick = () => editor.close();
    el('price-recipe').onchange = () => {
      const index = el('price-recipe').selectedIndex;
      if (!stagePrices()) {
        el('price-recipe').selectedIndex = editorIndex;
        return;
      }
      editorOptions();
      el('price-recipe').selectedIndex = index;
      showEditorRow();
    };
    el('next-price').onclick = () => saveEditor(true);
    editor.querySelector('form').onsubmit = event => {event.preventDefault(); saveEditor(false);};
    el('prices').onclick = () => openEditor();
    el('edit-prices').onclick = () => openEditor(recipe.id);

    function refresh(force = false) {
      if (!training.active() || !recipe) return;
      const server = training.state.server;
      const items = (result?.rows || []).map(x => x.recipe);
      items.push(recipe);
      const ids = planner.marketIds(items, config.withJournals);
      const key = server + '|' + ids.slice().sort().join('|');
      if (!force && requestKey === key) return;
      clearTimeout(refreshTimer);
      training.market.cancel();
      const ticket = ++requestNumber;
      const current = () => ticket === requestNumber && training.active() && server === training.state.server;
      requestKey = key;
      el('market-status').textContent = 'Обновляю цены…';
      refreshTimer = setTimeout(async () => {
        try {
          const message = await training.market.load(server, ids, force, {
            normalOnly:true,
            onBatch(done, total) {
              if (!current() || done === total) return;
              el('market-status').textContent = 'Загружено позиций ' + done + ' из ' + total;
              training.render();
            }
          });
          if (!current()) return;
          el('market-status').textContent = message ? message + '. Показаны сохранённые данные.' :
            'Цены проверены в ' + new Date().toLocaleTimeString('ru-RU', {hour:'2-digit',minute:'2-digit'});
          training.render();
        } catch (error) {
          if (current()) el('market-status').textContent = 'Не удалось обновить рынок. ' + error.message;
        }
      }, force ? 0 : 280);
    }

    function render() {
      if (!recipe) return;
      el('product').value = recipe.id;
      config = readConfig();
      result = planner.compare(recipe, node(), config, quote);
      renderAdvice();
      renderRanking();
      renderPlan();
      renderMethods();
      renderMilestones();
    }

    function changed() {
      render();
      refresh();
    }
    function selectVariant(r, scroll = false) {
      setRecipe(r, value('node'), true);
      changed();
      document.dispatchEvent(new Event('change'));
      if (scroll) {
        window.BlockFolds?.setCollapsed(el('plan'), false);
        el('plan').focus({preventScroll:true});
        el('plan').scrollIntoView({block:'start'});
      }
    }

    function openCraft() {
      const row = result.selected;
      if (!row?.plan.valid || !row.plan.craftOperations) return;
      const server = training.state.server;
      const draft = window.CraftApp.defaultDraft(row.recipe.id);
      Object.assign(draft.config, row.craft);
      delete draft.config.masteryLevels;
      delete draft.config.focusOverrides;
      for (const line of row.inputs) {
        if (line.purpose !== 'journal-buy' && line.city)
          draft.overrides[line.id] = {city:line.city, price:null, shared:true};
      }
      window.CraftApp.importMarket(server, training.market, [...row.inputs,...row.sales]);
      const target = window.Workspace.registry.recipeTarget(row.recipe.id);
      if (!window.Workspace.open(target, {duplicate:true, context:{server}})) return;
      window.CraftApp.restoreDraft(draft, server);
      window.Workspace.capture();
      window.scrollTo({top:0, behavior:'instant'});
    }

    function exportPlan() {
      const row = result.selected;
      if (!row?.plan.valid) return;
      const {plan} = row;
      csv('Albion-training.csv', [
        ['Предмет', recipe.id], ['Узел', node().name], ['Уровни', plan.from, plan.to],
        ['Предметов', plan.quantity], ['Способ', methods[row.method]], ['Изучить, шт.', plan.studied], ['Слава', plan.required],
        ['Сервер', training.state.server], ['Город крафта', config.city], ['Вложения', row.upfront], ['Чистые затраты', row.net],
        ['Закупки', 'Город', 'Шт.', 'Цена', 'Стоимость'], ...row.inputs.map(x => [name(x.id),x.city,x.buy,x.price || null,x.price ? x.cost : null]),
        ['Сравнение', 'Тир', 'Предметов', 'Вложения', 'Чистые затраты', 'Не хватает цен', 'Способ', 'Выше бюджета'],
        ...result.rows.map(x => [x.recipe.id,tier(x.recipe),x.plan.quantity,x.upfront,x.net,x.missing.length,methods[x.method],x.overBudget?'Да':'']),
        ['Уровень','Слава на переход','Операций всего','Предметов всего'], ...plan.rows.map(x => [x.level,x.required,x.operations,x.quantity])
      ]);
    }

    el('apply').onclick = openCraft;
    el('export').onclick = exportPlan;
    el('milestones').ontoggle = renderMilestones;
    el('profile').onclick = () => {setStart(); changed(); document.dispatchEvent(new Event('change'));};
    training.panel.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      const d = button.dataset;
      if (d.trainPlan) selectVariant(recipes.get(d.trainPlan), true);
      if (d.trainPrice) openEditor(d.trainPrice);
      if (button.hasAttribute('data-train-fill')) openEditor();
      if (button.hasAttribute('data-train-clear-budget')) {
        el('budget').value = '';
        el('budget').dispatchEvent(new Event('change',{bubbles:true}));
      }
      if (d.trainExpand) {
        const n = Number(d.trainExpand);
        if (expandedTiers.has(n)) expandedTiers.delete(n);
        else expandedTiers.add(n);
        renderRanking();
        el('ranking').querySelector('[data-train-expand="' + n + '"]')?.focus({preventScroll:true});
      }
      if (d.trainAdd) {
        el('to').value = Math.min(100, numeric('from') + Number(d.trainAdd));
        el('to').dispatchEvent(new Event('change',{bubbles:true}));
      }
      if (d.trainMethod) {
        el('method').value = d.trainMethod;
        el('method').dispatchEvent(new Event('change',{bubbles:true}));
        el('advice').scrollIntoView({block:'center'});
      }
      if (button.hasAttribute('data-train-upfront')) {
        el('sort').value = 'upfront';
        el('sort').dispatchEvent(new Event('change',{bubbles:true}));
      }
    });

    training.panel.addEventListener('input', event => {
      if (event.target.type === 'number' && event.target.id.startsWith('train-')) render();
    });
    training.panel.addEventListener('change', event => {
      const id = event.target.id;
      if (!id.startsWith('train-')) return;
      if (id === 'train-node') {
        setStart();
        expandedTiers.clear();
        el('branch').checked = node()?.kind === 'mastery';
      }
      if (id === 'train-product') return training.selectItem(value('product'));
      if (id === 'train-tier' || id === 'train-ench') {
        const family = window.CatalogMath.family(recipe.id);
        const variants = window.ALBION_DATA.recipes.filter(r => r.tier === numeric('tier') && window.CatalogMath.family(r.id) === family);
        return selectVariant(variants.find(r => r.ench === numeric('ench')) || variants[0]);
      }
      if (id === 'train-buy' || id === 'train-sell') {
        const action = id === 'train-buy' ? 'buy' : config.saleMode === 'buy' ? 'bid' : 'sell';
        const source = result.alternatives.find(x => x.method === 'buyStudy')?.inputs?.[0]?.city;
        const city = action === 'buy' ? config.buyCity || source || config.city : config.sellCity;
        if (event.target.valueAsNumber > 0) {
          try {
            window.PriceBook.set(training.state.server, recipe.id, city, 1, action, event.target.valueAsNumber);
            event.target.value = '';
            document.dispatchEvent(new Event('pricebookchange'));
          } catch (error) { el('observation-note').textContent = error.message; return; }
        }
      }
      if (['train-city','train-source','train-destination','train-sale-mode'].includes(id)) {
        el('buy').value = '';
        el('sell').value = '';
      }
      if (['train-city','train-focus','train-production'].includes(id)) el('rrr').value = '';
      changed();
    });

    training.render = render;
    training.refresh = refresh;
    training.result = () => ({plan:result.selected?.plan, cost:result.selected?.cost, comparison:result});
    training.selectItem = id => {
      const next = recipes.get(id);
      if (!next) throw Error('Предмет не найден.');
      const sameNode = isInBranch(next, node());
      setRecipe(next, value('node'), sameNode);
      if (!sameNode) {
        el('city').value = window.CraftApp.defaultDraft(id).config.craftCity;
        el('rrr').value = '';
      }
      if (value('enchant') !== 'all') el('enchant').value = recipe.ench;
      changed();
    };
    training.use = (r, targetNode, craft) => {
      if (!r || !planner.nodesFor(r).length) return;
      window.CraftApp.navigate('training');
      if (!training.active()) return;
      setRecipe(r, targetNode);
      const defaults = window.CraftApp.defaultDraft(r.id).config;
      el('city').value = craft?.craftCity || defaults.craftCity;
      el('rrr').value = '';
      if (craft) {
        el('method').value = 'craft';
        el('station').value = craft.station;
        el('production').value = craft.craftPlace === 'city' ? craft.dailyBonus || 0 : 0;
        if (craft.manualReturn || craft.craftPlace !== 'city') el('rrr').value = craft.rrr ?? '';
        el('focus').checked = craft.focus;
        el('journals').checked = craft.withJournals;
        el('premium').checked = craft.premium;
        el('tax').value = craft.tax;
        el('setup').value = craft.setup;
        el('destination').value = craft.sellCity;
        el('sale-mode').value = craft.saleMode === 'buy' ? 'buy' : 'sell';
      }
      window.BlockFolds?.setCollapsed(el('goal'), false);
      changed();
      document.dispatchEvent(new Event('change'));
      el('goal').scrollIntoView({block:'start', behavior:'instant'});
    };
    training.captureDraft = () => ({item:recipe.id, observations:structuredClone(observations)});
    training.restoreDraft = draft => {
      const r = recipes.get(draft?.item);
      if (!r) throw Error('Предмет прокачки отсутствует.');
      observations = structuredClone(draft.observations || {});
      setRecipe(r, null);
    };
    const stop = training.deactivate;
    training.deactivate = () => {
      requestNumber++;
      requestKey = '';
      clearTimeout(refreshTimer);
      if (editor.open) editor.close();
      stop();
    };
    document.addEventListener('characterprofilechange', () => {
      if (training.active()) {setStart(); changed();}
    });
    setRecipe(recipes.get('T8_MEAL_STEW'));
    el('city').value = 'Caerleon';
    return training;
  }

  window.TrainingUI = {create};
})();
