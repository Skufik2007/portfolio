/**
 * Туман войны:
 *  - маска видимости (полигон из VisionSystem) — прямая для слоя сущностей и инвертированная для тумана;
 *  - «память» исследованных тайлов — CanvasTexture W×H, растянутая на карту (линейная фильтрация даёт мягкие края);
 *  - ночное затемнение, луч фонаря, зелёный фильтр ПНВ.
 */
import Phaser from 'phaser';
import type { RaidWorld } from '../../systems/raid/RaidWorld';

export class FogRenderer {
  readonly visGfx: Phaser.GameObjects.Graphics;
  readonly entityMask: Phaser.Display.Masks.GeometryMask;
  private readonly fogMask: Phaser.Display.Masks.GeometryMask;
  private readonly fogTex: Phaser.Textures.CanvasTexture;
  private readonly fogImage: Phaser.GameObjects.Image;
  private readonly img: ImageData;
  /** Непрозрачность тумана по тайлам (до размытия). */
  private readonly raw: Uint8ClampedArray;
  private readonly tmp: Uint8ClampedArray;
  private readonly ctx: CanvasRenderingContext2D;
  private dirty = true;
  private refreshTimer = 0;
  private readonly nightShade: Phaser.GameObjects.Rectangle;
  private readonly beam: Phaser.GameObjects.Graphics;
  private readonly nvgTint: Phaser.GameObjects.Rectangle;
  private revealed = false;
  private readonly alphaExplored: number;
  private readonly alphaUnexplored: number;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly world: RaidWorld,
    depth: number,
  ) {
    const g = world.grid;
    const fog = world.perception.vision.fog;
    this.alphaExplored = Math.round((world.night ? fog.nightExploredAlpha : fog.exploredAlpha) * 255);
    this.alphaUnexplored = Math.round((world.night ? fog.nightUnexploredAlpha : fog.unexploredAlpha) * 255);

    this.visGfx = scene.make.graphics({}, false);
    this.entityMask = this.visGfx.createGeometryMask();
    this.fogMask = this.visGfx.createGeometryMask();
    this.fogMask.setInvertAlpha(true);

    const key = `fog_${Date.now()}`;
    const tex = scene.textures.createCanvas(key, g.width, g.height);
    if (!tex) throw new Error('Не удалось создать текстуру тумана');
    this.fogTex = tex;
    this.ctx = tex.getContext();
    this.img = this.ctx.createImageData(g.width, g.height);
    this.raw = new Uint8ClampedArray(g.width * g.height).fill(this.alphaUnexplored);
    this.tmp = new Uint8ClampedArray(g.width * g.height);
    for (let i = 0; i < g.width * g.height; i++) this.img.data[i * 4 + 3] = this.alphaUnexplored;
    this.fogImage = scene.add.image(0, 0, key).setOrigin(0).setScale(g.tileSize).setDepth(depth);
    this.fogImage.setMask(this.fogMask);

    this.nightShade = scene.add
      .rectangle(0, 0, scene.scale.width, scene.scale.height, 0x020410, world.night ? world.perception.vision.nightAmbientAlpha : 0)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(depth - 1);
    this.beam = scene.add.graphics().setDepth(depth - 0.5).setBlendMode(Phaser.BlendModes.ADD);
    this.nvgTint = scene.add
      .rectangle(0, 0, scene.scale.width, scene.scale.height, 0x55ff66, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(depth + 1)
      .setBlendMode(Phaser.BlendModes.MULTIPLY)
      .setVisible(false);
    scene.scale.on('resize', this.onResize, this);
  }

  private onResize(size: Phaser.Structs.Size): void {
    this.nightShade.setSize(size.width, size.height);
    this.nvgTint.setSize(size.width, size.height);
  }

  update(dt: number, revealAll: boolean): void {
    const w = this.world;
    const vis = w.playerVision;
    // Полигон видимости -> маска
    const g = this.visGfx;
    g.clear();
    g.fillStyle(0xffffff, 1);
    const pts = vis.points;
    if (pts.length >= 6) {
      g.beginPath();
      g.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
      g.closePath();
      g.fillPath();
    }
    // Исследованные тайлы
    if (revealAll && !this.revealed) {
      this.revealed = true;
      this.raw.fill(this.alphaExplored);
      this.dirty = true;
    }
    if (w.newlyExplored.length) {
      for (const i of w.newlyExplored) this.raw[i] = this.alphaExplored;
      w.newlyExplored.length = 0;
      this.dirty = true;
    }
    this.refreshTimer -= dt;
    if (this.dirty && this.refreshTimer <= 0) {
      this.blurInto();
      this.ctx.putImageData(this.img, 0, 0);
      this.fogTex.refresh();
      this.dirty = false;
      this.refreshTimer = 0.1;
    }
    // Луч фонаря (виден ночью как световой конус)
    this.beam.clear();
    const p = w.player;
    const nvg = w.night && p.nvgOn && w.hasItemEquipped(p, 'nvg');
    this.nvgTint.setVisible(nvg);
    this.nightShade.setAlpha(w.night ? (nvg ? 0.1 : w.perception.vision.nightAmbientAlpha) : 0);
    if (p.flashlightOn && w.hasFlashlight(p)) {
      const fl = w.perception.vision.flashlight;
      const half = (fl.fovDeg * Math.PI) / 360;
      const r = fl.range * w.grid.tileSize;
      this.beam.fillStyle(0xfff2c0, w.night ? 0.14 : 0.05);
      this.beam.beginPath();
      // луч выходит из оружия (фонарь на цевье), а не из головы
      const ws = w.combat.weaponStats(p);
      const o = ws ? w.combat.muzzlePoint(p, p.facing, ws) : { x: p.eyeX, y: p.eyeY };
      this.beam.moveTo(o.x, o.y);
      const steps = 12;
      for (let i = 0; i <= steps; i++) {
        const a = p.facing - half + (2 * half * i) / steps;
        // ограничиваем луч полигоном видимости по этому направлению
        let d = r;
        const rel = a - vis.facing;
        const idx = nearestIndex(vis.relAngles, vis.count, Math.atan2(Math.sin(rel), Math.cos(rel)));
        if (idx >= 0) d = Math.min(r, vis.dists[idx]);
        this.beam.lineTo(p.eyeX + Math.cos(a) * d, p.eyeY + Math.sin(a) * d);
      }
      this.beam.closePath();
      this.beam.fillPath();
    }
  }

  /** Мягкие края исследованной области: два прохода размытия 3×3 (без «ступенек» по тайлам). */
  private blurInto(): void {
    const W = this.world.grid.width;
    const H = this.world.grid.height;
    const a = this.raw;
    const t = this.tmp;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const l = x > 0 ? a[i - 1] : a[i];
        const r = x < W - 1 ? a[i + 1] : a[i];
        t[i] = (l + a[i] * 2 + r) >> 2;
      }
    const d = this.img.data;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const u = y > 0 ? t[i - W] : t[i];
        const b = y < H - 1 ? t[i + W] : t[i];
        d[i * 4 + 3] = (u + t[i] * 2 + b) >> 2;
      }
  }

  destroy(): void {
    this.scene.scale.off('resize', this.onResize, this);
    this.fogImage.destroy();
    this.visGfx.destroy();
    this.nightShade.destroy();
    this.beam.destroy();
    this.nvgTint.destroy();
  }
}

function nearestIndex(arr: Float64Array, n: number, v: number): number {
  if (n === 0) return -1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= v) lo = mid;
    else hi = mid;
  }
  return Math.abs(arr[lo] - v) < Math.abs(arr[hi] - v) ? lo : hi;
}
