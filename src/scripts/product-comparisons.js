const euro = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });
const number = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 1 });
const price = card => Number(card.dataset.price);
const unit = card => Number(card.dataset.unit);
const available = card => card.dataset.stock === 'yes';
const supports = (node, key) => !node.dataset.restrict || JSON.parse(node.dataset.restrict).includes(key);

function track(card, current, action) {
  if (!card || window.ToneryMaximCookies?.get?.()?.analytics !== true) return;
  window.tmTrackEcommerce?.('select_item', {
    item_list_id: 'product_alternatives', source_sku: String(current.sku), source_type: current.product_type_key,
    comparison_action: action, items: [{ item_id: card.dataset.sku, item_category: card.dataset.kind, price: price(card) / 100 }],
  });
}

const labels = { compatible: 'Kompatibilný', original: 'Originálny', renovated: 'Renovovaný' };
const printCost = card => euro.format(unit(card)) + ' / 1 000 strán';

function renderCosts(chart, ranked, current) {
  chart.replaceChildren();
  if (!ranked.length) return;
  const title = document.createElement('b');
  title.textContent = 'Cena tonera na 1 000 strán';
  chart.append(title);
  // Keep the viewed product in a short comparison even in large families.
  const preview = ranked.slice(0, 4);
  if (!preview.includes(current)) preview[3] = current;
  for (const card of preview) {
    const row = document.createElement(card === current ? 'div' : 'a');
    const name = card.querySelector('h3').textContent.trim();
    if (card !== current) row.href = card.querySelector('[data-compare-link]').getAttribute('href');
    row.title = name;
    const label = labels[card.dataset.kind];
    const variant = name.match(/hatona|patent free/i)?.[0];
    const pages = number.format(Number(card.dataset.pages));
    row.textContent = [label, variant, '·', pages + ' str.'].filter(Boolean).join(' ');
    const amount = document.createElement('b');
    amount.textContent = euro.format(unit(card));
    row.append(amount);
    row.style.setProperty('--cost', (unit(card) / unit(preview.at(-1)) * 100) + '%');
    chart.append(row);
  }
}

function updateJump(link, eligible, count, stockPick, current, ranked) {
  link.replaceChildren();
  link.classList.remove('has-saving', 'tm-compact-original-saving');
  link.parentElement.querySelector('.offer-detail')?.remove();
  const kind = current.dataset.kind;
  const cheaperPrint = ranked.filter(c => unit(c) < unit(current) && Number(c.dataset.saving) > 0);
  const lowerCost = ranked.length ? cheaperPrint : eligible.filter(c => Number(c.dataset.saving) > 0).sort((a,b) => unit(a)-unit(b));
  const preferred = kind === 'original' || kind === 'renovated'
    ? lowerCost.find(c => c.dataset.kind === 'compatible')
      || (kind === 'original' && lowerCost.find(c => c.dataset.kind === 'renovated'))
    : null;
  const original = eligible.find(c => c.dataset.originalSaving);
  // Only an already verified like-for-like original reference may justify a
  // percentage saving. Use the actual base prices, independent of quantity.
  const percent = original && price(original) > price(current) && price(current) > 0
    ? Math.floor((price(original) - price(current)) * 100 / price(original)) : 0;
  if (percent > 0 && (kind === 'compatible' || kind === 'renovated')) {
    link.classList.add('has-saving', 'tm-compact-original-saving');
    const title = document.createElement('strong');
    title.textContent = 'O ' + percent + ' % lacnejší oproti originálu';
    const action = document.createElement('span');
    action.textContent = 'Porovnať ›';
    const detail = document.createElement('span');
    detail.className = 'pc-saving-detail';
    const saved = document.createElement('b');
    saved.textContent = 'Ušetríte ' + euro.format((price(original) - price(current)) / 100) + ' (' + percent + ' %)';
    const basis = document.createElement('small');
    basis.textContent = 'Oproti originálu za ' + euro.format(price(original) / 100);
    detail.append(saved, basis);
    link.append(title, detail, action);
    return;
  }
  const lowest = ranked.length && unit(ranked[0]) === unit(current) && unit(ranked.at(-1)) > unit(current);
  const reason = document.createElement('b');
  reason.className = 'offer-reason';
  // Put the current product's identity first, while preserving all verified
  // savings, stock details and direct alternative links from the comparison.
  if (kind === 'original') reason.textContent = 'Originál je originál · priamo od výrobcu';
  else if (kind === 'renovated') reason.textContent = 'Druhý život kazety · ekologická voľba';
  else if (lowest && kind === 'compatible') reason.textContent = 'Najnižšia cena za ' + (current.dataset.measure === 'pages' ? '1 000 strán' : 'ml');
  else if (kind === 'compatible') reason.textContent = 'Výhodná kompatibilná alternatíva';
  else if (preferred && ranked.length) reason.textContent = 'Lacnejšia tlač · ' + labels[preferred.dataset.kind].toLowerCase() + ' toner';
  if (reason.textContent) link.append(reason);

  const cheaper = eligible.find(c => Number(c.dataset.delta) < 0);
  const efficient = eligible.filter(c => Number(c.dataset.saving) > 0)
    .sort((a,b) => unit(a) - unit(b))[0];
  const offer = preferred || (original && (lowest || kind === 'compatible') ? null : cheaperPrint[0] || efficient || cheaper);
  if (offer || original || lowest || reason.textContent) {
    const title = document.createElement('strong');
    const info = document.createElement('span');
    if (offer) {
      const item = JSON.parse(offer.querySelector('[data-buy]').dataset.buy);
      const delta = offer.querySelector('[data-confirmed] b').textContent;
      const rate = offer.querySelector('[data-confirmed] span')?.textContent;
      const sameYield = offer.dataset.pages && offer.dataset.pages === current.dataset.pages;
      const capacity = sameYield ? 'Rovnaká výťažnosť ' + offer.querySelector('dd').textContent
        : offer.querySelector('.comparison-change').textContent;
      if (ranked.length && !sameYield) {
        title.textContent = rate || delta;
        info.textContent = [item.name, euro.format(item.price), capacity, printCost(offer),
          offer.querySelector('.comparison-stock b').textContent].filter(Boolean).join(' · ');
      } else {
        title.textContent = Number(offer.dataset.delta) < 0 ? delta : rate;
        info.textContent = [item.name, euro.format(item.price), capacity, ranked.length ? printCost(offer) : rate,
          offer.querySelector('.comparison-stock b').textContent].filter(Boolean).join(' · ');
      }
      if (kind === 'original' && offer.dataset.kind !== 'original') {
        title.textContent = 'Pri kúpe alternatívy: ' + title.textContent;
      }
      const detail = document.createElement('a');
      detail.className = 'offer-detail';
      detail.href = offer.querySelector('[data-compare-link]').getAttribute('href');
      detail.textContent = 'Pozrieť variant za ' + euro.format(item.price) + ' →';
      link.after(detail);
    } else if (original) {
      const saving = Number(original.dataset.originalSaving);
      title.textContent = 'O ' + euro.format(saving) + ' menej než za originál';
      info.textContent = ranked.length
        ? printCost(current) + ' namiesto ' + printCost(original) + '. Rovnaká výťažnosť ' + number.format(Number(current.dataset.pages)) + ' strán.'
        : original.querySelector('h3').textContent + ' · ' + euro.format(price(original) / 100);
    } else {
      title.textContent = ranked.length && unit(current) > 0 ? printCost(current) :
        kind === 'original' ? 'Originálny spotrebný materiál' :
        kind === 'renovated' ? 'Opätovné využitie tela kazety' :
        'Kompatibilná alternatíva k originálu';
      info.textContent = ranked.length && unit(current) > 0
        ? 'Výpočet podľa deklarovanej výťažnosti pri kúpe jedného kusu.'
        : 'Porovnajte cenu a dostupné parametre jednotlivých variantov.';
    }
    link.classList.add('has-saving');
    link.append(title, info);
    if (stockPick && stockPick !== current && stockPick !== offer && (!available(current) || Number(stockPick.dataset.delta) < 0)) {
      const quick = document.createElement('span');
      quick.className = 'stock-choice';
      const heading = document.createElement('b');
      heading.textContent = 'Potrebujete produkt skôr?';
      quick.append(heading, stockPick.querySelector('h3').textContent + ' · ' + euro.format(price(stockPick) / 100)
        + ' · ' + stockPick.querySelector('.comparison-stock b').textContent
        + ' · ' + stockPick.querySelector('[data-confirmed] b').textContent);
      link.append(quick);
    }
  }
  const action = document.createElement('span');
  action.textContent = 'Porovnať ' + count + (count < 5 ? ' možnosti' : ' možností') + ' ↓';
  link.append(action);
}

export function bindComparisons(root, product, addToCart) {
  const section = root.querySelector('[data-alternatives-section]');
  const groups = [...root.querySelectorAll('[data-group]')];
  function onClick(event) {
    const button = event.target.closest('[data-buy]');
    const link = event.target.closest('[data-compare-link]');
    if (!button && !link) return;
    const target = button || link;
    if (target.closest('[hidden]')) return;
    if (button) addToCart(JSON.parse(button.dataset.buy), 1);
    track(target.closest('.comparison-card'), product, button ? 'cart' : 'detail');
  }
  section?.addEventListener('click', onClick);
  groups.forEach(group => group.addEventListener('click', onClick));
  const jump = root.querySelector('.jump-to-alternatives');
  const grid = section?.querySelector('.comparison-grid');
  const current = section?.querySelector('.viewed');
  const cards = [...(section?.querySelectorAll('.comparison-card') || [])];
  const chart = document.createElement('div');
  chart.className = 'print-costs';
  if (section) root.querySelector('.product-gallery')?.append(chart);
  const more = section?.querySelector('[data-more]');
  const narrow = matchMedia('(max-width:820px), (pointer:coarse) and (max-height:600px)');
  let expanded = false;
  let visible = [];
  function display() {
    if (!section) return;
    const limit = narrow.matches ? 1 : 4;
    visible.forEach((card, index) => { card.hidden = !expanded && index >= limit; });
    more.hidden = visible.length <= limit;
    more.textContent = more.hidden ? '' : expanded ? 'Zobraziť menej' : 'Ďalšie možnosti (' + (visible.length - limit) + ')';
    more.setAttribute('aria-expanded', String(expanded));
    // Rank the visible preview only after eligibility and price leaders are known.
    // Keep keyboard traversal and the on-screen order identical.
    const order = [current, ...visible];
    if (!narrow.matches) {
      const rank = {compatible: 0, original: 1, renovated: 2};
      order.sort((a,b) => (rank[a.dataset.kind] ?? 3) - (rank[b.dataset.kind] ?? 3));
    }
    order.forEach((card, i) => {
      if (grid.children[i] !== card) grid.insertBefore(card, grid.children[i] || null);
    });
    grid.style.setProperty('--cols', Math.min(5, visible.length + 1));
  }
  more?.addEventListener('click', () => { expanded = !expanded; display(); });
  narrow.addEventListener('change', display);
  function update(key = '', unconfirmed = false) {
    for (const group of groups) {
      const colors = new Set();
      for (const node of group.querySelectorAll('[data-color]')) {
        node.hidden = unconfirmed || !supports(node, key) || colors.has(node.dataset.color);
        if (!node.hidden && group.dataset.group === 'colors') colors.add(node.dataset.color);
      }
      group.hidden = !group.querySelector('.companion-list [data-color]:not([hidden]), .companion-list [data-related-id]');
    }
    if (!section) return;
    const eligible = [];
    const needsCheck = [];
    for (const card of cards) {
      const ok = supports(card, key);
      card.hidden = unconfirmed || (!!key && !ok);
      if (card.hidden) continue;
      if (card.dataset.restrict) {
        card.querySelector('[data-buy]').hidden = !ok;
        card.querySelector('[data-confirmed]').hidden = !ok;
        card.querySelector('[data-check-required]').hidden = ok;
        card.querySelector('.secondary').hidden = ok;
      }
      (ok ? eligible : needsCheck).push(card);
    }
    // A selected printer can promote a previously restricted offer.
    eligible.sort((a,b) => price(a) - price(b) || Number(available(b)) - Number(available(a)));
    visible = [...eligible, ...needsCheck];
    section.hidden = jump.hidden = !visible.length;
    const offers = [current, ...eligible];
    const low = Math.min(...offers.map(price));
    const sameMeasure = offers.every(c => unit(c) > 0 && c.dataset.measure === current.dataset.measure);
    const lowUnit = sameMeasure ? Math.min(...offers.map(unit)) : null;
    const stocked = offers.filter(available).sort((a,b) => price(a) - price(b));
    const stockPick = stocked.length && price(stocked[0]) > low ? stocked[0] : null;
    const priceLabel = grid.dataset.pack ? 'za balenie' : 'za kus';
    for (const card of [current, ...visible]) {
      const confirmed = offers.length > 1 && offers.includes(card);
      const cheapest = confirmed && price(card) === low;
      const efficient = confirmed && unit(card) === lowUnit;
      const fast = card === stockPick;
      const labels = [];
      if (cheapest) labels.push('Najnižšia cena ' + priceLabel);
      if (efficient) labels.push((cheapest ? 'aj za ' : 'Najnižšia cena za ') + (card.dataset.measure === 'pages' ? '1 000 strán' : 'ml'));
      if (fast) {
        const bestPrint = sameMeasure && stocked.every(other => unit(card) <= unit(other));
        labels.push(bestPrint ? 'Najvýhodnejší skladom' : 'Najnižšia cena skladom');
      }
      card.querySelector('[data-best]').textContent = labels.join(fast ? ' · ' : ' ');
      card.classList.toggle('winner', cheapest || efficient);
      card.classList.toggle('stock-pick', fast && !efficient);
    }
    // Preserve the first offer and keep both other price leaders in the desktop preview.
    const leaders = [stockPick, eligible.find(c => unit(c) === lowUnit)];
    for (const leader of leaders) {
      if (leader && visible.indexOf(leader) >= 4) {
        visible.splice(visible.indexOf(leader), 1);
        visible.splice(1, 0, leader);
      }
    }

    const ranked = root.dataset.productMaterial === 'toner' && eligible.length && sameMeasure && current.dataset.measure === 'pages'
      ? offers.slice().sort((a,b) => unit(a) - unit(b)) : [];
    renderCosts(chart, ranked, current);
    updateJump(jump, eligible, visible.length + 1, stockPick, current, ranked);
    display();
  }
  update();
  return update;
}
