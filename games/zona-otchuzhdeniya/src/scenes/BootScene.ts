/** Загрузка: тайлсет и карты из манифеста, процедурная генерация спрайтов, загрузка сейва. */
import Phaser from 'phaser';
import { MAPS, MATERIAL_TEXTURES, TEXTURES } from '../core/AssetManifest';
import { G } from '../core/GameState';
import { items } from '../config/GameData';
import { notify } from '../ui/Notifications';
import { randomTip } from '../ui/LoadingTips';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    const w = this.scale.width;
    const h = this.scale.height;
    const bar = this.add.rectangle(w / 2 - 150, h / 2, 0, 6, 0xc9a54a).setOrigin(0, 0.5);
    this.add.rectangle(w / 2, h / 2, 300, 8).setStrokeStyle(1, 0x4a5446);
    this.add.text(w / 2, h / 2 - 28, 'МЁРТВАЯ ПОЛОСА', { fontFamily: 'Segoe UI, Arial', fontSize: '22px', color: '#d6d3c4' }).setOrigin(0.5);
    this.load.on('progress', (p: number) => (bar.width = 300 * p));
    this.add
      .text(w / 2, h / 2 + 60, `Совет: ${randomTip()}`, { fontFamily: 'Segoe UI, Arial', fontSize: '13px', color: '#8a8f80', align: 'center', wordWrap: { width: Math.min(560, w - 40) } })
      .setOrigin(0.5, 0);

    for (const [k, url] of Object.entries(MATERIAL_TEXTURES)) this.load.image(`mat_${k}`, url);
    for (const m of Object.values(MAPS)) this.load.tilemapTiledJSON(m.key, m.url);
    for (const t of TEXTURES) if (t.url) this.load.image(t.key, t.url);
  }

  create(): void {
    for (const t of TEXTURES) {
      if (this.textures.exists(t.key) || !t.draw) continue;
      const tex = this.textures.createCanvas(t.key, t.w, t.h);
      if (!tex) continue;
      t.draw(tex.getContext(), t.w, t.h);
      tex.refresh();
    }
    try {
      items(); // валидация данных при старте
    } catch (e) {
      console.error(e);
      notify(`Ошибка данных: ${(e as Error).message}`, 'bad', 15000);
    }
    // Сцена ролика (только dev, адрес ?trailer): мимо меню и сохранений — сразу в поставленный рейд
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('trailer')) {
      void import('../dev/TrailerScene').then((m) => m.startTrailer(this));
      return;
    }
    // Сначала сверяем сохранения с папкой saves/ (там может быть более свежая копия)
    this.add.text(this.scale.width / 2, this.scale.height / 2 + 26, 'Загрузка сохранений…', { fontFamily: 'Segoe UI, Arial', fontSize: '13px', color: '#8a8f80' }).setOrigin(0.5);
    void G.initSaves()
      .catch((e) => console.error(e))
      .finally(() => {
        try {
          if (G.hasSave()) G.loadProfile();
        } catch (e) {
          console.error(e);
          notify(`Не удалось загрузить сохранение: ${(e as Error).message}`, 'bad', 10000);
        }
        this.scene.start('MainMenu');
      });
  }
}
