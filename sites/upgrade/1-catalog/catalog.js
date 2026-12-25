/* Tyre catalogue: size picker, filters with live counters, sorting, cart.
   Filters live in the address bar, so a selection can be sent as a link.
   The cart is kept in the browser until the order is placed. */
(() => {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const ALL = window.TIRES, prices = ALL.map(t => t.price);
  const LOW = Math.floor(Math.min(...prices) / 100) * 100, HIGH = Math.ceil(Math.max(...prices) / 100) * 100;
  const SEASON = { summer: 'Летние', stud: 'Зимние с шипами', soft: 'Зимние без шипов' };
  const SIZE = { w: 'Ширина', h: 'Профиль', d: 'Диаметр' };
  const FIT = d => d <= 16 ? 1600 : 2400; // the price of fitting four wheels, as on the services page
  const uniq = k => [...new Set(ALL.map(t => t[k]))].sort((a, b) => a > b ? 1 : -1);
  const sizeText = t => `${t.w}/${t.h} R${t.d}`;

  /* ---------- drawing ---------- */
  // A tyre in half turn. Width, profile and diameter change the picture, the tread depends on the model.
  let uid = 0;
  function tyre(t, { text = true, bg = '#f4f5f7' } = {}) {
    const id = 'ty' + ++uid, cx = 74, cy = 90, rx = 62, ry = 80, deep = t.w / 205 * 46;
    const rim = t.d * 12.7 / (t.d * 12.7 + t.w * t.h / 100);
    const at = (a, dx) => [cx + dx + rx * Math.cos(a), cy + ry * Math.sin(a)].map(n => n.toFixed(1)).join(' ');
    const rad = g => g * Math.PI / 180;
    const arc = k => `M${cx + deep * k} ${cy - ry}A${rx} ${ry} 0 0 1 ${cx + deep * k} ${cy + ry}`;
    const winter = t.season !== 'summer', v = (t.model.length + t.brand.length) % 2;
    let cuts = '', studs = '';
    for (let g = -84; g <= 84; g += winter ? 7 : 9) {
      const skew = winter ? 4 : v ? 9 : 12;
      if (v) cuts += `M${at(rad(g), 0)}L${at(rad(g + skew), deep * .5)}L${at(rad(g), deep)}`;
      else cuts += `M${at(rad(g), 0)}L${at(rad(g + skew), deep * .4)}M${at(rad(g + 3), deep * .6)}L${at(rad(g + 3 + skew), deep)}`;
      if (t.season === 'stud') [.16, .5, .84].forEach((k, i) => { const [x, y] = at(rad(g + 3 + i), deep * k).split(' '); studs += `<circle cx="${x}" cy="${y}" r="1.25"/>`; });
    }
    const grooves = (winter ? [.33, .67] : [.2, .4, .6, .8]).map(arc).join('');
    const e = (k, extra) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx * k}" ry="${ry * k}" ${extra}/>`;
    const mid = (1 + rim) / 2;
    return `<svg viewBox="0 0 ${Math.round(cx + rx + deep + 10)} 180" role="img" aria-label="Шина ${t.brand || ''} ${sizeText(t)}">
      <defs><linearGradient id="${id}g" x1="0" x2="1"><stop offset="0" stop-color="#2d3036"/><stop offset="1" stop-color="#15171a"/></linearGradient>
      <clipPath id="${id}c"><ellipse cx="${cx}" cy="${cy}" rx="${rx * rim}" ry="${ry * rim}"/></clipPath>
      <path id="${id}p" d="M${cx - rx * mid * .985} ${cy + 1}A${rx * mid} ${ry * mid} 0 0 1 ${cx + rx * mid * .985} ${cy + 1}"/></defs>
      <path d="M${cx} ${cy - ry}H${cx + deep}A${rx} ${ry} 0 0 1 ${cx + deep} ${cy + ry}H${cx}Z" fill="#33373e"/>
      <path d="${cuts}" fill="none" stroke="#14161a" stroke-width="${winter ? 1.5 : 1.9}"/>
      <path d="${grooves}" fill="none" stroke="#111317" stroke-width="2.6"/>
      <g fill="#dfe4ea">${studs}</g>
      ${e(1, `fill="url(#${id}g)" stroke="#0e1013" stroke-width="1"`)}${e(.955, 'fill="none" stroke="#454a52" stroke-width=".8"')}
      ${e(rim + .05, 'fill="none" stroke="#50555e" stroke-width="1"')}${e(rim, 'fill="#0b0c0e" stroke="#5a606a" stroke-width="1.6"')}
      <g clip-path="url(#${id}c)"><ellipse cx="${cx + deep * .82}" cy="${cy}" rx="${rx * rim * .97}" ry="${ry * rim * .97}" fill="${bg}"/></g>
      ${text ? `<text font-family="Russo One" font-size="${(ry * (1 - rim) * .36).toFixed(1)}" fill="#c9ced6" letter-spacing=".6" dominant-baseline="central"><textPath href="#${id}p" startOffset="50%" text-anchor="middle">${text === true ? `${t.brand.toUpperCase()} ${sizeText(t)}` : text}</textPath></text>` : ''}</svg>`;
  }

  /* ---------- state ---------- */
  const q = new URLSearchParams(location.search), list = k => (q.get(k) || '').split(',').filter(Boolean);
  const S = {
    w: +q.get('w') || 0, h: +q.get('h') || 0, d: +q.get('d') || 0,
    season: new Set(list('season')), brand: new Set(list('brand')),
    min: +q.get('min') || LOW, max: +q.get('max') || HIGH, four: q.has('four'), sort: q.get('sort') || 'cheap',
  };
  // `skip` leaves one filter out: this is how the number next to every option is counted.
  const fits = (t, skip) =>
    ['w', 'h', 'd'].every(k => k === skip || !S[k] || t[k] === S[k]) &&
    ['season', 'brand'].every(k => k === skip || !S[k].size || S[k].has(t[k])) &&
    t.price >= S.min && t.price <= S.max && (skip === 'four' || !S.four || t.stock >= 4);
  const save = () => {
    const p = new URLSearchParams();
    ['w', 'h', 'd'].forEach(k => S[k] && p.set(k, S[k]));
    ['season', 'brand'].forEach(k => S[k].size && p.set(k, [...S[k]].join(',')));
    if (S.min > LOW) p.set('min', S.min);
    if (S.max < HIGH) p.set('max', S.max);
    if (S.four) p.set('four', 1);
    if (S.sort !== 'cheap') p.set('sort', S.sort);
    history.replaceState(null, '', location.pathname + (p.size ? '?' + p : ''));
  };

  /* ---------- size and filters ---------- */
  $('[data-size]').innerHTML = Object.entries(SIZE).map(([k, name]) =>
    `<div role="group" aria-label="${name}"><span>${name}</span>${uniq(k).map(v => `<button type="button" data-k="${k}" data-v="${v}">${k === 'd' ? 'R' : ''}${v}</button>`).join('')}</div>`).join('');
  ['season', 'brand'].forEach(k => {
    $(`[data-facet=${k}]`).innerHTML = uniq(k).map(v => `<label class="ch"><input type="checkbox" data-k="${k}" value="${v}"><span>${SEASON[v] || v}</span><em></em></label>`).join('');
  });
  const min = $('[data-min]'), max = $('[data-max]');
  [min, max].forEach(r => Object.assign(r, { min: LOW, max: HIGH, step: 100 }));

  /* ---------- cards ---------- */
  const grid = $('[data-grid]');
  const cards = ALL.map(t => {
    const c = document.createElement('article');
    c.className = 'ty';
    c.dataset.id = t.id;
    c.innerHTML = `<div class="im">${tyre(t)}<span class="ss ${t.season}">${SEASON[t.season]}</span></div>
      <div class="tx"><h3>${t.brand} ${t.model}</h3><p>${sizeText(t)} <i>${t.index}</i></p>
      <div class="av ${t.stock ? '' : 'no'}">${t.stock ? t.stock >= 4 ? `В наличии ${t.stock} шт` : `Осталось ${t.stock} шт` : 'Под заказ, 2-3 дня'}</div>
      <div class="pr"><div><b>${rub(t.price)}</b><small>${rub(t.price * 4)} за 4 шт</small></div><div class="buy"></div></div></div>`;
    return c;
  });
  const byId = id => ALL.find(t => t.id === +id);
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

  // Cards glide to their new places instead of jumping.
  function move(change) {
    const was = new Map(cards.filter(c => c.isConnected).map(c => [c, c.getBoundingClientRect()]));
    change();
    if (calm) return;
    cards.filter(c => c.isConnected).forEach(c => {
      const a = was.get(c), b = c.getBoundingClientRect();
      if (!a) c.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
      else if (a.left !== b.left || a.top !== b.top) c.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.2,.7,.2,1)' });
    });
  }

  function render() {
    const found = ALL.filter(t => fits(t)).sort((a, b) => S.sort === 'dear' ? b.price - a.price : S.sort === 'stock' ? b.stock - a.stock : a.price - b.price);
    move(() => grid.replaceChildren(...found.map(t => cards[t.id - 1])));
    const text = `${found.length} ${plural(found.length, 'шина', 'шины', 'шин')}`;
    $('[data-found]').textContent = plural(found.length, 'Нашлась', 'Нашлись', 'Нашлось') + ' ' + text;
    $('.f-show').textContent = `Показать ${text}`;
    $('[data-none]').hidden = !!found.length;

    $$('[data-size] button').forEach(b => {
      const { k, v } = b.dataset;
      b.classList.toggle('on', S[k] === +v);
      b.setAttribute('aria-pressed', S[k] === +v);
      b.disabled = S[k] !== +v && !ALL.some(t => t[k] === +v && fits(t, k));
    });
    $('[data-clear-size]').hidden = !(S.w || S.h || S.d);
    $$('.ch input[data-k]').forEach(i => {
      const n = ALL.filter(t => t[i.dataset.k] === i.value && fits(t, i.dataset.k)).length;
      i.checked = S[i.dataset.k].has(i.value);
      i.closest('.ch').classList.toggle('zero', !n && !i.checked);
      i.parentNode.querySelector('em').textContent = n;
    });
    $('[data-four]').checked = S.four;
    $('[data-four-count]').textContent = ALL.filter(t => t.stock >= 4 && fits(t, 'four')).length;
    min.value = S.min; max.value = S.max;
    $('[data-min-out]').textContent = rub(S.min); $('[data-max-out]').textContent = rub(S.max);
    const pc = v => (v - LOW) / (HIGH - LOW) * 100;
    $('.range i').style.cssText = `left:${pc(S.min)}%;right:${100 - pc(S.max)}%`;

    const tags = [];
    if (S.w || S.h || S.d) tags.push(['size', `${S.w || '…'}/${S.h || '…'} R${S.d || '…'}`]);
    S.season.forEach(v => tags.push(['season', SEASON[v], v]));
    S.brand.forEach(v => tags.push(['brand', v, v]));
    if (S.min > LOW || S.max < HIGH) tags.push(['price', `${rub(S.min)} - ${rub(S.max)}`]);
    if (S.four) tags.push(['four', 'Есть 4 шт']);
    $('[data-tags]').innerHTML = tags.map(([k, name, v = '']) => `<button type="button" data-tag="${k}" data-v="${v}" aria-label="Убрать фильтр ${name}">${name}<i>×</i></button>`).join('') + (tags.length > 1 ? '<button type="button" class="all" data-reset>Сбросить всё</button>' : '');
    $('[data-active]').textContent = tags.length || '';

    const t = { w: S.w || 205, h: S.h || 55, d: S.d || 16, brand: '', model: 'Road', season: [...S.season][0] || 'summer' };
    $('[data-big]').innerHTML = tyre(t, { text: sizeText(t), bg: '#22252b' }) +
      `<ul><li class="${S.w ? 'on' : ''}"><b>${t.w}</b>ширина, мм</li><li class="${S.h ? 'on' : ''}"><b>${t.h}</b>высота боковины, %</li><li class="${S.d ? 'on' : ''}"><b>R${t.d}</b>диаметр диска</li></ul>`;
    save();
  }

  function reset() {
    Object.assign(S, { w: 0, h: 0, d: 0, min: LOW, max: HIGH, four: false });
    S.season.clear(); S.brand.clear();
    render();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const { k, v, tag } = b.dataset;
    if (k) { S[k] = S[k] === +v ? 0 : +v; render(); }
    if ('clearSize' in b.dataset || tag === 'size') { S.w = S.h = S.d = 0; render(); }
    if (tag === 'season' || tag === 'brand') { S[tag].delete(v); render(); }
    if (tag === 'price') { S.min = LOW; S.max = HIGH; render(); }
    if (tag === 'four') { S.four = false; render(); }
    if ('reset' in b.dataset) reset();
    if ('openFilters' in b.dataset) document.documentElement.classList.add('f-open');
    if ('closeFilters' in b.dataset) document.documentElement.classList.remove('f-open');
  });
  document.addEventListener('change', e => {
    const i = e.target;
    if (i.dataset.k) { S[i.dataset.k][i.checked ? 'add' : 'delete'](i.value); render(); }
    if ('four' in i.dataset) { S.four = i.checked; render(); }
    if ('sort' in i.dataset) { S.sort = i.value; render(); }
  });
  min.addEventListener('input', () => { S.min = Math.min(+min.value, S.max - 100); render(); });
  max.addEventListener('input', () => { S.max = Math.max(+max.value, S.min + 100); render(); });

  /* ---------- cart ---------- */
  const KEY = 'motor24-tires', drawer = $('[data-drawer]'), form = $('[data-form]'), fit = $('[data-fit]');
  let cart = {};
  try { cart = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* a broken record means an empty cart */ }
  Object.keys(cart).forEach(id => byId(id) || delete cart[id]);
  const limit = t => t.stock || 8;
  const lines = () => Object.entries(cart).map(([id, n]) => [byId(id), n]);
  const step = (id, n) => `<div class="step" data-id="${id}"><button type="button" data-d="-1" aria-label="Меньше">−</button><b>${n}</b><button type="button" data-d="1" aria-label="Больше" ${n >= limit(byId(id)) ? 'disabled' : ''}>+</button></div>`;

  function renderCart() {
    localStorage.setItem(KEY, JSON.stringify(cart));
    const all = lines(), n = all.reduce((s, [, k]) => s + k, 0), goods = all.reduce((s, [t, k]) => s + t.price * k, 0);
    const work = all.reduce((s, [t, k]) => s + Math.ceil(FIT(t.d) / 4 * k), 0), total = goods + (fit.checked ? work : 0);
    cards.forEach((c, i) => {
      const t = ALL[i], k = cart[t.id];
      c.classList.toggle('in', !!k);
      c.querySelector('.buy').innerHTML = k ? step(t.id, k) : `<button type="button" class="add" data-add="${t.id}">В корзину</button>`;
    });
    $$('[data-count]').forEach(c => { c.textContent = n; c.classList.toggle('has', !!n); });
    $('[data-body]').innerHTML = all.length ? all.map(([t, k]) => `<div class="line">${tyre(t, { text: false, bg: '#fff' })}<div><b>${t.brand} ${t.model}</b><small>${sizeText(t)} ${t.index}</small>${step(t.id, k)}</div><strong>${rub(t.price * k)}</strong></div>`).join('')
      : '<div class="empty"><b>Здесь пока пусто</b><p>Отметьте размер шины, и мы покажем, что подходит.</p></div>';
    $('[data-fit-price]').textContent = rub(work);
    $('[data-total]').textContent = rub(total);
    form.hidden = !all.length;
    $('[data-bar]').textContent = `${n} шт · ${rub(goods)}`;
    $('.cart-bar').hidden = !n;
    return { n, goods, work, total };
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) { if (e.target === drawer) drawer.close(); return; }
    if (b.dataset.add) {
      const t = byId(b.dataset.add);
      cart[t.id] = Math.min(4, limit(t));
      renderCart();
      $(`.ty[data-id="${t.id}"] .step button:last-child`)?.focus({ preventScroll: true });
    }
    if (b.dataset.d) {
      const { id } = b.closest('.step').dataset;
      cart[id] = Math.min(limit(byId(id)), cart[id] + +b.dataset.d);
      if (cart[id] < 1) delete cart[id];
      renderCart();
    }
    if ('cart' in b.dataset) { $('[data-done]').hidden = true; $('[data-body]').hidden = false; renderCart(); drawer.showModal(); }
    if ('closeCart' in b.dataset) drawer.close();
  });
  fit.addEventListener('change', renderCart);
  Lead.bind(form, () => {
    const c = renderCart();
    return { order: lines().map(([t, k]) => `${t.brand} ${t.model} ${sizeText(t)}, ${k} шт`), fitting: fit.checked, total: c.total };
  }, lead => {
    const text = `${lead.name}, мастер перезвонит на ${lead.phone} и ${lead.fitting ? 'назовёт время установки' : 'скажет, когда забрать шины'}. Сумма ${rub(lead.total)}.`;
    cart = {};
    renderCart();
    $('[data-body]').hidden = true;
    $('[data-done]').hidden = false;
    $('[data-done] p').textContent = text;
  });

  $('[data-sort]').value = S.sort;
  render();
  renderCart();
})();
