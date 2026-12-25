// Оформление комнат: территория за стенами, пол, мелочь под гусеницами, предметы у стен, свет.
// На игру не влияет, кроме мелочи, которую танки давят (engine.ts, crushRoomDecor).
import type { Decor, RoomMap } from "./rooms";

const TAU = Math.PI * 2;
const OUT = 900; // сколько рисуем за краем комнаты
const WALL = 34; // бетонный вал снаружи стальной стены

let dirt: CanvasPattern | null = null;

// грунт за стенами: темнее и грубее пола комнаты, бесшовная плитка
function dirtPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (dirt) return dirt;
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#1d2118";
  g.fillRect(0, 0, size, size);
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 140; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 2 + rnd() * 14;
    g.fillStyle = rnd() < 0.5 ? "rgba(40, 46, 32, 0.55)" : "rgba(12, 14, 10, 0.45)";
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        g.beginPath();
        g.arc(x + ox, y + oy, r, 0, TAU);
        g.fill();
      }
    }
  }
  dirt = ctx.createPattern(c, "repeat");
  return dirt;
}

// ---------- за стенами ----------

// x0, x1: видимая часть карты; лес за стенами чаще всего за краем экрана
export function drawRoomOutside(ctx: CanvasRenderingContext2D, map: RoomMap, time: number, x0 = -OUT, x1 = map.w + OUT) {
  const { w, h } = map;
  const pat = dirtPattern(ctx);
  ctx.fillStyle = pat ?? "#1d2118";
  ctx.fillRect(-OUT, -OUT, OUT, h + OUT * 2);
  ctx.fillRect(w, -OUT, OUT, h + OUT * 2);

  for (const d of map.room.decor) {
    if ((d.x > 0 && d.x < w) || d.x < x0 - 90 || d.x > x1 + 90) continue;
    if (d.kind === "container") drawContainerTop(ctx, d);
    else if (d.kind === "bunker") drawBunker(ctx, d);
    else if (d.kind === "tree") drawTree(ctx, d, time);
    else if (d.kind === "rubble") drawRubble(ctx, d);
    else if (d.kind === "wreck") drawWreck(ctx, d);
  }

  // бетонный вал вдоль стен: комната читается как огороженная площадка
  for (const x of [-WALL, w]) {
    ctx.fillStyle = "#3b3f3a";
    ctx.fillRect(x, -OUT, WALL, h + OUT * 2);
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(x + (x < 0 ? 0 : WALL - 6), -OUT, 6, h + OUT * 2);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    for (let y = Math.floor(-OUT / 120) * 120; y < h + OUT; y += 120) ctx.rect(x, y, WALL, 3);
    ctx.fill();
  }

  // снаружи темнее: взгляд держится на комнате
  ctx.fillStyle = "rgba(4, 6, 3, 0.42)";
  ctx.fillRect(-OUT, -OUT, OUT - WALL, h + OUT * 2);
  ctx.fillRect(w + WALL, -OUT, OUT - WALL, h + OUT * 2);
}

function drawContainerTop(ctx: CanvasRenderingContext2D, d: Decor) {
  const cols = ["#6e3a2c", "#2f4f63", "#5d6532", "#7a6a3a"];
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.rotate(d.a);
  const w = 64;
  const l = 136;
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(-w / 2 + 8, -l / 2 + 8, w, l);
  ctx.fillStyle = cols[Math.floor(d.s * cols.length)];
  ctx.fillRect(-w / 2, -l / 2, w, l);
  ctx.fillStyle = "rgba(0,0,0,0.18)";
  for (let y = -l / 2 + 8; y < l / 2 - 4; y += 10) ctx.fillRect(-w / 2 + 4, y, w - 8, 3);
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.lineWidth = 2;
  ctx.strokeRect(-w / 2, -l / 2, w, l);
  ctx.restore();
}

function drawBunker(ctx: CanvasRenderingContext2D, d: Decor) {
  const r = d.r;
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.arc(8, 8, r, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#4d524a";
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#5c6258";
  ctx.beginPath();
  ctx.arc(-r * 0.15, -r * 0.15, r * 0.72, 0, TAU);
  ctx.fill();
  // амбразура смотрит на комнату
  ctx.fillStyle = "#151812";
  const dir = d.x < 0 ? 1 : -1;
  ctx.fillRect(dir > 0 ? r * 0.45 : -r * 0.95, -5, r * 0.5, 10);
  ctx.restore();
}

function drawTree(ctx: CanvasRenderingContext2D, d: Decor, time: number) {
  const r = d.r;
  const sway = Math.sin(time * 0.8 + d.s * 10) * 1.5;
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.arc(d.x + 10, d.y + 10, r, 0, TAU);
  ctx.fill();
  const greens = ["#2c4426", "#33502b", "#3b5a31"];
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = greens[i];
    const k = 1 - i * 0.28;
    ctx.beginPath();
    ctx.arc(d.x + sway * i - i * 3, d.y - i * 3, r * k, 0, TAU);
    ctx.fill();
  }
}

function drawRubble(ctx: CanvasRenderingContext2D, d: Decor) {
  let s = Math.floor(d.s * 1e6) + 1;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.beginPath();
  ctx.ellipse(d.x + 6, d.y + 6, d.r, d.r * 0.7, d.a, 0, TAU);
  ctx.fill();
  for (let i = 0; i < 9; i++) {
    const a = rnd() * TAU;
    const rr = rnd() * d.r * 0.8;
    const sz = 6 + rnd() * 14;
    ctx.fillStyle = i % 3 ? "#4d5359" : "#5f6467";
    ctx.save();
    ctx.translate(d.x + Math.cos(a) * rr, d.y + Math.sin(a) * rr);
    ctx.rotate(rnd() * TAU);
    ctx.fillRect(-sz / 2, -sz * 0.35, sz, sz * 0.7);
    ctx.restore();
  }
}

function drawWreck(ctx: CanvasRenderingContext2D, d: Decor) {
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.rotate(d.a);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(-26, -20, 60, 48);
  ctx.fillStyle = "#151612";
  ctx.fillRect(-32, -26, 60, 10);
  ctx.fillRect(-32, 16, 60, 10);
  ctx.fillStyle = "#2a2b24";
  ctx.fillRect(-28, -18, 52, 36);
  ctx.fillStyle = "#1f201b";
  ctx.beginPath();
  ctx.arc(-2, 0, 13, 0, TAU);
  ctx.fill();
  ctx.fillRect(8, -3, 30, 6);
  ctx.restore();
}

// ---------- пол ----------

export function drawRoomFloor(ctx: CanvasRenderingContext2D, map: RoomMap) {
  for (const d of map.room.decor) {
    if (d.kind === "plate") {
      ctx.fillStyle = d.s < 0.5 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.07)";
      ctx.fillRect(d.x - d.r, d.y - d.r, d.r * 2, d.r * 2);
      ctx.strokeStyle = "rgba(0,0,0,0.16)";
      ctx.lineWidth = 2;
      ctx.strokeRect(d.x - d.r, d.y - d.r, d.r * 2, d.r * 2);
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        ctx.beginPath();
        ctx.arc(d.x + sx * (d.r - 7), d.y + sy * (d.r - 7), 2.2, 0, TAU);
        ctx.fill();
      }
    } else if (d.kind === "crater") {
      ctx.fillStyle = "rgba(10, 12, 7, 0.32)";
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(5, 6, 4, 0.35)";
      ctx.beginPath();
      ctx.arc(d.x + 2, d.y + 2, d.r * 0.55, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "rgba(120, 120, 90, 0.12)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r * 0.92, Math.PI * 1.05, Math.PI * 1.75);
      ctx.stroke();
    } else if (d.kind === "oil") {
      ctx.fillStyle = "rgba(6, 6, 8, 0.38)";
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, d.r, d.r * (0.55 + d.s * 0.3), d.a, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(90, 70, 140, 0.08)";
      ctx.beginPath();
      ctx.ellipse(d.x - d.r * 0.2, d.y - d.r * 0.15, d.r * 0.45, d.r * 0.22, d.a, 0, TAU);
      ctx.fill();
    } else if (d.kind === "crack") {
      ctx.strokeStyle = "rgba(8, 10, 6, 0.38)";
      ctx.lineWidth = 2;
      let x = d.x;
      let y = d.y;
      let a = d.a;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let i = 0; i < 5; i++) {
        a += Math.sin(d.s * 40 + i * 2.3) * 0.7;
        x += Math.cos(a) * d.r * 0.25;
        y += Math.sin(a) * d.r * 0.25;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else if (d.kind === "arrow") {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.a + Math.PI / 2);
      ctx.fillStyle = "rgba(214, 180, 80, 0.22)";
      for (let i = 0; i < 2; i++) {
        const oy = i * 30;
        ctx.beginPath();
        ctx.moveTo(-d.r, oy + 12);
        ctx.lineTo(0, oy - 12);
        ctx.lineTo(d.r, oy + 12);
        ctx.lineTo(d.r, oy + 24);
        ctx.lineTo(0, oy);
        ctx.lineTo(-d.r, oy + 24);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

// ---------- мелочь и предметы у стен ----------

export function drawRoomProps(ctx: CanvasRenderingContext2D, map: RoomMap) {
  for (const d of map.room.decor) {
    if (d.kind === "tire") drawTire(ctx, d);
    else if (d.kind === "bags") drawBags(ctx, d);
    else if (d.kind === "scrap") drawScrap(ctx, d);
    else if (d.kind === "wire") drawWire(ctx, d);
    else if (d.kind === "pallets") drawPallets(ctx, d);
    else if (d.kind === "lamp") drawLampPost(ctx, d);
  }
}

function drawTire(ctx: CanvasRenderingContext2D, d: Decor) {
  if (d.crushed) {
    ctx.fillStyle = "rgba(10,10,10,0.55)";
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, d.r * 1.3, d.r * 0.5, d.a, 0, TAU);
    ctx.fill();
    return;
  }
  ctx.strokeStyle = "#141414";
  ctx.lineWidth = d.r * 0.55;
  ctx.beginPath();
  ctx.arc(d.x, d.y, d.r * 0.72, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(d.x, d.y, d.r * 0.72, Math.PI, Math.PI * 1.6);
  ctx.stroke();
}

function drawBags(ctx: CanvasRenderingContext2D, d: Decor) {
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.rotate(d.a);
  const n = d.crushed ? 2 : 3;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = d.crushed ? "rgba(110, 98, 66, 0.5)" : i % 2 ? "#867650" : "#7a6b48";
    ctx.beginPath();
    ctx.ellipse((i - (n - 1) / 2) * 15, d.crushed ? i * 4 : 0, 9, d.crushed ? 4 : 6.5, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawScrap(ctx: CanvasRenderingContext2D, d: Decor) {
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.rotate(d.a);
  const k = d.crushed ? 0.6 : 1;
  ctx.fillStyle = d.crushed ? "rgba(70, 76, 82, 0.6)" : "#5a636c";
  ctx.beginPath();
  ctx.moveTo(-d.r, -d.r * 0.4 * k);
  ctx.lineTo(d.r * 0.4, -d.r * 0.7 * k);
  ctx.lineTo(d.r, d.r * 0.2 * k);
  ctx.lineTo(-d.r * 0.3, d.r * 0.6 * k);
  ctx.closePath();
  ctx.fill();
  if (!d.crushed) {
    ctx.fillStyle = "#7a5a3a";
    ctx.fillRect(-d.r * 0.3, -2, d.r * 0.9, 4);
  }
  ctx.restore();
}

function drawWire(ctx: CanvasRenderingContext2D, d: Decor) {
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.rotate(d.a);
  ctx.strokeStyle = "rgba(150, 150, 140, 0.55)";
  ctx.lineWidth = 1.4;
  for (let k = 0; k < 2; k++) {
    ctx.beginPath();
    for (let i = 0; i <= 10; i++) {
      const x = -d.r + (i / 10) * d.r * 2;
      const y = Math.sin(i * 2.1 + k * 1.6) * 5;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.fillStyle = "#3a3a34";
  for (const x of [-d.r + 4, d.r - 4]) ctx.fillRect(x - 2, -6, 4, 12);
  ctx.restore();
}

function drawPallets(ctx: CanvasRenderingContext2D, d: Decor) {
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.fillRect(-d.r + 5, -d.r + 5, d.r * 2, d.r * 2);
  ctx.fillStyle = "#7d6542";
  ctx.fillRect(-d.r, -d.r, d.r * 2, d.r * 2);
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  for (let i = -d.r + 6; i < d.r; i += 9) ctx.fillRect(-d.r, i, d.r * 2, 3);
  ctx.restore();
}

function drawLampPost(ctx: CanvasRenderingContext2D, d: Decor) {
  const dir = Math.cos(d.a);
  ctx.fillStyle = "#2b2e2a";
  ctx.fillRect(d.x - 5, d.y - 5, 10, 10);
  ctx.strokeStyle = "#383c37";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(d.x, d.y);
  ctx.lineTo(d.x + dir * 22, d.y);
  ctx.stroke();
  ctx.fillStyle = "#f1dc96";
  ctx.beginPath();
  ctx.arc(d.x + dir * 24, d.y, 4, 0, TAU);
  ctx.fill();
}

// ---------- свет и тени ----------

export function drawRoomLight(ctx: CanvasRenderingContext2D, map: RoomMap, time: number, walls: boolean) {
  const { w, h } = map;
  // тень от стен на пол; у арены она уже на полу
  const band = 70;
  for (const [x, a] of walls ? [[0, band], [w, w - band]] : []) {
    const g = ctx.createLinearGradient(x, 0, a, 0);
    g.addColorStop(0, "rgba(0,0,0,0.32)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(Math.min(x, a), 0, band, h);
  }

  // пятна света от фонарей
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const d of map.room.decor) {
    if (d.kind !== "lamp") continue;
    const cx = d.x + Math.cos(d.a) * 110;
    const flick = 0.92 + Math.sin(time * 9 + d.s * 30) * 0.03 + (Math.sin(time * 23 + d.s * 7) > 0.97 ? -0.15 : 0);
    const lg = ctx.createRadialGradient(cx, d.y, 10, cx, d.y, d.r);
    lg.addColorStop(0, `rgba(255, 214, 140, ${0.13 * flick})`);
    lg.addColorStop(0.5, `rgba(255, 200, 120, ${0.05 * flick})`);
    lg.addColorStop(1, "rgba(255, 200, 120, 0)");
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(cx, d.y, d.r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // дым над остовами за стенами
  for (const d of map.room.decor) {
    if (d.kind !== "wreck") continue;
    for (let i = 0; i < 5; i++) {
      const t = (time * 0.25 + i / 5 + d.s) % 1;
      const r = 10 + t * 34;
      ctx.fillStyle = `rgba(40, 40, 38, ${0.28 * (1 - t)})`;
      ctx.beginPath();
      ctx.arc(d.x + t * 30 + Math.sin(t * 6 + i) * 6, d.y - t * 110, r, 0, TAU);
      ctx.fill();
    }
  }
}

// ---------- тоннели рельса в боковых стенах ----------

export function drawRoomPortals(ctx: CanvasRenderingContext2D, map: RoomMap) {
  for (const d of map.room.decor) {
    if (d.kind !== "tunnel") continue;
    const dir = Math.cos(d.a); // 1: левая стена, тоннель уходит влево
    const half = d.r;
    ctx.save();
    ctx.translate(d.x, d.y);
    // тёмный зев
    ctx.fillStyle = "#0b0c0a";
    ctx.fillRect(dir > 0 ? -WALL - 10 : -2, -half, WALL + 12, half * 2);
    // бетонный портал с жёлто-чёрной окантовкой
    ctx.fillStyle = "#55595a";
    ctx.fillRect(dir > 0 ? -6 : -8, -half - 16, 14, 16);
    ctx.fillRect(dir > 0 ? -6 : -8, half, 14, 16);
    ctx.fillStyle = "#d9b44a";
    for (let i = 0; i < 3; i++) {
      ctx.fillRect(dir > 0 ? -6 : -8, -half - 16 + i * 6, 14, 3);
      ctx.fillRect(dir > 0 ? -6 : -8, half + 2 + i * 6, 14, 3);
    }
    // красный сигнал над входом
    ctx.fillStyle = "#e0473a";
    ctx.beginPath();
    ctx.arc(dir > 0 ? 12 : -12, -half - 8, 4, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}
