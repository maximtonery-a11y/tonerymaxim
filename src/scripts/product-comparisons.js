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

function updateJump(link, eligible, count) {
  link.replaceChildren();
  link.classList.remove('has-saving');
  const cheaper = eligible.find(c => available(c) && Number(c.dataset.delta) < 0);
  const efficient = eligible.filter(c => available(c) && Number(c.dataset.saving) > 0)
    .sort((a,b) => unit(a) - unit(b))[0];
  const original = eligible.find(c => c.dataset.originalSaving);
  if (cheaper || original || efficient) {
    const title = document.createElement('strong');
    const info = document.createElement('span');
    if (cheaper || efficient) {
      const offer = cheaper || efficient;
      const item = JSON.parse(offer.querySelector('[data-buy]').dataset.buy);
      const delta = offer.querySelector('[data-confirmed] b').textContent;
      const rate = offer.querySelector('[data-confirmed] span')?.textContent;
      title.textContent = cheaper ? delta : rate;
      info.textContent = [item.name, euro.format(item.price), offer.querySelector('.comparison-change').textContent,
        cheaper ? rate : delta, offer.querySelector('.comparison-stock b').textContent].filter(Boolean).join(' · ');
    } else {
      const saving = Number(original.dataset.originalSaving);
      title.textContent = 'Oproti originálu rovnakej kapacity šetríte ' + euro.format(saving)
        + ' (' + number.format(saving * 10000 / price(original)) + ' %)';
      info.textContent = original.querySelector('h3').textContent + ' · ' + euro.format(price(original) / 100);
    }
    link.classList.add('has-saving');
    link.append(title, info);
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
      group.hidden = !group.querySelector('.companion-list > :not([hidden])');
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
    eligible.sort((a,b) => Number(available(b)) - Number(available(a)) || price(a) - price(b));
    visible = [...eligible, ...needsCheck];
    section.hidden = jump.hidden = !visible.length;
    const stocked = [current, ...eligible].filter(available);
    const low = Math.min(...stocked.map(price));
    const sameMeasure = stocked.length > 1 && stocked.every(c => unit(c) > 0 && c.dataset.measure === current.dataset.measure);
    const lowUnit = sameMeasure ? Math.min(...stocked.map(unit)) : null;
    for (const card of [current, ...visible]) {
      const best = [];
      if (stocked.length > 1 && stocked.includes(card)) {
        if (price(card) === low) best.push('Najnižšia cena za kus');
        if (unit(card) === lowUnit) best.push('Najnižšia cena za ' + (card.dataset.measure === 'pages' ? 'stranu' : 'ml'));
      }
      card.querySelector('[data-best]').textContent = best.length === 2 ? 'Najnižšia cena za kus aj za ' + (card.dataset.measure === 'pages' ? 'stranu' : 'ml') : best.join(' · ');
      card.classList.toggle('winner', best.length > 0);
    }
    // Keep both price leaders visible before expansion, even for long XL/XXL series.
    const efficient = eligible.find(c => available(c) && unit(c) === lowUnit);
    if (efficient && visible.indexOf(efficient) >= 4) {
      visible.splice(visible.indexOf(efficient), 1);
      visible.splice(1, 0, efficient);
    }
    visible.forEach((card,i) => {
      if (grid.children[i + 1] !== card) grid.insertBefore(card, grid.children[i + 1] || null);
    });
    updateJump(jump, eligible, visible.length + 1);
    display();
  }
  update();
  return update;
}
