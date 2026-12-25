// Локация 3 «Порт»: карта 3000x2250 из tank-preview/port-map.html (версия 2).
// Море буквой «Г» сверху и справа, северный и восточный бассейны, мелководье вдоль берега,
// пирсы, маяк на волнорезе, контейнерный двор, склад, дорога со стартом игрока.
import type { Obstacle, PortLayout, PortYard, Rect, Vec, WorldMap } from "./types";
import { CANAL } from "./ship";
import { t } from "../i18n";
import { DOCKS } from "./sub";

const TAU = Math.PI * 2;
const W = 3000;
const H = 2250;
const SEA_Y = 420;
const SEA_X = 2560;
// край моря: «Колосс» выходит из него сверху или справа
const PORT_SEA = { y: SEA_Y, x: SEA_X };
const SH = 70; // ширина мелководья
const B1 = { x: 900, y: SEA_Y, w: 420, h: 660 }; // северный бассейн
const B2 = { x: 1960, y: 1230, w: SEA_X - 1960, h: 320 }; // восточный бассейн
const BR = [{ x: 2120, w: 110 }, { x: 2380, w: 110 }]; // мосты через восточный бассейн
const ROAD_Y = 1960;
const LIGHT: Vec = { x: 2810, y: 170 };
const CW = 140;
const CH = 58;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

function layout(): PortLayout {
  const s1 = SH * 0.8; // мелководье северного бассейна
  const s2 = SH * 0.7; // мелководье восточного бассейна
  const bTop = B2.y + s2;
  const bH = B2.h - 2 * s2;
  return {
    // глубокая вода разбита на прямоугольники без пирсов, мостов и мелководья
    deep: [
      r(0, 0, 280, SEA_Y - SH), r(280, 0, 100, 140), r(380, 0, 1270, SEA_Y - SH), r(1650, 0, 100, 110), r(1750, 0, W - 1750, SEA_Y - SH),
      r(SEA_X + SH, SEA_Y - SH, W - SEA_X - SH, 760 - SEA_Y + SH), r(2890, 760, W - 2890, 100), r(SEA_X + SH, 860, W - SEA_X - SH, H - 860),
      r(B1.x + s1, B1.y, B1.w - 2 * s1, B1.h - s1),
      r(B2.x + s2, bTop, BR[0].x - B2.x - s2, bH), r(BR[0].x + BR[0].w, bTop, BR[1].x - BR[0].x - BR[0].w, bH), r(BR[1].x + BR[1].w, bTop, B2.x + B2.w - BR[1].x - BR[1].w, bH),
    ],
    shallow: [
      r(0, SEA_Y - SH, 280, SH), r(380, SEA_Y - SH, 1270, SH), r(1750, SEA_Y - SH, SEA_X - 1750, SH),
      r(SEA_X, SEA_Y - SH, SH, 760 - SEA_Y + SH), r(SEA_X, 860, SH, H - 860),
      r(B1.x, B1.y, s1, B1.h), r(B1.x + B1.w - s1, B1.y, s1, B1.h), r(B1.x + s1, B1.y + B1.h - s1, B1.w - 2 * s1, s1),
      r(B2.x, B2.y, BR[0].x - B2.x, s2), r(BR[0].x + BR[0].w, B2.y, BR[1].x - BR[0].x - BR[0].w, s2), r(BR[1].x + BR[1].w, B2.y, B2.x + B2.w - BR[1].x - BR[1].w, s2),
      r(B2.x, B2.y + B2.h - s2, BR[0].x - B2.x, s2), r(BR[0].x + BR[0].w, B2.y + B2.h - s2, BR[1].x - BR[0].x - BR[0].w, s2), r(BR[1].x + BR[1].w, B2.y + B2.h - s2, B2.x + B2.w - BR[1].x - BR[1].w, s2),
      r(B2.x, bTop, s2, bH),
    ],
    water: [r(0, 0, W, SEA_Y), r(SEA_X, SEA_Y, W - SEA_X, H - SEA_Y), r(B1.x, B1.y, B1.w, B1.h), r(B2.x, B2.y, B2.w, B2.h)],
    quays: [
      r(0, SEA_Y, B1.x - 24, 24), r(B1.x + B1.w + 24, SEA_Y, SEA_X - B1.x - B1.w - 24, 24),
      r(SEA_X - 24, SEA_Y, 24, B2.y - SEA_Y - 24), r(SEA_X - 24, B2.y + B2.h + 24, 24, H - B2.y - B2.h - 24),
      r(B1.x - 24, B1.y, 24, B1.h + 24), r(B1.x + B1.w, B1.y, 24, B1.h + 24), r(B1.x - 24, B1.y + B1.h, B1.w + 48, 24),
      r(B2.x - 24, B2.y - 24, B2.w, 24), r(B2.x - 24, B2.y + B2.h, B2.w, 24), r(B2.x - 24, B2.y, 24, B2.h),
    ],
    piers: [r(280, 140, 100, SEA_Y - 140), r(1650, 110, 100, SEA_Y - 110), r(SEA_X, 760, 330, 100)],
    bridges: BR.map((b) => r(b.x, B2.y - 24, b.w, B2.h + 48)),
    lights: [LIGHT],
    sea: PORT_SEA,
    canalSite: CANAL,
    dockSites: DOCKS,
    yard: {
      roadY: ROAD_Y,
      seaX: SEA_X,
      rails: [480, 570],
      railSegs: [[0, B1.x - 40], [B1.x + B1.w + 40, SEA_X - 40]],
      lamps: [[300, 640], [760, 640], [1500, 640], [2050, 640], [2450, 640], [700, 1240], [1400, 1080], [2150, 1640], [900, 1880], [400, 1880], [1700, 1880], [2350, 1880]].map(([x, y]) => ({ x, y })),
    },
  };
}

function overlap(a: Rect, b: Rect, gap: number): boolean {
  return a.x - gap < b.x + b.w && a.x + a.w + gap > b.x && a.y - gap < b.y + b.h && a.y + a.h + gap > b.y;
}
function inside(a: Rect, b: Rect): boolean {
  return a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
}

export function inRect(x: number, y: number, o: Rect, pad = 0): boolean {
  return x > o.x - pad && x < o.x + o.w + pad && y > o.y - pad && y < o.y + o.h + pad;
}

// вода (глубокая или мелкая) в точке, с запасом pad: для спавна и случайных точек
export function portWet(p: PortLayout, x: number, y: number, pad = 0): boolean {
  return p.deep.some((o) => inRect(x, y, o, pad)) || p.shallow.some((o) => inRect(x, y, o, pad));
}

export function portShallow(p: PortLayout, x: number, y: number): boolean {
  return p.shallow.some((o) => inRect(x, y, o));
}

// отрезок пересекает глубокую воду (проверка с шагом 20 px)
export function portSegWet(p: PortLayout, x1: number, y1: number, x2: number, y2: number, pad = 0): boolean {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const n = Math.max(1, Math.ceil(len / 20));
  for (let i = 0; i <= n; i++) {
    const x = x1 + ((x2 - x1) * i) / n;
    const y = y1 + ((y2 - y1) * i) / n;
    if (p.deep.some((o) => inRect(x, y, o, pad))) return true;
  }
  return false;
}

// луч маяка медленно ходит по карте; кто в луче, получает +25% урона
export const BEAM_HALF = 0.1;
export const BEAM_LEN = 2800;
export const BEAM_DMG = 1.25;
export function beamAngle(time: number, flip = false): number {
  const a = Math.PI * 0.62 + 0.5 * Math.sin(time * 0.3);
  return flip ? Math.PI - a : a;
}
export function inBeam(p: PortLayout, x: number, y: number, time: number): boolean {
  return p.lights.some((l) => {
    const dx = x - l.x;
    const dy = y - l.y;
    if (dx * dx + dy * dy > BEAM_LEN * BEAM_LEN) return false;
    let d = Math.atan2(dy, dx) - beamAngle(time, l.flip);
    d = ((d + Math.PI * 3) % TAU) - Math.PI;
    return Math.abs(d) < BEAM_HALF;
  });
}

export function generatePortMap(seed: number): WorldMap {
  const rnd = mulberry32(seed);
  const port = layout();
  const obstacles: Obstacle[] = [];
  const push = (x: number, y: number, w: number, h: number, kind: Obstacle["kind"], hp: number, ware = false) => {
    obstacles.push({ x, y, w, h, kind, hp, maxHp: hp, destroyed: false, shade: rnd(), ...(ware ? { ware } : {}) });
  };
  // контейнерный двор: стопки как в превью, контейнеры 140x58 (неразрушимые)
  const stack = (x: number, y: number, cols: number, rows: number, vert: boolean) => {
    const cw = vert ? CH : CW;
    const ch = vert ? CW : CH;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const o = r(x + i * (cw + 5), y + j * (ch + 5), cw, ch);
        // канал «Контейнеровоза»: контейнер либо целиком на его плитах (уедет вместе с ними), либо в стороне
        if (overlap(o, CANAL, 0) && !inside(o, CANAL)) continue;
        if (DOCKS.some((d) => overlap(o, d, 0) && !inside(o, d))) continue; // так же у сухих доков «Подлодки»
        push(o.x, o.y, cw, ch, "steel", Infinity);
      }
    }
  };
  stack(300, 700, 2, 2, false);
  stack(260, 1000, 3, 1, true);
  stack(560, 1050, 2, 2, false);
  stack(330, 1400, 2, 2, false);
  stack(700, 1330, 3, 1, true);
  stack(900, 1290, 2, 1, false);
  stack(1060, 1500, 3, 1, true);
  stack(560, 1650, 4, 1, false);
  stack(1460, 700, 3, 1, true);
  stack(1800, 690, 2, 2, false);
  stack(2200, 700, 3, 1, true);
  stack(1500, 960, 2, 1, false);
  stack(2000, 980, 3, 1, false);
  stack(1150, 1700, 3, 1, true);
  stack(1600, 1700, 2, 2, false);
  stack(2050, 1700, 3, 1, true);
  push(1420, 1180, 400, 360, "steel", Infinity, true); // склад

  const playerStart: Vec = { x: 260, y: 2100 };
  const spawns: Vec[] = [[180, 640], [1450, 620], [2440, 860], [160, 1200], [2440, 1150], [2450, 1880]].map(([x, y]) => ({ x, y }));
  const keep = [playerStart, ...spawns];
  const free = (o: Rect, gap: number) =>
    o.x > 60 && o.y > SEA_Y + 40 && o.x + o.w < SEA_X - 40 && o.y + o.h < H - 60 &&
    !portWet(port, o.x + o.w / 2, o.y + o.h / 2, Math.max(o.w, o.h) / 2 + 40) &&
    !keep.some((k) => Math.hypot(k.x - o.x - o.w / 2, k.y - o.y - o.h / 2) < 170) &&
    !obstacles.some((b) => o.x - gap < b.x + b.w && o.x + o.w + gap > b.x && o.y - gap < b.y + b.h && o.y + o.h + gap > b.y) &&
    !port.yard?.rails.some((ry) => o.y < ry + 30 && o.y + o.h > ry - 30) &&
    !overlap(o, CANAL, 40) &&
    !DOCKS.some((d) => overlap(o, d, 40));

  // группы ящиков
  let guard = 0;
  let clusters = 0;
  while (clusters < 10 && guard++ < 400) {
    const cols = 1 + Math.floor(rnd() * 3);
    const rows = 1 + Math.floor(rnd() * 2);
    const g = { x: 90 + rnd() * (W - 300), y: SEA_Y + 60 + rnd() * (H - SEA_Y - 200), w: cols * 40 - 6, h: rows * 40 - 6 };
    if (!free(g, 30)) continue;
    for (let c = 0; c < cols; c++) for (let rr = 0; rr < rows; rr++) push(g.x + c * 40, g.y + rr * 40, 34, 34, "crate", 30);
    clusters++;
  }
  // бочки
  guard = 0;
  let barrels = 0;
  while (barrels < 12 && guard++ < 400) {
    const o = { x: 90 + rnd() * (W - 300), y: SEA_Y + 60 + rnd() * (H - SEA_Y - 200), w: 28, h: 28 };
    if (!free(o, 18)) continue;
    push(o.x, o.y, 28, 28, "barrel", 1);
    barrels++;
  }

  // рамка мира
  const B = 26;
  push(0, 0, W, B, "steel", Infinity);
  push(0, H - B, W, B, "steel", Infinity);
  push(0, 0, B, H, "steel", Infinity);
  push(W - B, 0, B, H, "steel", Infinity);

  return { w: W, h: H, obstacles, spawns, playerStart, loc: 3, rail: null, pylons: [], pools: [], port };
}

// ---------- отрисовка ----------

function waveLines(ctx: CanvasRenderingContext2D, o: Rect, t: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(o.x, o.y, o.w, o.h);
  ctx.clip();
  ctx.strokeStyle = "rgba(120, 180, 220, 0.16)";
  ctx.lineWidth = 2.5;
  for (let y = o.y + 20; y < o.y + o.h; y += 40) {
    ctx.beginPath();
    for (let x = o.x; x <= o.x + o.w; x += 24) {
      const yy = y + Math.sin(x * 0.018 + t * 1.4 + y) * 5;
      if (x === o.x) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// пол Порта: вода, набережные, пирсы, мосты, маяк, дорога, рельсы и свет фонарей
export function drawPortFloor(ctx: CanvasRenderingContext2D, p: PortLayout, t: number) {
  if (p.yard) drawYardRoad(ctx, p.yard);
  drawWater(ctx, p, t);
  if (p.yard) drawBreakwater(ctx);
  for (const l of p.lights) drawLighthouse(ctx, l);
  if (p.yard) drawYardRails(ctx, p.yard);
}

function drawYardRoad(ctx: CanvasRenderingContext2D, p: PortYard) {
  // разметка двора и дорога
  ctx.setLineDash([36, 28]);
  ctx.strokeStyle = "rgba(230, 190, 40, 0.28)";
  ctx.lineWidth = 5;
  for (const y of [880, 1620]) {
    ctx.beginPath();
    ctx.moveTo(40, y);
    ctx.lineTo(p.seaX - 40, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.fillStyle = "#212326";
  ctx.fillRect(0, p.roadY, p.seaX, H - p.roadY);
  ctx.setLineDash([70, 50]);
  ctx.strokeStyle = "rgba(240, 240, 240, 0.35)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(0, p.roadY + 130);
  ctx.lineTo(p.seaX, p.roadY + 130);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#45484c";
  ctx.fillRect(0, p.roadY, p.seaX, 10);
  // КПП: будка и шлагбаум
  ctx.fillStyle = "#3b4a58";
  ctx.fillRect(1300, p.roadY - 80, 80, 60);
  ctx.strokeStyle = "#14171a";
  ctx.lineWidth = 2;
  ctx.strokeRect(1300, p.roadY - 80, 80, 60);
  ctx.strokeStyle = "#d33";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(1380, p.roadY - 45);
  ctx.lineTo(1620, p.roadY - 45);
  ctx.stroke();
  ctx.strokeStyle = "#eee";
  ctx.setLineDash([24, 24]);
  ctx.lineDashOffset = 24;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;

}

function drawWater(ctx: CanvasRenderingContext2D, p: PortLayout, t: number) {
  ctx.fillStyle = "#0f2a3c";
  for (const o of p.water) ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.fillStyle = "#1d4a5e";
  for (const o of p.shallow) ctx.fillRect(o.x, o.y, o.w, o.h);
  for (const o of p.water) waveLines(ctx, o, t);
  ctx.fillStyle = "#4c5157";
  for (const o of p.quays) ctx.fillRect(o.x, o.y, o.w, o.h);
  // мосты
  for (const b of p.bridges) {
    ctx.fillStyle = "#55504a";
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = "#141210";
    ctx.lineWidth = 3;
    ctx.strokeRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.3)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (b.horiz) {
      for (let x = b.x + 18; x < b.x + b.w - 6; x += 18) {
        ctx.moveTo(x, b.y);
        ctx.lineTo(x, b.y + b.h);
      }
    } else {
      for (let y = b.y + 18; y < b.y + b.h - 6; y += 18) {
        ctx.moveTo(b.x, y);
        ctx.lineTo(b.x + b.w, y);
      }
    }
    ctx.stroke();
    // жёлтые отбойники вдоль бортов моста
    ctx.fillStyle = "#c9a227";
    if (b.horiz) {
      ctx.fillRect(b.x, b.y, b.w, 6);
      ctx.fillRect(b.x, b.y + b.h - 6, b.w, 6);
    } else {
      ctx.fillRect(b.x, b.y, 6, b.h);
      ctx.fillRect(b.x + b.w - 6, b.y, 6, b.h);
    }
  }
  // пирсы
  for (const o of p.piers) {
    ctx.fillStyle = "#5a4a36";
    ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.strokeStyle = "#1a150f";
    ctx.lineWidth = 2;
    ctx.strokeRect(o.x, o.y, o.w, o.h);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
    ctx.beginPath();
    if (o.h > o.w) {
      for (let y = o.y + 14; y < o.y + o.h; y += 16) {
        ctx.moveTo(o.x, y);
        ctx.lineTo(o.x + o.w, y);
      }
    } else {
      for (let x = o.x + 14; x < o.x + o.w; x += 16) {
        ctx.moveTo(x, o.y);
        ctx.lineTo(x, o.y + o.h);
      }
    }
    ctx.stroke();
  }
}

function drawBreakwater(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#4a4d50";
  ctx.beginPath();
  ctx.moveTo(W, 60);
  ctx.lineTo(2700, 100);
  ctx.lineTo(2680, 240);
  ctx.lineTo(W, 280);
  ctx.fill();
  ctx.fillStyle = "#5c5f62";
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.arc(2700 + i * 26, 92 + (i % 2) * 160, 18, 0, TAU);
    ctx.fill();
  }
}

function drawLighthouse(ctx: CanvasRenderingContext2D, L: Vec) {
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.beginPath();
  ctx.arc(L.x + 8, L.y + 10, 46, 0, TAU);
  ctx.fill();
  for (const [rad, col] of [[44, "#e9e3d4"], [32, "#c0392b"], [16, "#fff4b0"]] as const) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(L.x, L.y, rad, 0, TAU);
    ctx.fill();
  }
}

function drawYardRails(ctx: CanvasRenderingContext2D, p: PortYard) {
  // рельсы крана
  for (const [a, b] of p.railSegs) {
    for (const y of p.rails) {
      ctx.fillStyle = "#3a3026";
      for (let x = a; x < b; x += 24) ctx.fillRect(x, y - 11, 11, 22);
      ctx.strokeStyle = "#8a8f94";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(a, y - 6);
      ctx.lineTo(b, y - 6);
      ctx.moveTo(a, y + 6);
      ctx.lineTo(b, y + 6);
      ctx.stroke();
    }
  }
  // свет фонарей
  for (const l of p.lamps) {
    const g = ctx.createRadialGradient(l.x, l.y, 4, l.x, l.y, 200);
    g.addColorStop(0, "rgba(255, 200, 110, 0.16)");
    g.addColorStop(1, "rgba(255, 200, 110, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(l.x, l.y, 200, 0, TAU);
    ctx.fill();
  }
  for (const l of p.lamps) {
    ctx.fillStyle = "#888";
    ctx.beginPath();
    ctx.arc(l.x, l.y, 9, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#ffd88a";
    ctx.beginPath();
    ctx.arc(l.x, l.y, 5, 0, TAU);
    ctx.fill();
  }
}

// склад: неразрушимое здание с воротами
export function drawWarehouse(ctx: CanvasRenderingContext2D, o: Obstacle) {
  ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
  ctx.fillRect(o.x + 12, o.y + 12, o.w, o.h);
  ctx.fillStyle = "#4d5a52";
  ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.strokeStyle = "#121512";
  ctx.lineWidth = 3;
  ctx.strokeRect(o.x, o.y, o.w, o.h);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.3)";
  ctx.beginPath();
  for (let x = o.x + 24; x < o.x + o.w; x += 24) {
    ctx.moveTo(x, o.y);
    ctx.lineTo(x, o.y + o.h);
  }
  ctx.stroke();
  ctx.fillStyle = "#c49a2a";
  const gy = o.y + o.h * 0.36;
  const gh = o.h * 0.28;
  ctx.fillRect(o.x - 6, gy, 12, gh);
  ctx.fillRect(o.x + o.w - 6, gy, 12, gh);
  ctx.fillStyle = "#e8e8e8";
  const fz = Math.min(36, Math.round(o.w * 0.13));
  ctx.font = `bold ${fz}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(t("СКЛАД 3"), o.x + o.w / 2, o.y + fz * 1.33);
  ctx.textBaseline = "alphabetic";
}

// поверх танков: контейнерный кран на рельсах (для вида) и луч маяка
export function drawPortFx(ctx: CanvasRenderingContext2D, p: PortLayout, t: number) {
  if (p.yard) drawYardCrane(ctx, p.yard, t);
  for (const l of p.lights) drawBeam(ctx, l, beamAngle(t, l.flip));
}

function drawYardCrane(ctx: CanvasRenderingContext2D, p: PortYard, t: number) {
  const cx = 450 + Math.sin(t * 0.25) * 300;
  const y0 = p.rails[0];
  const y1 = p.rails[1];
  const box = (x: number, y: number, w: number, h: number, f: string) => {
    ctx.fillStyle = f;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
  };
  ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
  ctx.fillRect(cx - 64, 90, 160, y1 - 60);
  box(cx - 80, y0 - 20, 34, y1 - y0 + 40, "#d9a520");
  box(cx + 46, y0 - 20, 34, y1 - y0 + 40, "#d9a520");
  box(cx - 80, y0 - 7, 160, 20, "#c08f14");
  box(cx - 80, y1 - 13, 160, 20, "#c08f14");
  box(cx - 18, 160, 36, y1 - 160, "#e0b02a");
  ctx.strokeStyle = "rgba(0, 0, 0, 0.4)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let y = 170; y < y1; y += 22) {
    ctx.moveTo(cx - 18, y);
    ctx.lineTo(cx + 18, y + 22);
  }
  ctx.stroke();
  box(cx - 34, y0 + 12, 68, 44, "#2d3a46");
  box(cx - 70, 250, CW, CH, "#2f5f8a");

}

function drawBeam(ctx: CanvasRenderingContext2D, L: Vec, a: number) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const g = ctx.createRadialGradient(L.x, L.y, 20, L.x, L.y, BEAM_LEN);
  g.addColorStop(0, "rgba(255, 240, 170, 0.3)");
  g.addColorStop(0.6, "rgba(255, 240, 170, 0.1)");
  g.addColorStop(1, "rgba(255, 240, 170, 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(L.x, L.y);
  ctx.arc(L.x, L.y, BEAM_LEN, a - BEAM_HALF, a + BEAM_HALF);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// миникарта: вода синим
export function drawPortMinimap(ctx: CanvasRenderingContext2D, p: PortLayout) {
  ctx.fillStyle = "#1f4a66";
  for (const o of p.water) ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.fillStyle = "#2f6a86";
  for (const o of p.shallow) ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.fillStyle = "#6a5a46";
  for (const o of [...p.piers, ...p.bridges]) ctx.fillRect(o.x, o.y, o.w, o.h);
}
