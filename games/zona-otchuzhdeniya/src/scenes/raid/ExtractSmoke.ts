/**
 * Зелёный дым над действующими выходами: столб медленно поднимающихся клубов, чтобы выход было проще найти.
 * Рисуется в слое сущностей под маской обзора: сквозь стены и вне поля зрения дыма не видно. Выход «действующий», если через него можно уйти прямо сейчас
 * (ExtractionSystem.status = 'ok'): закрытые, неоплаченные, без питания и т. п. не дымят.
 */
import Phaser from 'phaser';
import type { ExtractionSystem } from '../../systems/raid/ExtractionSystem';
import type { RaidWorld } from '../../systems/raid/RaidWorld';
import { CLOUD_VARIANTS, ensureEffectTextures } from './EffectSprites';

/** Клубов на один выход. */
const PUFFS = 7;
/** Период подъёма одного клуба, с. */
const RISE_SEC = 5;

export class ExtractSmoke {
  private readonly views: Phaser.GameObjects.Image[][] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly world: RaidWorld,
    private readonly extraction: ExtractionSystem,
    private readonly layer: Phaser.GameObjects.Layer,
  ) {
    ensureEffectTextures(scene);
  }

  update(): void {
    const w = this.world;
    const ts = w.grid.tileSize;
    const list = this.extraction.available;
    list.forEach((ex, i) => {
      let puffs = this.views[i];
      if (!puffs) {
        puffs = [];
        for (let k = 0; k < PUFFS; k++) {
          // поверх персонажей внутри слоя
          const img = this.scene.add.image(0, 0, `fx_cloud_${k % CLOUD_VARIANTS}`).setDepth(1000).setTint(0x4cff6a);
          this.layer.add(img);
          puffs.push(img);
        }
        this.views[i] = puffs;
      }
      const on = this.extraction.status(ex) === 'ok';
      const r = ex.def.rect;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      puffs.forEach((img, k) => {
        if (!on) {
          img.setVisible(false);
          return;
        }
        // фаза клуба: рождается у земли, поднимается (вверх по экрану), растёт и тает
        const ph = (w.time / RISE_SEC + k / PUFFS) % 1;
        const drift = Math.sin(w.time * 0.4 + k * 1.7) * ts * 0.6;
        img.setVisible(true);
        img.setPosition(cx + drift * ph, cy - ph * ts * 5);
        img.setDisplaySize(ts * (1.2 + ph * 2.4), ts * (1.2 + ph * 2.4));
        img.setRotation(k + w.time * 0.15 * (k % 2 ? 1 : -1));
        img.setAlpha(0.6 * Math.sin(Math.PI * ph));
      });
    });
  }

  destroy(): void {
    for (const p of this.views) for (const img of p) img.destroy();
    this.views.length = 0;
  }
}
