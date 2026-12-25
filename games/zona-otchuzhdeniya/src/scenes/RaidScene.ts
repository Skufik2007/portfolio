/**
 * Сцена рейда: отрисовка мира (тайлы Tiled, двери, контейнеры), туман войны, звук,
 * управление игроком, HUD, отладка. Логика — в RaidWorld/RaidSession (без Phaser).
 */
import Phaser from 'phaser';
import { Balance, items } from '../config/GameData';
import { MAPS } from '../core/AssetManifest';
import { WorldRenderer, type MapLayersJson } from './world/WorldRenderer';
import { applyAtmosphere } from './world/Atmosphere';
import { ensureObjectSprites, OBJ_RES } from './world/ObjectSprites';
import { ysdk } from '../platform/YandexSdk';
import { G } from '../core/GameState';
import { degToRad, formatTime } from '../core/math';
import { t } from '../i18n';
import { h } from '../ui/dom';
import { DebugMenu } from '../ui/DebugMenu';
import { Hud, type QuickSlotView } from '../ui/raid/Hud';
import { iconUrl } from '../ui/inventory/ItemIcons';
import { renderBodyMap, statusIcons } from '../ui/raid/HealthPanel';
import { openSettings } from '../ui/SettingsPanel';
import { allItems, autoPlace, characterGrids, QUICK_KEYS, slotAccepts, slotForDef } from '../systems/inventory/Equipment';
import { createItem, type ItemInstance } from '../systems/inventory/Item';
import { hasEffect, fullHeal, inPain } from '../systems/health/BodyParts';
import { nvgActive, nvgCfg, nvgFlared } from '../systems/perception/NightVision';
import { RaidSession } from '../systems/raid/RaidSession';
import { BEN_BOSSES, BOSSES } from '../systems/ai/boss/BossConfig';
import type { Interaction } from '../systems/raid/RaidWorld';
import type { RaidOutcome } from '../systems/raid/RaidResult';
import type { DoorState } from '../systems/world/WorldGrid';
import { CharacterView } from './views/CharacterView';
import { FogRenderer } from './raid/FogRenderer';
import { SoundFeedback } from './raid/SoundFeedback';
import { EntityRenderer } from './raid/EntityRenderer';
import { PlayerController } from './raid/PlayerController';
import { RaidOverlays } from './raid/RaidOverlays';
import { GroundItemInfo } from './raid/GroundItemInfo';
import { ExtractSmoke } from './raid/ExtractSmoke';
import { Tutorial } from './raid/Tutorial';
import { hideRaidLoading } from '../ui/LoadingTips';
import { NvgGlowRenderer } from './raid/NvgGlowRenderer';
import { hint } from '../ui/Hints';

const DEPTH = {
  floor: 0,
  decor: 1,
  containers: 3,
  entities: 10,
  player: 11,
  playerFx: 12,
  doors: 14,
  walls: 15,
  vegetation: 16,
  fog: 20,
  sound: 25,
  reticle: 26,
  debug: 30,
};

export class RaidScene extends Phaser.Scene {
  session!: RaidSession;
  hud!: Hud;
  private fog!: FogRenderer;
  private soundFx!: SoundFeedback;
  private entities!: EntityRenderer;
  private controller!: PlayerController;
  private overlays!: RaidOverlays;
  private groundInfo!: GroundItemInfo;
  private nvgGlow!: NvgGlowRenderer;
  private extractSmoke!: ExtractSmoke;
  /** Обучение после вступительного ролика (только в таком рейде). */
  private tutorial: Tutorial | null = null;
  private worldView!: WorldRenderer;
  private debugMenu!: DebugMenu;
  entityLayer!: Phaser.GameObjects.Layer;
  private playerView!: CharacterView;
  private doorSprites: Phaser.GameObjects.Image[] = [];
  private doorState: boolean[] = [];
  private containerSprites = new Map<string, Phaser.GameObjects.Image>();
  private camPos = { x: 0, y: 0 };
  private ended = false;
  private teleportMode = false;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private overlay: HTMLElement | null = null;
  private interaction: Interaction | null = null;
  private debugGfx!: Phaser.GameObjects.Graphics;
  private reticle!: Phaser.GameObjects.Graphics;
  private lastHp = 0;
  private hadContusion = false;
  private bodyKey = '';

  constructor() {
    super('Raid');
  }

  get world() {
    return this.session.world;
  }

  create(): void {
    const profile = G.profile;
    if (!profile) {
      this.scene.start('MainMenu');
      return;
    }
    this.ended = false;
    this.doorSprites = [];
    this.doorState = [];
    this.containerSprites = new Map();
    const req = G.raidRequest ?? { mapId: 'zone_north', night: false, practice: false, seed: `${Date.now()}` };
    // отладочные флажки, включённые в тире, в настоящий рейд не переносятся
    if (!req.practice && !G.debug.enabled) Object.assign(G.debug, { god: false, noclip: false, showAi: false, showSounds: false, revealMap: false, timeScale: 1, bossDebug: false });
    const meta = MAPS[req.mapId] ?? MAPS.zone_north;
    this.session = new RaidSession(profile, req, this.cache.tilemap.get(meta.key).data, G.casual);
    const w = this.world;
    w.godMode = G.debug.god;
    // сцена ролика (только dev, ?trailer): расставить игрока и выход, убрать обычный ИИ — до отрисовки мира
    if (import.meta.env.DEV) G.trailer?.prepare(this);

    // --- Мир: запечённые чанки (текстуры, переходы, тени, стены, кусты) ---
    this.worldView = new WorldRenderer(this, this.cache.tilemap.get(meta.key).data as MapLayersJson, { floor: DEPTH.floor, walls: DEPTH.walls, vegetation: DEPTH.vegetation });

    ensureObjectSprites(this);
    // --- Двери ---
    for (const door of w.grid.doors) {
      const s = this.add.image(0, 0, door.material.id === 'door_metal' ? 'door_hd_metal' : 'door_hd_wood').setDepth(DEPTH.doors).setScale(1 / OBJ_RES);
      this.doorSprites.push(s);
      this.doorState.push(!door.open);
      this.placeDoorSprite(door, s);
    }
    // --- Контейнеры и рубильники (мебель видна всегда, как статичная геометрия) ---
    for (const c of this.session.containers.values()) {
      const key = this.textures.exists(`cont_hd_${c.table}`) ? `cont_hd_${c.table}` : 'cont_hd_default';
      const img = this.add.image(w.grid.tileCenter(c.tx), w.grid.tileCenter(c.ty), key).setDepth(DEPTH.containers).setScale(1 / OBJ_RES);
      this.containerSprites.set(c.id, img);
    }
    for (const sw of w.map.switches) this.add.image(w.grid.tileCenter(sw.tx), w.grid.tileCenter(sw.ty), 'switch_hd').setDepth(DEPTH.containers).setScale(1 / OBJ_RES);

    // --- Сущности под маской видимости ---
    this.entityLayer = this.add.layer().setDepth(DEPTH.entities);
    this.fog = new FogRenderer(this, w, DEPTH.fog);
    this.entityLayer.setMask(this.fog.entityMask);
    this.entities = new EntityRenderer(this, w, this.entityLayer, DEPTH.playerFx, DEPTH.fog - 0.7, DEPTH.player - 0.5);
    this.playerView = new CharacterView(this, w.player);
    this.playerView.root.setDepth(DEPTH.player);
    this.entities.playerView = this.playerView;
    this.soundFx = new SoundFeedback(this, w, DEPTH.sound);
    // свечение ПНВ — над туманом и зелёным фильтром ПНВ (видно в темноте при прямой видимости)
    this.nvgGlow = new NvgGlowRenderer(this, w, DEPTH.fog + 1.5);
    // зелёный дым над действующими выходами — виден поверх тумана
    this.extractSmoke = new ExtractSmoke(this, w, this.session.extraction, this.entityLayer);
    this.debugGfx = this.add.graphics().setDepth(DEPTH.debug);
    this.reticle = this.add.graphics().setDepth(DEPTH.reticle);

    // --- Камера ---
    const cam = this.cameras.main;
    cam.setBounds(0, 0, w.grid.pixelWidth, w.grid.pixelHeight);
    cam.setZoom(Balance.player.camera.zoom);
    applyAtmosphere(cam, w.night ? 'night' : 'day');
    this.camPos = { x: w.player.x, y: w.player.y };
    cam.centerOn(this.camPos.x, this.camPos.y);

    // --- UI ---
    this.hud = new Hud();
    this.controller = new PlayerController(w, this.hud);
    this.overlays = new RaidOverlays(this, this.session, this.hud);
    this.groundInfo = new GroundItemInfo(this.session);
    this.debugMenu = new DebugMenu(this.debugActions(), (id, count) => this.debugGive(id, count), {
      bosses: [...BOSSES, ...BEN_BOSSES].map((b) => ({ id: b.id, name: b.name })),
      spawnBoss: (id) => this.debugSpawnBossById(id),
      giveAmmo: (count) => this.debugGiveAmmo(count),
    });
    // тир: меню F1 (боссы, оружие, патроны) — без «Режима тестирования»
    if (req.practice && !req.tutorial && !G.debug.enabled) this.time.delayedCall(800, () => this.hud.message(t('debug.rangeHint'), 6));
    // обучение: пробуждение в тире, лейтенант, задачи
    this.tutorial = req.tutorial
      ? new Tutorial({ scene: this, world: w, session: this.session, inventoryOpen: () => this.overlays.inventoryOpen, skip: () => this.endRaid('survived', 'Обучение') })
      : null;
    if (req.tutorial) this.cameras.main.fadeIn(1800, 0, 0, 0);
    G.input.attachCanvas(this.game.canvas);
    this.game.canvas.style.cursor = 'none';
    G.input.clearEdges();
    G.audio.playAmbient(w.night ? [{ name: 'amb_wind', volume: 0.25 }, { name: 'amb_crickets', volume: 0.2 }] : [{ name: 'amb_wind', volume: 0.35 }]);
    if (G.settings.hints && !profile.flags.hintRaid) {
      this.hud.message(t('raid.hintMove'), 6);
      this.time.delayedCall(6500, () => this.hud.message(t('raid.hintInv'), 6));
      profile.flags.hintRaid = true;
    }
    this.lastHp = this.totalHp();
    if (w.night) hint('night');
    w.hitListeners.push((target, out, info) => {
      if (!target.isPlayer) return;
      hint('firstHit');
      const dealt = out.damage.dealt;
      const head = out.part === 'head';
      this.hud.hitFrom(info.fromAngle, dealt / 35 + (head ? 0.4 : 0), head);
      this.controller.showHealthFor(4);
      this.cameras.main.shake(90 + Math.min(160, dealt * 3), Math.min(0.012, 0.003 + dealt * 0.00015));
      G.audio.play('hit_me', { volume: 0.7 });
    });
    this.events.once('shutdown', () => this.cleanup());
    ysdk.gameplayStart();
    // мир построен — убрать экран загрузки (совет успеют дочитать)
    hideRaidLoading();
  }

  private totalHp(): number {
    let s = 0;
    for (const ps of Object.values(this.world.player.health.parts)) s += Math.max(0, ps.hp);
    return s;
  }

  private placeDoorSprite(door: DoorState, s: Phaser.GameObjects.Image): void {
    const ts = this.world.grid.tileSize;
    if (!door.open) {
      s.setOrigin(0.5, 0.5);
      s.setPosition(door.tx * ts + ts / 2, door.ty * ts + ts / 2);
      s.setRotation(door.horizontal ? 0 : Math.PI / 2);
    } else if (door.horizontal) {
      // Открытая дверь: полотно повёрнуто на 90° у петли
      s.setOrigin(0, 0.5);
      s.setRotation(Math.PI / 2);
      s.setPosition(door.tx * ts + 4, door.ty * ts);
    } else {
      s.setOrigin(0, 0.5);
      s.setRotation(0);
      s.setPosition(door.tx * ts, door.ty * ts + 4);
    }
  }

  private debugActions() {
    return [
      { label: t('debug.teleport'), run: () => (this.teleportMode = true) },
      { label: t('debug.heal'), run: () => fullHeal(this.world.player.health) },
      { label: t('debug.killAll'), run: () => this.session.debugKillAll() },
      { label: t('debug.endExtract'), run: () => this.endRaid('survived', 'Отладка') },
      { label: t('debug.endDie'), run: () => this.endRaid('died', null) },
      { label: t('debug.shortTimer'), run: () => (this.world.duration = this.world.time + 60) },
      { label: t('debug.bossSpawn'), run: () => this.debugBossSpawn() },
      { label: t('debug.bossWhere'), run: () => this.debugBossWhere() },
      { label: t('debug.bossKill'), run: () => this.debugBossKill() },
      { label: t('debug.bossDraw'), run: () => (G.debug.bossDebug = !G.debug.bossDebug) },
      { label: t('debug.benSpawn'), run: () => this.debugBenSpawn() },
      { label: t('debug.benKillSquad'), run: () => this.debugBenKillSquad() },
      { label: t('debug.benWhere'), run: () => this.debugBenWhere() },
    ];
  }

  // ===================== Отладка Бена =====================
  private benPings: Array<{ x: number; y: number; until: number; boss: boolean }> = [];

  private debugBenSpawn(): void {
    const p = this.world.player;
    const sq = this.session.director.debugSpawnBenNear(p.x, p.y);
    this.hud.message(sq?.commander ? t('debug.benSpawned', { n: sq.alive().length }) : t('debug.bossNone'), 3);
  }

  private debugBenKillSquad(): void {
    const n = this.session.director.debugKillBenSquad();
    this.hud.message(n ? t('debug.benKilled', { n }) : t('debug.bossNone'), 3);
  }

  private debugBenWhere(): void {
    const w = this.world;
    const p = w.player;
    const ts = w.grid.tileSize;
    const lines: string[] = [];
    this.benPings = [];
    for (const sq of this.session.director.benSquads) {
      for (const ch of [sq.commander, ...sq.members]) {
        if (!ch?.alive) continue;
        const d = Math.round(Math.hypot(ch.x - p.x, ch.y - p.y) / ts);
        lines.push(`${ch.name}: ${d} м (${String(ch.tags.aiState ?? '—')})`);
        this.benPings.push({ x: ch.x, y: ch.y, until: w.time + 6, boss: ch === sq.commander });
      }
    }
    if (!lines.length) {
      this.hud.message(t('debug.bossNone'), 3);
      return;
    }
    this.hud.showTopRight(h('div', null, ...lines.map((l) => h('div', { class: 'small' }, l))), w.time, 7);
  }

  // ===================== Отладка босса =====================
  /** Точка «где босс» на несколько секунд. */
  private bossPing: { x: number; y: number; until: number } | null = null;

  private debugBossSpawn(): void {
    const p = this.world.player;
    const boss = this.session.director.debugSpawnBossNear(p.x, p.y);
    this.hud.message(boss ? `${boss.name} со свитой — рядом` : t('debug.bossNone'), 3);
  }

  private debugBossWhere(): void {
    const p = this.world.player;
    const boss = this.session.director.aliveBosses()[0];
    if (!boss) {
      this.hud.message(t('debug.bossNone'), 3);
      return;
    }
    const ts = this.world.grid.tileSize;
    const d = Math.round(Math.hypot(boss.x - p.x, boss.y - p.y) / ts);
    const dirs = ['В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ', 'С', 'СВ'];
    const a = Math.atan2(boss.y - p.y, boss.x - p.x);
    const dir = dirs[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
    this.hud.message(`${boss.name}: ${d} м, ${dir} (${boss.tags.aiState ?? '—'})`, 5);
    this.bossPing = { x: boss.x, y: boss.y, until: this.world.time + 6 };
  }

  private debugBossKill(): void {
    const w = this.world;
    const boss = this.session.director.aliveBosses()[0];
    if (!boss) {
      this.hud.message(t('debug.bossNone'), 3);
      return;
    }
    // «от игрока» — чтобы можно было проверить задание
    const hit = { damage: 9999, penetration: 999, armorDamagePct: 0, lightBleedChance: 0, heavyBleedChance: 0, fragmentationChance: 0 };
    for (const part of ['head', 'thorax'] as const) w.damageCharacter(boss, part, part === 'head' ? 'head' : null, hit, { attacker: w.player, weaponId: '', ammoId: '', fromAngle: 0, distance: 10, cause: 'bullet' });
  }

  /** Отладочная отрисовка группы босса (переключатель в меню F1). */
  private drawBossDebug(g: Phaser.GameObjects.Graphics): void {
    const w = this.world;
    const ts = w.grid.tileSize;
    for (const sq of this.session.director.squads) {
      g.lineStyle(2, 0xff9040, 0.8);
      for (const r of sq.territory.rects) g.strokeRect(r.x, r.y, r.w, r.h);
      g.lineStyle(1, 0xffd060, 0.7);
      for (const p of sq.patrol) g.strokeCircle(p.x, p.y, 5);
      if (sq.stronghold) g.strokeRect(sq.stronghold.x - 8, sq.stronghold.y - 8, 16, 16);
      const boss = sq.boss;
      if (boss?.alive && boss.shield) {
        // дуга щита, взгляд и куда он хочет повернуться
        const half = degToRad(boss.shield.cfg.arcDeg / 2);
        g.lineStyle(3, 0x60ff60, 0.9);
        g.beginPath();
        g.arc(boss.x, boss.y, boss.shield.radiusPx, boss.facing - half, boss.facing + half, false);
        g.strokePath();
        g.lineStyle(2, 0x60ff60, 0.9);
        g.lineBetween(boss.x, boss.y, boss.x + Math.cos(boss.facing) * ts * 2.5, boss.y + Math.sin(boss.facing) * ts * 2.5);
        g.lineStyle(1, 0xffffff, 0.6);
        g.lineBetween(boss.x, boss.y, boss.x + Math.cos(boss.intent.lookAngle) * ts * 3, boss.y + Math.sin(boss.intent.lookAngle) * ts * 3);
        // позиции слота укрытия (занятая — сплошная)
        const c = sq.cfg.coverSlot;
        for (const side of [-1, 1]) {
          const p = sq.offsetFromBoss(c.offset.back, c.offset.side * side);
          if (!p) continue;
          const taken = sq.slot.ids.some((id) => {
            const gch = w.characterById(id);
            return !!gch && Math.hypot(gch.x - p.x, gch.y - p.y) < ts;
          });
          if (taken) {
            g.fillStyle(0x40a0ff, 0.5);
            g.fillCircle(p.x, p.y, 6);
          }
          g.lineStyle(1, 0x40a0ff, 0.9);
          g.strokeCircle(p.x, p.y, 6);
        }
      }
      // линии огня охраны: красная — выстрел заблокирован (через босса/щит)
      for (const gch of sq.guards) {
        const ff = gch.tags.ffLine as { x0: number; y0: number; x1: number; y1: number; blocked: boolean; t: number } | undefined;
        if (!gch.alive || !ff || w.time - ff.t > 0.4) continue;
        g.lineStyle(1, ff.blocked ? 0xff3030 : 0x30ff60, 0.8);
        g.lineBetween(ff.x0, ff.y0, ff.x1, ff.y1);
      }
      if (sq.order) {
        g.lineStyle(1, 0xff60ff, 0.8);
        g.strokeCircle(sq.order.x, sq.order.y, 10);
      }
    }
    this.drawBenDebug(g);
  }

  /** Отладка отряда Бена: зона, маршруты, память боя, обход, выходы, линии прицеливания, реактивная струя. */
  private drawBenDebug(g: Phaser.GameObjects.Graphics): void {
    const w = this.world;
    const ts = w.grid.tileSize;
    for (const sq of this.session.director.benSquads) {
      g.lineStyle(2, 0xff5050, 0.6);
      for (const r of sq.territory.rects) g.strokeRect(r.x, r.y, r.w, r.h);
      g.lineStyle(1, 0xffb060, 0.5);
      for (const route of sq.routes) {
        g.beginPath();
        route.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        g.closePath();
        g.strokePath();
      }
      // опасные точки (труп — приманка, откуда стреляли, где погиб свой)
      for (const d of sq.memory.dangers) {
        if (d.until < w.time) continue;
        g.lineStyle(2, d.reason === 'corpse' ? 0xa040ff : 0xff3030, 0.7);
        g.strokeCircle(d.x, d.y, d.r);
      }
      // последняя известная позиция противника: яркость = достоверность
      const lk = sq.memory.lastKnown;
      if (lk) {
        const c = sq.memory.confidence(w.time);
        g.lineStyle(3, 0xffff40, 0.25 + c * 0.75);
        g.strokeCircle(lk.x, lk.y, 12);
        g.lineBetween(lk.x - 16, lk.y, lk.x + 16, lk.y);
        g.lineBetween(lk.x, lk.y - 16, lk.x, lk.y + 16);
      }
      if (sq.debug.altRoute?.length) {
        g.lineStyle(2, 0x40e0ff, 0.8);
        g.beginPath();
        sq.debug.altRoute.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        g.strokePath();
      }
      for (const e of sq.debug.exits ?? []) {
        g.lineStyle(2, 0x60ff60, 0.9);
        g.strokeRect(e.x - 10, e.y - 10, 20, 20);
      }
      if (sq.debug.command) {
        g.lineStyle(2, 0xff2020, 0.9);
        g.strokeRect(sq.debug.command.x - 8, sq.debug.command.y - 8, 16, 16);
      }
      if (sq.alertPoint && sq.phase === 'alert') {
        g.lineStyle(1, 0xffa0ff, 0.8);
        g.strokeCircle(sq.alertPoint.x, sq.alertPoint.y, 14);
      }
      for (const ch of [sq.commander, ...sq.members]) {
        if (!ch?.alive) continue;
        // линия прицеливания
        g.lineStyle(1, ch.aiming ? 0xff6060 : 0xffffff, ch.aiming ? 0.8 : 0.3);
        g.lineBetween(ch.eyeX, ch.eyeY, ch.eyeX + Math.cos(ch.facing) * ts * 6, ch.eyeY + Math.sin(ch.facing) * ts * 6);
        const o = sq.orderFor(ch.id);
        if (o?.to && o.status === 'running') {
          g.lineStyle(1, 0x80c0ff, 0.5);
          g.lineBetween(ch.x, ch.y, o.to.x, o.to.y);
        }
        // зона реактивной струи у гранатомётчика с гранатомётом в руках
        const wpn = ch.activeWeapon;
        const bb = wpn ? items().get(wpn.id).weapon?.launcher?.backblast : undefined;
        if (bb) {
          const back = ch.facing + Math.PI;
          const half = (bb.arcDeg * Math.PI) / 360;
          const L = bb.lengthMeters * ts;
          g.fillStyle(0xff8030, 0.18);
          g.beginPath();
          g.moveTo(ch.x, ch.y);
          g.arc(ch.x, ch.y, L, back - half, back + half, false);
          g.closePath();
          g.fillPath();
        }
      }
    }
    for (const bp of this.benPings) {
      if (w.time > bp.until) continue;
      g.lineStyle(3, bp.boss ? 0xff2020 : 0x40ff60, 0.9);
      g.strokeCircle(bp.x, bp.y, 16 + Math.sin(w.time * 8) * 4);
    }
  }

  private debugSpawnBossById(id: string): void {
    const p = this.world.player;
    const name = this.session.director.debugSpawnBossByIdNear(id, p.x, p.y);
    this.hud.message(name ? t('debug.bossSpawnedNamed', { name }) : t('debug.bossNone'), 3);
  }

  /** Патроны к оружию в руках: тот же тип, что заряжен, иначе первый подходящий по калибру. */
  private debugGiveAmmo(count: number): void {
    const db = items();
    const wpn = this.world.player.activeWeapon;
    const wd = wpn ? db.get(wpn.id).weapon : undefined;
    if (!wpn || !wd) {
      this.hud.message(t('debug.noWeapon'), 2);
      return;
    }
    const loaded = wpn.chamber ?? wpn.mag?.ammo?.[wpn.mag.ammo.length - 1] ?? wpn.ammo?.[0];
    const ammo = loaded && db.get(loaded).ammo ? loaded : db.all().find((d) => d.ammo?.caliber === wd.caliber)?.id;
    if (ammo) this.debugGive(ammo, count);
  }

  private debugGive(id: string, count: number): void {
    const db = items();
    const def = db.get(id);
    // оружие — сразу заряженным (первый патрон своего калибра)
    const fillAmmo = def.weapon ? db.all().find((d) => d.ammo?.caliber === def.weapon?.caliber)?.id : undefined;
    let left = count;
    while (left > 0) {
      const n = Math.min(left, def.stack);
      const it = createItem(db, id, { count: n, withDefaults: true, examined: true, fillAmmo, chambered: !!fillAmmo });
      const eq = this.world.player.equipment;
      // оружие (и броню, рюкзак…) — сразу в свободный подходящий слот
      const free = slotForDef(def).find((s) => !eq.slots[s] && slotAccepts(db, eq, s, it));
      if (free) eq.slots[free] = it;
      else if (!autoPlace(db, characterGrids(eq, { includeSecure: true }), it)) {
        this.world.dropItem(this.world.player, it);
      }
      left -= n;
    }
    this.world.player.markInventoryChanged();
  }

  override update(_time: number, deltaMs: number): void {
    if (this.ended) return;
    const input = G.input;
    const dtReal = Math.min(0.05, deltaMs / 1000);
    const dt = dtReal * G.debug.timeScale;
    const w = this.world;
    const p = w.player;
    w.godMode = G.debug.god;

    // --- Меню / отладка / оверлеи ---
    if (input.pressed('debug')) this.debugMenu.toggle(G.debug.enabled || w.setup.request.practice);
    if (input.pressed('menu')) {
      if (this.overlays.anyOpen()) this.overlays.closeAll();
      else this.toggleEscMenu();
    }
    this.overlays.handleInput();
    const uiBlocking = !!this.overlay || this.overlays.blocksGameplay();

    // --- Ввод игрока -> Intent ---
    const cam = this.cameras.main;
    const wp = cam.getWorldPoint(input.mouse.x, input.mouse.y);
    const it = p.intent;
    it.moveX = 0;
    it.moveY = 0;
    const mouseOverUi = this.overlays.mouseCaptured();
    if (!uiBlocking && p.alive) {
      if (input.isDown('up')) it.moveY -= 1;
      if (input.isDown('down')) it.moveY += 1;
      if (input.isDown('left')) it.moveX -= 1;
      if (input.isDown('right')) it.moveX += 1;
      it.lookAngle = Math.atan2(wp.y - (p.eyeY || p.y), wp.x - (p.eyeX || p.x));
      it.sprint = input.isDown('sprint');
      it.aim = input.mouse.right && !mouseOverUi;
      it.fire = input.mouse.left && !mouseOverUi && !this.teleportMode;
      it.firePressed = input.mouse.leftPressed && !mouseOverUi && !this.teleportMode;
      it.lean = input.isDown('leanLeft') ? -1 : input.isDown('leanRight') ? 1 : 0;
      if (input.pressed('extracts')) this.showClock();
      if (this.teleportMode && input.mouse.leftPressed) {
        p.x = wp.x;
        p.y = wp.y;
        this.teleportMode = false;
      }
    } else {
      it.sprint = false;
      it.fire = false;
      it.firePressed = false;
      it.aim = false;
      it.lean = 0;
    }
    this.controller.handle(wp, this.interaction, uiBlocking);

    // --- Симуляция ---
    w.noclip = G.debug.noclip;
    this.session.update(dt);
    if (import.meta.env.DEV) G.trailer?.update(dt);

    // --- Обзор и туман ---
    w.computePlayerVision();
    this.fog.update(dtReal, G.debug.revealMap);

    // --- Двери ---
    w.grid.doors.forEach((door, i) => {
      if (this.doorState[i] !== door.open) {
        this.doorState[i] = door.open;
        this.placeDoorSprite(door, this.doorSprites[i]);
      }
    });
    for (const [id, img] of this.containerSprites) img.setAlpha(this.session.containers.get(id)?.searched ? 0.75 : 1);

    // --- Звук, сущности, игрок, камера ---
    this.soundFx.process(w.playerHeard);
    this.soundFx.update(dtReal);
    this.showHeardSpeech();
    this.entities.update(dtReal);
    this.nvgGlow.update();
    this.extractSmoke.update();
    this.tutorial?.update();
    this.playerView.update(dtReal, w.time);
    this.updateCamera(dtReal, wp.x, wp.y);
    this.worldView.update(cam, this.time.now);
    this.drawReticle(wp.x, wp.y);

    // --- HUD ---
    this.interaction = p.alive && !uiBlocking ? w.findInteraction(p) : null;
    this.hud.setPrompt(this.interaction ? this.session.promptFor(this.interaction) : '');
    this.updateGroundInfo(wp.x, wp.y, !uiBlocking && p.alive && !mouseOverUi);
    this.hud.setStamina((p.legs / p.legsMax) * 100, (p.arms / p.armsMax) * 100);
    const gid = this.controller.grenadeId;
    const gcount = gid ? this.controller.grenadeOptions().find((o) => o.id === gid)?.count ?? 0 : 0;
    this.hud.setGear(p.activeWeapon, gid && gcount ? `G: ${items().get(gid).short} ×${gcount}` : null);
    this.hud.setQuickSlots(this.quickSlotViews());
    this.hud.setProgress(p.action && p.action.label ? p.action.label : null, p.action ? p.action.elapsed / p.action.duration : 0);
    for (const m of w.playerMessages.splice(0)) this.hud.message(m, 2);
    this.updateExtractHud();
    this.updateHealthHud();
    this.hud.update(dtReal, w.time);
    this.overlays.update(dtReal);
    this.updateFps(dtReal);
    this.drawDebug();

    // --- Конец рейда ---
    const end = this.session.checkEnd();
    if (end && !this.ended) this.endRaid(end.outcome, end.extractName);
    if (!p.alive && !this.ended) this.endRaid('died', null);
    input.endFrame();
  }

  /** Отсчёт эвакуации; в «Обычном» режиме — счётчик патронов. Маркеров выходов на экране нет: выходы — по карте (M). */
  private updateExtractHud(): void {
    const w = this.world;
    const cd = this.session.extraction.countdown();
    if (cd) {
      hint('extractZone');
      if (cd.blocked) this.hud.setBanner(`${cd.name}: ${cd.blocked}`);
      else this.hud.setBanner(t('raid.extracting', { t: cd.left.toFixed(1) }));
    } else this.hud.setBanner(null);
    if (!G.casual) {
      this.hud.setAmmo(null);
      return;
    }
    const wpn = w.player.activeWeapon;
    if (wpn && items().get(wpn.id).weapon) {
      const n = (wpn.chamber ? 1 : 0) + (wpn.mag?.ammo?.length ?? 0) + (wpn.ammo?.length ?? 0);
      this.hud.setAmmo(`${n} · ${this.world.combat.fireModeName(wpn.fireMode ?? 'single')}`);
    } else this.hud.setAmmo(null);
  }

  private updateHealthHud(): void {
    const w = this.world;
    const p = w.player;
    const hs = p.health;
    const hp = this.totalHp();
    if (Math.abs(hp - this.lastHp) >= 1) {
      this.controller.showHealthFor(3);
      this.lastHp = hp;
    }
    const overweight = p.weight >= w.weightLimits(p).light;
    const statuses = statusIcons(hs, overweight);
    if (G.debug.god && !(import.meta.env.DEV && G.trailer)) statuses.unshift({ text: `🛡 ${t('status.god')}`, kind: 'good' });
    this.hud.setStatuses(statuses);
    if (overweight) hint('overweight');
    if (p.legsExhausted) hint('lowStamina');
    if (Object.values(hs.parts).some((x) => x.lightBleed || x.heavyBleed)) hint('bleeding');
    if (Object.values(hs.parts).some((x) => x.fracture)) hint('fracture');
    if (w.combat.runtime(p).malfunction) hint('jam');
    if (this.controller.showHealth) {
      const key = `${Math.round(hp)}|${hs.energy | 0}|${hs.hydration | 0}|${Object.values(hs.parts)
        .map((x) => `${x.lightBleed ? 1 : 0}${x.heavyBleed ? 1 : 0}${x.fracture ? 1 : 0}`)
        .join('')}`;
      if (key !== this.bodyKey) {
        this.bodyKey = key;
        this.hud.bodyPanel.innerHTML = '';
        this.hud.bodyPanel.appendChild(renderBodyMap(hs, { weight: p.weight, weightLimit: w.weightLimits(p).light }));
      }
      this.hud.bodyPanel.style.display = 'block';
    } else this.hud.bodyPanel.style.display = 'none';
    // Ослепление, боль (туннельное зрение), контузия (глушение звука)
    const blind = hs.effects.find((e) => e.id === 'blind' && e.delay <= 0);
    // засвеченный ПНВ — белая засветка (фонарь в лицо, вспышка)
    const flare = nvgActive(w, p) && nvgFlared(p) ? hs.effects.find((e) => e.id === 'nvgFlare' && e.delay <= 0) : undefined;
    const flareAlpha = flare ? Math.min(nvgCfg().flare.playerOverlayAlpha, flare.remaining / 1.5) : 0;
    this.hud.setBlind(Math.max(blind ? Math.min(1, blind.remaining / 2) : 0, flareAlpha));
    this.hud.setVignette(inPain(hs) ? Balance.health.pain.vignette : 0);
    const cont = hasEffect(hs, 'contusion');
    if (cont && !this.hadContusion) G.audio.deafen(4);
    this.hadContusion = cont;
  }

  /**
   * Реплики, которые игрок услышал, но не видит говорящего (за стеной, в темноте), — строкой внизу
   * экрана со стороной, откуда донеслось. Только для отрядов с субтитрами (немецкие реплики Бена).
   */
  private showHeardSpeech(): void {
    const w = this.world;
    const p = w.player;
    for (const hs of w.playerHeard) {
      if (hs.event.type !== 'voice' || hs.event.sourceId === p.id) continue;
      const sp = w.speech.find((s) => s.id === hs.event.sourceId);
      if (!sp?.subtitle) continue;
      sp.heard = true;
      const src = w.characterById(sp.id);
      if (src && w.playerVision.contains(src.x, src.y)) continue;
      this.hud.subtitle(sp.text, sideWord(hs.dir, p.facing), w.time);
    }
  }

  /** Содержимое быстрых слотов 5–0 для строки внизу экрана. */
  private quickSlotViews(): QuickSlotView[] {
    const eq = this.world.player.equipment;
    const bound = new Set(Object.values(eq.quick).filter(Boolean));
    const byUid = new Map<string, ItemInstance>();
    if (bound.size) for (const it of allItems(eq)) if (bound.has(it.uid)) byUid.set(it.uid, it);
    return QUICK_KEYS.map((key) => {
      const uid = eq.quick[key];
      const it = uid ? byUid.get(uid) : undefined;
      if (!it) return { key, item: null };
      const def = items().get(it.id);
      // Стак — количество, аптечки/хирургия/обезбол — оставшийся ресурс
      const count = it.count > 1 ? `×${it.count}` : it.res !== undefined && (def.med?.resource ?? 0) > 1 ? String(Math.ceil(it.res)) : null;
      return { key, item: { short: def.short, icon: iconUrl(def), count } };
    });
  }

  /** Карточка предмета на земле под курсором и осмотр без подбора (G). */
  private updateGroundInfo(wx: number, wy: number, enabled: boolean): void {
    const w = this.world;
    const inter = this.interaction;
    const pickup = inter?.kind === 'loot' ? (w.groundItems.find((g) => g.id === inter.id) ?? null) : null;
    const hover = enabled ? this.groundInfo.hovered(wx, wy) : null;
    const rect = this.game.canvas.getBoundingClientRect();
    const input = G.input;
    this.groundInfo.update(hover, pickup, rect.left + input.mouse.x, rect.top + input.mouse.y);
    if (!enabled || !input.pressed('examine')) return;
    // Осматриваем предмет под курсором, иначе — тот, что подберётся по F
    const target = hover && !this.session.isKnown(hover.item) ? hover : pickup && !this.session.isKnown(pickup.item) ? pickup : null;
    if (!target) return;
    if (this.groundInfo.canExamine(target)) this.session.examine(target.item);
    else this.hud.message(t('raid.examineTooFar'), 1.5);
  }

  private drawReticle(mx: number, my: number): void {
    const g = this.reticle;
    g.clear();
    const w = this.world;
    const p = w.player;
    if (!p.alive || this.overlays.mouseCaptured()) return;
    const combat = w.combat;
    const s = combat.weaponStats(p);
    const d = Math.hypot(mx - p.eyeX, my - p.eyeY);
    if (s) {
      const spread = combat.currentSpread(p);
      const r = Math.max(3, d * Math.tan(degToRad(spread)));
      const aim = combat.aimAngle(p);
      const cx = p.eyeX + Math.cos(aim) * d;
      const cy = p.eyeY + Math.sin(aim) * d;
      const rt = combat.runtime(p);
      const col = rt.malfunction ? 0xff5040 : 0xe8e4d0;
      g.lineStyle(1, col, 0.55);
      g.strokeCircle(cx, cy, r);
      g.lineStyle(1.5, col, 0.8);
      g.lineBetween(cx - 5, cy, cx - 2, cy);
      g.lineBetween(cx + 2, cy, cx + 5, cy);
      g.lineBetween(cx, cy - 5, cx, cy - 2);
      g.lineBetween(cx, cy + 2, cx, cy + 5);
      // прицельный выстрел (винтовка): дуга задержки дыхания, полная — зелёная точка «выстрел собран»
      const mk = s.w.marksman;
      if (mk && p.aiming) {
        const k = Math.min(1, rt.steady / mk.steadySec);
        const rr = r + 6;
        g.lineStyle(2, 0x000000, 0.35);
        g.beginPath();
        g.arc(cx, cy, rr, -Math.PI / 2, Math.PI * 1.5);
        g.strokePath();
        if (k > 0) {
          g.lineStyle(2, k >= 1 ? 0x6ee870 : 0xe8c44a, 0.95);
          g.beginPath();
          g.arc(cx, cy, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
          g.strokePath();
        }
        if (k >= 1) {
          g.fillStyle(0x6ee870, 0.95);
          g.fillCircle(cx, cy, 1.8);
        }
      }
    } else {
      g.fillStyle(0xe8e4d0, 0.8);
      g.fillCircle(mx, my, 2);
    }
    if (this.teleportMode) {
      g.lineStyle(1, 0x60c0ff, 0.9);
      g.strokeCircle(mx, my, 12);
    }
  }

  private updateCamera(dt: number, mx: number, my: number): void {
    const cam = this.cameras.main;
    const p = this.world.player;
    const cfg = Balance.player.camera;
    const scope = this.world.combat.weaponStats(p)?.scope?.lookAhead ?? 0;
    const look = (p.aiming ? cfg.aimLookAhead + scope : cfg.lookAhead) * G.settings.sensitivity;
    const tx = p.x + (mx - p.x) * look;
    const ty = p.y + (my - p.y) * look;
    const k = 1 - Math.pow(1 - cfg.lerp, dt * 60);
    this.camPos.x += (tx - this.camPos.x) * k;
    this.camPos.y += (ty - this.camPos.y) * k;
    cam.centerOn(this.camPos.x, this.camPos.y);
  }

  private showClock(): void {
    const w = this.world;
    const hh = Math.floor(w.clockHours);
    const mm = Math.floor((w.clockHours - hh) * 60);
    const box = h(
      'div',
      null,
      h('div', null, t('raid.clock', { t: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` })),
      h('div', { class: 'accent' }, t('raid.timeLeft', { t: formatTime(w.timeLeft) })),
      h('div', { class: 'dim small', style: 'margin-top:6px' }, t('raid.extractsTitle')),
      ...this.session.extractLines().map((line) => h('div', { class: 'x' }, line)),
    );
    this.hud.showTopRight(box, w.time, 7);
  }

  private toggleEscMenu(): void {
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
      if (!this.ended) ysdk.gameplayStart(); // меню закрыто — игра продолжается
      return;
    }
    ysdk.gameplayStop(); // меню паузы открыто (инвентарь на весь экран — не остановка)
    const practice = this.world.setup.request.practice;
    this.overlay = h(
      'div',
      { class: 'modal-overlay' },
      h(
        'div',
        { class: 'modal' },
        h('h2', null, 'Меню'),
        h('div', { class: 'small dim' }, 'Игра не на паузе.'),
        h('button', { class: 'btn', onclick: () => this.toggleEscMenu() }, 'Вернуться в рейд'),
        G.debug.enabled
          ? h(
              'button',
              {
                class: `btn ${G.debug.god ? 'primary' : ''}`,
                onclick: () => {
                  G.debug.god = !G.debug.god;
                  // перерисовать меню с новым состоянием кнопки
                  this.toggleEscMenu();
                  this.toggleEscMenu();
                },
              },
              G.debug.god ? t('debug.godOn') : t('debug.godOff'),
            )
          : null,
        h('button', { class: 'btn', onclick: () => openSettings() }, t('menu.settings')),
        h(
          'button',
          {
            class: 'btn danger',
            onclick: () => {
              this.toggleEscMenu();
              this.endRaid(practice ? 'survived' : 'mia', practice ? 'Выход из тира' : null);
            },
          },
          practice ? 'Выйти из тира' : 'Покинуть рейд (пропал без вести)',
        ),
      ),
    );
    document.getElementById('ui-root')?.appendChild(this.overlay);
  }

  private updateFps(dt: number): void {
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      const fps = Math.round(this.fpsFrames / this.fpsAcc);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
      const ai = this.world.characters.filter((c) => !c.isPlayer && c.alive).length;
      const stats = t('debug.fps', { n: fps, ai, b: this.world.combat.projectiles.activeCount });
      this.hud.setFps(!(import.meta.env.DEV && G.trailer) && (G.settings.showFps || this.debugMenu.open) ? stats : null);
      this.debugMenu.setStats(stats);
    }
  }

  private drawDebug(): void {
    const g = this.debugGfx;
    g.clear();
    if (this.bossPing && this.world.time < this.bossPing.until) {
      g.lineStyle(3, 0xff4040, 0.9);
      g.strokeCircle(this.bossPing.x, this.bossPing.y, 18 + Math.sin(this.world.time * 8) * 4);
    }
    if (G.debug.bossDebug) this.drawBossDebug(g);
    else if (this.benPings.some((bp) => this.world.time < bp.until)) this.drawBenDebug(g);
    if (!G.debug.showAi) return;
    this.session.drawDebug(g);
  }

  endRaid(outcome: RaidOutcome, extractName: string | null): void {
    this.tutorial?.finish();
    if (this.ended) return;
    this.ended = true;
    ysdk.gameplayStop();
    const result = this.session.finish(outcome, extractName);
    G.lastRaidResult = result;
    G.bus.emit('raid_ended', { outcome: result.outcome, mapId: this.world.map.id });
    this.time.delayedCall(outcome === 'died' ? 1500 : 250, () => this.scene.start('RaidResult'));
  }

  private cleanup(): void {
    ysdk.gameplayStop();
    this.session?.dispose();
    this.hud?.destroy();
    this.overlays?.destroy();
    this.groundInfo?.hide();
    this.nvgGlow?.destroy();
    this.extractSmoke?.destroy();
    this.tutorial?.destroy();
    this.tutorial = null;
    this.worldView?.destroy();
    this.debugMenu?.close();
    this.fog?.destroy();
    this.soundFx?.destroy();
    this.entities?.destroy();
    this.overlay?.remove();
    this.overlay = null;
    this.game.canvas.style.cursor = 'default';
    G.audio.stopAmbient();
  }
}

/** Откуда донёсся звук относительно взгляда игрока: «слева», «справа», «сзади», «спереди». */
function sideWord(dir: number, facing: number): string {
  const d = Math.atan2(Math.sin(dir - facing), Math.cos(dir - facing));
  const a = Math.abs(d);
  if (a < Math.PI / 4) return t('raid.soundFront');
  if (a > (Math.PI * 3) / 4) return t('raid.soundBack');
  return d < 0 ? t('raid.soundLeft') : t('raid.soundRight');
}
