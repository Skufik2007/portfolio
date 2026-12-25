/**
 * Процедурная отрисовка объектов мира поверх запечённых чанков: ящики, бочки, мешки с песком,
 * камни, шкафчики, колонки, кроны деревьев, кусты, окна, сетка-рабица, рельсы, разметка, декор.
 * Все функции рисуют тайл 32×32 с левым верхним углом (x, y); случайность — детерминированная
 * по координатам тайла, поэтому соседние чанки рисуют общие края одинаково.
 */

export const TS = 32;

/** Детерминированный хэш тайла → 0..1. */
export function hash2(x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Генератор случайных чисел для тайла. */
export function tileRng(tx: number, ty: number, salt = 0): () => number {
  let i = 0;
  return () => hash2(tx, ty, salt * 131 + i++);
}

type Ctx = CanvasRenderingContext2D;

function rgba(r: number, g: number, b: number, a = 1): string {
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;
}

// ---------------------------------------------------------------- покрытия (оверлеи пола)

export function paintRoadLine(ctx: Ctx, x: number, y: number, horizontal: boolean, tx: number, ty: number): void {
  // прерывистая линия: штрих 3 м, пропуск 3 м
  const along = horizontal ? tx : ty;
  if (Math.floor(along / 3) % 2 === 1) return;
  ctx.fillStyle = 'rgba(214, 206, 170, 0.62)';
  const worn = hash2(tx, ty, 7);
  if (horizontal) ctx.fillRect(x, y + 14, TS, 4);
  else ctx.fillRect(x + 14, y, 4, TS);
  // потёртости
  ctx.fillStyle = 'rgba(40, 40, 40, 0.35)';
  for (let i = 0; i < 4; i++) {
    const k = hash2(tx, ty, 20 + i) * TS;
    if (horizontal) ctx.fillRect(x + k, y + 14 + worn * 3, 3, 2);
    else ctx.fillRect(x + 14 + worn * 3, y + k, 2, 3);
  }
}

export function paintRails(ctx: Ctx, x: number, y: number, horizontal: boolean): void {
  // шпалы
  const sleeper = 'rgba(58, 44, 32, 0.95)';
  for (let k = 3; k < TS; k += 11) {
    ctx.fillStyle = sleeper;
    if (horizontal) ctx.fillRect(x + k, y + 3, 6, TS - 6);
    else ctx.fillRect(x + 3, y + k, TS - 6, 6);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    if (horizontal) ctx.fillRect(x + k + 5, y + 3, 1, TS - 6);
    else ctx.fillRect(x + 3, y + k + 5, TS - 6, 1);
  }
  // рельсы: тень, тело, блик
  for (const off of [9, 21]) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    if (horizontal) ctx.fillRect(x, y + off + 1, TS, 3);
    else ctx.fillRect(x + off + 1, y, 3, TS);
    ctx.fillStyle = '#5b5750';
    if (horizontal) ctx.fillRect(x, y + off - 1, TS, 3);
    else ctx.fillRect(x + off - 1, y, 3, TS);
    ctx.fillStyle = 'rgba(200, 200, 205, 0.7)';
    if (horizontal) ctx.fillRect(x, y + off - 1, TS, 1);
    else ctx.fillRect(x + off - 1, y, 1, TS);
  }
}

export function paintLinoleum(ctx: Ctx, x: number, y: number, tx: number, ty: number): void {
  // крупная «шахматка» из плит 0,5 м с потёртостями
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 2; i++) {
      if ((tx * 2 + i + ty * 2 + j) % 2 === 0) continue;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
      ctx.fillRect(x + i * 16, y + j * 16, 16, 16);
    }
  ctx.strokeStyle = 'rgba(0,0,0,0.15)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, TS - 1, TS - 1);
}

// ---------------------------------------------------------------- декор

export function paintDecor(ctx: Ctx, key: string, x: number, y: number, tx: number, ty: number): void {
  const r = tileRng(tx, ty, 3);
  const cx = x + TS / 2;
  const cy = y + TS / 2;
  switch (key) {
    case 'oil':
    case 'stain_old': {
      const col = key === 'oil' ? [14, 14, 16] : [70, 36, 24];
      for (let i = 0; i < 4; i++) {
        const px = cx + (r() - 0.5) * 14;
        const py = cy + (r() - 0.5) * 14;
        const rad = 6 + r() * 10;
        const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
        g.addColorStop(0, rgba(col[0], col[1], col[2], 0.55));
        g.addColorStop(1, rgba(col[0], col[1], col[2], 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(px, py, rad, rad * (0.6 + r() * 0.4), r() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'debris': {
      for (let i = 0; i < 9; i++) {
        const s = 2 + r() * 5;
        const px = x + 3 + r() * (TS - 8);
        const py = y + 3 + r() * (TS - 8);
        const tone = 70 + r() * 70;
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(px + 1, py + 1, s, s * 0.8);
        ctx.fillStyle = rgba(tone, tone * 0.96, tone * 0.9);
        ctx.fillRect(px, py, s, s * 0.8);
      }
      break;
    }
    case 'hazard': {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, TS, TS);
      ctx.clip();
      for (let k = -TS; k < TS * 2; k += 10) {
        ctx.fillStyle = 'rgba(190, 158, 40, 0.75)';
        ctx.beginPath();
        ctx.moveTo(x + k, y);
        ctx.lineTo(x + k + 5, y);
        ctx.lineTo(x + k + 5 - TS, y + TS);
        ctx.lineTo(x + k - TS, y + TS);
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      for (let i = 0; i < 6; i++) ctx.fillRect(x + r() * TS, y + r() * TS, 3, 2);
      break;
    }
    case 'manhole': {
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.arc(cx + 1, cy + 1, 12, 0, Math.PI * 2);
      ctx.fill();
      const g = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, 12);
      g.addColorStop(0, '#5d5e60');
      g.addColorStop(1, '#2f3032');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1;
      for (let k = -8; k <= 8; k += 4) {
        ctx.beginPath();
        ctx.moveTo(cx - 8, cy + k);
        ctx.lineTo(cx + 8, cy + k);
        ctx.stroke();
      }
      break;
    }
    case 'grass_tuft': {
      paintGrassBlades(ctx, cx, cy, r, 14, 11);
      break;
    }
  }
}

function paintGrassBlades(ctx: Ctx, cx: number, cy: number, r: () => number, count: number, spread: number): void {
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * spread;
    const px = cx + Math.cos(a) * d;
    const py = cy + Math.sin(a) * d;
    const len = 4 + r() * 6;
    const ang = -Math.PI / 2 + (r() - 0.5) * 1.6;
    const g = 70 + r() * 50;
    ctx.strokeStyle = rgba(g * 0.7, g, g * 0.45, 0.85);
    ctx.lineWidth = 1 + r();
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------- объекты

export function paintCrate(ctx: Ctx, pattern: CanvasPattern, x: number, y: number, tx: number, ty: number): void {
  const inset = 2;
  const w = TS - inset * 2;
  ctx.fillStyle = pattern;
  ctx.fillRect(x + inset, y + inset, w, w);
  const tone = hash2(tx, ty, 5) * 0.12;
  ctx.fillStyle = `rgba(0,0,0,${0.05 + tone})`;
  ctx.fillRect(x + inset, y + inset, w, w);
  // рамка и диагональ
  ctx.strokeStyle = 'rgba(45, 30, 16, 0.9)';
  ctx.lineWidth = 3;
  ctx.strokeRect(x + inset + 1.5, y + inset + 1.5, w - 3, w - 3);
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  if (hash2(tx, ty, 6) < 0.5) {
    ctx.moveTo(x + inset + 3, y + inset + 3);
    ctx.lineTo(x + TS - inset - 3, y + TS - inset - 3);
  } else {
    ctx.moveTo(x + TS - inset - 3, y + inset + 3);
    ctx.lineTo(x + inset + 3, y + TS - inset - 3);
  }
  ctx.stroke();
  bevel(ctx, x + inset, y + inset, w, w, 0.22, 0.4);
}

export function paintBarrel(ctx: Ctx, x: number, y: number, tx: number, ty: number): void {
  const cx = x + TS / 2;
  const cy = y + TS / 2;
  const variant = hash2(tx, ty, 8);
  const base = variant < 0.4 ? [52, 82, 112] : variant < 0.75 ? [120, 58, 36] : [70, 88, 58];
  const g = ctx.createRadialGradient(cx - 4, cy - 5, 2, cx, cy, 13);
  g.addColorStop(0, rgba(base[0] * 1.5, base[1] * 1.5, base[2] * 1.5));
  g.addColorStop(1, rgba(base[0] * 0.6, base[1] * 0.6, base[2] * 0.6));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(20,20,20,0.7)';
  ctx.beginPath();
  ctx.arc(cx + 4, cy - 4, 2, 0, Math.PI * 2);
  ctx.fill();
  // ржавые пятна
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = 'rgba(110, 60, 30, 0.35)';
    ctx.beginPath();
    ctx.arc(cx + (hash2(tx, ty, 30 + i) - 0.5) * 16, cy + (hash2(tx, ty, 40 + i) - 0.5) * 16, 2 + hash2(tx, ty, 50 + i) * 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function paintLocker(ctx: Ctx, x: number, y: number): void {
  const g = ctx.createLinearGradient(x, y, x + TS, y + TS);
  g.addColorStop(0, '#7b878d');
  g.addColorStop(1, '#4b555a');
  ctx.fillStyle = g;
  ctx.fillRect(x + 2, y + 2, TS - 4, TS - 4);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let k = 7; k < TS - 6; k += 4) ctx.fillRect(x + 7, y + k, TS - 14, 1);
  ctx.fillRect(x + TS / 2, y + 3, 1, TS - 6);
  bevel(ctx, x + 2, y + 2, TS - 4, TS - 4, 0.25, 0.45);
}

export function paintPump(ctx: Ctx, x: number, y: number): void {
  ctx.fillStyle = '#8f2a20';
  ctx.fillRect(x + 6, y + 4, TS - 12, TS - 8);
  ctx.fillStyle = '#d8d2bd';
  ctx.fillRect(x + 6, y + 12, TS - 12, 5);
  ctx.fillStyle = '#1d1d1d';
  ctx.fillRect(x + 10, y + 6, TS - 20, 4);
  ctx.strokeStyle = '#161616';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + TS - 6, y + 20);
  ctx.quadraticCurveTo(x + TS, y + 26, x + TS - 8, y + TS - 3);
  ctx.stroke();
  bevel(ctx, x + 6, y + 4, TS - 12, TS - 8, 0.25, 0.45);
}

export function paintSandbags(ctx: Ctx, x: number, y: number, horizontal: boolean, tx: number, ty: number): void {
  const r = tileRng(tx, ty, 9);
  for (let i = 0; i < 3; i++) {
    const t = 5 + i * 11 + (r() - 0.5) * 2;
    const cxp = horizontal ? x + t : x + TS / 2 + (r() - 0.5) * 3;
    const cyp = horizontal ? y + TS / 2 + (r() - 0.5) * 3 : y + t;
    const g = ctx.createRadialGradient(cxp - 2, cyp - 3, 1, cxp, cyp, 10);
    g.addColorStop(0, '#b3a07a');
    g.addColorStop(1, '#6d5f43');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cxp, cyp, horizontal ? 7 : 12, horizontal ? 12 : 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,32,20,0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

export function paintRock(ctx: Ctx, pattern: CanvasPattern, x: number, y: number, tx: number, ty: number): void {
  const r = tileRng(tx, ty, 10);
  const cx = x + TS / 2;
  const cy = y + TS / 2;
  ctx.beginPath();
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rad = 12 + r() * 5;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = pattern;
  ctx.fill();
  const g = ctx.createLinearGradient(x, y, x + TS, y + TS);
  g.addColorStop(0, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

export function paintWindow(ctx: Ctx, x: number, y: number, horizontal: boolean): void {
  ctx.fillStyle = 'rgba(130, 170, 185, 0.55)';
  if (horizontal) ctx.fillRect(x, y + 10, TS, 12);
  else ctx.fillRect(x + 10, y, 12, TS);
  ctx.fillStyle = 'rgba(230, 245, 255, 0.35)';
  if (horizontal) ctx.fillRect(x + 4, y + 12, TS - 8, 2);
  else ctx.fillRect(x + 12, y + 4, 2, TS - 8);
  ctx.strokeStyle = 'rgba(40, 40, 40, 0.9)';
  ctx.lineWidth = 2;
  if (horizontal) ctx.strokeRect(x + 1, y + 10, TS - 2, 12);
  else ctx.strokeRect(x + 10, y + 1, 12, TS - 2);
}

export function paintChainFence(ctx: Ctx, x: number, y: number, horizontal: boolean, tx: number, ty: number): void {
  ctx.strokeStyle = 'rgba(165, 170, 172, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (horizontal) {
    for (let k = 0; k < TS; k += 4) {
      ctx.moveTo(x + k, y + 13);
      ctx.lineTo(x + k + 3, y + 19);
      ctx.moveTo(x + k + 3, y + 13);
      ctx.lineTo(x + k, y + 19);
    }
  } else {
    for (let k = 0; k < TS; k += 4) {
      ctx.moveTo(x + 13, y + k);
      ctx.lineTo(x + 19, y + k + 3);
      ctx.moveTo(x + 19, y + k);
      ctx.lineTo(x + 13, y + k + 3);
    }
  }
  ctx.stroke();
  if ((horizontal ? tx : ty) % 3 === 0) {
    ctx.fillStyle = '#6d7275';
    ctx.beginPath();
    ctx.arc(horizontal ? x + 2 : x + 16, horizontal ? y + 16 : y + 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Крона дерева: кластеры листвы, освещённые сверху-слева. */
export function paintCanopy(ctx: Ctx, cx: number, cy: number, radius: number, tx: number, ty: number): void {
  const r = tileRng(tx, ty, 12);
  const hue = r();
  const base = hue < 0.33 ? [50, 80, 38] : hue < 0.66 ? [58, 86, 40] : [70, 84, 42];
  const blobs = 7;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < blobs; i++) {
      const a = (i / blobs) * Math.PI * 2 + r() * 0.6;
      const d = pass === 0 ? radius * 0.45 : radius * 0.2 * r();
      const bx = cx + Math.cos(a) * d;
      const by = cy + Math.sin(a) * d;
      const br = radius * (pass === 0 ? 0.55 + r() * 0.2 : 0.42 + r() * 0.15);
      const k = pass === 0 ? 0.85 : 1.05;
      const g = ctx.createRadialGradient(bx - br * 0.35, by - br * 0.4, br * 0.1, bx, by, br);
      g.addColorStop(0, rgba(base[0] * 1.5 * k, base[1] * 1.45 * k, base[2] * 1.3 * k));
      g.addColorStop(0.7, rgba(base[0] * k, base[1] * k, base[2] * k));
      g.addColorStop(1, rgba(base[0] * 0.55, base[1] * 0.6, base[2] * 0.55, 0.9));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // мелкие блики листьев
  for (let i = 0; i < 18; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * radius * 0.85;
    ctx.fillStyle = rgba(base[0] * 1.9, base[1] * 1.8, base[2] * 1.5, 0.35);
    ctx.fillRect(cx + Math.cos(a) * d - (a > Math.PI ? 1 : 0), cy + Math.sin(a) * d, 2, 2);
  }
}

/** Текстура куста (рисуется один раз, затем используется спрайтами с покачиванием). */
export function paintBush(ctx: Ctx, size: number, seed: number): void {
  const r = tileRng(seed, 77, 13);
  const cx = size / 2;
  const cy = size / 2;
  const R = size * 0.42;
  const base = seed % 2 === 0 ? [46, 78, 36] : [58, 86, 42];
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * R * 0.5;
    const bx = cx + Math.cos(a) * d;
    const by = cy + Math.sin(a) * d;
    const br = R * (0.45 + r() * 0.2);
    const g = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.35, 1, bx, by, br);
    g.addColorStop(0, rgba(base[0] * 1.6, base[1] * 1.5, base[2] * 1.4, 0.95));
    g.addColorStop(0.75, rgba(base[0], base[1], base[2], 0.9));
    g.addColorStop(1, rgba(base[0] * 0.7, base[1] * 0.7, base[2] * 0.7, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }
  paintGrassBlades(ctx, cx, cy, r, 22, R * 0.8);
}

// ---------------------------------------------------------------- общие

/** Фаска: светлая кромка сверху-слева, тёмная снизу-справа. */
export function bevel(ctx: Ctx, x: number, y: number, w: number, h: number, light: number, dark: number, sides = { t: true, l: true, b: true, r: true }): void {
  ctx.fillStyle = `rgba(255,255,255,${light})`;
  if (sides.t) ctx.fillRect(x, y, w, 2);
  if (sides.l) ctx.fillRect(x, y, 2, h);
  ctx.fillStyle = `rgba(0,0,0,${dark})`;
  if (sides.b) ctx.fillRect(x, y + h - 2, w, 2);
  if (sides.r) ctx.fillRect(x + w - 2, y, 2, h);
}
