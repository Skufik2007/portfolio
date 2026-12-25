/* Photo gallery: genre filter, rows without gaps, full-screen viewer, chosen photos.
   Photos are listed in photos.js. The open photo and the genre are kept in the address,
   so a link to one photo works and the Back button closes the viewer. */
(() => {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const ALL = window.PHOTOS, CAT = { all: 'Все', wed: 'Свадьбы', love: 'Love story', port: 'Портреты' };
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const url = (p, w) => `${p.src}?w=${w}&q=80&auto=format`;
  const set = (p, widths) => widths.map(w => `${url(p, w)} ${w}w`).join(', ');
  const HEART = $('[data-like]').innerHTML;

  /* ---------- rows ---------- */
  const box = $('[data-rows]'), filter = $('[data-filter]');
  let cat = new URLSearchParams(location.search).get('genre'), shown = ALL;
  if (!CAT[cat]) cat = 'all';

  const tiles = new Map(ALL.map(p => {
    const el = document.createElement('figure');
    el.className = 'tile off';
    el.style.background = p.bg;
    el.innerHTML = `<a href="#foto-${p.id}" data-id="${p.id}"><img alt="${p.title}, ${p.place}" src="${url(p, 500)}" srcset="${set(p, [300, 500, 800, 1200])}" sizes="400px" loading="lazy" decoding="async"></a>
      <figcaption><b>${p.title}</b> ${p.place}</figcaption><button type="button" class="heart" data-heart="${p.id}" aria-label="Нравится: ${p.title}">${HEART}</button>`;
    box.append(el);
    return [p, el];
  }));

  // Splits photos into rows of full width. All the ways to split are compared and the one whose rows
  // are closest to the wanted height wins: no gaps at the end and no cropped photos.
  function split(list, width, want, gap) {
    const best = [0], from = [];
    for (let end = 1; end <= list.length; end++) {
      best[end] = Infinity;
      for (let start = end - 1, sum = 0; start >= 0 && end - start < 9; start--) {
        sum += list[start].ratio;
        const h = (width - gap * (end - start - 1)) / sum, cost = best[start] + (h / want - 1) ** 2;
        if (cost < best[end]) { best[end] = cost; from[end] = start; }
      }
    }
    const out = [];
    for (let end = list.length; end; end = from[end]) out.unshift(list.slice(from[end], end));
    return out;
  }

  function layout(animate) {
    const width = box.clientWidth, gap = width < 600 ? 6 : 12, want = width < 600 ? width * .6 : width < 1100 ? 290 : 380;
    let y = 0;
    box.classList.toggle('move', !!animate && !calm);
    split(shown, width, want, gap).forEach(row => {
      const h = (width - gap * (row.length - 1)) / row.reduce((s, p) => s + p.ratio, 0);
      let x = 0;
      row.forEach(p => {
        const el = tiles.get(p), w = h * p.ratio, fresh = el.classList.contains('off');
        if (fresh) el.style.transition = 'none'; // a new photo appears on its place, the others travel
        Object.assign(el.style, { transform: `translate(${x}px,${y}px)`, width: w + 'px', height: h + 'px' });
        if (fresh) { el.offsetWidth; el.style.transition = ''; }
        el.querySelector('img').sizes = Math.ceil(w) + 'px';
        x += w + gap;
      });
      y += h + gap;
    });
    box.style.height = y - gap + 'px';
    tiles.forEach((el, p) => { el.classList.toggle('off', !shown.includes(p)); el.inert = !shown.includes(p); });
  }

  filter.innerHTML = Object.entries(CAT).map(([k, v]) => `<button type="button" data-cat="${k}">${v}<sup>${k === 'all' ? ALL.length : ALL.filter(p => p.cat === k).length}</sup></button>`).join('') + '<i></i>';
  function setCat(k, animate) {
    cat = k;
    shown = k === 'all' ? ALL : ALL.filter(p => p.cat === k);
    $$('[data-cat]').forEach(b => {
      b.setAttribute('aria-pressed', b.dataset.cat === k);
      if (b.dataset.cat === k) filter.style.cssText = `--x:${b.offsetLeft}px;--w:${b.offsetWidth}px`;
    });
    layout(animate);
  }
  filter.addEventListener('click', e => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    history.replaceState(null, '', location.pathname + (b.dataset.cat === 'all' ? '' : '?genre=' + b.dataset.cat));
    setCat(b.dataset.cat, true);
    const y = box.getBoundingClientRect().top + scrollY - $('.bar').offsetHeight - $('header').offsetHeight - 14;
    if (scrollY > y) scrollTo({ top: y, behavior: calm ? 'auto' : 'smooth' });
  });
  let seen = 0;
  new ResizeObserver(() => { if (box.clientWidth !== seen) { seen = box.clientWidth; setCat(cat); } }).observe(box);
  document.fonts.ready.then(() => setCat(cat));

  /* ---------- chosen photos ---------- */
  const KEY = 'mironova-liked', pill = $('[data-liked]');
  let liked = new Set();
  try { liked = new Set(JSON.parse(localStorage.getItem(KEY)) || []); } catch { /* a broken record means nothing is chosen */ }
  function paint() {
    localStorage.setItem(KEY, JSON.stringify([...liked]));
    const list = ALL.filter(p => liked.has(p.id)), n = list.length;
    $$('[data-heart]').forEach(b => { b.classList.toggle('on', liked.has(+b.dataset.heart)); b.setAttribute('aria-pressed', liked.has(+b.dataset.heart)); });
    pill.hidden = !n;
    pill.innerHTML = `${HEART}<b>${n}</b> Отправить ${n === 1 ? 'этот кадр' : 'эти кадры'} Алисе`;
    $('[data-hint]').textContent = n ? 'Посмотрю на ваш выбор, предложу дату, место и время, когда там такой же свет.' : 'Отметьте в галерее кадры, которые вам нравятся, и они появятся здесь. Можно и без них: просто оставьте номер.';
    $('[data-chosen]').innerHTML = list.map(p => `<button type="button" data-heart="${p.id}" aria-label="Убрать: ${p.title}" style="aspect-ratio:${p.ratio};background-image:url('${url(p, 300)}')"><i>×</i></button>`).join('');
    if (view.open) mark();
  }
  const like = id => { liked[liked.has(id) ? 'delete' : 'add'](id); paint(); };

  /* ---------- viewer ---------- */
  const view = $('[data-view]'), stage = $('[data-stage]'), track = $('[data-track]'), strip = $('[data-thumbs]');
  const EASE = 'cubic-bezier(.2,.75,.2,1)', slides = new Map();
  const GAP = 90; // the next photo waits outside the screen
  let at = 0, pushed = false, zoom = null;

  const image = () => slides.get(shown[at])?.firstChild;
  const place = (dx = 0, drag) => { track.classList.toggle('drag', !!drag); track.style.transform = `translate3d(calc(${-at} * (100% + ${GAP}px) + ${dx}px),0,0)`; };
  function fit(p, img) {
    const w = Math.min(stage.clientWidth, stage.clientHeight * p.ratio);
    Object.assign(img.style, { width: w + 'px', height: w / p.ratio + 'px' });
    img.sizes = Math.ceil(w) + 'px';
  }
  // The photo on the screen and its neighbours exist as slides, so the next one is already loaded.
  function fill() {
    shown.forEach((p, i) => {
      const near = Math.abs(i - at) < 2, el = slides.get(p);
      if (near && !el) {
        const s = document.createElement('div'), img = new Image();
        s.className = 'sl';
        s.style.left = `calc(${i} * (100% + ${GAP}px))`;
        img.draggable = false;
        img.alt = `${p.title}, ${p.place}`;
        const small = tiles.get(p).querySelector('img').currentSrc;
        img.style.background = `${p.bg} ${small ? `url("${small}")` : ''} center/cover`;
        fit(p, img);
        img.srcset = set(p, [800, 1200, 1800, 2400]);
        img.src = url(p, 1200);
        s.append(img);
        track.append(s);
        slides.set(p, s);
      } else if (!near && el && Math.abs(i - at) > 2) { el.remove(); slides.delete(p); }
    });
  }
  function mark() {
    const p = shown[at];
    $('[data-count]').textContent = `${at + 1} / ${shown.length}`;
    $('[data-cap]').innerHTML = `<em>${p.title}</em> ${p.place}`;
    $('[data-like]').classList.toggle('on', liked.has(p.id));
    $('[data-like]').setAttribute('aria-pressed', liked.has(p.id));
    $('.prev').disabled = !at;
    $('.next').disabled = at === shown.length - 1;
    [...strip.children].forEach((b, i) => { b.classList.toggle('on', i === at); i === at ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'); });
    const b = strip.children[at];
    strip.scrollTo({ left: b.offsetLeft - (strip.clientWidth - b.offsetWidth) / 2, behavior: calm ? 'auto' : 'smooth' });
  }
  function go(i) {
    unzoom();
    const next = Math.max(0, Math.min(shown.length - 1, i));
    if (Math.abs(next - at) > 1) { slides.forEach(s => s.remove()); slides.clear(); track.classList.add('drag'); }
    const far = Math.abs(next - at) > 1;
    at = next;
    fill();
    place(0, far);
    mark();
    history.replaceState(history.state, '', '#foto-' + shown[at].id);
  }

  // The photo flies out of the grid and returns to its place in it.
  const fly = (img, tile, back) => {
    const a = tile.getBoundingClientRect(), b = img.getBoundingClientRect();
    const small = { transform: `translate(${a.left + a.width / 2 - b.left - b.width / 2}px,${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.width / b.width})` };
    return img.animate(back ? [{ transform: 'none' }, small] : [small, { transform: 'none' }], { duration: calm ? 1 : 380, easing: EASE });
  };
  function open(id, push) {
    if (!shown.some(p => p.id === id)) setCat('all');
    at = shown.findIndex(p => p.id === id);
    if (at < 0) return;
    if (push) history.pushState({ view: 1 }, '', '#foto-' + id);
    pushed = push;
    history.scrollRestoration = 'manual';
    strip.innerHTML = shown.map(p => `<button type="button" data-to="${p.id}" aria-label="${p.title}" style="aspect-ratio:${p.ratio};background-image:url('${url(p, 300)}')"></button>`).join('');
    view.showModal();
    document.documentElement.classList.add('v-open');
    fill();
    place(0, true);
    mark();
    const tile = tiles.get(shown[at]);
    view.classList.remove('bye');
    fly(image(), tile);
  }
  async function shut() {
    unzoom();
    const tile = tiles.get(shown[at]), r = tile.getBoundingClientRect(), top = $('header').offsetHeight + $('.bar').offsetHeight;
    if (r.top < top || r.bottom > innerHeight) tile.scrollIntoView({ block: 'center', behavior: 'instant' });
    view.classList.add('bye');
    await fly(image(), tile, true).finished;
    view.close();
    view.classList.remove('bye');
    document.documentElement.classList.remove('v-open');
    slides.forEach(s => s.remove());
    slides.clear();
    tile.querySelector('a').focus({ preventScroll: true });
    history.scrollRestoration = 'auto';
  }
  const leave = () => {
    if (pushed) return history.back();
    history.replaceState(null, '', location.pathname + location.search);
    shut();
  };
  addEventListener('popstate', () => {
    const id = +(location.hash.match(/^#foto-(\d+)$/) || [])[1];
    if (!view.open) return id && open(id, true);
    const i = shown.findIndex(p => p.id === id);
    i < 0 ? shut() : go(i);
  });

  /* ---------- zoom, swipe, keys ---------- */
  const SCALE = 2.4;
  function pan(x, y, quick) {
    const img = image(), mx = Math.max(0, (img.offsetWidth * SCALE - stage.clientWidth) / 2), my = Math.max(0, (img.offsetHeight * SCALE - stage.clientHeight) / 2);
    zoom.x = Math.max(-mx, Math.min(mx, x));
    zoom.y = Math.max(-my, Math.min(my, y));
    img.style.transition = quick ? 'none' : '';
    img.style.transform = `translate(${zoom.x}px,${zoom.y}px) scale(${SCALE})`;
  }
  function unzoom() {
    if (!zoom) return;
    image().style.transition = '';
    image().style.transform = '';
    zoom = null;
    view.classList.remove('zoomed');
  }
  function toggleZoom(x = innerWidth / 2, y = innerHeight / 2) {
    if (zoom) return unzoom();
    const r = image().getBoundingClientRect();
    zoom = { x: 0, y: 0 };
    image().sizes = Math.ceil(r.width * SCALE) + 'px';
    view.classList.add('zoomed');
    pan((r.left + r.width / 2 - x) * (SCALE - 1), (r.top + r.height / 2 - y) * (SCALE - 1));
  }
  let drag = null, tap = 0;
  stage.addEventListener('pointerdown', e => {
    if (e.button) return;
    drag = { x: e.clientX, y: e.clientY, t: e.timeStamp, dx: 0, dy: 0, from: zoom && { ...zoom }, photo: e.target.tagName === 'IMG' };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    drag.dx = e.clientX - drag.x;
    drag.dy = e.clientY - drag.y;
    if (zoom) return pan(drag.from.x + drag.dx, drag.from.y + drag.dy, true);
    drag.axis ||= Math.hypot(drag.dx, drag.dy) > 8 && (Math.abs(drag.dx) > Math.abs(drag.dy) ? 'x' : 'y');
    if (drag.axis === 'x') place((!at && drag.dx > 0) || (at === shown.length - 1 && drag.dx < 0) ? drag.dx / 3 : drag.dx, true);
    if (drag.axis === 'y' && e.pointerType === 'touch') { image().style.transition = 'none'; image().style.transform = `translateY(${drag.dy}px) scale(${1 - Math.min(.3, Math.abs(drag.dy) / 1400)})`; }
  });
  const drop = e => {
    if (!drag) return;
    const d = drag, speed = d.dx / Math.max(1, e.timeStamp - d.t);
    drag = null;
    if (Math.hypot(d.dx, d.dy) < 8 && e.type === 'pointerup') {
      if (!d.photo) return zoom ? unzoom() : leave();
      if (e.pointerType === 'mouse') return toggleZoom(e.clientX, e.clientY);
      if (e.timeStamp - tap < 320) { tap = 0; return toggleZoom(e.clientX, e.clientY); }
      tap = e.timeStamp;
      return;
    }
    if (zoom) return;
    if (d.axis === 'y') {
      image().style.transition = '';
      if (e.pointerType === 'touch' && Math.abs(d.dy) > 110) return leave();
      image().style.transform = '';
    }
    if (d.axis === 'x') { place(d.dx, true); track.offsetWidth; go(Math.abs(d.dx) > innerWidth * .18 || Math.abs(speed) > .5 ? at - Math.sign(d.dx) : at); }
  };
  stage.addEventListener('pointerup', drop);
  stage.addEventListener('pointercancel', drop);
  view.addEventListener('cancel', e => { e.preventDefault(); leave(); });
  view.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); leave(); }
    const step = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: shown.length - 1 }[e.key];
    if (step !== undefined) { e.preventDefault(); go(step); }
  });
  addEventListener('resize', () => { if (!view.open) return; unzoom(); slides.forEach((s, p) => fit(p, s.firstChild)); place(0, true); });

  document.addEventListener('click', e => {
    const b = e.target.closest('button, a');
    if (!b) return;
    const d = b.dataset;
    if (d.heart) like(+d.heart);
    if ('like' in d) like(shown[at].id);
    if (d.id) { e.preventDefault(); open(+d.id, true); }
    if (d.go) go(at + +d.go);
    if (d.to) go(shown.findIndex(p => p.id === +d.to));
    if ('zoom' in d) toggleZoom();
    if ('close' in d) leave();
    if (b.matches('.burger')) b.setAttribute('aria-expanded', document.documentElement.classList.toggle('m-open'));
  });

  /* ---------- request ---------- */
  new IntersectionObserver(([x]) => pill.classList.toggle('away', x.isIntersecting), { rootMargin: '0px 0px -120px' }).observe($('#contact'));
  const form = $('[data-form]');
  Lead.bind(form, () => ({ photos: ALL.filter(p => liked.has(p.id)).map(p => `${p.title}, ${p.place}`) }), lead => {
    form.innerHTML = `<div class="ok"><b>${lead.name}, спасибо!</b><p>${lead.photos.length ? `Получила ${lead.photos.length} ${plural(lead.photos.length, 'кадр', 'кадра', 'кадров')}. ` : ''}Напишу на ${lead.phone} сегодня до вечера.</p></div>`;
    liked.clear();
    paint();
  });
  paint();
  const linked = +(location.hash.match(/^#foto-(\d+)$/) || [])[1];
  if (linked) { setCat(cat); open(linked, false); }
})();
