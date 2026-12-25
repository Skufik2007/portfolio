/**
 * Обзор на основе линии видимости. Строит «звёздный» полигон видимости из точки наблюдателя:
 * для каждого угла дальность = max(конус, периферия, фонарик), луч обрезается стенами/кустами/дымом.
 * Тот же полигон используется для отрисовки (маска) и проверки «вижу ли точку».
 */
import { normAngle, degToRad, segmentCircle } from '../../core/math';
import { raycast, lineOfSight } from '../world/Raycast';
import type { WorldGrid } from '../world/WorldGrid';

export interface VisionParams {
  /** Полный угол конуса (рад). */
  fov: number;
  /** Дальность конуса (px). */
  range: number;
  /** Радиус «периферии» вокруг себя (px). */
  periphery: number;
  /** Фонарик/ПНВ как дополнительный конус. */
  extra?: { fov: number; range: number } | null;
  coneStep: number;
  outerStep: number;
}

export interface SmokeCloud {
  x: number;
  y: number;
  r: number;
}

export class VisibilityPolygon {
  originX = 0;
  originY = 0;
  facing = 0;
  /** Относительные углы (отсортированы), дальности и точки. */
  relAngles: Float64Array = new Float64Array(0);
  dists: Float64Array = new Float64Array(0);
  count = 0;
  /** Плоский массив точек x0,y0,x1,y1... для отрисовки. */
  points: number[] = [];

  /** Находится ли точка внутри полигона видимости. */
  contains(x: number, y: number, margin = 0): boolean {
    const dx = x - this.originX;
    const dy = y - this.originY;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (this.count === 0) return false;
    const rel = normAngle(Math.atan2(dy, dx) - this.facing);
    const a = this.relAngles;
    // бинарный поиск
    let lo = 0;
    let hi = this.count - 1;
    if (rel <= a[0] || rel >= a[hi]) {
      // Промежуток через ±PI: интерполируем между последним и первым
      return d <= Math.min(this.dists[0], this.dists[hi]) + margin;
    }
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (a[mid] <= rel) lo = mid;
      else hi = mid;
    }
    const t = (rel - a[lo]) / Math.max(1e-9, a[hi] - a[lo]);
    const lim = this.dists[lo] + (this.dists[hi] - this.dists[lo]) * t;
    return d <= Math.min(lim, Math.max(this.dists[lo], this.dists[hi])) + margin;
  }
}

const angleCache = new Map<string, Float64Array>();

/** Набор относительных углов лучей для параметров (кэшируется). */
function sampleAngles(p: VisionParams): Float64Array {
  const key = `${p.fov.toFixed(4)}|${p.extra ? p.extra.fov.toFixed(4) : 0}|${p.coneStep}|${p.outerStep}`;
  const cached = angleCache.get(key);
  if (cached) return cached;
  const set: number[] = [];
  for (let a = -Math.PI; a < Math.PI; a += p.outerStep) set.push(a);
  const half = p.fov / 2;
  const eps = 1e-4;
  for (let a = -half; a <= half + 1e-9; a += p.coneStep) set.push(a);
  set.push(half, -half, half + eps, -half - eps);
  if (p.extra) {
    const eh = p.extra.fov / 2;
    for (let a = -eh; a <= eh + 1e-9; a += p.coneStep * 0.8) set.push(a);
    set.push(eh, -eh, eh + eps, -eh - eps);
  }
  const arr = Float64Array.from(set.filter((a) => a >= -Math.PI && a < Math.PI)).sort();
  // удаляем почти-дубликаты
  const out: number[] = [];
  for (const a of arr) if (!out.length || a - out[out.length - 1] > 1e-6) out.push(a);
  const res = Float64Array.from(out);
  angleCache.set(key, res);
  return res;
}

function rangeFor(rel: number, p: VisionParams): number {
  let r = p.periphery;
  const abs = Math.abs(rel);
  if (abs <= p.fov / 2 + 1e-9) r = Math.max(r, p.range);
  if (p.extra && abs <= p.extra.fov / 2 + 1e-9) r = Math.max(r, p.extra.range);
  return r;
}

/** Дистанция до входа луча в ближайшее облако дыма (или Infinity). */
function smokeDistance(ox: number, oy: number, dx: number, dy: number, maxD: number, smokes: readonly SmokeCloud[]): number {
  let best = Infinity;
  for (const s of smokes) {
    const t = segmentCircle(ox, oy, ox + dx * maxD, oy + dy * maxD, s.x, s.y, s.r);
    if (t >= 0) {
      // Изнутри дыма видно ~1 м.
      const d = t === 0 ? 32 : t * maxD;
      if (d < best) best = d;
    }
  }
  return best;
}

/** Отрезок проходит через дым (облако между точками, не только у самого конца). */
export function smokeBlocksLine(ox: number, oy: number, tx: number, ty: number, smokes: readonly SmokeCloud[]): boolean {
  if (!smokes.length) return false;
  const dx = tx - ox;
  const dy = ty - oy;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d <= 1) return false;
  return smokeDistance(ox, oy, dx / d, dy / d, d, smokes) < d;
}

export function computeVisibility(
  grid: WorldGrid,
  ox: number,
  oy: number,
  facing: number,
  p: VisionParams,
  smokes: readonly SmokeCloud[] = [],
  onExplore?: (tx: number, ty: number) => void,
  out: VisibilityPolygon = new VisibilityPolygon(),
): VisibilityPolygon {
  const rel = sampleAngles(p);
  const n = rel.length;
  if (out.relAngles.length !== n) {
    out.relAngles = new Float64Array(n);
    out.dists = new Float64Array(n);
  }
  out.originX = ox;
  out.originY = oy;
  out.facing = facing;
  out.count = n;
  out.points.length = 0;
  const blocks = (tx: number, ty: number) => grid.blocksVision(tx, ty);
  for (let i = 0; i < n; i++) {
    const a = rel[i];
    const abs = facing + a;
    const dx = Math.cos(abs);
    const dy = Math.sin(abs);
    const maxD = rangeFor(a, p);
    const hit = raycast(grid, ox, oy, dx, dy, maxD, blocks, onExplore);
    let d = hit.dist;
    // Немного «заглядываем» в стену, чтобы она была видна целиком по кромке.
    if (hit.hit) d += 2;
    if (smokes.length) d = Math.min(d, smokeDistance(ox, oy, dx, dy, maxD, smokes));
    out.relAngles[i] = a;
    out.dists[i] = d;
    out.points.push(ox + dx * d, oy + dy * d);
  }
  return out;
}

/**
 * Проверка видимости точки наблюдателем (для ИИ): в пределах дальности для угла и прямая видимость.
 * rangeMult — модификатор заметности цели (присед, ночь, куст и т.п.).
 */
export function canSeePoint(
  grid: WorldGrid,
  ox: number,
  oy: number,
  facing: number,
  p: VisionParams,
  tx: number,
  ty: number,
  smokes: readonly SmokeCloud[] = [],
  rangeMult = 1,
): boolean {
  const dx = tx - ox;
  const dy = ty - oy;
  const d = Math.sqrt(dx * dx + dy * dy);
  const rel = normAngle(Math.atan2(dy, dx) - facing);
  const lim = rangeFor(rel, p) * (Math.abs(rel) <= p.fov / 2 ? rangeMult : 1);
  if (d > lim) return false;
  if (smokes.length && d > 1) {
    if (smokeDistance(ox, oy, dx / d, dy / d, d, smokes) < d) return false;
  }
  return lineOfSight(grid, ox, oy, tx, ty, (x, y) => grid.blocksVision(x, y));
}

export function makeVisionParams(
  cfg: { fovDeg: number; coneStepDeg: number; outerStepDeg: number },
  rangeTiles: number,
  peripheryTiles: number,
  tileSize: number,
  extra?: { fovDeg: number; range: number } | null,
): VisionParams {
  return {
    fov: degToRad(cfg.fovDeg),
    range: rangeTiles * tileSize,
    periphery: peripheryTiles * tileSize,
    extra: extra ? { fov: degToRad(extra.fovDeg), range: extra.range * tileSize } : null,
    coneStep: degToRad(cfg.coneStepDeg),
    outerStep: degToRad(cfg.outerStepDeg),
  };
}
