/**
 * Материалы мира для запекания чанков: фото-текстуры (CC0) с цветокоррекцией, приведённые
 * к нужному размеру, их пиксели (для попиксельного смешивания покрытий) и шаблоны заливки
 * (для стен и объектов). Плюс бесшовный шум для вариаций и рваных границ.
 */
import type Phaser from 'phaser';

export interface MaterialCfg {
  tex: string;
  size: number;
  sat: number;
  bright: number;
  tint: number[];
  prio?: number;
  spill?: number;
  hard?: boolean;
  overlay?: string;
  rotate?: boolean;
  /** Контраст относительно среднего цвета (1 — без изменений). */
  contrast?: number;
}

export interface Material {
  cfg: MaterialCfg;
  size: number;
  /** RGBA-пиксели размером size×size. */
  data: Uint8ClampedArray;
  canvas: HTMLCanvasElement;
  /** Средний цвет (для «южной грани» стен и т.п.). */
  avg: [number, number, number];
}

/** Бесшовный value-шум size×size со значениями 0..1 (cells ячеек по стороне). */
export function tileableNoise(size: number, cells: number, seed: number, octaves = 2): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  let c = cells;
  let s = seed;
  const rand = () => {
    // mulberry32
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let o = 0; o < octaves; o++) {
    const lattice = new Float32Array(c * c);
    for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
    const cellPx = size / c;
    for (let y = 0; y < size; y++) {
      const fy = y / cellPx;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      const ya = (y0 % c) * c;
      const yb = ((y0 + 1) % c) * c;
      for (let x = 0; x < size; x++) {
        const fx = x / cellPx;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const xa = x0 % c;
        const xb = (x0 + 1) % c;
        const top = lattice[ya + xa] + (lattice[ya + xb] - lattice[ya + xa]) * sx;
        const bot = lattice[yb + xa] + (lattice[yb + xb] - lattice[yb + xa]) * sx;
        out[y * size + x] += (top + (bot - top) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
    c *= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Процедурная вода: тёмная толща с разводами и бликами. */
function drawWater(ctx: CanvasRenderingContext2D, size: number): void {
  const n1 = tileableNoise(size, 4, 11, 3);
  const n2 = tileableNoise(size, 16, 12, 2);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const a = n1[i];
    const b = n2[i];
    const ripple = Math.pow(Math.abs(Math.sin((b * 6 + a * 3) * Math.PI)), 12) * 0.35;
    img.data[i * 4] = 30 + a * 14 + ripple * 60;
    img.data[i * 4 + 1] = 42 + a * 18 + ripple * 70;
    img.data[i * 4 + 2] = 44 + a * 16 + ripple * 66;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

export class MaterialLibrary {
  private readonly cache = new Map<string, Material>();

  constructor(private readonly scene: Phaser.Scene) {}

  get(cfg: MaterialCfg): Material {
    const key = `${cfg.tex}|${cfg.size}|${cfg.sat}|${cfg.bright}|${cfg.tint.join(',')}|${cfg.rotate ? 1 : 0}|${cfg.contrast ?? 1}`;
    let m = this.cache.get(key);
    if (!m) {
      m = this.build(cfg);
      this.cache.set(key, m);
    }
    return m;
  }

  private build(cfg: MaterialCfg): Material {
    const S = cfg.size;
    const canvas = makeCanvas(S, S);
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    if (cfg.tex.startsWith('procedural:')) {
      drawWater(ctx, S);
    } else {
      const key = `mat_${cfg.tex}`;
      const tex = this.scene.textures.exists(key) ? this.scene.textures.get(key) : null;
      const src = tex?.getSourceImage() as CanvasImageSource | undefined;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      if (src) {
        if (cfg.rotate) {
          ctx.translate(S, 0);
          ctx.rotate(Math.PI / 2);
        }
        ctx.drawImage(src, 0, 0, S, S);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      } else {
        ctx.fillStyle = '#555';
        ctx.fillRect(0, 0, S, S);
      }
    }
    // Цветокоррекция: насыщенность, яркость, оттенок
    const img = ctx.getImageData(0, 0, S, S);
    const d = img.data;
    const [tr, tg, tb] = cfg.tint;
    let ar = 0;
    let ag = 0;
    let ab = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const l = r * 0.3 + g * 0.59 + b * 0.11;
      d[i] = (l + (r - l) * cfg.sat) * cfg.bright * tr;
      d[i + 1] = (l + (g - l) * cfg.sat) * cfg.bright * tg;
      d[i + 2] = (l + (b - l) * cfg.sat) * cfg.bright * tb;
      ar += d[i];
      ag += d[i + 1];
      ab += d[i + 2];
    }
    const n = S * S;
    const contrast = cfg.contrast ?? 1;
    if (contrast !== 1) {
      const mr = ar / n;
      const mg = ag / n;
      const mb = ab / n;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = mr + (d[i] - mr) * contrast;
        d[i + 1] = mg + (d[i + 1] - mg) * contrast;
        d[i + 2] = mb + (d[i + 2] - mb) * contrast;
      }
    }
    ctx.putImageData(img, 0, 0);
    return { cfg, size: S, data: d, canvas, avg: [ar / n, ag / n, ab / n] };
  }
}
