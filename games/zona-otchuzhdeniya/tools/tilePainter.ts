/** Процедурная отрисовка тайлсета по описанию из src/data/tiles.json. */
import { Raster, parseColor, shade, type RGBA } from './png';
import { Rng } from '../src/core/Rng';

export interface TileSpec {
  id: number;
  key: string;
  kind: string;
  paint: { pattern: string; base: string; a: string; b: string };
}

const S = 32;

export function paintTileset(tiles: TileSpec[], columns: number): Raster {
  const rows = Math.ceil(tiles.length / columns);
  const r = new Raster(columns * S, rows * S);
  for (const t of tiles) {
    const ox = (t.id % columns) * S;
    const oy = Math.floor(t.id / columns) * S;
    paintTile(r, ox, oy, t);
  }
  return r;
}

function paintTile(r: Raster, ox: number, oy: number, t: TileSpec): void {
  const rng = new Rng(`tile:${t.key}`);
  const base = parseColor(t.paint.base);
  const a = parseColor(t.paint.a);
  const b = parseColor(t.paint.b);
  const px = (x: number, y: number, c: RGBA, al = 1) => r.blend(ox + x, oy + y, c, al);
  const fill = (c: RGBA) => r.fillRect(ox, oy, S, S, c);
  const noiseFill = (c: RGBA, amp: number) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) r.set(ox + x, oy + y, shade(c, 1 + (rng.next() - 0.5) * amp));
  };

  switch (t.paint.pattern) {
    case 'speckle': {
      noiseFill(base, 0.12);
      for (let i = 0; i < 90; i++) px(rng.int(0, S - 1), rng.int(0, S - 1), rng.chance(0.5) ? a : b, 0.9);
      for (let i = 0; i < 10; i++) r.blendRect(ox + rng.int(0, S - 2), oy + rng.int(0, S - 2), 2, 2, rng.chance(0.5) ? a : b, 0.7);
      break;
    }
    case 'gravel': {
      noiseFill(base, 0.15);
      for (let i = 0; i < 70; i++) {
        const c = rng.chance(0.5) ? a : b;
        r.blendRect(ox + rng.int(0, S - 3), oy + rng.int(0, S - 3), rng.int(1, 3), rng.int(1, 2), c, 0.9);
      }
      break;
    }
    case 'slab': {
      noiseFill(base, 0.08);
      for (let i = 0; i < S; i++) {
        px(i, 0, b, 0.6);
        px(0, i, b, 0.6);
        px(i, 1, a, 0.3);
      }
      let cx = rng.int(4, 28);
      let cy = rng.int(4, 28);
      for (let i = 0; i < 12; i++) {
        px(cx, cy, b, 0.5);
        cx += rng.int(-1, 1);
        cy += rng.int(0, 1);
      }
      break;
    }
    case 'planks_h':
    case 'planks_v': {
      const vertical = t.paint.pattern === 'planks_v';
      noiseFill(base, 0.08);
      for (let p = 0; p < 4; p++) {
        const tone = p % 2 === 0 ? a : base;
        for (let i = 0; i < S; i++)
          for (let j = 1; j < 8; j++) {
            const x = vertical ? p * 8 + j : i;
            const y = vertical ? i : p * 8 + j;
            px(x, y, tone, 0.35);
          }
        for (let i = 0; i < S; i++) px(vertical ? p * 8 : i, vertical ? i : p * 8, b, 0.9);
        const off = rng.int(4, 28);
        px(vertical ? p * 8 + 4 : off, vertical ? off : p * 8 + 4, b, 0.8);
        // Волокна
        for (let k = 0; k < 6; k++) {
          const s = rng.int(0, S - 6);
          const w = rng.int(1, 6);
          for (let q = 0; q < 5; q++) px(vertical ? p * 8 + w : s + q, vertical ? s + q : p * 8 + w, b, 0.25);
        }
      }
      break;
    }
    case 'grating': {
      noiseFill(base, 0.06);
      for (let y = 0; y < S; y += 4)
        for (let x = 0; x < S; x += 4) {
          r.blendRect(ox + x + 1, oy + y + 1, 2, 2, b, 0.9);
          px(x, y, a, 0.6);
        }
      break;
    }
    case 'water': {
      noiseFill(base, 0.06);
      for (let k = 0; k < 5; k++) {
        const y0 = rng.int(2, 30);
        const x0 = rng.int(0, 16);
        for (let i = 0; i < 12; i++) px(x0 + i, y0 + Math.round(Math.sin(i / 2) * 1), a, 0.7);
      }
      break;
    }
    case 'tiles': {
      noiseFill(base, 0.05);
      for (let y = 0; y < 2; y++)
        for (let x = 0; x < 2; x++) if ((x + y) % 2 === 0) r.blendRect(ox + x * 16, oy + y * 16, 16, 16, a, 0.5);
      for (let i = 0; i < S; i++) {
        px(i, 0, b);
        px(i, 16, b);
        px(0, i, b);
        px(16, i, b);
      }
      break;
    }
    case 'checker': {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) r.set(ox + x, oy + y, (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? a : b);
      for (let i = 0; i < 40; i++) px(rng.int(0, 31), rng.int(0, 31), base, 0.5);
      break;
    }
    case 'rails_h':
    case 'rails_v': {
      const v = t.paint.pattern === 'rails_v';
      noiseFill(base, 0.18);
      for (let i = 0; i < 50; i++) px(rng.int(0, 31), rng.int(0, 31), shade(base, 1.3), 0.8);
      const sleeper = b;
      for (let s = 2; s < S; s += 8)
        for (let q = 0; q < 4; q++)
          for (let k = 5; k < 27; k++) {
            const x = v ? k : s + q;
            const y = v ? s + q : k;
            px(x, y, sleeper, 0.95);
          }
      for (let i = 0; i < S; i++)
        for (const rp of [10, 21]) {
          px(v ? rp : i, v ? i : rp, a);
          px(v ? rp + 1 : i, v ? i : rp + 1, shade(a, 0.7));
        }
      break;
    }
    case 'line_h':
    case 'line_v': {
      const v = t.paint.pattern === 'line_v';
      noiseFill(base, 0.12);
      for (let i = 0; i < 60; i++) px(rng.int(0, 31), rng.int(0, 31), b, 0.8);
      for (let i = 4; i < 28; i++)
        for (const q of [15, 16]) px(v ? q : i, v ? i : q, a, 0.85);
      break;
    }
    case 'panel': {
      noiseFill(base, 0.06);
      r.blendRect(ox, oy, S, 2, b, 1);
      r.blendRect(ox, oy + S - 2, S, 2, b, 1);
      r.blendRect(ox, oy, 2, S, b, 1);
      r.blendRect(ox + S - 2, oy, 2, S, b, 1);
      r.blendRect(ox + 2, oy + 2, S - 4, 2, a, 0.6);
      for (let i = 0; i < 25; i++) px(rng.int(2, 29), rng.int(2, 29), b, 0.4);
      break;
    }
    case 'bricks': {
      fill(b);
      for (let row = 0; row < 4; row++) {
        const off = row % 2 === 0 ? 0 : 8;
        for (let col = -1; col < 3; col++) {
          const x = col * 16 + off;
          const tone = shade(rng.chance(0.5) ? a : base, 1 + (rng.next() - 0.5) * 0.2);
          for (let yy = row * 8 + 1; yy < row * 8 + 7; yy++)
            for (let xx = x + 1; xx < x + 15; xx++) if (xx >= 0 && xx < S) r.set(ox + xx, oy + yy, tone);
        }
      }
      break;
    }
    case 'corrugated': {
      fill(base);
      for (let x = 0; x < S; x++) {
        const c = x % 4 < 2 ? a : base;
        for (let y = 0; y < S; y++) r.set(ox + x, oy + y, shade(c, 1 + (rng.next() - 0.5) * 0.06));
      }
      r.blendRect(ox, oy, S, 1, b);
      r.blendRect(ox, oy + S - 1, S, 1, b);
      for (let i = 0; i < 8; i++) r.blendRect(ox + rng.int(0, 28), oy + rng.int(0, 28), 3, 2, parseColor('#6b4a2e'), 0.5);
      break;
    }
    case 'machine': {
      fill(b);
      r.fillRect(ox + 2, oy + 2, S - 4, S - 4, base);
      r.fillRect(ox + 6, oy + 6, S - 12, S - 12, a);
      for (const [x, y] of [
        [4, 4],
        [27, 4],
        [4, 27],
        [27, 27],
      ])
        r.fillRect(ox + x, oy + y, 2, 2, b);
      r.blendRect(ox + 10, oy + 14, 12, 4, b, 0.7);
      break;
    }
    case 'window': {
      fill(base);
      for (let i = 0; i < S; i++) px(i, S - 1 - i, a, 0.45);
      for (let i = 0; i < S - 6; i++) px(i + 6, S - 1 - i, a, 0.3);
      r.blendRect(ox, oy, S, 3, b);
      r.blendRect(ox, oy + S - 3, S, 3, b);
      r.blendRect(ox, oy, 3, S, b);
      r.blendRect(ox + S - 3, oy, 3, S, b);
      r.blendRect(ox + 15, oy, 2, S, b, 0.8);
      break;
    }
    case 'chain': {
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          if ((x + y) % 6 === 0 || (x - y + 64) % 6 === 0) px(x, y, a, 0.75);
        }
      r.blendRect(ox, oy, 2, S, b);
      r.blendRect(ox, oy + 15, S, 2, b, 0.8);
      break;
    }
    case 'tree': {
      r.fillCircle(ox + 16, oy + 16, 15.5, shade(a, 0.8));
      for (let i = 0; i < 14; i++) r.fillCircle(ox + rng.range(8, 24), oy + rng.range(8, 24), rng.range(3, 7), b, 0.7);
      for (let i = 0; i < 40; i++) px(rng.int(4, 27), rng.int(4, 27), shade(b, 1.3), 0.5);
      r.fillCircle(ox + 16, oy + 16, 3, parseColor('#3a2a1a'));
      break;
    }
    case 'crate': {
      fill(b);
      r.fillRect(ox + 2, oy + 2, S - 4, S - 4, base);
      for (let i = 2; i < S - 2; i++) {
        px(i, i, a);
        px(i, S - 1 - i, a);
        px(i + 1, i, a, 0.6);
      }
      r.blendRect(ox + 2, oy + 15, S - 4, 2, b);
      break;
    }
    case 'sandbags': {
      for (let row = 0; row < 3; row++)
        for (let col = 0; col < 3; col++) {
          const cx = ox + 6 + col * 10 + (row % 2) * 4;
          const cy = oy + 6 + row * 10;
          r.fillCircle(cx, cy, 6, b);
          r.fillCircle(cx, cy - 1, 5, a);
        }
      break;
    }
    case 'wreck': {
      fill(b);
      r.fillRect(ox + 1, oy + 1, S - 2, S - 2, base);
      for (let i = 0; i < 9; i++) r.fillCircle(ox + rng.range(4, 28), oy + rng.range(4, 28), rng.range(2, 5), a, 0.8);
      for (let i = 0; i < 5; i++) r.fillCircle(ox + rng.range(4, 28), oy + rng.range(4, 28), rng.range(1, 3), b, 0.9);
      break;
    }
    case 'rock': {
      r.fillCircle(ox + 16, oy + 17, 14, b);
      r.fillCircle(ox + 15, oy + 15, 12.5, a);
      for (let i = 0; i < 25; i++) px(rng.int(6, 25), rng.int(6, 25), b, 0.5);
      break;
    }
    case 'locker': {
      fill(base);
      for (let x = 0; x < S; x += 8) {
        r.blendRect(ox + x, oy, 1, S, b);
        r.blendRect(ox + x + 5, oy + 12, 2, 5, a);
        for (let y = 3; y < 9; y += 2) r.blendRect(ox + x + 2, oy + y, 4, 1, b, 0.8);
      }
      break;
    }
    case 'pump': {
      r.fillRect(ox + 6, oy + 4, 20, 24, base);
      r.fillRect(ox + 9, oy + 7, 14, 6, a);
      r.blendRect(ox + 6, oy + 26, 20, 2, b);
      r.fillRect(ox + 24, oy + 14, 4, 8, b);
      break;
    }
    case 'barrel': {
      r.fillCircle(ox + 16, oy + 16, 12, b);
      r.fillCircle(ox + 16, oy + 16, 10.5, a);
      r.fillCircle(ox + 16, oy + 16, 7, b, 0.4);
      r.fillCircle(ox + 12, oy + 12, 2, parseColor('#c0c8d0'), 0.5);
      break;
    }
    case 'bush': {
      for (let i = 0; i < 10; i++) r.fillCircle(ox + rng.range(7, 25), oy + rng.range(7, 25), rng.range(5, 9), i % 2 ? a : b, 0.92);
      for (let i = 0; i < 30; i++) px(rng.int(3, 28), rng.int(3, 28), shade(b, 1.35), 0.6);
      break;
    }
    case 'debris': {
      for (let i = 0; i < 9; i++) r.blendRect(ox + rng.int(2, 26), oy + rng.int(2, 26), rng.int(2, 6), rng.int(1, 4), rng.chance(0.5) ? a : b, 0.9);
      break;
    }
    case 'stain': {
      for (let i = 0; i < 6; i++) r.fillCircle(ox + rng.range(9, 23), oy + rng.range(9, 23), rng.range(3, 8), rng.chance(0.5) ? a : b, 0.45);
      break;
    }
    case 'hazard': {
      for (let y = 12; y < 20; y++) for (let x = 0; x < S; x++) px(x, y, Math.floor((x + y) / 4) % 2 ? a : b, 0.9);
      break;
    }
    case 'manhole': {
      r.fillCircle(ox + 16, oy + 16, 11, b);
      r.fillCircle(ox + 16, oy + 16, 9.5, a);
      for (let i = 9; i < 24; i += 3) r.blendRect(ox + i, oy + 9, 1, 14, b, 0.8);
      break;
    }
    case 'tuft': {
      for (let k = 0; k < 7; k++) {
        const x0 = rng.int(8, 24);
        const y0 = rng.int(14, 24);
        const dx = rng.int(-3, 3);
        r.line(ox + x0, oy + y0, ox + x0 + dx, oy + y0 - rng.int(4, 8), k % 2 ? a : b, 0.9);
      }
      break;
    }
    default:
      fill(base);
  }
}
