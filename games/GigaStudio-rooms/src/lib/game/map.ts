import { generatePortMap } from "./portmap";
import type { Obstacle, Vec, WorldMap } from "./types";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BORDER = 26;
// полуширина проёма в восточной стене арены «Молоха»: там уходят рельсы, по ним выезд в Порт
export const PORT_EXIT_HALF = 230;

function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  margin: number,
): boolean {
  return (
    a.x - margin < b.x + b.w &&
    a.x + a.w + margin > b.x &&
    a.y - margin < b.y + b.h &&
    a.y + a.h + margin > b.y
  );
}

function circleRectOverlap(
  cx: number,
  cy: number,
  r: number,
  rect: { x: number; y: number; w: number; h: number },
): boolean {
  const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}

// loc 2 — «Промзона»: железная дорога, опоры трансформаторов, отстойники, газовые баллоны
// wide — длинная арена «Молоха»: две карты в ширину, три рельса, без опор и отстойников
export function generateMap(seed: number, loc = 1, wide = false): WorldMap {
  if (loc === 3) return generatePortMap(seed);
  const rnd = mulberry32(seed);
  const w = wide ? 4800 : 2400;
  const h = 1800;
  const zone = loc === 2;

  const playerStart: Vec = wide ? { x: w - 420, y: h / 2 + 170 } : { x: 210, y: h - 210 };
  const spawns: Vec[] = [
    { x: 150, y: 150 },
    { x: w / 2, y: 140 },
    { x: w - 150, y: 150 },
    { x: 140, y: h * (zone ? 0.3 : 0.45) },
    { x: w - 140, y: h * (zone ? 0.68 : 0.45) },
    { x: w - 150, y: h - 150 },
  ];

  const keepout: { x: number; y: number; r: number }[] = [
    { x: playerStart.x, y: playerStart.y, r: 190 },
    ...spawns.map((s) => ({ x: s.x, y: s.y, r: 150 })),
  ];

  const rail = zone ? { y: wide ? h / 2 : Math.round(h * 0.5 + (rnd() - 0.5) * 260), h: 64 } : null;
  // на длинной арене пути трёх рельсов свободны
  const lanes = rail ? (wide ? [rail.y - 450, rail.y, rail.y + 450] : [rail.y]) : [];
  const onLane = (o: { y: number; h: number }, pad: number) => lanes.some((ly) => o.y < ly + 32 + pad && o.y + o.h > ly - 32 - pad);
  const pools: { x: number; y: number; r: number }[] = [];
  if (zone && !wide) {
    let tries = 0;
    while (pools.length < 4 && tries < 200) {
      tries++;
      const r = 70 + rnd() * 40;
      const x = 200 + rnd() * (w - 400);
      const y = 200 + rnd() * (h - 400);
      if (rail && Math.abs(y - rail.y) < r + rail.h) continue;
      if (keepout.some((k) => Math.hypot(k.x - x, k.y - y) < k.r + r + 40)) continue;
      if (pools.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + r + 120)) continue;
      pools.push({ x, y, r });
    }
    // в отстойниках препятствий нет
    for (const p of pools) keepout.push({ x: p.x, y: p.y, r: p.r - 10 });
  }

  const obstacles: Obstacle[] = [];

  const canPlace = (o: { x: number; y: number; w: number; h: number }) => {
    if (o.x < 70 || o.y < 70 || o.x + o.w > w - 70 || o.y + o.h > h - 70)
      return false;
    if (onLane(o, 30)) return false;
    for (const k of keepout) {
      if (circleRectOverlap(k.x, k.y, k.r + 26, o)) return false;
    }
    for (const ex of obstacles) {
      if (rectsOverlap(o, ex, 26)) return false;
    }
    return true;
  };

  const push = (
    x: number,
    y: number,
    bw: number,
    bh: number,
    kind: Obstacle["kind"],
    hp: number,
  ) => {
    obstacles.push({
      x,
      y,
      w: bw,
      h: bh,
      kind,
      hp,
      maxHp: hp,
      destroyed: false,
      shade: rnd(),
    });
  };

  // Стальные блоки и длинные стены
  let placed = 0;
  let guard = 0;
  while (placed < 17 && guard < 400) {
    guard++;
    const long = rnd() < 0.35;
    const bw = long ? 170 + rnd() * 160 : 46 + rnd() * 110;
    const bh = long ? 34 + rnd() * 22 : 46 + rnd() * 110;
    if (long && rnd() < 0.5) {
      const t = bw;
      // вертикальные длинные стены
      const o = { x: 90 + rnd() * (w - 200), y: 90 + rnd() * (h - 320), w: bh, h: t };
      if (!canPlace(o)) continue;
      push(o.x, o.y, o.w, o.h, "steel", Infinity);
    } else {
      const o = { x: 90 + rnd() * (w - 220), y: 90 + rnd() * (h - 220), w: bw, h: bh };
      if (!canPlace(o)) continue;
      push(o.x, o.y, o.w, o.h, "steel", Infinity);
    }
    placed++;
  }

  // Группы ящиков
  let clusters = 0;
  guard = 0;
  while (clusters < 11 && guard < 300) {
    guard++;
    const cw = 34;
    const cols = 1 + Math.floor(rnd() * 3);
    const rows = 1 + Math.floor(rnd() * 3);
    const gx = 90 + rnd() * (w - 240);
    const gy = 90 + rnd() * (h - 240);
    let ok = true;
    const cells: { x: number; y: number }[] = [];
    for (let c = 0; c < cols && ok; c++) {
      for (let r = 0; r < rows && ok; r++) {
        const cell = { x: gx + c * (cw + 6), y: gy + r * (cw + 6), w: cw, h: cw };
        if (!canPlace(cell)) ok = false;
        else cells.push(cell);
      }
    }
    if (!ok || cells.length === 0) continue;
    for (const cell of cells) push(cell.x, cell.y, cw, cw, "crate", 30);
    clusters++;
  }

  // Одиночные ящики
  for (let i = 0; i < 8; i++) {
    const o = { x: 90 + rnd() * (w - 200), y: 90 + rnd() * (h - 200), w: 34, h: 34 };
    if (canPlace(o)) push(o.x, o.y, o.w, o.h, "crate", 30);
  }

  // Бочки (взрываются)
  let barrels = 0;
  guard = 0;
  while (barrels < 13 && guard < 300) {
    guard++;
    const s = 28;
    const o = { x: 80 + rnd() * (w - 190), y: 80 + rnd() * (h - 190), w: s, h: s };
    // бочки можно ставить ближе к укрытиям — проверяем с меньшим отступом
    if (o.x < 70 || o.y < 70 || o.x + o.w > w - 70 || o.y + o.h > h - 70) continue;
    let blocked = onLane(o, 20);
    for (const k of keepout) {
      if (circleRectOverlap(k.x, k.y, k.r + 20, o)) blocked = true;
    }
    if (!blocked) {
      for (const ex of obstacles) {
        if (rectsOverlap(o, ex, 16)) blocked = true;
      }
    }
    if (blocked) continue;
    // в Промзоне часть бочек — газовые баллоны
    push(o.x, o.y, o.w, o.h, zone && barrels % 2 === 0 ? "gas" : "barrel", 1);
    barrels++;
  }

  // опоры трансформаторов: пары на 260-380 px, между ними бьёт дуга
  const pylons: { a: Obstacle; b: Obstacle }[] = [];
  guard = 0;
  while (zone && !wide && pylons.length < 3 && guard < 400) {
    guard++;
    const s = 26;
    const len = 260 + rnd() * 120;
    const vert = rnd() < 0.5;
    const ax = 120 + rnd() * (w - 240 - (vert ? 0 : len));
    const ay = 120 + rnd() * (h - 240 - (vert ? len : 0));
    const a = { x: ax, y: ay, w: s, h: s };
    const b = { x: vert ? ax : ax + len, y: vert ? ay + len : ay, w: s, h: s };
    if (!canPlace(a) || !canPlace(b)) continue;
    // линия дуги не пересекает железную дорогу
    if (rail && vert && ay < rail.y && ay + len > rail.y) continue;
    push(a.x, a.y, s, s, "pylon", 300);
    const pa = obstacles[obstacles.length - 1];
    push(b.x, b.y, s, s, "pylon", 300);
    pylons.push({ a: pa, b: obstacles[obstacles.length - 1] });
  }

  // Рамка мира
  push(0, 0, w, BORDER, "steel", Infinity);
  push(0, h - BORDER, w, BORDER, "steel", Infinity);
  push(0, 0, BORDER, h, "steel", Infinity);
  if (wide && rail) {
    // «Молох» въехал по рельсам с востока и снёс стену: проём остаётся
    push(w - BORDER, 0, BORDER, rail.y - PORT_EXIT_HALF, "steel", Infinity);
    push(w - BORDER, rail.y + PORT_EXIT_HALF, BORDER, h - rail.y - PORT_EXIT_HALF, "steel", Infinity);
  } else push(w - BORDER, 0, BORDER, h, "steel", Infinity);

  return { w, h, obstacles, spawns, playerStart, loc, rail, pylons, pools };
}
