/** Главное меню: продолжить, новая игра (выбор сложности), сохранения (слоты, файлы, копии), настройки. */
import Phaser from 'phaser';
import { G } from '../core/GameState';
import { ysdk } from '../platform/YandexSdk';
import { t } from '../i18n';
import { h, UILayer } from '../ui/dom';
import { openSettings } from '../ui/SettingsPanel';
import { openSavesPanel, storageNote } from '../ui/SavesPanel';
import type { Difficulty } from '../systems/profile/Profile';
import { WorldRenderer, type MapLayersJson } from './world/WorldRenderer';
import { applyAtmosphere } from './world/Atmosphere';

export class MainMenuScene extends Phaser.Scene {
  private layer!: UILayer;
  private world: WorldRenderer | null = null;

  constructor() {
    super('MainMenu');
  }

  create(): void {
    this.drawBackdrop();
    this.layer = new UILayer('menu');
    this.render();
    this.events.once('shutdown', () => {
      this.layer.destroy();
      this.world?.destroy();
      this.world = null;
    });
    // игра загружена и интерфейс показан — сообщаем платформе (LoadingAPI.ready срабатывает один раз)
    ysdk.gameReady();
    G.audio.playAmbient([{ name: 'music_hub', volume: 0.15 }, { name: 'amb_wind', volume: 0.06 }], true);
  }

  /** Процедурный фон: фрагмент карты в тумане. */
  private drawBackdrop(): void {
    this.world = new WorldRenderer(this, this.cache.tilemap.get('map_zone_north').data as MapLayersJson, { floor: 0, walls: 5, vegetation: 6 });
    const cam = this.cameras.main;
    cam.setZoom(0.8);
    applyAtmosphere(cam, 'menu');
    cam.centerOn(150 * 32, 150 * 32);
    this.tweens.add({ targets: cam, scrollX: cam.scrollX + 1200, scrollY: cam.scrollY - 600, duration: 120000, yoyo: true, repeat: -1 });
    this.add.rectangle(0, 0, 200 * 32, 200 * 32, 0x000000, 0.55).setOrigin(0).setDepth(10);
  }

  override update(time: number): void {
    this.world?.update(this.cameras.main, time);
  }

  private render(): void {
    const el = this.layer.el;
    el.innerHTML = '';
    const hasProfile = !!G.profile;
    const box = h(
      'div',
      { class: 'menu-box' },
      h('div', { class: 'menu-title' }, t('game.title')),
      h('div', { class: 'menu-sub' }, t('game.subtitle')),
      hasProfile
        ? h('button', { class: 'btn primary', onclick: () => this.scene.start('Hub') }, `${t('menu.continue')} — ${G.profile?.nickname} (ур. ${G.profile?.level})`)
        : null,
      h('button', { class: 'btn', onclick: () => this.newGameAnySlot() }, t('menu.newGame')),
      h('button', { class: 'btn', onclick: () => this.openSaves() }, t('menu.saves')),
      h('button', { class: 'btn', onclick: () => openSettings() }, t('menu.settings')),
      h('button', { class: 'btn ghost', onclick: () => this.credits() }, t('menu.credits')),
      storageNote(),
    );
    el.appendChild(h('div', { class: 'menu-screen' }, box));
  }

  private openSaves(hint?: string): void {
    openSavesPanel(
      {
        play: () => this.scene.start('Hub'),
        newGame: (slot) => this.newGame(slot),
        changed: () => this.render(),
      },
      hint,
    );
  }

  /** Новая игра в первом свободном слоте; если свободных нет — выбрать, какой перезаписать. */
  private newGameAnySlot(): void {
    const free = G.store.freeSlot();
    if (free === null) this.openSaves(t('saves.allUsed'));
    else this.newGame(free);
  }

  private newGame(slot: number): void {
    // основной режим — «Обычный»; хардкор — по выбору, с бонусами
    let diff: Difficulty = 'casual';
    const nick = h('input', { type: 'text', value: 'Наёмник', maxlength: '20' }) as HTMLInputElement;
    const cards: HTMLElement[] = [];
    const card = (d: Difficulty, title: string, desc: string) => {
      const c = h('div', { class: `diff-card ${d === diff ? 'sel' : ''}` }, h('b', null, title), h('div', { class: 'small dim' }, desc));
      c.addEventListener('click', () => {
        diff = d;
        cards.forEach((x) => x.classList.remove('sel'));
        c.classList.add('sel');
      });
      cards.push(c);
      return c;
    };
    const overlay = h(
      'div',
      { class: 'modal-overlay' },
      h(
        'div',
        { class: 'modal' },
        h('h2', null, `${t('menu.newGame')} — ${t('saves.newGameSlot', { n: slot })}`),
        h('div', { class: 'row gap' }, h('span', null, t('menu.nickname')), nick),
        h('div', { class: 'dim small' }, t('menu.difficulty')),
        card('casual', t('menu.casual'), t('menu.casualDesc')),
        card('hardcore', t('menu.hardcore'), t('menu.hardcoreDesc')),
        h(
          'div',
          { class: 'row gap' },
          h(
            'button',
            {
              class: 'btn primary',
              onclick: () => {
                overlay.remove();
                G.newGame(nick.value.trim(), diff, slot);
                // первый вход в сохранение — вступительный ролик и обучение
                this.scene.start('Intro');
              },
            },
            t('menu.start'),
          ),
          h('button', { class: 'btn ghost', onclick: () => overlay.remove() }, t('common.cancel')),
        ),
      ),
    );
    document.getElementById('ui-root')?.appendChild(overlay);
    nick.focus();
  }

  private credits(): void {
    const overlay = h(
      'div',
      { class: 'modal-overlay', onclick: () => overlay.remove() },
      h(
        'div',
        { class: 'modal' },
        h('h2', null, t('menu.credits')),
        h('p', { class: 'small' }, 'Код, карта, тайлсет, спрайты и все звуки сгенерированы процедурно для этого проекта. Движок: Phaser 3 (MIT). Сборка: Vite (MIT). Подробности — в CREDITS.md.'),
        h('p', { class: 'small dim' }, 'Механики вдохновлены жанром extraction-шутеров; названия, сеттинг и контент — собственные.'),
        h('button', { class: 'btn' }, t('common.ok')),
      ),
    );
    document.getElementById('ui-root')?.appendChild(overlay);
  }
}
