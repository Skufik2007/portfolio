/**
 * Отрисовка мира запечёнными чанками вместо тайловых слоёв.
 *
 * Пол: фото-текстуры, наложенные в мировых координатах (без сетки и видимых повторов),
 * с мягкими рваными переходами между природными покрытиями, крупными вариациями яркости,
 * разметкой, рельсами и декором. На пол запекаются тени: мягкое затенение у стен (AO),
 * падающие тени от стен/объектов/крон и «южная грань» стен — ощущение высоты.
 *
 * Стены и объекты — отдельный прозрачный слой над персонажами: текстура стены с фаской,
 * ящики, бочки, камни, окна, сетка. Кусты и кроны деревьев — спрайты, которые качаются
 * на ветру (порывы бегут по лесу волной).
 *
 * Чанки создаются по мере приближения камеры и выгружаются по LRU, поэтому память
 * не зависит от размера карты.
 */
import Phaser from 'phaser';
import tilesJson from '../../data/tiles.json';
import worldCfg from '../../data/visual/world.json';
import { MaterialLibrary, tileableNoise, type Material, type MaterialCfg } from './Materials';
import * as P from './PropPainter';
import { ensureObjectSprites } from './ObjectSprites';

const GID_MASK = 0x1fffffff;
const TS = P.TS;
/** Вынос фигур за холст для трюка «только тень» (shadowOffset). */
const SHADOW_OFF = 20000;
const NEIGH8: Array<[number, number]> = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];
/** Стены-массивы: заливаются текстурой сплошняком, фаска по открытым сторонам. */
const MASS = new Set(['wall_concrete', 'wall_brick', 'wall_wood', 'wall_metal', 'wagon', 'machinery']);
const NO_SHADOW = new Set(['fence_chain']);
const ROUND = new Set(['barrel', 'rock']);
/** Варианты крон в общей текстуре и её разрешение (2x — чётче при зуме). */
const CANOPY_VARIANTS = 8;
const CANOPY_RES = 2;
/** Логический размер кадра кроны: радиус до ~1.2R при R≈27. */
const CANOPY_FRAME = 72;

export interface MapLayersJson {
  width: number;
  height: number;
  layers: Array<{ name: string; data?: number[] }>;
  tilesets: Array<{ firstgid: number }>;
}

export interface WorldDepths {
  floor: number;
  walls: number;
  vegetation: number;
}

interface Bush {
  img: Phaser.GameObjects.Image;
  phase: number;
  rot: number;
  scale: number;
}

interface Canopy extends Bush {
  x: number;
  y: number;
}

interface Chunk {
  cx: number;
  cy: number;
  floorKey: string;
  wallKey: string | null;
  floor: Phaser.GameObjects.Image;
  walls: Phaser.GameObjects.Image | null;
  bushes: Bush[];
  canopies: Canopy[];
  /** Анимированные блики на воде. */
  water: Phaser.GameObjects.TileSprite[];
  used: number;
  /** Спрайты растительности и воды включены (чанк в кадре). */
  shown: boolean;
}

interface Spill {
  m: Material;
  dx: number;
  dy: number;
  w: number;
  /** Сосед «главнее» (граница сдвигается в этот тайл) или слабее (граница уходит к соседу). */
  up: boolean;
}

/** Смещение границы природных покрытий в сторону более слабого покрытия. */
const EDGE_BIAS = 0.35;

type Cfg = typeof worldCfg;

export class WorldRenderer {
  readonly width: number;
  readonly height: number;
  private readonly cfg: Cfg = worldCfg;
  private readonly N: number;
  private readonly S: number;
  private readonly keys: string[] = [];
  private readonly floor: Int16Array;
  private readonly walls: Int16Array;
  private readonly decor: Int16Array;
  private readonly veg: Int16Array;
  private readonly lib: MaterialLibrary;
  private readonly floorMats = new Map<number, Material>();
  private readonly fallbackFloor: Material;
  private readonly varNoise: Float32Array;
  private readonly tintNoise: Float32Array;
  private readonly edgeNoise: Float32Array;
  private readonly chunks = new Map<number, Chunk>();
  private readonly uid = Math.random().toString(36).slice(2, 8);
  private readonly bushKeys: string[] = [];
  private readonly canopyKey: string;
  /** Переиспользуемый буфер пикселей пола (без выделения памяти на каждый чанк). */
  private scratch: ImageData | null = null;
  /** Крупные пятна яркости для стен (наложение overlay), чтобы большие массивы не выглядели плиткой. */
  private readonly wallVar: HTMLCanvasElement;
  private frame = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    map: MapLayersJson,
    private readonly depths: WorldDepths,
  ) {
    this.width = map.width;
    this.height = map.height;
    this.N = this.cfg.chunkTiles;
    this.S = this.N * TS;
    for (const t of tilesJson.tiles) this.keys[t.id] = t.key;
    const fg = map.tilesets[0]?.firstgid ?? 1;
    const layer = (name: string) => {
      const out = new Int16Array(map.width * map.height).fill(-1);
      const data = map.layers.find((l) => l.name === name)?.data;
      if (data) for (let i = 0; i < data.length; i++) if (data[i]) out[i] = (data[i] & GID_MASK) - fg;
      return out;
    };
    this.floor = layer('floor');
    this.walls = layer('walls');
    this.decor = layer('decor');
    this.veg = layer('vegetation');
    this.lib = new MaterialLibrary(scene);
    this.fallbackFloor = this.lib.get(this.cfg.floor.concrete_floor as MaterialCfg);
    this.varNoise = tileableNoise(256, 8, 101, 3);
    this.tintNoise = tileableNoise(256, 6, 202, 2);
    this.edgeNoise = tileableNoise(256, 32, 303, 2);
    this.makeBushTextures();
    this.canopyKey = this.makeCanopyTexture();
    ensureObjectSprites(scene);
    this.wallVar = document.createElement('canvas');
    this.wallVar.width = 256;
    this.wallVar.height = 256;
    const vctx = this.wallVar.getContext('2d') as CanvasRenderingContext2D;
    const vimg = vctx.createImageData(256, 256);
    const amt = this.cfg.wallVariation.amount;
    for (let i = 0; i < 256 * 256; i++) {
      const g = 128 + (this.varNoise[i] - 0.5) * 2 * amt * 255;
      vimg.data[i * 4] = g;
      vimg.data[i * 4 + 1] = g;
      vimg.data[i * 4 + 2] = g;
      vimg.data[i * 4 + 3] = 255;
    }
    vctx.putImageData(vimg, 0, 0);
  }

  // ================================================================ публичное

  /** Подгрузить чанки вокруг камеры, выгрузить дальние, покачать кусты и кроны. */
  update(cam: Phaser.Cameras.Scene2D.Camera, time: number): void {
    this.frame++;
    const v = cam.worldView;
    const S = this.S;
    const cx0 = Math.floor(v.x / S);
    const cy0 = Math.floor(v.y / S);
    const cx1 = Math.floor((v.right - 1) / S);
    const cy1 = Math.floor((v.bottom - 1) / S);
    const maxCx = Math.ceil(this.width / this.N) - 1;
    const maxCy = Math.ceil(this.height / this.N) - 1;
    // Видимые — сразу, кольцо вокруг — в рамках бюджета кадра
    const ring: Array<[number, number, number]> = [];
    for (let cy = cy0 - 1; cy <= cy1 + 1; cy++)
      for (let cx = cx0 - 1; cx <= cx1 + 1; cx++) {
        if (cx < 0 || cy < 0 || cx > maxCx || cy > maxCy) continue;
        const ch = this.chunks.get(this.key(cx, cy));
        if (ch) {
          ch.used = this.frame;
          continue;
        }
        const visible = cx >= cx0 && cx <= cx1 && cy >= cy0 && cy <= cy1;
        if (visible) this.bake(cx, cy);
        else ring.push([cx, cy, Math.abs(cx - (cx0 + cx1) / 2) + Math.abs(cy - (cy0 + cy1) / 2)]);
      }
    if (ring.length) {
      ring.sort((a, b) => a[2] - b[2]);
      const t0 = performance.now();
      for (const [cx, cy] of ring) {
        if (performance.now() - t0 > this.cfg.bakePerFrameMs) break;
        this.bake(cx, cy);
      }
    }
    this.evict();
    // Покачивание растительности в видимых чанках; спрайты за кадром выключены
    const vc = this.cfg.vegetation;
    const t = time / 1000;
    for (const ch of this.chunks.values()) {
      const inView = ch.cx >= cx0 && ch.cx <= cx1 && ch.cy >= cy0 && ch.cy <= cy1;
      if (inView !== ch.shown) this.showChunk(ch, inView);
      if (!inView) continue;
      for (const wt of ch.water) {
        wt.tilePositionX = wt.x + t * 7;
        wt.tilePositionY = wt.y + Math.sin(t * 0.6) * 6;
      }
      for (const b of ch.bushes) {
        const s = Math.sin(t * vc.swaySpeed + b.phase);
        b.img.setRotation(b.rot + s * vc.swayAmount);
        b.img.setScale(b.scale * (1 + Math.sin(t * vc.swaySpeed * 0.7 + b.phase * 2) * 0.025));
      }
      for (const c of ch.canopies) {
        // Порыв ветра — волна, бегущая по лесу с запада на восток
        const gust = 0.55 + 0.45 * Math.sin(t * vc.gustSpeed - (c.x + c.y * 0.6) * vc.gustWave);
        const s = Math.sin(t * vc.canopySpeed + c.phase) * gust;
        const s2 = Math.sin(t * vc.canopySpeed * 1.7 + c.phase * 1.3) * gust;
        c.img.setPosition(c.x + (s + gust * 0.5) * vc.canopyShift, c.y + s2 * 0.35 * vc.canopyShift);
        c.img.setRotation(c.rot + s * vc.canopySway);
        c.img.setScale(c.scale * (1 + s2 * 0.015));
      }
    }
  }

  destroy(): void {
    for (const ch of this.chunks.values()) this.dropChunk(ch);
    this.chunks.clear();
    for (const k of [...this.bushKeys, this.canopyKey]) if (this.scene.textures.exists(k)) this.scene.textures.remove(k);
  }

  // ================================================================ чанки

  private key(cx: number, cy: number): number {
    return cy * 4096 + cx;
  }

  private evict(): void {
    const max = this.cfg.maxChunks;
    if (this.chunks.size <= max) return;
    const list = [...this.chunks.values()].sort((a, b) => a.used - b.used);
    for (const ch of list) {
      if (this.chunks.size <= max) break;
      if (ch.used >= this.frame) continue;
      this.dropChunk(ch);
      this.chunks.delete(this.key(ch.cx, ch.cy));
    }
  }

  private dropChunk(ch: Chunk): void {
    ch.floor.destroy();
    ch.walls?.destroy();
    for (const b of ch.bushes) b.img.destroy();
    for (const c of ch.canopies) c.img.destroy();
    for (const w of ch.water) w.destroy();
    for (const k of [ch.floorKey, ch.wallKey]) if (k && this.scene.textures.exists(k)) this.scene.textures.remove(k);
  }

  private showChunk(ch: Chunk, on: boolean): void {
    ch.shown = on;
    for (const b of ch.bushes) b.img.setVisible(on);
    for (const c of ch.canopies) c.img.setVisible(on);
    for (const w of ch.water) w.setVisible(on);
  }

  private bake(cx: number, cy: number): void {
    const S = this.S;
    const x0 = cx * S;
    const y0 = cy * S;
    const floorKey = `wf_${this.uid}_${cx}_${cy}`;
    const ft = this.scene.textures.createCanvas(floorKey, S, S);
    if (!ft) return;
    const fctx = ft.getContext();
    this.bakeFloor(fctx, cx, cy);
    this.bakeFloorOverlays(fctx, cx, cy);
    this.bakeShadows(fctx, cx, cy);
    ft.refresh();
    const floor = this.scene.add.image(x0, y0, floorKey).setOrigin(0).setDepth(this.depths.floor);

    let wallKey: string | null = null;
    let walls: Phaser.GameObjects.Image | null = null;
    if (this.hasWalls(cx, cy)) {
      wallKey = `ww_${this.uid}_${cx}_${cy}`;
      const wt = this.scene.textures.createCanvas(wallKey, S, S);
      if (wt) {
        this.bakeWalls(wt.getContext(), cx, cy);
        wt.refresh();
        walls = this.scene.add.image(x0, y0, wallKey).setOrigin(0).setDepth(this.depths.walls);
      }
    }
    const bushes = this.makeBushes(cx, cy);
    const canopies = this.makeCanopies(cx, cy);
    const water = this.makeWater(cx, cy);
    this.chunks.set(this.key(cx, cy), { cx, cy, floorKey, wallKey, floor, walls, bushes, canopies, water, used: this.frame, shown: true });
  }

  // ================================================================ доступ к тайлам

  private idx(tx: number, ty: number): number {
    return tx < 0 || ty < 0 || tx >= this.width || ty >= this.height ? -1 : ty * this.width + tx;
  }

  private wallAt(tx: number, ty: number): string | null {
    const i = this.idx(tx, ty);
    if (i < 0) return null;
    const id = this.walls[i];
    return id >= 0 ? this.keys[id] : null;
  }

  private floorMatAt(tx: number, ty: number): Material | null {
    const i = this.idx(tx, ty);
    if (i < 0) return null;
    const id = this.floor[i];
    if (id < 0) return this.fallbackFloor;
    let m = this.floorMats.get(id);
    if (!m) {
      const c = (this.cfg.floor as Record<string, MaterialCfg>)[this.keys[id]];
      m = c ? this.lib.get(c) : this.fallbackFloor;
      this.floorMats.set(id, m);
    }
    return m;
  }

  private hasWalls(cx: number, cy: number): boolean {
    const N = this.N;
    for (let ty = cy * N - 1; ty <= (cy + 1) * N; ty++)
      for (let tx = cx * N - 1; tx <= (cx + 1) * N; tx++) {
        const k = this.wallAt(tx, ty);
        // Деревья рисуются спрайтами крон — только лес слою стен не нужен
        if (k && k !== 'tree') return true;
      }
    return false;
  }

  // ================================================================ пол

  private bakeFloor(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const N = this.N;
    const S = this.S;
    const x0 = cx * S;
    const y0 = cy * S;
    if (!this.scratch) this.scratch = ctx.createImageData(S, S);
    const img = this.scratch;
    const out = img.data;
    const vc = this.cfg.variation;
    const vs = vc.scale;
    const amount = vc.amount * 2;
    const tintAmt = vc.tintAmount * 2;
    const wob = vc.edgeWobble;
    const macro = vc.edgeMacro;
    const vn = this.varNoise;
    const tn = this.tintNoise;
    const en = this.edgeNoise;
    const spills: Spill[] = [];
    for (let ty = 0; ty < N; ty++)
      for (let tx = 0; tx < N; tx++) {
        const gx = cx * N + tx;
        const gy = cy * N + ty;
        const m = this.floorMatAt(gx, gy);
        if (!m) {
          for (let py = 0; py < TS; py++) {
            let o = ((ty * TS + py) * S + tx * TS) * 4;
            for (let px = 0; px < TS; px++, o += 4) {
              out[o] = 10;
              out[o + 1] = 12;
              out[o + 2] = 10;
              out[o + 3] = 255;
            }
          }
          continue;
        }
        // Кто «наползает» на этот тайл
        spills.length = 0;
        const hard = !!m.cfg.hard;
        const water = m.cfg.tex.startsWith('procedural:');
        const prio = hard ? -1 : (m.cfg.prio ?? 0);
        {
          for (const [dx, dy] of NEIGH8) {
            const nm = this.floorMatAt(gx + dx, gy + dy);
            if (!nm || nm === m || nm.cfg.hard) continue;
            const np = nm.cfg.prio ?? 0;
            if (hard) {
              // природное покрытие слегка заходит на рукотворное (трава на краю асфальта),
              // на воду — сильнее: берег получается неровным, без «ступенек» по тайлам
              const w = (nm.cfg.spill ?? 0) * (water ? 1.1 : 0.45);
              if (w > 0) spills.push({ m: nm, dx, dy, w, up: true });
              continue;
            }
            if (np === prio) continue;
            // Граница между природными покрытиями гуляет в обе стороны по общему шуму
            const w = Math.max(nm.cfg.spill ?? 0, m.cfg.spill ?? 0);
            if (w > 0) spills.push({ m: nm, dx, dy, w, up: np > prio });
          }
        }
        const md = m.data;
        const ms = m.size;
        for (let py = 0; py < TS; py++) {
          const wy = y0 + ty * TS + py;
          const rowM = (wy % ms) * ms;
          const nRow = (Math.floor(wy / vs) & 255) << 8;
          const eRow = (wy & 255) << 8;
          let o = ((ty * TS + py) * S + tx * TS) * 4;
          for (let px = 0; px < TS; px++, o += 4) {
            const wx = x0 + tx * TS + px;
            let si = (rowM + (wx % ms)) * 4;
            let r = md[si];
            let g = md[si + 1];
            let b = md[si + 2];
            if (spills.length) {
              // мелкая рябь края + крупное «виляние», чтобы границы не были прямыми
              const e = (en[eRow | (wx & 255)] - 0.5) * wob + (tn[(((wy >> 1) & 255) << 8) | ((wx >> 1) & 255)] - 0.5) * macro;
              let best = 0;
              let bm: Material | null = null;
              for (const s of spills) {
                let d: number;
                if (s.dx === 0) d = s.dy < 0 ? py : TS - 1 - py;
                else if (s.dy === 0) d = s.dx < 0 ? px : TS - 1 - px;
                else {
                  const ex = s.dx < 0 ? px : TS - 1 - px;
                  const ey = s.dy < 0 ? py : TS - 1 - py;
                  d = Math.sqrt(ex * ex + ey * ey);
                }
                const shift = hard ? 1 + e : s.up ? EDGE_BIAS + e : -(EDGE_BIAS + e);
                const t = (s.w * shift - d) / 4;
                if (t > best) {
                  best = t;
                  bm = s.m;
                }
              }
              if (bm) {
                const w = best > 1 ? 1 : best;
                si = (((wy % bm.size) * bm.size) + (wx % bm.size)) * 4;
                r += (bm.data[si] - r) * w;
                g += (bm.data[si + 1] - g) * w;
                b += (bm.data[si + 2] - b) * w;
              }
            }
            const ni = nRow | (Math.floor(wx / vs) & 255);
            const k = 1 + (vn[ni] - 0.5) * amount;
            const h = (tn[ni] - 0.5) * tintAmt;
            out[o] = r * k * (1 + h);
            out[o + 1] = g * k;
            out[o + 2] = b * k * (1 - h);
            out[o + 3] = 255;
          }
        }
      }
    ctx.putImageData(img, 0, 0);
  }

  private bakeFloorOverlays(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const N = this.N;
    const S = this.S;
    for (let ty = 0; ty < N; ty++)
      for (let tx = 0; tx < N; tx++) {
        const gx = cx * N + tx;
        const gy = cy * N + ty;
        const i = this.idx(gx, gy);
        if (i < 0) continue;
        const x = tx * TS;
        const y = ty * TS;
        const fid = this.floor[i];
        const fk = fid >= 0 ? this.keys[fid] : '';
        const overlay = (this.cfg.floor as Record<string, MaterialCfg>)[fk]?.overlay;
        if (overlay === 'road_h') P.paintRoadLine(ctx, x, y, true, gx, gy);
        else if (overlay === 'road_v') P.paintRoadLine(ctx, x, y, false, gx, gy);
        else if (overlay === 'rails_h') P.paintRails(ctx, x, y, true);
        else if (overlay === 'rails_v') P.paintRails(ctx, x, y, false);
        else if (overlay === 'linoleum') P.paintLinoleum(ctx, x, y, gx, gy);
        const did = this.decor[i];
        if (did >= 0) P.paintDecor(ctx, this.keys[did], x, y, gx, gy);
      }
    void S;
  }

  /** Тени на полу: AO у стен, падающие тени, тени крон, южные грани стен. */
  private bakeShadows(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const N = this.N;
    const S = this.S;
    const L = this.cfg.light;
    const vc = this.cfg.vegetation;
    const M = 3;
    const tx0 = cx * N - M;
    const ty0 = cy * N - M;
    const tx1 = (cx + 1) * N + M;
    const ty1 = (cy + 1) * N + M;
    const lx = (tx: number) => tx * TS - cx * S;
    const ly = (ty: number) => ty * TS - cy * S;

    // Южная грань стен-массивов (видна «высота» стены)
    for (let ty = ty0; ty < ty1; ty++)
      for (let tx = tx0; tx < tx1; tx++) {
        const k = this.wallAt(tx, ty);
        if (!k || !MASS.has(k)) continue;
        const below = this.wallAt(tx, ty + 1);
        if (below && (MASS.has(below) || below === 'window')) continue;
        const m = this.wallMaterial(k);
        const [r, g, b] = m ? m.avg : [80, 80, 80];
        const grad = ctx.createLinearGradient(0, ly(ty + 1), 0, ly(ty + 1) + L.southFace);
        grad.addColorStop(0, `rgba(${r * 0.42},${g * 0.42},${b * 0.42},1)`);
        grad.addColorStop(1, `rgba(${r * 0.28},${g * 0.28},${b * 0.28},0.9)`);
        ctx.fillStyle = grad;
        ctx.fillRect(lx(tx), ly(ty + 1), TS, L.southFace);
      }

    const shape = (pass: 'ao' | 'drop') => {
      ctx.beginPath();
      for (let ty = ty0; ty < ty1; ty++)
        for (let tx = tx0; tx < tx1; tx++) {
          const k = this.wallAt(tx, ty);
          if (!k || NO_SHADOW.has(k) || k === 'tree') continue;
          if (k === 'window' && pass === 'drop') continue;
          const x = lx(tx) - SHADOW_OFF;
          const y = ly(ty);
          if (ROUND.has(k)) {
            ctx.moveTo(x + TS / 2 + 13, y + TS / 2);
            ctx.arc(x + TS / 2, y + TS / 2, 13, 0, Math.PI * 2);
          } else if (MASS.has(k)) ctx.rect(x, y, TS, TS);
          else ctx.rect(x + 3, y + 3, TS - 6, TS - 6);
        }
    };
    const cast = (pass: 'ao' | 'drop', alpha: number, blur: number, dx: number, dy: number) => {
      ctx.save();
      ctx.shadowColor = `rgba(0,0,0,${alpha})`;
      ctx.shadowBlur = blur;
      ctx.shadowOffsetX = SHADOW_OFF + dx;
      ctx.shadowOffsetY = dy;
      ctx.fillStyle = '#000';
      shape(pass);
      ctx.fill();
      ctx.restore();
    };
    cast('ao', L.aoAlpha, L.aoBlur, 0, 0);
    cast('drop', L.shadowAlpha, L.shadowBlur, L.shadowX, L.shadowY);
    // Тени крон — дальше и мягче (деревья выше стен)
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${L.shadowAlpha * 0.9})`;
    ctx.shadowBlur = L.shadowBlur * 1.6;
    ctx.shadowOffsetX = SHADOW_OFF + L.shadowX * 2.2;
    ctx.shadowOffsetY = L.shadowY * 2.2;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    for (let ty = ty0; ty < ty1; ty++)
      for (let tx = tx0; tx < tx1; tx++) {
        if (this.wallAt(tx, ty) !== 'tree') continue;
        const x = lx(tx) - SHADOW_OFF + TS / 2;
        const y = ly(ty) + TS / 2;
        ctx.moveTo(x + vc.canopyRadius, y);
        ctx.arc(x, y, vc.canopyRadius * 0.95, 0, Math.PI * 2);
      }
    ctx.fill();
    ctx.restore();
  }

  // ================================================================ стены и объекты

  private wallMaterial(key: string): Material | null {
    const c = (this.cfg.walls as Record<string, MaterialCfg>)[key] ?? (this.cfg.props as Record<string, MaterialCfg>)[key];
    return c ? this.lib.get(c) : null;
  }

  private pattern(ctx: CanvasRenderingContext2D, m: Material, x0: number, y0: number): CanvasPattern | null {
    const p = ctx.createPattern(m.canvas, 'repeat');
    p?.setTransform(new DOMMatrix([1, 0, 0, 1, -x0, -y0]));
    return p;
  }

  private bakeWalls(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const N = this.N;
    const S = this.S;
    const x0 = cx * S;
    const y0 = cy * S;
    const M = 1;
    const tx0 = cx * N - M;
    const ty0 = cy * N - M;
    const tx1 = (cx + 1) * N + M;
    const ty1 = (cy + 1) * N + M;
    const lx = (tx: number) => tx * TS - x0;
    const ly = (ty: number) => ty * TS - y0;
    const isMass = (tx: number, ty: number) => {
      const k = this.wallAt(tx, ty);
      return !!k && MASS.has(k);
    };
    const pats = new Map<string, CanvasPattern | null>();
    const pat = (k: string) => {
      if (!pats.has(k)) {
        const m = this.wallMaterial(k);
        pats.set(k, m ? this.pattern(ctx, m, x0, y0) : null);
      }
      return pats.get(k) ?? null;
    };

    // 1) Стены-массивы: сплошная заливка текстурой
    for (const k of MASS) {
      const p = pat(k);
      ctx.beginPath();
      let any = false;
      for (let ty = ty0; ty < ty1; ty++)
        for (let tx = tx0; tx < tx1; tx++)
          if (this.wallAt(tx, ty) === k) {
            ctx.rect(lx(tx), ly(ty), TS, TS);
            any = true;
          }
      if (!any) continue;
      ctx.fillStyle = p ?? '#555';
      ctx.fill();
      // лёгкий «верх» стены — светлее пола
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fill();
    }
    // Крупная вариация яркости по всем стенам-массивам
    {
      ctx.beginPath();
      let any = false;
      for (let ty = ty0; ty < ty1; ty++)
        for (let tx = tx0; tx < tx1; tx++)
          if (isMass(tx, ty)) {
            ctx.rect(lx(tx), ly(ty), TS, TS);
            any = true;
          }
      const vp = any ? ctx.createPattern(this.wallVar, 'repeat') : null;
      if (vp) {
        const k = this.cfg.wallVariation.scale;
        vp.setTransform(new DOMMatrix([k, 0, 0, k, -x0, -y0]));
        ctx.save();
        ctx.globalCompositeOperation = 'overlay';
        ctx.fillStyle = vp;
        ctx.fill();
        ctx.restore();
      }
    }
    // 2) Фаски и контур по открытым сторонам стен
    for (let ty = ty0; ty < ty1; ty++)
      for (let tx = tx0; tx < tx1; tx++) {
        const k = this.wallAt(tx, ty);
        if (!k || !MASS.has(k)) continue;
        const x = lx(tx);
        const y = ly(ty);
        const open = { t: !isMass(tx, ty - 1), l: !isMass(tx - 1, ty), b: !isMass(tx, ty + 1), r: !isMass(tx + 1, ty) };
        P.bevel(ctx, x, y, TS, TS, 0.2, 0.42, open);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        if (open.t) ctx.fillRect(x, y, TS, 1);
        if (open.l) ctx.fillRect(x, y, 1, TS);
        if (open.b) ctx.fillRect(x, y + TS - 1, TS, 1);
        if (open.r) ctx.fillRect(x + TS - 1, y, 1, TS);
        if (k === 'machinery') {
          // болты и патрубки
          const r = P.tileRng(tx, ty, 21);
          ctx.fillStyle = 'rgba(20,22,24,0.8)';
          for (let i = 0; i < 4; i++) ctx.fillRect(x + 4 + r() * 22, y + 4 + r() * 22, 3, 3);
          if (r() < 0.5) {
            ctx.fillStyle = 'rgba(90,96,100,0.9)';
            ctx.fillRect(x + 6, y + 13, TS - 12, 6);
            ctx.fillStyle = 'rgba(0,0,0,0.35)';
            ctx.fillRect(x + 6, y + 18, TS - 12, 1);
          }
        }
      }
    // 3) Объекты
    const horizontalAt = (tx: number, ty: number, same: (k: string | null) => boolean) => same(this.wallAt(tx - 1, ty)) || same(this.wallAt(tx + 1, ty)) || !(same(this.wallAt(tx, ty - 1)) || same(this.wallAt(tx, ty + 1)));
    const solidOrWindow = (k: string | null) => !!k && (MASS.has(k) || k === 'window');
    for (let ty = ty0; ty < ty1; ty++)
      for (let tx = tx0; tx < tx1; tx++) {
        const k = this.wallAt(tx, ty);
        if (!k || MASS.has(k)) continue;
        const x = lx(tx);
        const y = ly(ty);
        switch (k) {
          case 'crate': {
            const p = pat('crate');
            if (p) P.paintCrate(ctx, p, x, y, tx, ty);
            break;
          }
          case 'barrel':
            P.paintBarrel(ctx, x, y, tx, ty);
            break;
          case 'locker':
            P.paintLocker(ctx, x, y);
            break;
          case 'fuel_pump':
            P.paintPump(ctx, x, y);
            break;
          case 'sandbags':
            P.paintSandbags(ctx, x, y, horizontalAt(tx, ty, (q) => q === 'sandbags'), tx, ty);
            break;
          case 'rock': {
            const p = pat('rock');
            if (p) P.paintRock(ctx, p, x, y, tx, ty);
            break;
          }
          case 'wreck': {
            const p = pat('wreck');
            ctx.fillStyle = p ?? '#5a3b2a';
            ctx.fillRect(x + 1, y + 1, TS - 2, TS - 2);
            P.bevel(ctx, x + 1, y + 1, TS - 2, TS - 2, 0.18, 0.5);
            break;
          }
          case 'window':
            P.paintWindow(ctx, x, y, horizontalAt(tx, ty, solidOrWindow));
            break;
          case 'fence_chain':
            P.paintChainFence(ctx, x, y, horizontalAt(tx, ty, (q) => q === 'fence_chain'), tx, ty);
            break;
        }
      }
    // Кроны деревьев — отдельные спрайты (makeCanopies), тени от них запечены в пол
  }

  // ================================================================ вода

  private isWater(tx: number, ty: number): boolean {
    const i = this.idx(tx, ty);
    return i >= 0 && this.floor[i] >= 0 && this.keys[this.floor[i]] === 'water';
  }

  private makeWater(cx: number, cy: number): Phaser.GameObjects.TileSprite[] {
    const out: Phaser.GameObjects.TileSprite[] = [];
    if (!this.scene.textures.exists('water_caustic')) return out;
    const N = this.N;
    for (let ty = cy * N; ty < (cy + 1) * N; ty++)
      for (let tx = cx * N; tx < (cx + 1) * N; tx++) {
        if (!this.isWater(tx, ty) || !this.isWater(tx - 1, ty) || !this.isWater(tx + 1, ty) || !this.isWater(tx, ty - 1) || !this.isWater(tx, ty + 1)) continue;
        const ts = this.scene.add
          .tileSprite(tx * TS, ty * TS, TS, TS, 'water_caustic')
          .setOrigin(0)
          .setDepth(this.depths.floor + 0.5)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setAlpha(0.12);
        out.push(ts);
      }
    return out;
  }

  // ================================================================ кусты

  private makeBushTextures(): void {
    const size = 64;
    for (let v = 0; v < 4; v++) {
      const key = `bush_${this.uid}_${v}`;
      const t = this.scene.textures.createCanvas(key, size, size);
      if (!t) continue;
      P.paintBush(t.getContext(), size, v);
      t.refresh();
      this.bushKeys.push(key);
    }
  }

  /** Одна текстура с CANOPY_VARIANTS кадрами крон (кадр — номер варианта). */
  private makeCanopyTexture(): string {
    const key = `canopy_${this.uid}`;
    const F = CANOPY_FRAME * CANOPY_RES;
    const t = this.scene.textures.createCanvas(key, F * CANOPY_VARIANTS, F);
    if (!t) return key;
    const ctx = t.getContext();
    for (let v = 0; v < CANOPY_VARIANTS; v++) {
      ctx.save();
      ctx.translate(v * F, 0);
      ctx.scale(CANOPY_RES, CANOPY_RES);
      P.paintCanopy(ctx, CANOPY_FRAME / 2, CANOPY_FRAME / 2, this.cfg.vegetation.canopyRadius, v, 991);
      ctx.restore();
      t.add(String(v), 0, v * F, 0, F, F);
    }
    t.refresh();
    return key;
  }

  private makeCanopies(cx: number, cy: number): Canopy[] {
    const out: Canopy[] = [];
    if (!this.scene.textures.exists(this.canopyKey)) return out;
    const N = this.N;
    const R = this.cfg.vegetation.canopyRadius;
    for (let ty = cy * N; ty < (cy + 1) * N; ty++)
      for (let tx = cx * N; tx < (cx + 1) * N; tx++) {
        if (this.wallAt(tx, ty) !== 'tree') continue;
        const r = P.tileRng(tx, ty, 16);
        const frame = String(Math.floor(r() * CANOPY_VARIANTS));
        const scale = (R + (P.hash2(tx, ty, 14) - 0.5) * 4) / R / CANOPY_RES;
        const rot = r() * Math.PI * 2;
        const shade = Math.round(222 + r() * 33);
        const x = tx * TS + TS / 2;
        const y = ty * TS + TS / 2;
        const img = this.scene.add
          .image(x, y, this.canopyKey, frame)
          .setDepth(this.depths.vegetation + 0.5)
          .setRotation(rot)
          .setScale(scale)
          .setTint(Phaser.Display.Color.GetColor(shade, shade, Math.round(shade * 0.96)));
        out.push({ img, phase: r() * Math.PI * 2, rot, scale, x, y });
      }
    return out;
  }

  private makeBushes(cx: number, cy: number): Bush[] {
    const out: Bush[] = [];
    const N = this.N;
    const vc = this.cfg.vegetation;
    for (let ty = cy * N; ty < (cy + 1) * N; ty++)
      for (let tx = cx * N; tx < (cx + 1) * N; tx++) {
        const i = this.idx(tx, ty);
        if (i < 0 || this.veg[i] < 0) continue;
        const r = P.tileRng(tx, ty, 15);
        const key = this.bushKeys[Math.floor(r() * this.bushKeys.length)];
        if (!key) continue;
        const scale = ((vc.bushRadius * 2) / 64) * (0.9 + r() * 0.3) * 1.25;
        const rot = r() * Math.PI * 2;
        const img = this.scene.add
          .image(tx * TS + TS / 2 + (r() - 0.5) * 6, ty * TS + TS / 2 + (r() - 0.5) * 6, key)
          .setDepth(this.depths.vegetation)
          .setAlpha(vc.bushAlpha)
          .setRotation(rot)
          .setScale(scale);
        out.push({ img, phase: r() * Math.PI * 2, rot, scale });
      }
    return out;
  }
}
