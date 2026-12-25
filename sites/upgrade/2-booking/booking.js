/* Table booking on the plan of the hall. The plan redraws when the date, the time
   or the number of guests changes. A free table opens a card with a short form. */
(() => {
  const $ = s => document.querySelector(s), { tables, stay } = window.HALL;
  const plan = $('[data-plan]'), side = $('[data-side]'), time = $('[data-time]');
  const WISH = { window: 'У окна', fire: 'У огня', quiet: 'В тишине' };
  const clock = s => `${String(Math.floor(s / 2) % 24).padStart(2, '0')}:${s % 2 ? '30' : '00'}`;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 10 }, (_, i) => { const d = new Date(today); d.setDate(d.getDate() + i + 1); return d; });
  const S = { day: 0, step: +time.value, guests: 2, wish: '', table: null };
  let booked = [];

  /* ---------- free or busy ---------- */
  const busyAt = (n, step) => booked.some(b => b.n === n && step < b.from + stay && step + stay > b.from);
  const freeUntil = n => { const next = booked.filter(b => b.n === n && b.from >= S.step).map(b => b.from); return next.length ? Math.min(...next) : null; };
  const state = t => busyAt(t.n, S.step) ? 'busy' : t.seats < S.guests ? 'small' : 'free';
  const nearest = t => { for (let d = 1; d < 21; d++) for (const s of [S.step + d, S.step - d]) if (s >= 24 && s <= 44 && !busyAt(t.n, s)) return s; return null; };

  /* ---------- plan ---------- */
  const chair = (x, y, a) => `<rect class="ch" x="-11" y="-6" width="22" height="12" rx="5" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a.toFixed(0)})"/>`;
  function chairs(t) {
    const out = [];
    if (t.shape === 'round') {
      const r = (t.r || 30) + 12;
      for (let i = 0; i < t.seats; i++) { const a = i / t.seats * 2 * Math.PI + (t.seats === 2 ? 0 : Math.PI / 4); out.push(chair(r * Math.cos(a), r * Math.sin(a), a * 180 / Math.PI + 90)); }
      return out.join('');
    }
    const long = t.w >= t.h, side = t.seats / 2, len = long ? t.w : t.h;
    for (let i = 0; i < side; i++) {
      const p = -len / 2 + len / side * (i + .5), o = (long ? t.h : t.w) / 2 + 12;
      out.push(long ? chair(p, -o, 0) + chair(p, o, 0) : chair(-o, p, 90) + chair(o, p, 90));
    }
    return out.join('');
  }
  const wave = y => `M8 ${y}` + Array.from({ length: 28 }, (_, i) => `q17 ${i % 2 ? 7 : -7} 34 0`).join('');
  plan.innerHTML = `
    <defs>
      <radialGradient id="fire"><stop offset="0" stop-color="#ff9a4d" stop-opacity=".55"/><stop offset=".5" stop-color="#c9773b" stop-opacity=".18"/><stop offset="1" stop-color="#c9773b" stop-opacity="0"/></radialGradient>
      <clipPath id="room"><rect x="20" y="66" width="960" height="540" rx="18"/></clipPath>
    </defs>
    <g class="river"><path d="${wave(16)}"/><path d="${wave(34)}"/></g><text class="cap" x="500" y="56" text-anchor="middle">река</text>
    <rect class="room" x="20" y="66" width="960" height="540" rx="18"/>
    <g clip-path="url(#room)"><circle class="glow" cx="930" cy="350" r="330" fill="url(#fire)"/></g>
    <g class="glass">${[60, 200, 350, 512, 660].map((x, i) => `<path d="M${x} 66h${[116, 116, 116, 116, 104][i]}"/>`).join('')}</g>
    <path class="wall" d="M222 606V410M222 340V240H20"/><text class="cap" x="121" y="262" text-anchor="middle">тихая комната</text>
    <g class="kitchen"><path d="M820 190h122a18 18 0 0 1 18 18v318a18 18 0 0 1-18 18H820z"/><path class="line" d="M842 214v306"/>
      <g class="flame">${[272, 366, 460].map(y => `<path transform="translate(900 ${y})" d="M0 26c-17 0-25-12-25-25 0-15 12-20 14-37 13 8 15 17 14 25 5-3 7-8 7-13 9 8 15 17 15 27C25 16 15 26 0 26z"/>`).join('')}</g>
      <text class="cap" transform="translate(866 367) rotate(-90)" text-anchor="middle">открытая кухня</text></g>
    <g class="barzone"><path d="M268 592h350"/><text class="cap" x="445" y="582" text-anchor="middle">бар</text></g>
    <g class="door"><path d="M850 606h84"/><text class="cap" x="892" y="594" text-anchor="middle">вход</text></g>
    ${tables.map(t => `<g class="tb" data-n="${t.n}" transform="translate(${t.x} ${t.y})" tabindex="0" role="button">
      ${chairs(t)}${t.shape === 'round' ? `<circle class="top" r="${t.r || 30}"/>` : `<rect class="top" x="${-t.w / 2}" y="${-t.h / 2}" width="${t.w}" height="${t.h}" rx="12"/>`}
      <text class="num" dominant-baseline="central" text-anchor="middle">${t.n}</text></g>`).join('')}`;
  const nodes = [...plan.querySelectorAll('.tb')];

  /* ---------- controls ---------- */
  $('[data-days]').innerHTML = days.map((d, i) => `<button type="button" data-day="${i}"><small>${d.toLocaleDateString('ru-RU', { weekday: 'short' })}</small><b>${d.getDate()}</b><small>${d.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', '')}</small></button>`).join('');
  $('[data-wish]').innerHTML = Object.entries(WISH).map(([k, v]) => `<button type="button" data-w="${k}">${v}</button>`).join('');
  const dayText = () => days[S.day].toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'long' }).split(', ').reverse().join(', ');
  const guestText = () => `${S.guests} ${plural(S.guests, 'гость', 'гостя', 'гостей')}`;

  function render() {
    document.querySelectorAll('[data-day]').forEach((b, i) => { b.classList.toggle('on', i === S.day); b.setAttribute('aria-pressed', i === S.day); });
    document.querySelectorAll('[data-w]').forEach(b => { b.classList.toggle('on', b.dataset.w === S.wish); b.setAttribute('aria-pressed', b.dataset.w === S.wish); });
    $('[data-time-out]').textContent = `${clock(S.step)} - ${clock(S.step + stay)}`;
    time.setAttribute('aria-valuetext', clock(S.step));
    time.style.setProperty('--p', (S.step - 24) / 20 * 100 + '%');
    $('[data-guests]').textContent = S.guests;
    // how full the hall is at every half hour
    $('[data-load]').innerHTML = Array.from({ length: 21 }, (_, i) => { const n = tables.filter(t => busyAt(t.n, i + 24)).length; return `<i class="${i + 24 === S.step ? 'on' : ''}" style="height:${Math.max(12, n / tables.length * 100)}%"></i>`; }).join('');
    nodes.forEach((g, i) => {
      const t = tables[i], s = state(t);
      g.setAttribute('class', `tb ${s}${S.table === t.n ? ' on' : ''}${S.wish && s === 'free' && t.zone === S.wish ? ' wish' : ''}${S.wish && t.zone !== S.wish ? ' dim' : ''}`);
      g.setAttribute('aria-label', `Стол ${t.n}, до ${t.seats} гостей, ${{ free: 'свободен', busy: 'занят', small: 'мал для вашей компании' }[s]}`);
    });
    card();
  }

  /* ---------- card of the table ---------- */
  function card() {
    const t = tables.find(x => x.n === S.table);
    const free = tables.filter(x => state(x) === 'free');
    if (!t) {
      const pick = free.filter(x => !S.wish || x.zone === S.wish).sort((a, b) => a.seats - b.seats)[0];
      side.innerHTML = `<div class="hint"><b>${free.length ? `${plural(free.length, 'Свободен', 'Свободны', 'Свободно')} ${free.length} ${plural(free.length, 'стол', 'стола', 'столов')}` : 'Свободных столов нет'}</b>
        <p>${dayText()}, ${clock(S.step)}, ${guestText()}</p>
        ${pick ? `<button type="button" class="btn btn-a" data-pick="${pick.n}">Подобрать за меня</button>` : `<p>${free.length ? 'В этой зоне всё занято, посмотрите соседние.' : 'Сдвиньте время: полоски под шкалой показывают, когда в зале свободнее.'}</p>`}</div>`;
      return;
    }
    const s = state(t), until = freeUntil(t.n), near = s === 'busy' ? nearest(t) : null;
    const head = `<div class="s-head"><span>Стол</span><b>${t.n}</b></div><h2>${t.about}</h2><ul><li>до ${t.seats} гостей</li><li>${dayText()}</li><li>${clock(S.step)}, ${until && until < S.step + 8 ? `свободен до ${clock(until)}` : 'без ограничения по времени'}</li></ul>`;
    if (s === 'busy') side.innerHTML = `<div class="s-head"><span>Стол</span><b>${t.n}</b></div><h2>На ${clock(S.step)} уже занят</h2>${near ? `<p>Ближайшее свободное время за этим столом ${clock(near)}.</p><button type="button" class="btn btn-o" data-go="${near}">Перейти на ${clock(near)}</button>` : '<p>В этот день стол занят до закрытия.</p>'}`;
    else if (s === 'small') side.innerHTML = `<div class="s-head"><span>Стол</span><b>${t.n}</b></div><h2>Здесь до ${t.seats} гостей</h2><p>Для вас подойдут столы, которые на схеме светятся.</p><button type="button" class="btn btn-o" data-close>Понятно</button>`;
    else {
      side.innerHTML = `${head}<form><div data-field><input name="name" autocomplete="name" placeholder="Имя" aria-label="Имя"><small data-error></small></div>
        <div data-field><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+7 (___) ___-__-__" aria-label="Телефон"><small data-error></small></div>
        <button class="btn btn-a" type="submit">Забронировать на ${clock(S.step)}</button><small data-fail class="fail"></small><small class="law">Нажимая кнопку, вы соглашаетесь на обработку персональных данных</small></form>`;
      Lead.bind(side.querySelector('form'), () => ({ table: t.n, date: days[S.day].toLocaleDateString('ru-RU'), time: clock(S.step), guests: S.guests }), lead => done(t, lead));
    }
  }

  function done(t, lead) {
    booked.push({ n: t.n, from: S.step });
    S.table = null;
    render();
    nodes[tables.indexOf(t)].classList.add('mine');
    side.innerHTML = `<div class="ticket"><div class="s-head"><span>Стол</span><b>${t.n}</b></div><h2>${lead.name}, ждём вас</h2><ul><li>${dayText()}</li><li>${lead.time}, ${guestText()}</li><li>${t.about}</li></ul><p>За час до визита напомним по номеру ${lead.phone}.</p><button type="button" class="btn btn-o" data-ics>Добавить в календарь</button></div>`;
    side.querySelector('[data-ics]').onclick = () => {
      const p = n => String(n).padStart(2, '0'), d = days[S.day], at = s => { const x = new Date(d); x.setMinutes(s * 30); return `${x.getFullYear()}${p(x.getMonth() + 1)}${p(x.getDate())}T${p(x.getHours())}${p(x.getMinutes())}00`; };
      const from = S.step, ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ugli//Booking//RU', 'BEGIN:VEVENT', `UID:${Date.now()}@ugli`, `DTSTART:${at(from)}`, `DTEND:${at(from + stay)}`, `SUMMARY:Ресторан «Угли»\\, стол ${t.n}`, 'LOCATION:Набережная\\, 3', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })), download: 'ugli.ics' });
      a.click();
      URL.revokeObjectURL(a.href);
    };
  }

  /* ---------- events ---------- */
  const load = () => { booked = window.HALL.bookings(days[S.day]); };
  const choose = n => { S.table = S.table === n ? null : n; render(); if (S.table && innerWidth < 901) side.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  document.addEventListener('click', e => {
    const b = e.target.closest('button'), g = e.target.closest('.tb');
    if (g) return choose(+g.dataset.n);
    if (!b) return;
    const { day, w, g: more, pick, go } = b.dataset;
    if (day) { S.day = +day; S.table = null; load(); render(); }
    if (w) { S.wish = S.wish === w ? '' : w; S.table = null; render(); }
    if (more) { S.guests = Math.max(1, Math.min(8, S.guests + +more)); S.table = null; render(); }
    if (pick) choose(+pick);
    if (go) { S.step = +go; time.value = go; render(); }
    if ('close' in b.dataset) { S.table = null; render(); }
  });
  plan.addEventListener('keydown', e => { const g = e.target.closest('.tb'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(+g.dataset.n); } });
  time.addEventListener('input', () => { S.step = +time.value; S.table = null; render(); });
  load();
  render();
})();
