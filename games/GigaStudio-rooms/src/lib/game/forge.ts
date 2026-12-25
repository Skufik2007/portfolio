// Литейная, арена «Бункера»: жёлоба с расплавом под решётками, печи в боковых трибунах, колонны и большая платформа.
// По решёткам ездят все, урона они не наносят.
import { BOSS_LIFT, mulberry32, PIT, type Hatch, type PitScene } from "./rooms";
import { bolt, box, canvas, chevron, disc, ease, emblem, flame, hazard, INK, oct, path, pick, shard, spot, TAU, tread, type G, type Rnd } from "./scenekit";
import type { Obstacle, Tank } from "./types";

export const FORGE_GAP = 142; // столько места в трибуне заняла печь в обе стороны от середины
const FACE = 134; // передняя грань печи
const MOUTH = 44; // половина устья
const TROUGH = 16; // половина ширины жёлоба

// ---------- жёлоба ----------

// кольцо вокруг платформы и ветки к печам; каждая ломаная: x, y, x, y...
function canals(s: PitScene): number[][] {
  const { x, y } = s.hub;
  const [a, b, c] = [300, 346, 104];
  return [
    [FACE, y, x - a, y],
    [s.w - FACE, y, x + a, y],
    [x - a, y, x - a, y - b + c, x - a + c, y - b, x + a - c, y - b, x + a, y - b + c, x + a, y],
    [x - a, y, x - a, y + b - c, x - a + c, y + b, x + a - c, y + b, x + a, y + b - c, x + a, y],
  ];
}

function trace(g: G, p: number[]) {
  g.beginPath();
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
}

// точки вдоль ломаной через равный шаг
function along(p: number[], step: number): [number, number][] {
  const out: [number, number][] = [];
  let left = step / 2;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const [ax, ay, bx, by] = p.slice(i, i + 4);
    const l = Math.hypot(bx - ax, by - ay);
    for (; left < l; left += step) out.push([ax + ((bx - ax) * left) / l, ay + ((by - ay) * left) / l]);
    left -= l;
  }
  return out;
}

// изложницы у стен: в них остывают слитки
function moulds(s: PitScene) {
  const out: { x: number; y: number; hot: number }[] = [];
  for (const [x, d] of [[PIT.side + 46, -1], [s.w - PIT.side - 46, 1]]) for (let i = 0; i < 5; i++) out.push({ x, y: s.hub.y - d * (188 + i * 30), hot: 1 - i * 0.2 });
  return out;
}

export function bakeForge(g: G, s: PitScene, rnd: Rnd) {
  const { x, y } = s.hub;
  // окалина и копоть
  for (let i = 0; i < 46; i++) spot(g, pick(["12,10,7", "74,40,22", "20,18,14"], rnd()), PIT.side + rnd() * (s.w - PIT.side * 2), PIT.top + rnd() * (s.h - PIT.top - PIT.bottom), 40 + rnd() * 110, 30 + rnd() * 80, 0.28);
  for (let i = 0; i < 260; i++) shard(g, PIT.side + rnd() * (s.w - PIT.side * 2), PIT.top + rnd() * (s.h - PIT.top - PIT.bottom), 2 + rnd() * 5, rnd, ["#23221c", "#4c3a2a", "#6a6252", "#1b1a15"]);

  // отсвет расплава на полу
  g.save();
  g.globalCompositeOperation = "lighter";
  for (const p of canals(s)) for (const [a, b] of along(p, 46)) spot(g, "255,104,28", a, b, 104, 104, 0.12);
  for (const m of moulds(s)) spot(g, "255,104,28", m.x, m.y, 74, 40, 0.24 * m.hot);
  g.restore();

  // борта жёлобов: стальная рама с болтами, внутри черно
  g.lineJoin = "miter";
  g.lineCap = "butt";
  for (const [w, c] of [[TROUGH * 2 + 27, "#14150f"], [TROUGH * 2 + 21, "#6b7460"], [TROUGH * 2 + 16, "#474e3f"], [TROUGH * 2 + 5, "#0d0b07"]] as const) {
    g.strokeStyle = c;
    g.lineWidth = w;
    for (const p of canals(s)) {
      trace(g, p);
      g.stroke();
    }
  }
  for (const p of canals(s))
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ax, ay, bx, by] = p.slice(i, i + 4);
      const l = Math.hypot(bx - ax, by - ay);
      const [ux, uy] = [(bx - ax) / l, (by - ay) / l];
      for (let d = 22; d < l - 10; d += 46) for (const m of [-1, 1]) bolt(g, ax + ux * d - uy * m * (TROUGH + 5.4), ay + uy * d + ux * m * (TROUGH + 5.4), 2);
    }

  for (const m of moulds(s)) {
    box(g, m.x - 34, m.y - 12, 68, 24, 4, "#1c1b15", "#565c4b", 3);
    const q = g.createLinearGradient(m.x - 28, 0, m.x + 28, 0);
    const [r, v] = [90 + 165 * m.hot, 34 + 110 * m.hot * m.hot];
    q.addColorStop(0, `rgb(${r * 0.7},${v * 0.5},14)`);
    q.addColorStop(0.5, `rgb(${r},${v},${20 + 50 * m.hot * m.hot})`);
    q.addColorStop(1, `rgb(${r * 0.7},${v * 0.5},14)`);
    box(g, m.x - 28, m.y - 7, 56, 14, 3, q);
    g.fillStyle = `rgba(255,236,190,${0.35 * m.hot + 0.08})`;
    g.fillRect(m.x - 24, m.y - 5, 48, 2.4);
  }

  // платформа «Бункера»: восьмиугольный воротник, полосатая рама, створки
  g.fillStyle = "rgba(8,7,4,0.55)";
  oct(g, x + 9, y + 12, 206);
  g.fill();
  g.fillStyle = "#15160f";
  oct(g, x, y, 204);
  g.fill();
  g.fillStyle = "#545d4a";
  oct(g, x, y, 198);
  g.fill();
  g.save();
  g.clip();
  tread(g, x - 200, y - 200, 400, 400);
  for (let i = 0; i < 14; i++) spot(g, pick(["18,16,11", "100,58,30"], rnd()), x + (rnd() - 0.5) * 360, y + (rnd() - 0.5) * 360, 24 + rnd() * 50, 18 + rnd() * 36, 0.45);
  g.restore();
  g.strokeStyle = "#e0a126";
  g.lineWidth = 4;
  oct(g, x, y, 184);
  g.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    if (i % 2) {
      // по косым граням по лампе и паре болтов
      disc(g, 0, -158, 13, "#1d1f17");
      disc(g, 0, -158, 9.5, "#7a1d10");
      for (const m of [-34, 34]) bolt(g, m, -164, 3.4);
    } else {
      g.fillStyle = "#e0a126";
      for (const m of [-30, 0, 30]) chevron(g, m, -157, 11, 6);
    }
    g.restore();
  }
  const R = BOSS_LIFT + 20;
  box(g, x - R - 5, y - R - 5, R * 2 + 10, R * 2 + 10, 8, "#1a1b14");
  hazard(g, x - R, y - R, R * 2, 18, 16);
  hazard(g, x - R, y + R - 18, R * 2, 18, 16);
  hazard(g, x - R, y - R + 18, 18, R * 2 - 36, 16);
  hazard(g, x + R - 18, y - R + 18, 18, R * 2 - 36, 16);
  g.fillStyle = "#0d0d09";
  g.fillRect(x - BOSS_LIFT, y - BOSS_LIFT, BOSS_LIFT * 2, BOSS_LIFT * 2);
  leaves(g, x, y, 0);
}

// створки большой платформы со знаком арены; off: насколько разъехались
function leaves(g: G, x: number, y: number, off: number) {
  const H = BOSS_LIFT;
  g.save();
  g.beginPath();
  g.rect(x - H, y - H, H * 2, H * 2);
  g.clip();
  for (const d of [-1, 1]) {
    const a = x + (d < 0 ? -H : 1) + d * off;
    g.save();
    g.beginPath();
    g.rect(a, y - H, H - 1, H * 2);
    g.clip();
    g.fillStyle = "#4b5442";
    g.fillRect(a, y - H, H, H * 2);
    tread(g, a + 5, y - H + 5, H - 10, H * 2 - 10);
    g.fillStyle = "rgba(255,255,255,0.17)";
    g.fillRect(a, y - H, H, 3);
    g.fillStyle = "rgba(0,0,0,0.4)";
    g.fillRect(a, y + H - 5, H, 5);
    for (const b of [-H + 14, H - 14]) for (const c of [14, H - 26]) bolt(g, a + c, y + b, 4);
    emblem(g, x + d * off, y, 74, "#e9a92c", "#23271d");
    hazard(g, d < 0 ? a + H - 12 : a, y - H, 11, H * 2, 12);
    g.restore();
  }
  g.restore();
}

// ---------- печи ----------

// общий рисунок левой и правой печи: x от края карты к полю, y от середины
function mirrored(g: G, s: PitScene, right: boolean, draw: () => void) {
  g.save();
  g.translate(right ? s.w : 0, s.hub.y);
  g.scale(right ? -1 : 1, 1);
  draw();
  g.restore();
}

export function bakeFurnaces(g: G, s: PitScene, rnd: Rnd) {
  for (const right of [false, true])
    mirrored(g, s, right, () => {
      g.fillStyle = "rgba(8,6,3,0.5)";
      g.fillRect(0, -118, FACE + 10, 256);
      const q = g.createLinearGradient(0, 0, FACE, 0);
      q.addColorStop(0, "#2c3128");
      q.addColorStop(0.75, "#4e5645");
      q.addColorStop(1, "#69735c");
      box(g, -8, -128, FACE + 6, 256, 8, q, INK, 3);
      for (const a of [-128, 117]) hazard(g, 0, a, FACE - 3, 11, 11);
      g.fillStyle = "rgba(10,10,6,0.55)";
      for (const a of [-62, 60]) g.fillRect(0, a, FACE - 3, 2.5);
      for (const a of [-106, -72, 72, 106]) for (const b of [8, 90, 122]) bolt(g, b, a, 3);
      // трубы вдоль спинки
      for (const [a, c] of [[4, "#7d5a30"], [20, "#5f6852"]] as const) {
        box(g, a, -112, 12, 224, 5, c, INK, 1.5);
        g.fillStyle = "rgba(255,255,255,0.2)";
        g.fillRect(a + 2.5, -108, 2.5, 216);
        for (const b of [-70, 62]) box(g, a - 2, b, 16, 9, 2, "#2c3026", INK, 1);
      }
      // горловины с жаром
      for (const m of [-1, 1]) {
        disc(g, 66, m * 88, 27, "#191a13");
        g.strokeStyle = "#929c80";
        g.lineWidth = 4;
        g.beginPath();
        g.arc(66, m * 88, 24, 0, TAU);
        g.stroke();
        spot(g, "255,150,50", 66, m * 88, 21, 21, 1);
        g.fillStyle = "#1c1a13";
        for (const b of [-12, -4, 4, 12]) g.fillRect(66 + b - 1.6, m * 88 - 21, 3.2, 42);
      }
      // устье: толстая рама, внутри добела раскалено
      box(g, 50, -MOUTH - 14, FACE - 48, MOUTH * 2 + 28, 7, "#20221a", INK, 2.5);
      for (const a of [-MOUTH - 13, MOUTH + 3]) hazard(g, 78, a, FACE - 80, 10, 9);
      const f = g.createLinearGradient(58, 0, FACE + 2, 0);
      f.addColorStop(0, "#fff6cf");
      f.addColorStop(0.35, "#ffc64e");
      f.addColorStop(0.75, "#f4741c");
      f.addColorStop(1, "#b5380c");
      g.fillStyle = f;
      g.beginPath();
      g.moveTo(FACE + 2, -MOUTH + 6);
      g.lineTo(86, -MOUTH);
      g.quadraticCurveTo(58, -MOUTH, 58, 0);
      g.quadraticCurveTo(58, MOUTH, 86, MOUTH);
      g.lineTo(FACE + 2, MOUTH - 6);
      g.lineTo(FACE + 2, TROUGH);
      g.lineTo(FACE + 14, TROUGH);
      g.lineTo(FACE + 14, -TROUGH);
      g.lineTo(FACE + 2, -TROUGH);
      g.closePath();
      g.fill();
      // куски шихты в расплаве
      for (let i = 0; i < 9; i++) shard(g, 74 + rnd() * 50, (rnd() - 0.5) * 66, 4 + rnd() * 7, rnd, ["#7a2408", "#a5390c", "#4c1606"]);
      g.save();
      g.globalCompositeOperation = "lighter";
      spot(g, "255,150,50", FACE + 20, 0, 170, 150, 0.5);
      for (const m of [-1, 1]) spot(g, "255,120,40", 66, m * 88, 60, 60, 0.45);
      g.restore();
    });
}

// задняя часть печи за краем комнаты, её видно на широком экране
export function bakeFurnaceBack(g: G, s: PitScene, right: boolean) {
  mirrored(g, s, right, () => {
    box(g, -164, -112, 172, 224, 8, "#3b4236", INK, 3);
    for (const m of [-1, 1]) {
      const q = g.createLinearGradient(0, m * 56 - 40, 0, m * 56 + 40);
      q.addColorStop(0, "#7c866c");
      q.addColorStop(1, "#30362a");
      box(g, -146, m * 56 - 38, 118, 76, 34, q, INK, 3);
      for (const a of [-116, -62]) g.fillRect(a, m * 56 - 38, 4, 76);
    }
    for (const a of [-14, 0, 12]) box(g, -28, a - 5, 40, 9, 3, "#7d5a30", INK, 1.5);
  });
}

// ---------- колонна ----------

export function paintPillar(g: G, o: Obstacle, _stage: number, rnd: Rnd) {
  const { w, h } = o;
  const c = w / 2;
  g.fillStyle = "rgba(8,6,3,0.55)";
  path(g, [w, 4, w + 17, 19, w + 17, h + 17, 17, h + 17, 0, h]);
  g.fill();
  box(g, 0, 0, w, h, 5, "#2b2f25", INK, 3);
  hazard(g, 3, 3, w - 6, 9, 9);
  hazard(g, 3, h - 12, w - 6, 9, 9);
  hazard(g, 3, 12, 9, h - 24, 9);
  hazard(g, w - 12, 12, 9, h - 24, 9);
  g.fillStyle = "rgba(6,6,3,0.5)";
  oct(g, c + 4, c + 6, 34);
  g.fill();
  g.fillStyle = "#1c1f17";
  oct(g, c, c, 34);
  g.fill();
  // грани: свет сверху слева
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * TAU;
    const b = a + TAU / 8;
    const l = Math.cos(a + TAU / 16 - 3.9);
    g.fillStyle = l > 0.6 ? "#9aa585" : l > -0.1 ? "#6d7760" : l > -0.7 ? "#4b5341" : "#363c2f";
    path(g, [c + Math.cos(a) * 32, c + Math.sin(a) * 32, c + Math.cos(b) * 32, c + Math.sin(b) * 32, c + Math.cos(b) * 23, c + Math.sin(b) * 23, c + Math.cos(a) * 23, c + Math.sin(a) * 23]);
    g.fill();
  }
  g.fillStyle = "#5b6550";
  oct(g, c, c, 23);
  g.fill();
  for (let i = 0; i < 5; i++) spot(g, pick(["18,14,9", "120,66,32"], rnd()), c + (rnd() - 0.5) * 50, c + (rnd() - 0.5) * 50, 9 + rnd() * 12, 7 + rnd() * 9, 0.5);
  for (const [a, b] of [[17, 17], [w - 17, 17], [17, h - 17], [w - 17, h - 17]]) bolt(g, a, b, 3);
  // лампа
  disc(g, c, c, 13, "#1a1b14");
  disc(g, c, c, 10, "#c8501a");
  disc(g, c, c, 7.5, "#ffb04a");
  disc(g, c - 2, c - 2.5, 3, "#fff3d0");
}

// ---------- живое ----------

// два тайла вдоль жёлоба: бегущий расплав и прутья решётки над ним
const TILE = 240;
const BAND = TROUGH + 1;
const Z = 2;
let melt: { flow: HTMLCanvasElement; bars: HTMLCanvasElement } | null | undefined;
function meltArt() {
  if (melt !== undefined) return melt;
  const flow = canvas(TILE * Z, BAND * 2 * Z);
  const bars = canvas(TILE * Z, BAND * 2 * Z);
  if (!flow || !bars) return (melt = null);
  const rnd = mulberry32(77);
  const f = flow.g;
  f.scale(Z, Z);
  const q = f.createLinearGradient(0, 0, 0, BAND * 2);
  for (const [k, c] of [[0, "#7c1f04"], [0.2, "#cf4a0c"], [0.5, "#ff8d26"], [0.8, "#cf4a0c"], [1, "#7c1f04"]] as const) q.addColorStop(k, c);
  f.fillStyle = q;
  f.fillRect(0, 0, TILE, BAND * 2);
  // пятна у края тайла повторяются с другой стороны, шва нет
  const tongue = (c: string, y: number, l: number, h: number) => {
    const x = rnd() * TILE;
    f.fillStyle = c;
    for (const d of [-TILE, 0, TILE]) {
      f.beginPath();
      f.ellipse(x + d, y, l, h, 0, 0, TAU);
      f.fill();
    }
  };
  for (let i = 0; i < 15; i++) tongue("rgba(255,178,62,0.8)", BAND + (rnd() - 0.5) * BAND, 16 + rnd() * 26, 2.5 + rnd() * 3.5);
  for (let i = 0; i < 11; i++) tongue("rgba(255,236,160,0.9)", BAND + (rnd() - 0.5) * BAND * 0.7, 7 + rnd() * 17, 1.4 + rnd() * 2);
  for (let i = 0; i < 13; i++) tongue("rgba(62,15,4,0.6)", BAND + (rnd() - 0.5) * BAND * 1.6, 5 + rnd() * 14, 1.6 + rnd() * 3);
  const g = bars.g;
  g.scale(Z, Z);
  for (let x = 0; x < TILE; x += 12) {
    g.fillStyle = "#191a13";
    g.fillRect(x, 0, 4.6, BAND * 2);
    g.fillStyle = "rgba(150,130,88,0.6)";
    g.fillRect(x, 0, 1.2, BAND * 2);
  }
  return (melt = { flow: flow.c, bars: bars.c });
}

// расплав течёт от печей по кольцу, сверху прутья решётки
export function drawMelt(ctx: G, s: PitScene, time: number) {
  const art = meltArt();
  const flow = art && ctx.createPattern(art.flow, "repeat");
  const bars = art && ctx.createPattern(art.bars, "repeat");
  if (!flow || !bars) return;
  for (const [fill, run] of [[flow, (time * 34) % TILE], [bars, 0]] as const) {
    ctx.fillStyle = fill;
    for (const p of canals(s)) {
      let at = -run; // узор тянется по всей ломаной без разрывов на углах
      for (let i = 0; i + 3 < p.length; i += 2) {
        const [ax, ay, bx, by] = p.slice(i, i + 4);
        const l = Math.hypot(bx - ax, by - ay);
        ctx.save();
        ctx.translate(ax, ay + s.y);
        ctx.rotate(Math.atan2(by - ay, bx - ax));
        ctx.translate(-at, -BAND);
        ctx.scale(1 / Z, 1 / Z);
        ctx.fillRect((at - 7) * Z, 0, (l + 14) * Z, BAND * 2 * Z);
        ctx.restore();
        at += l;
      }
    }
  }
}

export function drawForgeAir(ctx: G, s: PitScene, time: number) {
  const { x, y } = s.hub;
  ctx.save();
  ctx.translate(0, s.y);
  ctx.globalCompositeOperation = "lighter";
  // жар из устий и сноп искр
  for (const right of [false, true]) {
    const d = right ? -1 : 1;
    const mx = right ? s.w - FACE : FACE;
    const k = 0.78 + Math.sin(time * 7 + (right ? 2 : 0)) * 0.1 + Math.sin(time * 17.3) * 0.07;
    spot(ctx, "255,140,44", mx - d * 26, y, 130 * k, 110 * k, 0.55);
    for (const m of [-1, 1]) flame(ctx, right ? s.w - 66 : 66, y + m * 88 + 8, 0.62, time, m + (right ? 7 : 3));
    for (let i = 0; i < 14; i++) {
      const t = (time * 0.75 + i * 0.137) % 1;
      const n = Math.floor(time * 0.75 + i * 0.137) * 7.31 + i * 3.7;
      const a = Math.sin(n) * 0.95;
      const v = 60 + ((Math.sin(n * 2.7) + 1) / 2) * 130;
      const px = mx + d * Math.cos(a) * v * t;
      const py = y + Math.sin(a) * v * t + t * t * 26;
      ctx.fillStyle = `rgba(255,${200 - t * 110},${90 - t * 70},${1 - t})`;
      ctx.beginPath();
      ctx.arc(px, py, 2.3 * (1 - t * 0.6), 0, TAU);
      ctx.fill();
    }
  }
  // над жёлобами дрожит зарево, лампы колонн мигают по кругу
  for (const [i, [a, b]] of [[-300, -200], [-190, -346], [190, -346], [300, -200], [300, 200], [190, 346], [-190, 346], [-300, 200]].entries()) spot(ctx, "255,110,30", x + a, y + b, 92, 92, 0.16 + 0.08 * Math.sin(time * 2.4 + i * 1.7));
  s.posts.forEach((p, i) => spot(ctx, "255,160,64", p.x, p.y, 62, 62, 0.34 + 0.3 * Math.max(0, Math.sin(time * 2.2 - i * 0.8))));
  // сирена: красные лампы вокруг платформы
  const t = s.boss?.t ?? 0;
  const hot = t > 0 ? 0.5 + 0.5 * Math.sin(time * 14) : 0;
  for (let i = 1; i < 8; i += 2) {
    const a = (i / 8) * TAU - Math.PI / 2;
    const [px, py] = [x + Math.cos(a) * 158, y + Math.sin(a) * 158];
    spot(ctx, "255,50,26", px, py, 22 + hot * 60, 22 + hot * 60, 0.4 + hot * 0.6);
  }
  ctx.restore();
}

// шахта платформы: стенки, жар снизу, площадка поднимается
export function drawBossHatch(g: G, q: Hatch, y: number) {
  const H = q.half;
  g.save();
  g.beginPath();
  g.rect(q.x - H, y - H, H * 2, H * 2);
  g.clip();
  g.fillStyle = "#0a0906";
  g.fillRect(q.x - H, y - H, H * 2, H * 2);
  g.lineWidth = 4;
  for (let i = 0; i < 6; i++) {
    const r = H - 3 - i * 9;
    g.strokeStyle = `rgba(${124 - i * 17},${104 - i * 16},${76 - i * 12},0.9)`;
    g.strokeRect(q.x - r, y - r, r * 2, r * 2);
  }
  spot(g, "255,120,34", q.x, y, 130, 130, 0.85 * (1 - q.rise));
  const z = 0.6 + 0.4 * ease(q.rise);
  g.translate(q.x, y);
  g.scale(z, z);
  const P = H - 4;
  box(g, -P, -P, P * 2, P * 2, 4, "#474f3f", "#12130d", 4);
  tread(g, -P + 5, -P + 5, P * 2 - 10, P * 2 - 10);
  hazard(g, -P, -P, P * 2, 12, 13);
  hazard(g, -P, P - 12, P * 2, 12, 13);
  hazard(g, -P, -P + 12, 12, P * 2 - 24, 13);
  hazard(g, P - 12, -P + 12, 12, P * 2 - 24, 13);
  g.fillStyle = `rgba(8,8,4,${0.5 * (1 - q.rise)})`;
  g.fillRect(-H, -H, H * 2, H * 2);
  g.restore();
  leaves(g, q.x, y, H * ease(q.open));
}

// створки: открываются под сирену, закрываются, когда платформа освободилась
export function moveBossLift(q: Hatch, t: number, y: number, tanks: readonly Tank[], dt: number) {
  const over = (k: Tank, pad: number) => k.alive && k.kind !== "heli" && Math.abs(k.x - q.x) < pad && Math.abs(k.y - y) < pad;
  const rider = tanks.find((k) => k.ride && k.rideT && over(k, 4));
  if (rider?.ride) {
    q.open = Math.min(1, Math.max(0, (t - 0.45) / 0.75));
    q.rise = 1 - rider.ride / rider.rideT!;
  } else if (q.open > 0 && !tanks.some((k) => over(k, q.half + k.radius))) {
    q.open = Math.max(0, q.open - dt / 0.8);
    if (!q.open) q.rise = 0;
  }
}
