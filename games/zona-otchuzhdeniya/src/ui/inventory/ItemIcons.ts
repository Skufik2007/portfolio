/**
 * Процедурные иконки предметов (canvas → dataURL, кэш по id+повороту).
 * Холст — программный (willReadFrequently): не зависит от видеокарты и не теряется при её сбросе.
 * Пустой результат (браузер не отдал картинку) не кэшируется — иконка перерисуется при следующем показе.
 * Замена на нарисованные иконки: достаточно положить PNG и вернуть его URL из iconUrl().
 */
import { items } from '../../config/GameData';
import type { ItemDef, ItemInstance } from '../../systems/inventory/Item';

const cache = new Map<string, string>();
/** Прозрачный пиксель — пока иконка не нарисовалась. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
/** Размер клетки инвентаря (px). Подстраивается под размер окна — fitCellSize(). */
export let CELL = 44;
export const MAX_CELL = 44;
/** Событие окна: размер клетки изменился — открытый инвентарь нужно перерисовать. */
export const CELL_SIZE_EVENT = 'zona:cellsize';
export const MIN_CELL = 30;
/** Разрешение отрисовки иконок (px на клетку): одно для любого размера клетки, картинка масштабируется. */
const ICON_CELL = 44;

/**
 * Размер клетки, при котором инвентарь рейда помещается в окно без прокрутки.
 * По высоте: 5 рядов слотов (10 клеток) + панель здоровья под ними + заголовки и отступы
 * (на экранах до 760 px в высоту отступы и панель здоровья компактнее — см. styles.css).
 * По ширине — вкладка «Персонаж» в убежище, самая широкая: слоты (8 клеток) + сетки (~6)
 * + тайник (10) + правая колонка (300 px) + отступы.
 */
export function cellFor(width: number, height: number): number {
  const byH = Math.floor((height - (height <= 760 ? 305 : 366)) / 10);
  const byW = Math.floor((width - 500) / 24);
  return Math.max(MIN_CELL, Math.min(MAX_CELL, byH, byW));
}

/** Подобрать размер клетки под окно; true — если он изменился (интерфейс надо перерисовать). */
export function fitCellSize(width = window.innerWidth, height = window.innerHeight): boolean {
  const c = cellFor(width, height);
  document.documentElement.style.setProperty('--cell', `${c}px`);
  if (c === CELL) return false;
  CELL = c;
  return true;
}

function shade(hex: string, k: number): string {
  const h = hex.replace('#', '');
  const r = Math.min(255, Math.round(parseInt(h.slice(0, 2), 16) * k));
  const g = Math.min(255, Math.round(parseInt(h.slice(2, 4), 16) * k));
  const b = Math.min(255, Math.round(parseInt(h.slice(4, 6), 16) * k));
  return `rgb(${r},${g},${b})`;
}

type Ctx = CanvasRenderingContext2D;

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string, stroke = 'rgba(0,0,0,0.5)'): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/**
 * Что стоит на оружии. undefined — слота у оружия нет (деталь встроенная, рисуется всегда),
 * null — слот пуст (детали не видно: оружие без приклада выглядит без приклада).
 */
export interface WeaponParts {
  stock?: string | null;
  handguard?: string | null;
  muzzle?: string | null;
  scope?: string | null;
  grip?: string | null;
  tactical?: string | null;
  /** Вставлен ли отъёмный магазин. */
  mag: boolean;
}

const WOOD = '#7a5230';
const POLYMER = '#2a2c2a';
const METAL = '#1d1d1d';

function modDef(id: string): ItemDef | null {
  return items().has(id) ? items().get(id) : null;
}

function poly(ctx: Ctx, fill: string, pts: Array<[number, number]>): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

function drawStock(ctx: Ctx, X: (k: number) => number, y: number, t: number, id: string | null | undefined, c: string): void {
  if (id === null) {
    // Приклада нет — только узел крепления на торце коробки
    rr(ctx, X(0.19), y - t * 0.55, X(0.035), t * 0.9, 1, METAL);
    return;
  }
  const kind = id ?? 'builtin';
  if (kind.includes('fold')) {
    // складной — рамка
    ctx.strokeStyle = '#5a5e56';
    ctx.lineWidth = Math.max(2, t * 0.32);
    ctx.beginPath();
    ctx.moveTo(X(0.23), y - t * 0.45);
    ctx.lineTo(X(0.04), y - t * 0.5);
    ctx.lineTo(X(0.04), y + t * 1.3);
    ctx.lineTo(X(0.23), y + t * 0.7);
    ctx.stroke();
    return;
  }
  if (kind === 'builtin' || kind.includes('wood')) {
    const fill = kind === 'builtin' ? shade(c, 0.9) : WOOD;
    poly(ctx, fill, [
      [X(0.02), y - t * 0.6],
      [X(0.24), y - t * 0.5],
      [X(0.24), y + t * 0.9],
      [X(0.02), y + t * 1.6],
    ]);
    rr(ctx, X(0.01), y - t * 0.65, X(0.025), t * 2.3, 1, '#2a1c10');
    return;
  }
  // полимерный/телескопический: трубка + приклад
  rr(ctx, X(0.1), y - t * 0.45, X(0.14), t * 0.55, 1, METAL);
  const tall = kind.includes('prs') ? 1.8 : 1.4;
  poly(ctx, POLYMER, [
    [X(0.02), y - t * 0.7],
    [X(0.13), y - t * 0.6],
    [X(0.13), y + t * 0.6],
    [X(0.02), y + t * tall],
  ]);
}

function drawMuzzle(ctx: Ctx, X: (k: number) => number, W: number, y: number, t: number, id: string | null | undefined): void {
  if (!id) return;
  const def = modDef(id);
  if (def?.mod?.suppressor) {
    rr(ctx, X(0.93), y - t * 0.55, W * 0.99 - X(0.93), t * 1.1, 3, '#181818');
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(X(0.95), y - t * 0.4, W * 0.97 - X(0.95), Math.max(1, t * 0.15));
    return;
  }
  rr(ctx, X(0.91), y - t * 0.5, X(0.08), t * 1.0, 1, '#262626');
  ctx.fillStyle = '#0c0c0c';
  const n = id.includes('comp') ? 2 : 3;
  for (let i = 0; i < n; i++) ctx.fillRect(X(0.925 + i * 0.02), y - t * 0.35, Math.max(1, X(0.006)), t * 0.7);
}

function drawScope(ctx: Ctx, X: (k: number) => number, y: number, t: number, H: number, id: string | null | undefined): void {
  if (!id) return;
  const top = y - t;
  const room = Math.max(4, top - H * 0.04);
  if (id.includes('dot') || id.includes('holo')) {
    const hh = Math.min(room, t * 0.9);
    rr(ctx, X(0.36), top - hh, X(id.includes('holo') ? 0.12 : 0.08), hh, 2, '#202220');
    ctx.fillStyle = id.includes('holo') ? '#60a0ff' : '#ff4040';
    ctx.fillRect(X(0.39), top - hh * 0.6, 2, 2);
    return;
  }
  // оптика: труба с раструбами
  const long = id.includes('8x');
  const hh = Math.min(room, t * 0.8);
  rr(ctx, X(0.3), top - hh * 0.75, X(long ? 0.36 : 0.28), hh * 0.5, 2, '#1a1a1a');
  rr(ctx, X(0.28), top - hh, X(0.06), hh, 2, '#222');
  rr(ctx, X(long ? 0.6 : 0.52), top - hh, X(0.07), hh, 2, '#222');
  rr(ctx, X(0.42), top - hh * 0.3, X(0.03), hh * 0.3, 1, METAL);
}

function drawHandguard(ctx: Ctx, X: (k: number) => number, y: number, t: number, id: string | null | undefined, c: string): void {
  if (id === null) {
    // цевья нет — видна газовая трубка над стволом
    rr(ctx, X(0.55), y - t * 0.8, X(0.2), t * 0.3, 1, '#3a3a3a');
    return;
  }
  if (id === undefined) {
    rr(ctx, X(0.55), y - t * 0.8, X(0.2), t * 1.3, 2, shade(c, 0.85));
    return;
  }
  const fill = id.includes('wood') ? WOOD : id.includes('std') ? '#34362f' : POLYMER;
  rr(ctx, X(0.55), y - t * 0.8, X(0.2), t * 1.3, 2, fill);
  if (!id.includes('wood') && !id.includes('std')) {
    ctx.fillStyle = '#111';
    for (let k = 0.565; k < 0.74; k += 0.025) ctx.fillRect(X(k), y - t * 0.95, Math.max(1, X(0.01)), t * 0.18);
  }
}

function drawGrip(ctx: Ctx, X: (k: number) => number, y: number, t: number, H: number, id: string | null | undefined): void {
  if (!id) return;
  const bottom = Math.min(H * 0.95, y + t * 0.5 + H * 0.3);
  if (id.includes('angle')) {
    poly(ctx, POLYMER, [
      [X(0.6), y + t * 0.5],
      [X(0.7), y + t * 0.5],
      [X(0.64), bottom],
    ]);
    return;
  }
  rr(ctx, X(0.64), y + t * 0.5, X(0.035), bottom - (y + t * 0.5), 2, POLYMER);
}

function drawTactical(ctx: Ctx, X: (k: number) => number, y: number, t: number, id: string | null | undefined, pistol: boolean): void {
  if (!id) return;
  const def = modDef(id);
  const x0 = pistol ? X(0.62) : X(0.69);
  const w = pistol ? X(0.18) : X(0.07);
  const yy = pistol ? y + t * 0.35 : y - t * 0.1;
  rr(ctx, x0, yy, w, t * 0.55, 1, '#1c1c1c');
  if (def?.mod?.flashlight) {
    ctx.fillStyle = '#f0e8b0';
    ctx.fillRect(x0 + w - 2, yy + 1, 2, t * 0.55 - 2);
  }
  if (def?.mod?.laser) {
    ctx.fillStyle = '#ff3030';
    ctx.fillRect(x0 + 1, yy + t * 0.2, 2, 2);
  }
}

function drawWeapon(ctx: Ctx, W: number, H: number, def: ItemDef, parts: WeaponParts): void {
  const c = def.color ?? '#3a3a3a';
  const cls = def.weapon?.class;
  const y = H / 2;
  const t = Math.max(6, H * 0.16);
  const supp = !!(parts.muzzle && modDef(parts.muzzle)?.mod?.suppressor);
  if (cls === 'launcher') {
    // труба гранатомёта: корпус, прицел сверху, рукоять снизу, раструб сзади
    const X = (k: number) => k * W;
    rr(ctx, X(0.04), y - t * 0.8, X(0.92), t * 1.6, 3, shade(c, 1.1));
    rr(ctx, X(0.0), y - t, X(0.1), t * 2, 2, shade(c, 0.8));
    rr(ctx, X(0.36), y - t * 2.1, X(0.16), t * 1.2, 2, '#23261f');
    ctx.fillStyle = '#6a8ab0';
    ctx.fillRect(X(0.48), y - t * 1.9, Math.max(2, X(0.02)), t * 0.6);
    poly(ctx, '#222', [
      [X(0.42), y + t * 0.8],
      [X(0.48), y + t * 0.8],
      [X(0.46), H * 0.95],
      [X(0.4), H * 0.95],
    ]);
    return;
  }
  if (cls === 'pistol') {
    // С глушителем корпус короче, глушитель — в оставшемся месте
    const L = supp ? W * 0.76 : W;
    const X = (k: number) => k * L;
    rr(ctx, X(0.12), y - t, X(0.78), t * 1.3, 2, shade(c, 1.1));
    poly(ctx, shade(c, 0.8), [
      [X(0.2), y + t * 0.3],
      [X(0.42), y + t * 0.3],
      [X(0.36), H * 0.9],
      [X(0.18), H * 0.9],
    ]);
    if (supp) rr(ctx, X(0.88), y - t * 0.8, W * 0.99 - X(0.88), t * 0.95, 3, '#181818');
    drawTactical(ctx, X, y, t, parts.tactical, true);
    return;
  }
  const L = supp ? W * 0.84 : W;
  const X = (k: number) => k * L;
  drawStock(ctx, X, y, t, parts.stock, c);
  // ствол (под цевьём и дульным устройством)
  rr(ctx, X(0.62), y - t * 0.45, (supp ? X(0.95) : X(0.98)) - X(0.62), t * 0.7, 1, METAL);
  if (cls === 'shotgun') rr(ctx, X(0.62), y + t * 0.3, X(0.28), t * 0.5, 1, '#2a2a2a');
  // ствольная коробка
  rr(ctx, X(0.22), y - t, X(0.42), t * 1.6, 2, shade(c, 1.15));
  drawHandguard(ctx, X, y, t, parts.handguard, c);
  drawMuzzle(ctx, X, W, y, t, parts.muzzle);
  // пистолетная рукоять
  poly(ctx, '#222', [
    [X(0.3), y + t * 0.6],
    [X(0.36), y + t * 0.6],
    [X(0.33), H * 0.9],
    [X(0.27), H * 0.9],
  ]);
  if (parts.mag) {
    poly(ctx, '#2a2a2a', [
      [X(0.43), y + t * 0.6],
      [X(0.5), y + t * 0.6],
      [X(0.53), H * 0.92],
      [X(0.46), H * 0.92],
    ]);
  } else if (!def.weapon?.internalMag) {
    // пустая шахта магазина
    rr(ctx, X(0.43), y + t * 0.55, X(0.07), t * 0.2, 1, '#111');
  }
  drawGrip(ctx, X, y, t, H, parts.grip);
  drawTactical(ctx, X, y, t, parts.tactical, false);
  drawScope(ctx, X, y, t, H, parts.scope);
}

/** Какие детали стоят на экземпляре оружия (или штатный комплект, если экземпляра нет). */
export function weaponParts(def: ItemDef, item?: ItemInstance): WeaponParts {
  const w = def.weapon;
  const out: WeaponParts = { mag: false };
  if (!w) return out;
  const keys = ['stock', 'handguard', 'muzzle', 'scope', 'grip', 'tactical'] as const;
  for (const k of keys) {
    if (!(k in w.slots)) continue;
    out[k] = item ? (item.mods?.[k]?.id ?? null) : (w.defaultMods?.[k] ?? null);
  }
  out.mag = !w.internalMag && (item ? !!item.mag : true);
  return out;
}

function partsKey(p: WeaponParts): string {
  return `${p.stock}|${p.handguard}|${p.muzzle}|${p.scope}|${p.grip}|${p.tactical}|${p.mag ? 1 : 0}`;
}

/** Цвет корпуса магазина по калибру (бакелит АК, сталь, полимер, «прозрачный» G36). */
function magColor(def: ItemDef): string {
  const cal = def.magazine?.caliber ?? '';
  if (def.id.includes('g36')) return '#56666a';
  if (def.id.includes('aa12')) return '#3d4434';
  if (cal === '5.45x39') return '#4a2f2a';
  if (cal === '7.62x39') return '#7a4520';
  if (cal === '5.56x45') return '#2c2c2c';
  if (cal === '.366') return '#4a4036';
  return '#3c3f43';
}

/**
 * Магазины различаются: формой (изогнутый АК/ШВ, прямой пистолетный/ПП, коробчатый, барабан,
 * сдвоенный барабан), цветом по калибру и длиной по ёмкости.
 */
function drawMagazine(ctx: Ctx, W: number, H: number, def: ItemDef): void {
  const col = magColor(def);
  const cal = def.magazine?.caliber ?? '';
  const cap = def.magazine?.capacity ?? 30;
  const cx = W / 2;
  const m = Math.min(W, H);
  const brass = '#c9a24a';
  if (cap >= 50 && (def.id.includes('100') || def.id.includes('aa12') || def.id.includes('mp5'))) {
    // барабан — единый корпус: горловина врастает в тело, барабаны — часть тела.
    // Сдвоенный (C-Mag, MP5-50) в высокой иконке — барабаны друг под другом, в широкой — рядом.
    const twin = def.id.includes('100') || def.id.includes('mp5');
    const tall = H >= W * 1.3;
    const drum = (x: number, y: number, r: number) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = shade(col, 1.35);
      ctx.beginPath();
      ctx.arc(x, y, r * 0.32, 0, Math.PI * 2);
      ctx.fill();
    };
    let centers: Array<[number, number]>;
    let r: number;
    let bodyTop: number;
    if (twin && tall) {
      r = Math.min(W * 0.36, H * 0.17);
      centers = [[cx, H * 0.5], [cx, H * 0.97 - r]];
      bodyTop = H * 0.26;
      rr(ctx, cx - r * 0.75, bodyTop, r * 1.5, centers[1][1] - bodyTop, 3, shade(col, 0.85));
    } else if (twin) {
      r = Math.min(W * 0.22, H * 0.3);
      centers = [[cx - r * 1.05, H * 0.95 - r], [cx + r * 1.05, H * 0.95 - r]];
      bodyTop = centers[0][1] - r * 0.6;
      rr(ctx, cx - r * 1.05, bodyTop, r * 2.1, r * 1.2, 3, shade(col, 0.85));
    } else {
      r = Math.min(W, H) * 0.36;
      centers = [[cx, H * 0.96 - r]];
      bodyTop = centers[0][1] - r;
    }
    // горловина до самого тела
    const tw = m * 0.26;
    rr(ctx, cx - tw / 2, H * 0.05, tw, bodyTop - H * 0.05 + r * 0.3, 2, shade(col, 0.8));
    ctx.fillStyle = brass;
    ctx.fillRect(cx - tw * 0.3, H * 0.03, tw * 0.6, H * 0.05);
    for (const [x, y] of centers) drum(x, y, r);
    return;
  }
  const curved = cal === '5.45x39' || cal === '7.62x39' || (cal === '5.56x45' && !def.id.includes('g36'));
  const top = H * 0.08;
  const bottom = H * (cap <= 10 ? 0.7 : cap <= 20 ? 0.85 : 0.94);
  const w0 = m * (cal === '12x70' ? 0.5 : cal === '9x19' ? 0.26 : 0.32);
  ctx.fillStyle = col;
  ctx.beginPath();
  if (curved) {
    // изогнутый «рожок»: тем сильнее, чем длиннее
    const bend = m * (cap >= 40 ? 0.34 : 0.24);
    ctx.moveTo(cx - w0 / 2, top);
    ctx.lineTo(cx + w0 / 2, top);
    ctx.quadraticCurveTo(cx + w0 / 2 + bend * 0.6, (top + bottom) / 2, cx + w0 / 2 + bend, bottom);
    ctx.lineTo(cx - w0 / 2 + bend, bottom);
    ctx.quadraticCurveTo(cx - w0 / 2 + bend * 0.6, (top + bottom) / 2, cx - w0 / 2, top);
  } else ctx.roundRect(cx - w0 / 2, top, w0, bottom - top, 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.stroke();
  // рёбра жёсткости у АК, окошко у G36, пятка у пистолетных
  if (cal === '5.45x39' || cal === '7.62x39') {
    ctx.strokeStyle = shade(col, 1.4);
    ctx.lineWidth = 1;
    for (let k = 0.3; k < 0.8; k += 0.18) {
      ctx.beginPath();
      ctx.moveTo(cx - w0 * 0.3 + (k - 0.2) * m * 0.3, top + (bottom - top) * k);
      ctx.lineTo(cx + w0 * 0.3 + (k - 0.2) * m * 0.3, top + (bottom - top) * k);
      ctx.stroke();
    }
  }
  if (def.id.includes('g36')) rr(ctx, cx - w0 * 0.18, top + (bottom - top) * 0.25, w0 * 0.36, (bottom - top) * 0.5, 1, 'rgba(200,170,90,0.45)', 'rgba(0,0,0,0)');
  if (cal === '9x19' && cap <= 20) rr(ctx, cx - w0 * 0.65, bottom - H * 0.05, w0 * 1.3, H * 0.07, 1, '#2a2a2a');
  // верхний патрон
  ctx.fillStyle = brass;
  ctx.fillRect(cx - w0 * 0.3, H * 0.03, w0 * 0.6, H * 0.06);
}

/** Приклады: деревянный, складная рамка, телескопический, прецизионный, выдвижной MP5, ложа. */
function drawStockIcon(ctx: Ctx, W: number, H: number, id: string): void {
  const cy = H / 2;
  const m = Math.min(W, H);
  if (id.includes('vb_')) {
    // ложа «Филина» — длинная, с шейкой
    const fill = id.includes('wood') ? WOOD : '#3b3f36';
    poly(ctx, fill, [
      [W * 0.04, cy - m * 0.3],
      [W * 0.45, cy - m * 0.12],
      [W * 0.97, cy - m * 0.1],
      [W * 0.97, cy + m * 0.12],
      [W * 0.5, cy + m * 0.16],
      [W * 0.3, cy + m * 0.38],
      [W * 0.04, cy + m * 0.38],
    ]);
    return;
  }
  if (id.includes('wood')) {
    poly(ctx, id.includes('sg') ? '#8a5a2e' : WOOD, [
      [W * 0.06, cy - m * 0.34],
      [W * 0.94, cy - m * 0.14],
      [W * 0.94, cy + m * 0.12],
      [W * 0.06, cy + m * 0.4],
    ]);
    ctx.fillStyle = '#1e1e1e';
    ctx.fillRect(W * 0.04, cy - m * 0.34, W * 0.05, m * 0.74);
    return;
  }
  if (id.includes('fold')) {
    // складная рамка (G36 — сплошной скелет с окном)
    const col = id.includes('g36') ? '#30332e' : '#5a5e56';
    if (id.includes('g36')) {
      poly(ctx, col, [
        [W * 0.06, cy - m * 0.34],
        [W * 0.94, cy - m * 0.16],
        [W * 0.94, cy + m * 0.16],
        [W * 0.06, cy + m * 0.38],
      ]);
      rr(ctx, W * 0.28, cy - m * 0.12, W * 0.42, m * 0.24, 4, '#121212', 'rgba(0,0,0,0)');
      return;
    }
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(2, m * 0.1);
    ctx.beginPath();
    ctx.moveTo(W * 0.92, cy - m * 0.18);
    ctx.lineTo(W * 0.1, cy - m * 0.26);
    ctx.lineTo(W * 0.1, cy + m * 0.32);
    ctx.lineTo(W * 0.92, cy + m * 0.12);
    ctx.stroke();
    return;
  }
  if (id.includes('mp5_a3')) {
    // выдвижной: две штанги и затыльник
    ctx.fillStyle = '#4a4d48';
    ctx.fillRect(W * 0.15, cy - m * 0.16, W * 0.78, m * 0.08);
    ctx.fillRect(W * 0.15, cy + m * 0.1, W * 0.78, m * 0.08);
    rr(ctx, W * 0.06, cy - m * 0.34, W * 0.12, m * 0.7, 3, '#262626');
    return;
  }
  // полимерные: телескоп (труба + приклад), тактический (песочный), прецизионный (щека), MP5 A2
  const fill = id.includes('ak_tac') ? '#7a6a4a' : id.includes('prs') ? '#3a3e44' : id.includes('mp5') ? '#232323' : POLYMER;
  rr(ctx, W * 0.55, cy - m * 0.12, W * 0.42, m * 0.22, 3, '#454845');
  poly(ctx, fill, [
    [W * 0.05, cy - m * 0.34],
    [W * 0.6, cy - m * 0.2],
    [W * 0.6, cy + m * 0.2],
    [W * 0.05, cy + m * 0.4],
  ]);
  if (id.includes('prs')) rr(ctx, W * 0.15, cy - m * 0.46, W * 0.35, m * 0.14, 3, '#55595f');
  if (id.includes('tele')) for (let k = 0.62; k < 0.95; k += 0.08) ctx.fillRect(W * k, cy - m * 0.12, 2, m * 0.22);
  rr(ctx, W * 0.03, cy - m * 0.36, W * 0.06, m * 0.78, 2, '#141414');
}

/** Цевья: деревянное, с планками, тактическое песочное, стандартное, модульное M-LOK. */
function drawHandguardIcon(ctx: Ctx, W: number, H: number, id: string): void {
  const cy = H / 2;
  const m = Math.min(W, H);
  const x = W * 0.06;
  const w = W * 0.88;
  const h0 = m * 0.46;
  if (id.includes('wood')) {
    rr(ctx, x, cy - h0 / 2, w, h0, 6, WOOD);
    ctx.strokeStyle = '#5a3a20';
    ctx.lineWidth = 1.5;
    for (let k = 0.2; k < 0.9; k += 0.14) {
      ctx.beginPath();
      ctx.moveTo(x + w * k, cy - h0 * 0.35);
      ctx.lineTo(x + w * k, cy + h0 * 0.35);
      ctx.stroke();
    }
    return;
  }
  if (id.includes('rail')) {
    rr(ctx, x, cy - h0 / 2, w, h0, 2, '#3a3c3a');
    ctx.fillStyle = '#1a1a1a';
    for (let k = 0.04; k < 0.98; k += 0.06) {
      ctx.fillRect(x + w * k, cy - h0 / 2 - 2, w * 0.03, 3);
      ctx.fillRect(x + w * k, cy + h0 / 2 - 1, w * 0.03, 3);
    }
    return;
  }
  if (id.includes('tac')) {
    rr(ctx, x, cy - h0 / 2, w, h0, 4, '#8a7a55');
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let k = 0.15; k < 0.9; k += 0.12) ctx.fillRect(x + w * k, cy - h0 * 0.3, w * 0.05, h0 * 0.6);
    return;
  }
  if (id.includes('mlok')) {
    rr(ctx, x, cy - h0 * 0.42, w, h0 * 0.84, 3, '#2e3133');
    ctx.fillStyle = '#0e0e0e';
    for (let k = 0.08; k < 0.9; k += 0.16) rr(ctx, x + w * k, cy - h0 * 0.12, w * 0.1, h0 * 0.24, 2, '#0e0e0e', 'rgba(0,0,0,0)');
    return;
  }
  // стандартное: круглое ребристое
  rr(ctx, x, cy - h0 / 2, w, h0, h0 / 2, '#34362f');
  ctx.strokeStyle = '#1b1c18';
  ctx.lineWidth = 1;
  for (let k = 0.1; k < 0.95; k += 0.06) {
    ctx.beginPath();
    ctx.moveTo(x + w * k, cy - h0 * 0.4);
    ctx.lineTo(x + w * k, cy + h0 * 0.4);
    ctx.stroke();
  }
}

function drawByCategory(ctx: Ctx, W: number, H: number, def: ItemDef): void {
  const c = def.color ?? '#6a6a5a';
  const cx = W / 2;
  const cy = H / 2;
  const m = Math.min(W, H);
  switch (def.category) {
    case 'weapon':
      drawWeapon(ctx, W, H, def, weaponParts(def));
      break;
    case 'magazine':
      drawMagazine(ctx, W, H, def);
      break;
    case 'ammo':
      if (def.ammo?.rocket) {
        // заряд гранатомёта: труба заряда и боеголовка
        rr(ctx, W * 0.04, cy - H * 0.16, W * 0.58, H * 0.32, 3, shade(c, 1.1));
        poly(ctx, '#3a4030', [
          [W * 0.6, cy - H * 0.3],
          [W * 0.82, cy - H * 0.3],
          [W * 0.97, cy],
          [W * 0.82, cy + H * 0.3],
          [W * 0.6, cy + H * 0.3],
        ]);
        ctx.fillStyle = '#c9a24a';
        ctx.fillRect(W * 0.62, cy - H * 0.05, W * 0.14, H * 0.1);
        break;
      }
      for (let i = 0; i < 3; i++) {
        const x = W * 0.25 + i * W * 0.2;
        rr(ctx, x, H * 0.35, W * 0.12, H * 0.45, 1, '#c9a24a');
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.moveTo(x, H * 0.36);
        ctx.lineTo(x + W * 0.06, H * 0.14);
        ctx.lineTo(x + W * 0.12, H * 0.36);
        ctx.fill();
      }
      break;
    case 'mod': {
      const slot = def.mod?.slot;
      if (slot === 'scope') {
        rr(ctx, W * 0.1, cy - m * 0.18, W * 0.8, m * 0.3, 6, '#2a2a2a');
        rr(ctx, W * 0.05, cy - m * 0.24, W * 0.18, m * 0.42, 4, '#333');
        rr(ctx, W * 0.77, cy - m * 0.24, W * 0.18, m * 0.42, 4, '#333');
      } else if (slot === 'muzzle') rr(ctx, W * 0.08, cy - m * 0.16, W * 0.84, m * 0.32, 5, def.mod?.suppressor ? '#222' : '#3a3a3a');
      else if (slot === 'stock') drawStockIcon(ctx, W, H, def.id);
      else if (slot === 'grip') rr(ctx, cx - m * 0.12, H * 0.15, m * 0.24, H * 0.7, 4, '#2a2a2a');
      else if (slot === 'handguard') drawHandguardIcon(ctx, W, H, def.id);
      else {
        rr(ctx, W * 0.2, cy - m * 0.2, W * 0.6, m * 0.4, 4, '#2a2a2a');
        if (def.mod?.flashlight) {
          ctx.fillStyle = '#f0e8b0';
          ctx.beginPath();
          ctx.arc(W * 0.75, cy, m * 0.12, 0, Math.PI * 2);
          ctx.fill();
        }
        if (def.mod?.laser) {
          ctx.fillStyle = '#ff3030';
          ctx.fillRect(W * 0.25, cy - 2, 5, 4);
        }
      }
      break;
    }
    case 'armor':
    case 'rig': {
      ctx.fillStyle = shade(c, 1.2);
      ctx.beginPath();
      ctx.moveTo(W * 0.2, H * 0.1);
      ctx.lineTo(W * 0.38, H * 0.18);
      ctx.lineTo(W * 0.62, H * 0.18);
      ctx.lineTo(W * 0.8, H * 0.1);
      ctx.lineTo(W * 0.85, H * 0.9);
      ctx.lineTo(W * 0.15, H * 0.9);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.stroke();
      if (def.grids) {
        ctx.fillStyle = shade(c, 0.85);
        for (let i = 0; i < 3; i++) ctx.fillRect(W * (0.22 + i * 0.2), H * 0.45, W * 0.16, H * 0.3);
      }
      if (def.armor) {
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.font = `bold ${Math.round(m * 0.22)}px Segoe UI`;
        ctx.textAlign = 'center';
        ctx.fillText(String(def.armor.class), cx, H * 0.4);
      }
      break;
    }
    case 'helmet':
      ctx.fillStyle = shade(c, 1.2);
      ctx.beginPath();
      ctx.arc(cx, cy + m * 0.12, m * 0.36, Math.PI, 0);
      ctx.lineTo(cx + m * 0.42, cy + m * 0.2);
      ctx.lineTo(cx - m * 0.42, cy + m * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.stroke();
      break;
    case 'backpack':
      rr(ctx, W * 0.18, H * 0.12, W * 0.64, H * 0.8, 10, shade(c, 1.2));
      rr(ctx, W * 0.28, H * 0.5, W * 0.44, H * 0.32, 6, shade(c, 0.9));
      break;
    case 'secure':
    case 'case':
      rr(ctx, W * 0.1, H * 0.22, W * 0.8, H * 0.66, 5, shade(c, 1.2));
      rr(ctx, W * 0.38, H * 0.1, W * 0.24, H * 0.14, 3, '#222');
      break;
    case 'headphones':
      ctx.strokeStyle = '#222';
      ctx.lineWidth = m * 0.08;
      ctx.beginPath();
      ctx.arc(cx, cy, m * 0.3, Math.PI, 0);
      ctx.stroke();
      rr(ctx, cx - m * 0.4, cy - m * 0.05, m * 0.2, m * 0.32, 5, shade(c, 1.3));
      rr(ctx, cx + m * 0.2, cy - m * 0.05, m * 0.2, m * 0.32, 5, shade(c, 1.3));
      break;
    case 'nvg':
      rr(ctx, W * 0.15, cy - m * 0.25, W * 0.3, m * 0.5, 6, '#222');
      rr(ctx, W * 0.55, cy - m * 0.25, W * 0.3, m * 0.5, 6, '#222');
      ctx.fillStyle = '#3a8a3a';
      ctx.fillRect(W * 0.22, cy - 3, W * 0.16, 6);
      ctx.fillRect(W * 0.62, cy - 3, W * 0.16, 6);
      break;
    case 'medical': {
      const kind = def.med?.kind;
      if (kind === 'bandage') {
        ctx.fillStyle = '#e8e0d0';
        ctx.beginPath();
        ctx.arc(cx, cy, m * 0.32, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c8c0b0';
        ctx.beginPath();
        ctx.arc(cx, cy, m * 0.12, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'painkiller' || kind === 'stim') {
        rr(ctx, W * 0.2, cy - m * 0.12, W * 0.6, m * 0.24, 5, kind === 'stim' ? shade(c, 1.2) : '#e0e0e0');
        ctx.fillStyle = '#aaa';
        ctx.fillRect(W * 0.78, cy - 2, W * 0.12, 4);
      } else {
        rr(ctx, W * 0.14, H * 0.18, W * 0.72, H * 0.64, 5, shade(c, 1.1));
        ctx.fillStyle = '#f5f5f5';
        ctx.fillRect(cx - m * 0.06, cy - m * 0.2, m * 0.12, m * 0.4);
        ctx.fillRect(cx - m * 0.2, cy - m * 0.06, m * 0.4, m * 0.12);
      }
      break;
    }
    case 'food':
      if (def.h > def.w) {
        rr(ctx, W * 0.3, H * 0.12, W * 0.4, H * 0.8, 6, shade(c, 1.2));
        rr(ctx, W * 0.4, H * 0.04, W * 0.2, H * 0.1, 2, '#ddd');
      } else rr(ctx, W * 0.2, H * 0.25, W * 0.6, H * 0.5, 8, shade(c, 1.2));
      break;
    case 'key':
      ctx.strokeStyle = shade(c, 1.4);
      ctx.lineWidth = m * 0.08;
      ctx.beginPath();
      ctx.arc(W * 0.32, cy, m * 0.16, 0, Math.PI * 2);
      ctx.moveTo(W * 0.46, cy);
      ctx.lineTo(W * 0.88, cy);
      ctx.moveTo(W * 0.78, cy);
      ctx.lineTo(W * 0.78, cy + m * 0.14);
      ctx.moveTo(W * 0.68, cy);
      ctx.lineTo(W * 0.68, cy + m * 0.1);
      ctx.stroke();
      break;
    case 'money':
      for (let i = 0; i < 3; i++) rr(ctx, W * 0.12 + i * 3, H * 0.28 + i * 4, W * 0.7, H * 0.36, 2, shade(c, 1.1 + i * 0.1));
      break;
    case 'grenade':
      ctx.fillStyle = shade(c, 1.2);
      ctx.beginPath();
      ctx.arc(cx, cy + m * 0.06, m * 0.28, 0, Math.PI * 2);
      ctx.fill();
      rr(ctx, cx - m * 0.08, cy - m * 0.34, m * 0.16, m * 0.14, 2, '#777');
      break;
    case 'melee':
      ctx.fillStyle = '#b0b4b8';
      ctx.beginPath();
      ctx.moveTo(cx, H * 0.06);
      ctx.lineTo(cx + m * 0.12, H * 0.6);
      ctx.lineTo(cx - m * 0.08, H * 0.6);
      ctx.closePath();
      ctx.fill();
      rr(ctx, cx - m * 0.1, H * 0.6, m * 0.2, H * 0.34, 3, '#3a2a1a');
      break;
    case 'map':
    case 'quest':
      rr(ctx, W * 0.12, H * 0.14, W * 0.76, H * 0.72, 2, shade(c, 1.1));
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(W * 0.2, H * (0.3 + i * 0.12));
        ctx.lineTo(W * 0.8, H * (0.3 + i * 0.12));
        ctx.stroke();
      }
      break;
    default: {
      const tags = def.tags ?? [];
      if (tags.includes('valuables')) {
        ctx.fillStyle = shade(c, 1.3);
        ctx.beginPath();
        ctx.moveTo(cx, H * 0.15);
        ctx.lineTo(cx + m * 0.32, cy);
        ctx.lineTo(cx, H * 0.85);
        ctx.lineTo(cx - m * 0.32, cy);
        ctx.closePath();
        ctx.fill();
      } else if (tags.includes('electronics')) {
        rr(ctx, W * 0.14, H * 0.2, W * 0.72, H * 0.6, 3, '#1f4a2a');
        ctx.fillStyle = '#c9a24a';
        for (let i = 0; i < 5; i++) ctx.fillRect(W * (0.2 + i * 0.13), H * 0.74, 3, H * 0.1);
        rr(ctx, cx - m * 0.12, cy - m * 0.12, m * 0.24, m * 0.24, 2, '#222');
      } else if (tags.includes('tools')) {
        ctx.strokeStyle = shade(c, 1.2);
        ctx.lineWidth = m * 0.12;
        ctx.beginPath();
        ctx.moveTo(W * 0.2, H * 0.8);
        ctx.lineTo(W * 0.75, H * 0.25);
        ctx.stroke();
        ctx.fillStyle = '#888';
        ctx.beginPath();
        ctx.arc(W * 0.78, H * 0.22, m * 0.12, 0, Math.PI * 2);
        ctx.fill();
      } else if (tags.includes('fuel')) {
        rr(ctx, W * 0.18, H * 0.18, W * 0.64, H * 0.72, 4, shade(c, 1.2));
        rr(ctx, W * 0.6, H * 0.06, W * 0.14, H * 0.14, 2, '#222');
      } else rr(ctx, W * 0.18, H * 0.2, W * 0.64, H * 0.6, 4, shade(c, 1.2));
    }
  }
}

function render(key: string, def: ItemDef, rotated: boolean, draw: (ctx: Ctx, W: number, H: number) => void, scale = 1): string {
  const hit = cache.get(key);
  if (hit) return hit;
  const W = def.w * ICON_CELL;
  const H = def.h * ICON_CELL;
  const canvas = document.createElement('canvas');
  canvas.width = (rotated ? H : W) * scale;
  canvas.height = (rotated ? W : H) * scale;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return BLANK;
  ctx.scale(scale, scale);
  if (rotated) {
    ctx.translate(H, 0);
    ctx.rotate(Math.PI / 2);
  }
  draw(ctx, W, H);
  const url = canvas.toDataURL();
  if (url.length < 64) return BLANK; // «data:,» — браузер не смог отдать картинку
  cache.set(key, url);
  return url;
}

/** URL иконки предмета размером w×h клеток (с учётом поворота). Оружие — в штатной комплектации. */
export function iconUrl(def: ItemDef, rotated = false): string {
  return render(`${def.id}:${rotated ? 1 : 0}`, def, rotated, (ctx, W, H) => drawByCategory(ctx, W, H, def));
}

/** Иконка конкретного экземпляра: оружие рисуется с установленными модулями и магазином. scale — чёткость для крупного показа. */
export function itemIconUrl(item: ItemInstance, rotated = false, scale = 1): string {
  const def = items().get(item.id);
  if (!def.weapon) return iconUrl(def, rotated);
  const parts = weaponParts(def, item);
  return render(`${def.id}:${rotated ? 1 : 0}:${scale}:${partsKey(parts)}`, def, rotated, (ctx, W, H) => drawWeapon(ctx, W, H, def, parts), scale);
}
