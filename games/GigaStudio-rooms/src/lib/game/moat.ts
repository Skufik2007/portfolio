// Ров арены: русло с бетонными стенками, живая вода, мосты и решётки стоков под трибунами.
import { mulberry32, PIT, type Moat, type PitScene } from "./rooms";
import { bolt, box, canvas, chevron, disc, emblem, hazard, INK, path, pick, spot, TAU, tread, type G, type Rnd } from "./scenekit";

const FACE = 34; // высота видимой северной стенки
const CELL = 100;

export const inMoat = (m: Moat | null, x: number, y: number, pad = 0) =>
  !!m && m.water.some((q) => x > q.x - pad && x < q.x + q.w + pad && y > q.y - pad && y < q.y + q.h + pad);

type Edge = { x: number; y: number; l: number; side: "n" | "s" | "w" | "e" };

// берега русла, соседние клетки слиты в один отрезок
function edges(m: Moat, w: number, h: number): Edge[] {
  const wet = (c: number, r: number) => m.bed.some((q) => (c + 0.5) * CELL > q.x && (c + 0.5) * CELL < q.x + q.w && (r + 0.5) * CELL > q.y && (r + 0.5) * CELL < q.y + q.h);
  const out: Edge[] = [];
  const nc = w / CELL;
  const nr = h / CELL;
  for (const [side, dc, dr] of [["n", 0, -1], ["s", 0, 1], ["w", -1, 0], ["e", 1, 0]] as const) {
    const horiz = dr !== 0;
    for (let a = 0; a < (horiz ? nr : nc); a++) {
      let from = -1;
      for (let b = 0; b <= (horiz ? nc : nr); b++) {
        const [c, r] = horiz ? [b, a] : [a, b];
        const on = b < (horiz ? nc : nr) && wet(c, r) && !wet(c + dc, r + dr) && c + dc >= 0 && c + dc < nc;
        if (on && from < 0) from = b;
        if (on || from < 0) continue;
        const l = (b - from) * CELL;
        out.push(horiz ? { side, x: from * CELL, y: (a + (dr > 0 ? 1 : 0)) * CELL, l } : { side, x: (a + (dc > 0 ? 1 : 0)) * CELL, y: from * CELL, l });
        from = -1;
      }
    }
  }
  return out;
}

export function bakeMoat(g: G, s: PitScene, rnd: Rnd) {
  const m = s.moat;
  if (!m) return;
  const banks = edges(m, s.w, s.h);
  // мокрая кромка, бетонный бортик, жёлтая полоса по краю
  for (const q of m.bed) for (let x = q.x; x < q.x + q.w; x += 60) for (const y of [q.y, q.y + q.h]) spot(g, "24,30,24", x + 30, y, 80, 46, 0.4);
  for (const [k, col] of [[24, "#25281f"], [22, "#a29b86"]] as const) {
    g.fillStyle = col;
    for (const q of m.bed) g.fillRect(q.x - k, q.y - k, q.w + k * 2, q.h + k * 2);
  }
  for (const e of banks) {
    const tall = e.side === "w" || e.side === "e";
    const o = e.side === "n" || e.side === "w" ? -9 : 1;
    if (tall) hazard(g, e.x + o, e.y - 9, 8, e.l + 18, 13);
    else hazard(g, e.x - 9, e.y + o, e.l + 18, 8, 13);
    g.fillStyle = "rgba(30,28,20,0.5)";
    for (let a = 0; a < e.l; a += 100) {
      if (tall) g.fillRect(e.x + (o < 0 ? -22 : 9), e.y + a, 13, 2);
      else g.fillRect(e.x + a, e.y + (o < 0 ? -22 : 9), 2, 13);
    }
  }
  // вода
  g.save();
  g.beginPath();
  for (const q of m.bed) g.rect(q.x, q.y, q.w, q.h);
  g.clip();
  g.fillStyle = "#17444a";
  g.fillRect(0, 0, s.w, s.h);
  for (const q of m.bed) {
    for (let i = 0; i < (q.w * q.h) / 5200; i++) spot(g, pick(["10,40,46", "38,104,104", "24,74,70"], rnd()), q.x + rnd() * q.w, q.y + rnd() * q.h, 50 + rnd() * 90, 18 + rnd() * 34, 0.45);
  }
  // ил и камни на дне, утонувший танк
  for (const q of m.water) {
    for (let i = 0; i < (q.w * q.h) / 6000; i++) {
      disc(g, q.x + rnd() * q.w, q.y + FACE + rnd() * (q.h - FACE), 3 + rnd() * 9, pick(["rgba(8,34,38,0.45)", "rgba(70,130,120,0.2)"], rnd()));
    }
  }
  const deep = m.water.filter((q) => q.w >= 180 && q.h >= 180 && q.x > 0 && q.x + q.w < s.w)[0] ?? m.water.find((q) => q.w >= 300);
  if (deep) sunk(g, Math.min(s.w - 330, Math.max(300, deep.x + deep.w / 2)), deep.y + deep.h * 0.6, 0.35 + rnd() * 0.4);
  for (const e of banks) wall(g, e, rnd);
  g.restore();
  // короткие мосты ложатся под длинный поперечный
  for (const b of [...m.bridges].sort((p, q) => Number(q.horiz) - Number(p.horiz))) bridge(g, m, b, rnd);
}

// стенки русла: северная видна целиком, боковые узкие, южную закрывает бортик
function wall(g: G, e: Edge, rnd: Rnd) {
  if (e.side === "n") {
    const q = g.createLinearGradient(0, e.y, 0, e.y + FACE);
    q.addColorStop(0, "#8a836f");
    q.addColorStop(0.6, "#5d5b4c");
    q.addColorStop(1, "#27453f");
    g.fillStyle = q;
    g.fillRect(e.x, e.y, e.l, FACE);
    g.fillStyle = "rgba(20,18,12,0.55)";
    for (let a = 50; a < e.l; a += 100) g.fillRect(e.x + a, e.y, 2, FACE);
    for (let i = 0; i < e.l / 26; i++) {
      // потёки и тина
      g.fillStyle = pick(["rgba(40,34,20,0.4)", "rgba(52,84,50,0.5)", "rgba(196,186,160,0.22)"], rnd());
      g.fillRect(e.x + rnd() * e.l, e.y + rnd() * 6, 2 + rnd() * 5, 12 + rnd() * 20);
    }
    for (let a = 150; a < e.l - 60; a += 300) pipe(g, e.x + a, e.y + 13);
    g.fillStyle = "rgba(150,214,200,0.5)";
    for (let a = 0; a < e.l; a += 14) g.fillRect(e.x + a, e.y + FACE - 1 + rnd() * 3, 6 + rnd() * 8, 1.8);
    const dark = g.createLinearGradient(0, e.y + FACE, 0, e.y + FACE + 46);
    dark.addColorStop(0, "rgba(4,16,18,0.55)");
    dark.addColorStop(1, "rgba(4,16,18,0)");
    g.fillStyle = dark;
    g.fillRect(e.x, e.y + FACE, e.l, 46);
  } else if (e.side === "s") {
    g.fillStyle = "rgba(190,226,210,0.35)";
    for (let a = 0; a < e.l; a += 15) g.fillRect(e.x + a, e.y - 4 - rnd() * 3, 5 + rnd() * 9, 1.6);
  } else {
    const west = e.side === "w";
    g.fillStyle = west ? "#4c4c3e" : "#767060";
    g.fillRect(west ? e.x : e.x - 11, e.y, 11, e.l);
    g.fillStyle = "rgba(4,16,18,0.4)";
    g.fillRect(west ? e.x + 11 : e.x - 16, e.y, west ? 16 : 5, e.l);
  }
}

// сток в стенке: ржавая труба
function pipe(g: G, x: number, y: number) {
  g.fillStyle = "rgba(110,60,26,0.5)";
  g.fillRect(x - 7, y + 8, 14, 22);
  disc(g, x, y, 13, "#2a2a20");
  disc(g, x, y, 11, "#7c5a3a");
  disc(g, x, y, 8, "#0a1210");
}

function sunk(g: G, x: number, y: number, a: number) {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  spot(g, "4,20,22", 0, 6, 76, 56, 0.8);
  g.fillStyle = "#24403c";
  g.fillRect(-40, -30, 80, 60);
  g.fillStyle = "#1a302e";
  g.fillRect(-44, -34, 88, 13);
  g.fillRect(-44, 21, 88, 13);
  // башня торчит из воды
  g.fillStyle = "#b9d8c4";
  g.globalAlpha = 0.35;
  g.beginPath();
  g.ellipse(-4, 0, 29, 25, 0, 0, TAU);
  g.fill();
  g.globalAlpha = 1;
  box(g, -26, -19, 42, 38, 9, "#6a5b41", INK, 2.5);
  box(g, 14, -4, 46, 8, 2, "#4d4637", INK, 2);
  disc(g, -10, -4, 8, "#39362a");
  g.fillStyle = "#8a4a26";
  g.fillRect(-22, 6, 12, 7);
  g.restore();
}

function bridge(g: G, m: Moat, b: Moat["bridges"][number], rnd: Rnd) {
  // мост ложится на берега с запасом
  const lap = 26;
  const x = b.x - (b.horiz ? lap : 0);
  const y = b.y - (b.horiz ? 0 : lap);
  const w = b.w + (b.horiz ? lap * 2 : 0);
  const h = b.h + (b.horiz ? 0 : lap * 2);
  g.fillStyle = "rgba(3,12,14,0.5)";
  g.fillRect(b.x + (b.horiz ? 0 : 6), b.y + 8, b.w + 10, b.h + 12);
  box(g, x, y, w, h, 4, "#59635a", INK, 3);
  tread(g, x + 8, y + 8, w - 16, h - 16);
  g.fillStyle = "rgba(12,14,9,0.45)";
  const n = Math.round((b.horiz ? w : h) / 50);
  for (let i = 1; i < n; i++) {
    if (b.horiz) g.fillRect(x + (w * i) / n, y, 2.5, h);
    else g.fillRect(x, y + (h * i) / n, w, 2.5);
  }
  for (let i = 0; i < 8; i++) spot(g, pick(["40,38,28", "110,70,36"], rnd()), x + rnd() * w, y + rnd() * h, 20 + rnd() * 36, 14 + rnd() * 24, 0.4);
  // разметка: стрелки поперёк воды, на большом настиле знак арены
  if (b.horiz && b.w >= 180) emblem(g, x + w / 2, y + h / 2, 60, "rgba(235,176,43,0.85)", "#4d564d");
  else {
    g.save();
    g.translate(x + w / 2, y + h / 2);
    if (b.horiz) g.rotate(Math.PI / 2);
    g.fillStyle = "rgba(235,176,43,0.8)";
    for (const d of [-44, 0, 44]) chevron(g, 0, d, 34, 13);
    g.restore();
  }
  // перила вдоль воды, порожки на берегах
  const rail = (rx: number, ry: number, rw: number, rh: number) => {
    if (!inMoat(m, rx + rw / 2 + (b.horiz ? 0 : rx < x + w / 2 ? -24 : 24), ry + rh / 2 + (b.horiz ? (ry < y + h / 2 ? -24 : 24) : 0))) return;
    g.fillStyle = "rgba(0,0,0,0.4)";
    g.fillRect(rx + 3, ry + 5, rw, rh);
    box(g, rx, ry, rw, rh, 3, "#8a9377", INK, 2);
    const len = Math.max(rw, rh);
    for (let a = 12; a < len; a += 44) bolt(g, rw > rh ? rx + a : rx + rw / 2, rw > rh ? ry + rh / 2 : ry + a, 3.4);
  };
  // там, где сходятся два моста, перил нет
  const dry = (px: number, py: number) => !m.bridges.some((q) => q !== b && px > q.x && px < q.x + q.w && py > q.y && py < q.y + q.h);
  if (b.horiz) {
    for (let a = 0; a < b.w; a += CELL) for (const ry of [y - 2, y + h - 9]) rail(b.x + a, ry, CELL, 11);
    if (dry(b.x - 20, y + h / 2)) hazard(g, x + 3, y + 10, 10, h - 20, 11);
    if (dry(b.x + b.w + 20, y + h / 2)) hazard(g, x + w - 13, y + 10, 10, h - 20, 11);
  } else {
    for (let a = 0; a < b.h; a += CELL) for (const rx of [x - 2, x + w - 9]) rail(rx, b.y + a, 11, CELL);
    hazard(g, x + 10, y + 3, w - 20, 10, 11);
    hazard(g, x + 10, y + h - 13, w - 20, 10, 11);
  }
}

// решётки, под которыми вода уходит за трибуны
export function bakeGrates(g: G, s: PitScene) {
  for (const q of s.moat?.bed ?? []) {
    for (const right of [false, true]) {
      if (right ? q.x + q.w < s.w : q.x > 0) continue;
      const x = right ? s.w - PIT.side - 4 : PIT.side - 44;
      box(g, x, q.y - 14, 48, q.h + 28, 4, "#4a5341", INK, 3);
      const d = g.createLinearGradient(x, 0, x + 48, 0);
      d.addColorStop(right ? 1 : 0, "#050908");
      d.addColorStop(right ? 0 : 1, "#17444a");
      g.fillStyle = d;
      g.fillRect(x + 6, q.y, 36, q.h);
      for (let y = q.y + 12; y < q.y + q.h; y += 22) {
        g.fillStyle = "rgba(0,0,0,0.5)";
        g.fillRect(x + 4, y + 4, 40, 7);
        box(g, x + 4, y, 40, 7, 2, "#7f896e", INK, 1.5);
      }
      hazard(g, x + 4, q.y - 11, 40, 9, 9);
      hazard(g, x + 4, q.y + q.h + 2, 40, 9, 9);
    }
  }
}

// ---------- живая вода ----------

// сетка бликов, края плитки сходятся
let tile: HTMLCanvasElement | null = null;
function ripples(): HTMLCanvasElement | null {
  if (tile) return tile;
  const N = 128;
  const made = canvas(N, N);
  if (!made) return null;
  const img = made.g.createImageData(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const px = (x / N) * TAU - 250;
      const py = (y / N) * TAU - 250;
      let ix = px;
      let iy = py;
      let c = 1;
      for (let n = 0; n < 4; n++) {
        const t = 3 * (1 - 3.5 / (n + 1));
        [ix, iy] = [px + Math.cos(t - ix) + Math.sin(t + iy), py + Math.sin(t - iy) + Math.cos(t + ix)];
        c += 1 / Math.hypot(px / (Math.sin(ix + t) / 0.005), py / (Math.cos(iy + t) / 0.005));
      }
      const v = Math.pow(Math.abs(1.17 - Math.pow(c / 4, 1.4)), 8);
      const k = (y * N + x) * 4;
      img.data[k] = 150;
      img.data[k + 1] = 226;
      img.data[k + 2] = 214;
      img.data[k + 3] = Math.min(255, v * 230);
    }
  }
  made.g.putImageData(img, 0, 0);
  tile = made.c;
  return tile;
}

export function updateMoat(m: Moat, dt: number) {
  for (let i = m.rings.length - 1; i >= 0; i--) if ((m.rings[i].t -= dt) <= 0) m.rings.splice(i, 1);
}

export function drawMoat(ctx: G, s: PitScene, time: number) {
  const m = s.moat;
  const art = m && ripples();
  if (!m || !art) return;
  const p = ctx.createPattern(art, "repeat");
  if (!p) return;
  ctx.save();
  ctx.translate(0, s.y);
  ctx.beginPath();
  for (const q of m.water) {
    const x0 = Math.max(q.x, PIT.side + 4);
    ctx.rect(x0, q.y + FACE, Math.min(q.x + q.w, s.w - PIT.side - 4) - x0, q.h - FACE);
    // под настилом стенки нет, вода продолжается
    for (const b of m.bridges) if (b.horiz && b.y + b.h === q.y) ctx.rect(Math.max(q.x, b.x), q.y, Math.min(q.x + q.w, b.x + b.w) - Math.max(q.x, b.x), FACE);
  }
  ctx.clip();
  const x0 = Math.min(...m.water.map((q) => q.x));
  const x1 = Math.max(...m.water.map((q) => q.x + q.w));
  const y0 = Math.min(...m.water.map((q) => q.y));
  const y1 = Math.max(...m.water.map((q) => q.y + q.h));
  ctx.fillStyle = p;
  for (const [vx, vy, k, a] of [[26, 5, 1.7, 0.4], [15, -9, 2.6, 0.3]] as const) {
    const dx = time * vx;
    const dy = Math.sin(time * 0.4) * 14 + time * vy;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(dx, dy);
    ctx.scale(k, k * 0.72);
    ctx.fillRect((x0 - dx) / k, (y0 - dy) / (k * 0.72), (x1 - x0) / k, (y1 - y0) / (k * 0.72));
    ctx.restore();
  }
  // круги от взрывов
  for (const q of m.rings) {
    const k = 1 - q.t;
    ctx.strokeStyle = `rgba(226,255,246,${0.8 * q.t})`;
    ctx.lineWidth = 5 * q.t + 1;
    for (const r of [18 + k * 90, 6 + k * 52]) {
      ctx.beginPath();
      ctx.ellipse(q.x, q.y, r, r * 0.72, 0, 0, TAU);
      ctx.stroke();
    }
    spot(ctx, "235,255,250", q.x, q.y, 30 + k * 40, 24 + k * 30, 0.7 * q.t * q.t);
  }
  // плывут бочки, доски и покрышки
  const rnd = mulberry32(s.seed ^ 0x51);
  const wide = m.water.filter((q) => q.w >= 200);
  for (let i = 0; i < 6 && wide.length; i++) {
    const q = wide[i % wide.length];
    const x = q.x - 40 + ((rnd() * (q.w + 80) + time * (14 + rnd() * 10)) % (q.w + 80));
    const y = q.y + FACE + 24 + rnd() * Math.max(10, q.h - FACE - 60) + Math.sin(time * 1.3 + i) * 3;
    const a = rnd() * TAU + Math.sin(time * 0.6 + i) * 0.25;
    ctx.fillStyle = "rgba(200,240,226,0.22)";
    ctx.beginPath();
    ctx.ellipse(x, y + 2, 22, 14, 0, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    if (i % 3 === 0) box(ctx, -15, -9, 30, 18, 5, "#b8481f", INK, 2);
    else if (i % 3 === 1) box(ctx, -22, -5, 44, 9, 1, "#8d6b3f", INK, 1.5);
    else {
      disc(ctx, 0, 0, 12, "#1e1f1a");
      disc(ctx, 0, 0, 5, "#1d4c50");
    }
    ctx.restore();
  }
  ctx.restore();
}

// струи из труб в стенке
export function drawSpouts(ctx: G, s: PitScene, time: number) {
  for (const q of s.moat?.bed ?? []) {
    for (let a = 150; a < q.w - 60; a += 300) {
      const x = q.x + a;
      if (x < PIT.side + 30 || x > s.w - PIT.side - 30 || !inMoat(s.moat, x, q.y + 40)) continue;
      if (s.moat?.bed.some((o) => o !== q && x > o.x && x < o.x + o.w && o.y + o.h === q.y)) continue;
      const y = q.y + 16 + s.y;
      ctx.fillStyle = "rgba(178,232,220,0.6)";
      path(ctx, [x - 5, y, x + 5, y, x + 8, y + 24, x - 8, y + 24]);
      ctx.fill();
      ctx.fillStyle = "rgba(236,255,248,0.75)";
      for (let i = 0; i < 5; i++) {
        const t = (time * 1.6 + i / 5) % 1;
        ctx.globalAlpha = 1 - t;
        ctx.beginPath();
        ctx.ellipse(x, y + 25, 8 + t * 24, 4 + t * 10, 0, 0, TAU);
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = "#d8f4ea";
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillRect(x - 6 + i * 2.6, y + ((t * 24 + i * 7) % 22), 1.8, 7);
      }
    }
  }
}
