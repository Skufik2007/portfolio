// Режиссёр видео-превью: разыгрывает сценарий marketing/video-scenario.md в сборке для съёмки
// (NEXT_PUBLIC_CAPTURE=1, сервер scripts/capture-server.py). Подключается в странице:
//   const s = document.createElement("script"); s.src = "/video-director.js"; document.head.append(s);
//   await __director.run({ name: "preview-landscape", dpr: 2, zoom: null, record: true });
// Ролик и контрольные кадры уходят POST-запросом в /save и сохраняются в marketing/raw/.
(function () {
  const SEED = 12345;
  const DURATION = 18;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function seedRandom(seed) {
    let s = seed;
    Math.random = () => {
      s |= 0;
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- поиск пути по сетке в обход ящиков, стен и бочек ----------
  const CELL = 30;
  const PAD = 36;
  function blocked(e, x, y, pad = PAD) {
    if (x < 60 || y < 60 || x > e.map.w - 60 || y > e.map.h - 60) return true;
    for (const o of e.map.obstacles) {
      if (o.destroyed) continue;
      if (x > o.x - pad && x < o.x + o.w + pad && y > o.y - pad && y < o.y + o.h + pad) return true;
    }
    return false;
  }
  // прямая линия огня: снаряд не упрётся в ящик или стену (кроме самой цели)
  function clearLine(e, a, b, skip) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8);
    for (let i = 1; i < n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n, y = a.y + ((b.y - a.y) * i) / n;
      for (const o of e.map.obstacles) {
        if (o === skip || o.destroyed) continue;
        if (x > o.x - 8 && x < o.x + o.w + 8 && y > o.y - 8 && y < o.y + o.h + 8) return false;
      }
    }
    return true;
  }
  // точка, откуда цель видно напрямую, ближайшая к from
  // byRoute: ранжировать по длине маршрута (медленно, только при подготовке), иначе по прямой
  function firingSpot(e, from, target, skip, dist = 240, fits = () => true, byRoute = true) {
    let best = null, bd = Infinity;
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const pt = { x: target.x + Math.cos(a) * dist, y: target.y + Math.sin(a) * dist };
      if (blocked(e, pt.x, pt.y) || !fits(pt) || !clearLine(e, pt, target, skip)) continue;
      // длина реального маршрута, а не прямая: иначе можно выбрать точку за стеной
      let d = 0, a0 = from;
      if (byRoute) for (const q of findPath(e, from, pt)) { d += Math.hypot(q.x - a0.x, q.y - a0.y); a0 = q; }
      else d = Math.hypot(pt.x - from.x, pt.y - from.y);
      if (d < bd) { bd = d; best = pt; }
    }
    return best;
  }

  function findPath(e, from, to) {
    const cols = Math.ceil(e.map.w / CELL);
    const rows = Math.ceil(e.map.h / CELL);
    const id = (c, r) => r * cols + c;
    const sc = Math.floor(from.x / CELL), sr = Math.floor(from.y / CELL);
    const gc = Math.floor(to.x / CELL), gr = Math.floor(to.y / CELL);
    const g = new Map([[id(sc, sr), 0]]);
    const prev = new Map();
    const open = [[0, sc, sr]];
    const closed = new Set();
    while (open.length) {
      open.sort((a, b) => a[0] - b[0]);
      const [, c, r] = open.shift();
      const k = id(c, r);
      if (closed.has(k)) continue;
      closed.add(k);
      if (c === gc && r === gr) break;
      for (let dc = -1; dc <= 1; dc++)
        for (let dr = -1; dr <= 1; dr++) {
          if (!dc && !dr) continue;
          const nc = c + dc, nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
          const nk = id(nc, nr);
          if (closed.has(nk) || blocked(e, nc * CELL + CELL / 2, nr * CELL + CELL / 2)) continue;
          const ng = g.get(k) + Math.hypot(dc, dr);
          if (ng < (g.get(nk) ?? Infinity)) {
            g.set(nk, ng);
            prev.set(nk, k);
            open.push([ng + Math.hypot(gc - nc, gr - nr), nc, nr]);
          }
        }
    }
    const pts = [];
    let k = id(gc, gr);
    if (!prev.has(k)) return [to];
    while (k !== undefined && k !== id(sc, sr)) {
      pts.push({ x: (k % cols) * CELL + CELL / 2, y: Math.floor(k / cols) * CELL + CELL / 2 });
      k = prev.get(k);
    }
    pts.reverse();
    // прореживание: оставляем точки, между которыми прямая проходит свободно
    const out = [];
    let a = from;
    for (let i = 0; i < pts.length; i++) {
      const b = pts[i + 1];
      if (!b) { out.push(pts[i]); break; }
      let free = true;
      for (let s = 0; s <= 1; s += 0.05) if (blocked(e, a.x + (b.x - a.x) * s, a.y + (b.y - a.y) * s)) { free = false; break; }
      if (!free) { out.push(pts[i]); a = pts[i]; }
    }
    return out;
  }

  // ---------- запись ----------
  function startRecording(name) {
    const c = document.querySelector("canvas");
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: "video/mp4;codecs=avc1.640028", videoBitsPerSecond: 8_000_000 });
    const chunks = [];
    rec.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
    const done = new Promise((resolve) => {
      rec.onstop = async () => {
        const blob = new Blob(chunks, { type: "video/mp4" });
        await fetch(`/save?name=${name}.mp4`, { method: "POST", body: blob });
        resolve(blob.size);
      };
    });
    rec.start();
    return { stop: () => rec.stop(), done };
  }
  function snap(name) {
    const c = document.querySelector("canvas");
    c.toBlob((b) => fetch(`/save?name=${name}.png`, { method: "POST", body: b }));
  }

  // ближайшая к (x, y) свободная точка: враг не должен появиться внутри ящика
  function freeSpot(e, x, y) {
    for (let r = 0; r < 300; r += 15)
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (!blocked(e, px, py)) return { x: px, y: py };
      }
    return { x, y };
  }

  // bossAt: где появится «Супер-танк»; в вертикальном кадре его ставим выше танка, а не сбоку
  async function run({ name = "preview", dpr = 2, zoom = null, record = true, snaps = [2, 5, 8, 11, 14, 17], bossAt = { x: 1350, y: 650 }, wave2 = [{ x: 1150, y: 780 }, { x: 1120, y: 930 }], duelAt = { x: 1000, y: 650 }, spotMargin = 130, pullOut = null } = {}) {
    localStorage.clear();
    Object.defineProperty(window, "devicePixelRatio", { get: () => dpr, configurable: true });
    window.dispatchEvent(new Event("resize"));
    seedRandom(SEED);
    [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Fight").click();
    await sleep(400);
    const e = window.__engine;
    e.cleanShot = true;
    e.dbgGod(false);
    e.dbgWeapon("w_rocket");
    // прокачанная перезарядка: ракеты чаще, ролик живее
    e.dbgStat("reload", 5);
    // волны выключены: врагов ставит сценарий
    e.waveState = "director";
    e.spawnQueue = [];
    e.enemies = [];
    e.bullets = [];
    e.banner = null;
    const p = e.player;
    p.maxHp = p.hp = 5000;
    // зум: постоянный (zoom) и/или плавный отъезд камеры на отрезке pullOut = { from, to, k }
    let zoomRaf = 0, zt0 = performance.now();
    const z0 = zoom || 0.8; // 0.8 = BASE_ZOOM движка
    const zoomAt = (t) => {
      if (!pullOut) return z0;
      const ramp = 0.7;
      let f = t > pullOut.from && t < pullOut.to ? Math.min(1, (t - pullOut.from) / ramp, (pullOut.to - t) / ramp) : 0;
      f = f * f * (3 - 2 * f);
      return z0 * (1 - (1 - pullOut.k) * f);
    };
    if (zoom || pullOut) {
      const keep = () => { e.zoom = zoomAt((performance.now() - zt0) / 1000); zoomRaf = requestAnimationFrame(keep); };
      keep();
    }

    const cast = new Map(); // имя → враг
    let route = [];
    let moving = false;
    let aimOverride = null; // { x, y, fire }
    const log = [];

    // видимая часть мира (с запасом margin)
    const inRect = (cx, cy, x, y, margin) => {
      const w = e.view.w / e.zoom, h = e.view.h / e.zoom;
      return x > cx - margin && x < cx + w + margin && y > cy - margin && y < cy + h + margin;
    };
    const inView = (x, y, margin = 0) => inRect(e.cam.x, e.cam.y, x, y, margin);
    // камера догоняет танк не мгновенно: «за кадром» считаем и для камеры, отцентрированной на танке
    const maybeInView = (x, y, margin) => {
      const w = e.view.w / e.zoom, h = e.view.h / e.zoom;
      const cx = Math.max(0, Math.min(e.map.w - w, p.x - w / 2)), cy = Math.max(0, Math.min(e.map.h - h, p.y - h / 2));
      return inView(x, y, margin) || inRect(cx, cy, x, y, margin);
    };
    // враг не появляется в кадре из воздуха: если точка видна, ставим его за край экрана
    // в том же направлении от игрока, дальше он сам въезжает в кадр
    const offscreen = (x0, y0) => {
      if (!maybeInView(x0, y0, 80)) { const f = freeSpot(e, x0, y0); if (!maybeInView(f.x, f.y, 80)) return f; }
      const base = Math.atan2(y0 - p.y, x0 - p.x);
      for (const da of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4]) {
        const a = base + da;
        for (let r = 200; r < 1600; r += 40) {
          const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
          if (x < 50 || y < 50 || x > e.map.w - 50 || y > e.map.h - 50) break;
          if (maybeInView(x, y, 90)) continue;
          const f = freeSpot(e, x, y);
          if (!maybeInView(f.x, f.y, 90)) return f;
        }
      }
      return freeSpot(e, x0, y0);
    };
    const seen = new Set();
    let dodgeStart = -9, duel = false, dodgeUntil = -1, replanAt = 0, stopWhenClear = false, armed = false;
    const spawn = (tag, kind, x0, y0, { hp, frozen = false } = {}) => {
      const { x, y } = frozen ? { x: x0, y: y0 } : offscreen(x0, y0);
      const en = e.makeEnemy(kind, x, y);
      en.turret = Math.atan2(p.y - y, p.x - x);
      en.hull = en.turret;
      if (hp) en.hp = en.maxHp = hp;
      if (frozen) { en.__speed = en.speedFwd; en.speedFwd = 0; en.__noAim = true; }
      e.enemies.push(en);
      if (maybeInView(x, y, 30)) log.push(`WARN ${tag} spawned in view`);
      cast.set(tag, en);
      return en;
    };
    const unfreeze = (tag) => { const en = cast.get(tag); if (en && en.__speed) en.speedFwd = en.__speed; };
    const killBy = (tag) => { const en = cast.get(tag); if (en && en.alive) { e.damageEnemy(en, 1e9, true); log.push(`force-kill ${tag}`); } };
    const deaths = new Set();
    const driveTo = (x, y) => { route = findPath(e, p, { x, y }); moving = true; };
    const stop = () => { moving = false; };

    // сценарий: время в секундах от начала записи
    const barrelA = e.map.obstacles.find((o) => o.kind === "barrel" && Math.round(o.x) === 731 && Math.round(o.y) === 913);
    const barrelC = { x: barrelA.x + barrelA.w / 2, y: barrelA.y + barrelA.h / 2 };
    // бочка неуязвима до выстрела игрока (hp Infinity движок пропускает), иначе её подрывает шальной снаряд
    // соседние бочки тоже: они рвутся цепочкой от первой
    const ambushBarrels = e.map.obstacles.filter((o) => o.kind === "barrel" && Math.hypot(o.x - barrelA.x, o.y - barrelA.y) < 150);
    for (const o of ambushBarrels) o.hp = Infinity;
    // бочки у места дуэли не рвутся: иначе шальной снаряд взрывает их рядом с игроком
    for (const o of e.map.obstacles) if (o.kind === "barrel" && Math.hypot(o.x - duelAt.x, o.y - duelAt.y) < 260) o.hp = Infinity;
    let oldShots = null, tracked = null;
    // ракеты перелетают через укрытия и рвутся в точке прицела: стоим не ближе 250
    // (стрельба со стика начинается с дальности 245), бочку взрываем, когда ракета долетела
    // бочка и засада вокруг неё (до ~90 от центра) должны целиком попасть в кадр с огневой точки
    const fits = (pt) => Math.abs(pt.x - barrelC.x) < (e.view.w / e.zoom) / 2 - spotMargin && Math.abs(pt.y - barrelC.y) < (e.view.h / e.zoom) / 2 - spotMargin;
    const spot = firingSpot(e, p, barrelC, barrelA, 265, fits) || firingSpot(e, p, barrelC, barrelA, 265);
    let detonate = null;
    { let d = 0, a0 = p; for (const q of findPath(e, p, spot)) { d += Math.hypot(q.x - a0.x, q.y - a0.y); a0 = q; } log.push(`spot ${Math.round(spot.x)},${Math.round(spot.y)} route ${Math.round(d)}`); }
    const timeline = [
      [0.0, () => driveTo(spot.x, spot.y)],
      [0.0, () => { spawn("lightA", "light", 640, 1180, { hp: 40 }); spawn("lightB", "light", 760, 1330, { hp: 40 }); }],
      // засада вплотную к бочке (731, 913): радиус взрыва бочки 160 + радиус танка
      // засада ждёт с самого начала, пока она далеко за кадром
      [0.0, () => { spawn("amb1", "medium", 745, 858, { hp: 12, frozen: true }); spawn("amb2", "heavy", 678, 868, { hp: 12, frozen: true }); spawn("amb3", "flamer", 802, 888, { hp: 12, frozen: true }); }],
      // танк ведёт ствол на бочку, но стреляет, только когда видит её напрямую (иначе ракета бьёт в ящики)
      [3.0, () => { aimOverride = { x: barrelC.x, y: barrelC.y, fire: false, barrel: true }; }],
      [3.4, () => { killBy("lightA"); killBy("lightB"); }],
      [3.8, () => { stopWhenClear = true; }],
      [4.4, () => { armed = true; }],
      [6.2, () => { killBy("amb1"); killBy("amb2"); killBy("amb3"); }],
      [5.6, () => driveTo(900, 760)],
      [6.0, () => e.touchDash()],
      [5.6, () => { spawn("h1", "heavy", wave2[0].x, wave2[0].y, { hp: 90 }); spawn("m1", "medium", wave2[1].x, wave2[1].y, { hp: 60 }); }],
      [9.0, () => driveTo(duelAt.x, duelAt.y)],
      [9.0, () => spawn("boss", "super", bossAt.x, bossAt.y, { hp: 420 })],
      [10.8, () => { killBy("m1"); killBy("h1"); }],
      [12.0, () => { duel = true; }],
      [16.5, () => { duel = false; killBy("boss"); }],
      [16.6, () => driveTo(1250, 620)],
    ];

    timeline.sort((a, b) => a[0] - b[0]); // сортировка устойчивая: порядок одинаковых времён сохраняется

    // тик режиссёра: езда по маршруту и наведение
    const barrels = e.map.obstacles.filter((o) => o.kind === "barrel" || o.kind === "gas");
    let lastHp = null;
    const tick = () => {
      // засада молчит: иначе её снаряды подрывают бочку раньше выстрела игрока
      for (const en of e.enemies) if (en.__noAim && en.alive) en.reload = Math.max(en.reload, 1);
      if (lastHp !== null && p.hp < lastHp - 0.5) log.push(`hit -${Math.round(lastHp - p.hp)} at ${((performance.now() - t0) / 1000).toFixed(1)}s`);
      lastHp = p.hp;
      for (const [tag, en] of cast) if (en.alive && !seen.has(tag) && inView(en.x, en.y, -10)) { seen.add(tag); log.push(`seen ${tag} ${((performance.now() - t0) / 1000).toFixed(1)}s`); }
      if (detonate && !detonate.destroyed) {
        const c = { x: detonate.x + detonate.w / 2, y: detonate.y + detonate.h / 2 };
        for (const bl of e.bullets) if (!bl.hostile) { const dd = Math.hypot(bl.x - c.x, bl.y - c.y); if (!bl.__min || dd < bl.__min) bl.__min = dd; if (!bl.__id) { bl.__id = 1; log.push(`shot ${bl.src} from ${Math.round(bl.x)},${Math.round(bl.y)} v ${Math.round(bl.vx)},${Math.round(bl.vy)} tgt ${bl.target ? bl.target.kind : "-"}`); } }
        // следим за первой ракетой, выпущенной после команды «огонь»: долетела или исчезла → взрыв
        if (!oldShots) oldShots = new Set(e.bullets);
        if (!tracked) tracked = e.bullets.find((bl) => !bl.hostile && !oldShots.has(bl)) || null;
        // ракета самонаводящаяся и свернула бы на танк засады: ведём её строго в бочку
        if (tracked) { tracked.homing = false; tracked.target = null; }
        if (tracked && (!e.bullets.includes(tracked) || Math.hypot(tracked.x - c.x, tracked.y - c.y) < 40)) { for (const o of ambushBarrels) o.hp = 1; e.damageObstacle(detonate, 999, true); detonate = null; }
      }
      for (const b of barrels) if (b.destroyed && !b.__logged) { b.__logged = true; log.push(`barrel ${Math.round(b.x)},${Math.round(b.y)} at ${((performance.now() - t0) / 1000).toFixed(1)}s`); }
      const now = (performance.now() - t0) / 1000;
      if (aimOverride && aimOverride.barrel) {
        if (barrelA.destroyed) aimOverride = null;
        else {
          const ok = clearLine(e, p, barrelC, barrelA) && Math.hypot(barrelC.x - p.x, barrelC.y - p.y) >= 250;
          if (stopWhenClear && ok) stop();
          if (armed && ok && !aimOverride.fire) {
            aimOverride.fire = true; detonate = barrelA;
            log.push(`fire at barrel ${now.toFixed(1)}s from ${Math.round(p.x)},${Math.round(p.y)}`);
          }
        }
      }
      const boss = cast.get("boss");
      if (boss && boss.alive) {
        // уклонение: зона мортиры зафиксирована (или снаряд уже летит) и танк в ней → рывок из зоны
        const zone = boss.mortarPhase === "lock" && boss.mortarAim ? boss.mortarAim
          : (e.bullets.find((bl) => bl.hostile && bl.owner === boss && bl.arc) || {}).arc;
        const zx = zone && (zone.tx ?? zone.x), zy = zone && (zone.ty ?? zone.y);
        if (zone && Math.hypot(p.x - zx, p.y - zy) < 105 + 45 && now > dodgeUntil) {
          const away = Math.hypot(p.x - zx, p.y - zy) > 5 ? Math.atan2(p.y - zy, p.x - zx) : Math.atan2(p.y - boss.y, p.x - boss.x) + Math.PI / 2;
          let pick = null;
          // сначала длинный рывок, потом короче; направления веером от «прочь из зоны»
          // босс должен остаться в кадре после рывка (первые проходы), иначе любой свободный путь
          const bossVisibleFrom = (pt) => inRect(pt.x - e.view.w / e.zoom / 2, pt.y - e.view.h / e.zoom / 2, boss.x, boss.y, -70);
          for (const [len, needBoss] of [[240, true], [200, true], [170, true], [240, false], [200, false], [170, false]]) {
            for (const da of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2.0, -2.0, 2.5, -2.5]) {
              const a = away + da, pt = { x: p.x + Math.cos(a) * len, y: p.y + Math.sin(a) * len };
              if (Math.hypot(pt.x - zx, pt.y - zy) < 105 + 40 || (needBoss && !bossVisibleFrom(pt))) continue;
              // весь путь рывка свободен с учётом габаритов танка (отступ 26 вместо 36: танк протискивается)
              let free = true;
              for (let k = 1; k <= len / 20 && free; k++) free = !blocked(e, p.x + Math.cos(a) * 20 * k, p.y + Math.sin(a) * 20 * k, 26);
              if (free) { pick = pt; break; }
            }
            if (pick) break;
          }
          if (!pick) log.push(`no dodge path at ${now.toFixed(1)}s`);
          if (pick) {
            route = [pick]; moving = true; e.touchDash(); dodgeUntil = now + 2.2; dodgeStart = now; // фиксация 0.7 с + полёт снаряда 1.0 с
            log.push(`dodge at ${now.toFixed(1)}s from zone ${Math.round(zx)},${Math.round(zy)}`);
          }
        } else if (!zone && now > dodgeStart + 0.8 && dodgeUntil > now) {
          dodgeUntil = now; // снаряд упал: сразу обратно в дуэль
        } else if (duel && now > dodgeUntil && now > replanAt) {
          // дуэль: держим дистанцию 260-480 и чистую линию огня; иначе переезжаем
          replanAt = now + 0.6;
          const d = Math.hypot(boss.x - p.x, boss.y - p.y);
          if (!clearLine(e, p, boss, null) || d < 260 || d > 480 || !inView(boss.x, boss.y, -60)) {
            const spot = firingSpot(e, p, boss, null, 360, (pt) => inRect(Math.max(0, pt.x - e.view.w / e.zoom / 2), Math.max(0, pt.y - e.view.h / e.zoom / 2), boss.x, boss.y, -60), false);
            if (spot) driveTo(spot.x, spot.y);
          } else stop();
        }
      }
      if (moving && route.length) {
        let wp = route[0];
        if (Math.hypot(wp.x - p.x, wp.y - p.y) < 34) { route.shift(); wp = route[0]; }
        if (wp) {
          const a = Math.atan2(wp.y - p.y, wp.x - p.x);
          e.setTouchMove(Math.cos(a), Math.sin(a));
        } else e.setTouchMove(0, 0);
      } else e.setTouchMove(0, 0);
      let tx, ty, fire;
      if (aimOverride) ({ x: tx, y: ty, fire } = aimOverride);
      else {
        // стреляем только по тем, кто в кадре и виден напрямую (ракеты в игре перелетают стены,
        // но в ролике выстрел сквозь стену выглядит как баг); засаду у бочки не трогаем, её берёт взрыв
        let best = null, bd = Infinity, clear = false;
        for (const en of e.enemies) {
          if (!en.alive || en.__noAim || !inView(en.x, en.y, -30)) continue;
          const ok = clearLine(e, p, en, null);
          const d = Math.hypot(en.x - p.x, en.y - p.y) + (ok ? 0 : 10000);
          if (d < bd) { bd = d; best = en; clear = ok; }
        }
        if (best) { tx = best.x; ty = best.y; fire = clear; }
      }
      if (tx === undefined) { e.setTouchAim(null); return; }
      const d = Math.hypot(tx - p.x, ty - p.y);
      const a = Math.atan2(ty - p.y, tx - p.x);
      // дальность прицела стика: 140 + 300 * сила; стрельба при силе больше 0.35
      const mag = fire ? clamp((d - 140) / 300, 0.37, 1) : 0.3;
      e.setTouchAim({ x: Math.cos(a) * mag, y: Math.sin(a) * mag });
    };
    let t0 = performance.now();
    const tickId = setInterval(tick, 33);

    const rec = record ? startRecording(name) : null;
    t0 = performance.now();
    zt0 = t0;
    let ti = 0;
    const snapsLeft = [...snaps];
    await new Promise((resolve) => {
      const step = () => {
        const t = (performance.now() - t0) / 1000;
        while (ti < timeline.length && timeline[ti][0] <= t) { timeline[ti][1](); ti++; }
        while (snapsLeft.length && snapsLeft[0] <= t) snap(`check-${name}-${String(snapsLeft.shift()).padStart(2, "0")}`);
        if (t >= DURATION) resolve();
        else setTimeout(step, 20);
      };
      step();
    });
    const size = rec ? (rec.stop(), await rec.done) : 0;
    clearInterval(tickId);
    cancelAnimationFrame(zoomRaf);
    e.setTouchMove(0, 0);
    e.setTouchAim(null);
    return { size, log, player: [Math.round(p.x), Math.round(p.y)], alive: e.enemies.filter((x) => x.alive).map((x) => x.kind) };
  }

  window.__director = { run, findPath, seedRandom };
})();
