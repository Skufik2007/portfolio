/**
 * Сцена для промо-ролика (28 с, сценарий — docs/video-script.md). ТОЛЬКО сборка разработки:
 * включается адресом с ?trailer (BootScene проверяет import.meta.env.DEV, в обычной сборке этот
 * модуль не попадает в бандл). Игра сразу открывает поставленный рейд на «Зоне-Север»:
 * одноразовый профиль (в памяти, ничего не сохраняется), бессмертие без надписи на экране,
 * без подсказок и обучения, ИИ карты убран — вместо него расставлены трое мародёров и отряд Бена.
 *
 * Постановка завязана на время рейда (w.time) и положение игрока, F8 — перезапуск (новый дубль).
 * Всё — настоящие системы игры: ИИ диких, тактика отряда Бена (залп РПГ), бросок гранаты,
 * эвакуация с зелёным дымом.
 */
import type Phaser from 'phaser';
import { items } from '../config/GameData';
import { applyStartingKit, G } from '../core/GameState';
import type { RaidScene } from '../scenes/RaidScene';
import type { Character } from '../systems/raid/Character';
import type { RaidWorld } from '../systems/raid/RaidWorld';
import type { ExtractDef } from '../systems/world/TiledLoader';
import { allItems, autoPlace, characterGrids, type Equipment } from '../systems/inventory/Equipment';
import { createItem, type ItemInstance } from '../systems/inventory/Item';
import { createBlankProfile, type Profile } from '../systems/profile/Profile';

/** Что сцена рейда вызывает у постановки (хуки стоят в RaidScene под import.meta.env.DEV). */
export interface TrailerHooks {
  /** Мир построен, но ещё не нарисован: расставить игрока, выход и своих персонажей, убрать обычный ИИ. */
  prepare(scene: RaidScene): void;
  /** Каждый кадр после симуляции рейда. */
  update(dt: number): void;
}

// ---------------------------------------------------------------- раскладка (координаты в тайлах = метрах)
// Грузовой двор («Зона-Север», юго-запад карты): вагоны на путях, между рядами — улица шириной 8.
// Игрок идёт на восток вдоль улицы; позади (на западе) — выход «Дрезина» с зелёным дымом.
const START = { x: 36.5, y: 140.5 };
/** Выход за спиной игрока, ~18 м от старта (под вагоном-цистерной слева, виден с улицы). */
const EXIT = { x: 17, y: 142, w: 6, h: 4 };
/** Мародёры: пара у восточного торца вагона (одной гранатой — обоих) и одиночка у юго-западного угла вагона на севере улицы. */
const BANDITS = [
  { x: 54.5, y: 143.6 },
  { x: 54.5, y: 145.1 },
  { x: 51.5, y: 136.5 },
];
/** Группа рейдеров ждёт на улице к востоку (за экраном) и выходит примерно через 12 с; первый — с гранатомётом. */
const RAIDERS = [
  { x: 70, y: 139.5, launcher: true },
  { x: 72, y: 137.5 },
  { x: 72.5, y: 141.8 },
  { x: 74.5, y: 139.8 },
];

/** Расписание, с от начала рейда. */
const T = {
  banditsOpenFire: 3,
  raidersArrive: 10, // выходят из-за экрана, в кадре ~12 с; гранатомётчик стреляет, как только наведётся
  grenadeFrom: 19,
  grenadeUntil: 32,
  /** До этого времени бросают только с дистанции броска (≤ 19 м), потом — откуда есть. */
  grenadeAnyRange: 25,
};

const RAID = { mapId: 'zone_north', night: false, practice: true, seed: 'trailer' } as const;

// ---------------------------------------------------------------- профиль и снаряжение игрока
function buildProfile(): Profile {
  const db = items();
  const p = createBlankProfile('Наёмник', 'casual');
  applyStartingKit(p);
  const eq = p.equipment;
  // АК: смешанная лента (каждый третий — трассер), чтобы очереди были видны
  const ak = createItem(db, 'w_ak545', { withDefaults: true, fillAmmo: 'a_545_ps', chambered: true });
  if (ak.mag?.ammo) ak.mag.ammo = ak.mag.ammo.map((_, i) => (i % 3 === 2 ? 'a_545_t' : 'a_545_ps'));
  eq.slots.primary = ak;
  // экипирован как следует: бронежилет 3 класса, шлем, просторная разгрузка
  eq.slots.armor = createItem(db, 'ar_strazh3');
  eq.slots.helmet = createItem(db, 'hm_kiver3');
  eq.slots.rig = createItem(db, 'rig_lisa');
  // содержимое — заново: магазины, граната в быстрых слотах, бинт, вода
  for (const g of eq.pockets) g.items.length = 0;
  const bp = eq.slots.backpack;
  if (bp?.grids) for (const g of bp.grids) g.items.length = 0;
  const put = (it: ItemInstance): void => void autoPlace(db, characterGrids(eq), it);
  for (let i = 0; i < 4; i++) {
    const mag = createItem(db, 'mag_545_30', { fillAmmo: 'a_545_ps' });
    if (mag.ammo) mag.ammo = mag.ammo.map((_, k) => (k % 3 === 2 ? 'a_545_t' : 'a_545_ps'));
    put(mag);
  }
  put(createItem(db, 'med_bandage'));
  for (let i = 0; i < 2; i++) put(createItem(db, 'gr_f1'));
  for (let i = 0; i < 2; i++) put(createItem(db, 'gr_rgn'));
  put(createItem(db, 'f_water'));
  // обучение/памятки не показывать: профиль «бывалый»
  p.flags.hintRaid = true;
  p.flags.welcome = true;
  return p;
}

// ---------------------------------------------------------------- постановка
class TrailerDirector implements TrailerHooks {
  private w!: RaidWorld;
  private scene!: RaidScene;
  private bandits: Character[] = [];
  private awake = false;
  private raiders: Character[] = [];
  private raidersAwake = false;
  /** Гранатомётчик: сцена сама выводит его и наводит на укрытие, после выстрела — обычный ИИ с автоматом. */
  private grenadier: Character | null = null;
  private rocketOk = false;
  private grenadeDone = false;
  private nextGrenadeTry = 0;
  private thrower: Character | null = null;
  private launcher: ItemInstance | null = null;
  private throwStartedAt = 0;

  prepare(scene: RaidScene): void {
    this.scene = scene;
    this.w = scene.world;
    this.bandits = [];
    this.awake = false;
    this.raiders = [];
    this.raidersAwake = false;
    this.grenadier = null;
    this.rocketOk = false;
    this.grenadeDone = false;
    this.nextGrenadeTry = 0;
    this.thrower = null;
    this.launcher = null;
    const w = this.w;
    const ts = w.grid.tileSize;
    const dir = scene.session.director;

    // обычный ИИ карты убираем без следа (никаких трупов)
    dir.devClearAll();

    // игрок — на улице грузового двора, лицом на восток
    const p = w.player;
    p.x = p.eyeX = START.x * ts;
    p.y = p.eyeY = START.y * ts;
    p.facing = 0;
    p.intent.lookAngle = 0;
    w.godMode = true;

    // единственный выход — «Дрезина» за спиной, всегда открыт (зелёный дым — ExtractSmoke)
    const rect = { x: EXIT.x * ts, y: EXIT.y * ts, w: EXIT.w * ts, h: EXIT.h * ts };
    const def: ExtractDef = { id: 'trailer_exit', name: 'Дрезина', rect, kind: 'always', chance: 1, cost: 0, currency: '', condition: '', switchId: '', leaveMinute: 0, groups: [], exitTime: 8 };
    const ex = scene.session.extraction;
    ex.available.length = 0;
    ex.available.push({ def, open: true, paid: false, flareUsed: false, known: true });

    // мародёры стоят у вагонов, лицом к игроку; «просыпаются» через несколько секунд
    for (const b of BANDITS) {
      const ch = dir.devSpawnWild(b.x * ts, b.y * ts, Math.atan2(START.y - b.y, START.x - b.x), (eq) => this.banditKit(eq));
      ch.stance = 'crouch';
      this.bandits.push(ch);
    }

    // рейдеры ждут за экраном на востоке, лицом к игроку
    for (const r of RAIDERS) {
      const ch = dir.devSpawnWild(r.x * ts, r.y * ts, Math.PI, (eq) => this.raiderKit(eq, !!r.launcher), 'raider');
      this.raiders.push(ch);
      if (r.launcher) {
        ch.activeSlot = 'primary';
        this.launcher = ch.equipment.slots.primary ?? null;
        this.grenadier = ch;
      }
    }
  }

  /** Рейдер: АК с трассерами; гранатомётчик — заряженный «Панцерфауст» в руках, АК за спиной. */
  private raiderKit(eq: Equipment, withLauncher: boolean): void {
    const db = items();
    const ak = createItem(db, 'w_ak545', { withDefaults: true, fillAmmo: 'a_545_t', chambered: true });
    if (withLauncher) {
      const pzf = createItem(db, 'w_pzf3', { withDefaults: true });
      const rocketId = db.all().find((d) => d.ammo?.rocket)?.id;
      if (rocketId) pzf.chamber = rocketId;
      eq.slots.primary = pzf;
      eq.slots.secondary = ak;
    } else {
      eq.slots.primary = ak;
      eq.slots.secondary = null;
    }
    if (!eq.slots.rig) eq.slots.rig = createItem(db, 'rig_chest');
    for (let i = 0; i < 2; i++) autoPlace(db, characterGrids(eq), createItem(db, 'mag_545_30', { fillAmmo: 'a_545_t' }));
  }

  /** АК-545 с трассерами и запасными магазинами. */
  private banditKit(eq: Equipment): void {
    const db = items();
    const ak = createItem(db, 'w_ak545', { withDefaults: true, fillAmmo: 'a_545_t', chambered: true });
    eq.slots.primary = ak;
    eq.slots.secondary = null;
    if (!eq.slots.rig) eq.slots.rig = createItem(db, 'rig_chest');
    for (let i = 0; i < 2; i++) autoPlace(db, characterGrids(eq), createItem(db, 'mag_545_30', { fillAmmo: 'a_545_t' }));
  }

  update(_dt: number): void {
    const w = this.w;
    const t = w.time;
    const dir = this.scene.session.director;
    const player = w.player;

    // 3 с — мародёры замечают игрока и открывают огонь
    if (!this.awake && t >= T.banditsOpenFire) {
      this.awake = true;
      for (const b of this.bandits) if (b.alive) dir.devAwaken(b, player);
    }

    // 10–12 с — рейдеры выходят на улицу и вступают в бой; гранатомётчик бьёт по укрытию игрока
    if (!this.raidersAwake && t >= T.raidersArrive) {
      this.raidersAwake = true;
      for (const r of this.raiders) if (r.alive && r !== this.grenadier) dir.devAwaken(r, player);
    }
    if (this.raidersAwake) this.driveGrenadier();

    // 19–27 с — рейдер швыряет гранату к укрытию игрока
    if (!this.grenadeDone && t >= T.grenadeFrom && t < T.grenadeUntil && (this.rocketOk || t >= T.grenadeAnyRange)) {
      if (this.thrower) {
        // бросок мог сорваться (боец сменил приказ) — засчитываем, только когда граната реально летит
        if (w.combat.grenades.some((g) => g.throwerId === this.thrower?.id)) this.grenadeDone = true;
        else if (t > this.throwStartedAt + 1.2) this.thrower = null;
      } else this.throwEnemyGrenade();
    }
  }

  /** Выйти на улицу, навестись на игрока, выстрелить из «Панцерфауста»; потом — автомат и обычный ИИ. */
  private driveGrenadier(): void {
    const g = this.grenadier;
    if (!g || !g.alive || this.rocketOk) return;
    const w = this.w;
    const p = w.player;
    const ts = w.grid.tileSize;
    if (!this.launcher?.chamber) {
      this.rocketOk = true;
      // пустая труба — за спину, автомат — в руки (ИИ берёт основной слот)
      const eq = g.equipment;
      [eq.slots.primary, eq.slots.secondary] = [eq.slots.secondary, eq.slots.primary];
      g.activeSlot = 'primary';
      this.scene.session.director.devAwaken(g, p);
      return;
    }
    const d = Math.hypot(p.x - g.x, p.y - g.y);
    const a = Math.atan2(p.y - g.y, p.x - g.x);
    const it = g.intent;
    it.lookAngle = a;
    it.fire = false;
    it.firePressed = false;
    if (d > 21 * ts) {
      // выходит из-за экрана по улице
      it.aim = false;
      it.moveX = Math.cos(a);
      it.moveY = Math.sin(a);
      return;
    }
    it.moveX = 0;
    it.moveY = 0;
    it.aim = true;
    // подготовка выстрела (aimTime гранатомёта) — стреляем, когда ствол довёрнут и прицел собран
    if (w.combat.runtime(g).aimProgress >= 1 && Math.abs(Math.atan2(Math.sin(g.facing - a), Math.cos(g.facing - a))) < 0.05) {
      it.fire = true;
      it.firePressed = true;
    }
  }

  /** Осколочная — из рук ближайшего к игроку рейдера (иначе мародёра), в точку перед укрытием игрока. */
  private throwEnemyGrenade(): void {
    const w = this.w;
    const t = w.time;
    if (t < this.nextGrenadeTry) return;
    this.nextGrenadeTry = t + 0.4;
    const p = w.player;
    const cands: Character[] = [...this.raiders.filter((r) => r.alive && r.equipment.slots.primary !== this.launcher), ...this.bandits.filter((b) => b.alive)];
    cands.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    for (const thrower of cands) {
      if (thrower.action) continue;
      if (t < T.grenadeAnyRange && Math.hypot(thrower.x - p.x, thrower.y - p.y) > 19 * w.grid.tileSize) continue;
      const db = items();
      let gr: ItemInstance | undefined = allItems(thrower.equipment).find((it) => db.get(it.id).grenade?.kind === 'frag');
      if (!gr) {
        gr = createItem(db, 'gr_f1');
        if (!autoPlace(db, characterGrids(thrower.equipment), gr)) continue;
      }
      // чуть ближе к бросающему, чем сам игрок: ложится у укрытия, а не на голову
      const a = Math.atan2(thrower.y - p.y, thrower.x - p.x);
      const ts = w.grid.tileSize;
      if (w.combat.throwGrenade(thrower, gr, p.x + Math.cos(a) * 3.5 * ts, p.y + Math.sin(a) * 3.5 * ts)) {
        this.thrower = thrower;
        this.throwStartedAt = t;
        return;
      }
    }
  }

}

const director = new TrailerDirector();

/** Запуск (и перезапуск, F8) поставленного рейда с чистым одноразовым профилем. */
function launch(game: Phaser.Game, from?: Phaser.Scene): void {
  G.beginEphemeralProfile(buildProfile());
  G.debug.god = true;
  G.debug.noclip = false;
  G.debug.timeScale = 1;
  G.raidRequest = { ...RAID };
  G.trailer = director;
  if (from) {
    from.scene.start('Raid');
    return;
  }
  for (const s of game.scene.getScenes(true)) game.scene.stop(s.scene.key);
  game.scene.start('Raid');
}

let keyBound = false;

/** Вход: BootScene вызывает при ?trailer в сборке разработки. */
export function startTrailer(from: Phaser.Scene): void {
  if (!keyBound) {
    keyBound = true;
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'F8') return;
      e.preventDefault();
      launch(from.game);
    });
  }
  launch(from.game, from);
}
