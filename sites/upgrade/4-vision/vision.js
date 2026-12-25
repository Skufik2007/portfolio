/* Version of the site for people with low vision. Works on any page:
     <link rel="stylesheet" href="vision.css"> and <script src="vision.js"></script> in <head>,
     data-vision on the link or the button that opens it, class "site" on the wrapper of the page.
   The choice is remembered and applied before the page is drawn, on every page of the site. */
(() => {
  const KEY = 'vision', root = document.documentElement;
  const START = { on: false, size: '2', color: 'white', pics: 'on', gap: 'normal', font: 'sans' };
  const GROUPS = [
    ['size', 'Размер текста', [['1', 'А', 'Обычный'], ['2', 'А', 'Крупный'], ['3', 'А', 'Очень крупный']]],
    ['color', 'Цвета', [['white', 'Ц', 'Чёрным по белому'], ['black', 'Ц', 'Белым по чёрному'], ['blue', 'Ц', 'Тёмно-синим по голубому'], ['beige', 'Ц', 'Коричневым по бежевому'], ['brown', 'Ц', 'Зелёным по тёмно-коричневому']]],
    ['pics', 'Картинки', [['on', 'Цветные'], ['gray', 'Чёрно-белые'], ['off', 'Убрать']]],
    ['gap', 'Интервалы', [['normal', 'Обычные'], ['wide', 'Широкие']]],
    ['font', 'Шрифт', [['sans', 'Без засечек'], ['serif', 'С засечками']]],
  ];
  let S = { ...START };
  try { S = { ...START, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* a broken record means the usual version */ }

  function apply() {
    GROUPS.forEach(([k]) => S.on ? root.setAttribute('data-v-' + k, S[k]) : root.removeAttribute('data-v-' + k));
    root.toggleAttribute('data-vision-on', S.on);
    localStorage.setItem(KEY, JSON.stringify(S));
    if (!panel) return;
    panel.hidden = !S.on;
    panel.querySelectorAll('[data-k]').forEach(b => b.setAttribute('aria-pressed', S[b.dataset.k] === b.dataset.v));
    document.querySelectorAll('[data-vision]').forEach(b => { b.lastChild.textContent = S.on ? 'Обычная версия' : 'Версия для слабовидящих'; });
    if (!S.on) stop();
  }
  let panel = null;
  apply(); // the script is in <head>: colours and sizes are set before the first paint

  /* ---------- reading aloud ---------- */
  const synth = window.speechSynthesis;
  let blocks = [], at = -1;
  // Every block that has its own text, in the order of the page.
  function collect() {
    const walk = document.createTreeWalker(document.querySelector('.site main') || document.querySelector('.site'), NodeFilter.SHOW_TEXT), found = new Set();
    while (walk.nextNode()) {
      if (!/[\p{L}\d]/u.test(walk.currentNode.nodeValue)) continue; // icons and stars are not read
      let e = walk.currentNode.parentElement;
      while (getComputedStyle(e).display === 'inline') e = e.parentElement;
      if (e.getClientRects().length && !e.closest('script, style')) found.add(e);
    }
    // a block inside another block is read as a part of it
    return [...found].filter(e => ![...found].some(x => x !== e && x.contains(e)));
  }
  function read(i) {
    blocks[at]?.classList.remove('v-read');
    at = i;
    const e = blocks[i];
    if (!e) return stop();
    e.classList.add('v-read');
    e.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const u = new SpeechSynthesisUtterance(e.innerText.replace(/[→★✓]/g, ' ').replace(/₽/g, ' рублей').replace(/\s+/g, ' '));
    u.lang = 'ru-RU';
    u.voice = synth.getVoices().find(v => v.lang.startsWith('ru')) || null;
    u.rate = .95;
    u.onend = () => { if (at === i) read(i + 1); };
    synth.cancel();
    synth.speak(u);
  }
  function stop() {
    blocks[at]?.classList.remove('v-read');
    at = -1;
    synth?.cancel();
    root.removeAttribute('data-v-reading');
    const b = panel?.querySelector('[data-read]');
    if (b) b.textContent = 'Читать вслух';
  }
  function start() {
    if (!synth || !synth.getVoices().some(v => v.lang.startsWith('ru'))) { panel.querySelector('[data-note]').textContent = 'В этом браузере нет русского голоса'; return; }
    blocks = collect();
    root.setAttribute('data-v-reading', '');
    panel.querySelector('[data-read]').textContent = 'Остановить';
    const top = panel.offsetHeight;
    read(Math.max(0, blocks.findIndex(e => e.getBoundingClientRect().top >= top)));
  }

  /* ---------- panel ---------- */
  document.addEventListener('DOMContentLoaded', () => {
    panel = document.createElement('section');
    panel.className = 'vp';
    panel.setAttribute('aria-label', 'Настройки для слабовидящих');
    panel.innerHTML = GROUPS.map(([k, name, list]) => `<div role="group" aria-label="${name}" class="vp-${k}"><span>${name}</span><div>${list.map(([v, text, title]) => `<button type="button" data-k="${k}" data-v="${v}"${title ? ` aria-label="${title}" title="${title}"` : ''}>${text}</button>`).join('')}</div></div>`).join('')
      + '<div class="vp-do"><button type="button" data-read>Читать вслух</button><button type="button" data-reset>Сбросить</button><button type="button" data-off>Обычная версия</button><small role="status" data-note></small></div>';
    document.body.prepend(panel);
    const skip = Object.assign(document.createElement('button'), { type: 'button', className: 'vp-skip', textContent: 'Версия для слабовидящих' });
    document.body.prepend(skip);
    // a removed picture is replaced with its description
    document.querySelectorAll('.site img[alt]').forEach(i => i.alt && i.insertAdjacentHTML('afterend', `<span class="v-alt" aria-hidden="true">Фото: ${i.alt}</span>`));
    synth?.getVoices();
    const turn = on => { S.on = on; apply(); scrollTo({ top: 0 }); if (on) panel.querySelector('button').focus({ preventScroll: true }); };
    skip.addEventListener('click', () => turn(true));
    document.querySelectorAll('[data-vision]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); turn(!S.on); }));
    panel.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      if (d.k) { S[d.k] = d.v; apply(); }
      if ('reset' in d) { S = { ...START, on: true }; stop(); apply(); }
      if ('off' in d) turn(false);
      if ('read' in d) at < 0 ? start() : stop();
    });
    // while the page is being read, a click on any text continues from it
    document.addEventListener('click', e => {
      if (at < 0 || e.target.closest('.vp, a, button, input')) return;
      const i = blocks.findIndex(b => b.contains(e.target));
      if (i >= 0) read(i);
    });
    addEventListener('keydown', e => { if (e.key === 'Escape' && at >= 0) stop(); });
    addEventListener('pagehide', () => synth?.cancel());
    apply();
  });
})();
