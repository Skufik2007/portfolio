/**
 * Симуляция рейда без зависимостей от Phaser: персонажи, движение, обзор, звук, бой,
 * здоровье, время. Сцена RaidScene только читает состояние и рисует, а ввод игрока
 * превращает в Intent персонажа.
 */
import { Balance, items, type PerceptionBalance } from '../../config/GameData';
import { Rng } from '../../core/Rng';
import { angleDiff, clamp } from '../../core/math';
import { G, type RaidRequest } from '../../core/GameState';
import { t } from '../../i18n';
import { allItems, equipmentWeight, type Equipment } from '../inventory/Equipment';
import type { ItemInstance } from '../inventory/Item';
import { hearSound, SoundSystem, type HeardSound, type HearingConfig, type SoundEvent } from '../perception/SoundSystem';
import { computeVisibility, makeVisionParams, VisibilityPolygon, type SmokeCloud, type VisionParams } from '../perception/VisionSystem';
import { nvgActive, nvgFlared, updateFlashlightGlare } from '../perception/NightVision';
import type { ParsedMap, SwitchDef } from '../world/TiledLoader';
import type { DoorState, WorldGrid } from '../world/WorldGrid';
import { applyHit, type HitOutcome, type HitProjectileStats } from '../ballistics/ArmorSystem';
import type { HeadSubzone } from '../ballistics/HitZoneResolver';
import {
  addEffect,
  createHealth,
  effectValue,
  fullHeal,
  hasEffect,
  painSuppressed,
  isBlack,
  LEGS,
  tickHealth,
  type BodyPartId,
  type HealthConfig,
  type HealthState,
} from '../health/BodyParts';
import { gainSkill, skillBonus, SKILLS_CFG, type Skills } from '../progression/Skills';
import { CombatSystem, type WorldEffect } from '../combat/CombatSystem';
import type { Projectile, ProjectileHost } from '../combat/Projectiles';
import { shieldActive, shieldSegmentHit } from '../combat/Shield';
import { Character, type Faction, type TimedAction } from './Character';
import { modeOf, type ModeDef } from '../profile/GameMode';
import { updateMovement, type MovementContext, type MovementHooks } from './Movement';
import { SpatialHash } from './SpatialHash';
import type { DamageLogEntry, KillerInfo } from './RaidResult';

/** Объект, с которым можно взаимодействовать клавишей F. */
export type Interaction =
  | { kind: 'door'; door: DoorState }
  | { kind: 'switch'; sw: SwitchDef }
  | { kind: 'container'; id: string }
  | { kind: 'body'; id: string }
  | { kind: 'loot'; id: string }
  | { kind: 'extract_pay'; id: string }
  | { kind: 'quest_item'; id: string };

export interface RaidSetup {
  request: RaidRequest;
  map: ParsedMap;
  casual: boolean;
  /** Правила режима (урон ИИ, выстрелы мимо, защита головы). По умолчанию — по casual. */
  mode?: ModeDef;
  playerName: string;
  playerEquipment: Equipment;
  playerHealth: HealthState | null;
  playerSkills: Skills | null;
  /** Минуты рейда из данных карты (можно переопределить в запросе). */
  raidMinutes: number;
}

export interface GroundItem {
  id: string;
  x: number;
  y: number;
  item: ItemInstance;
}

export interface Body {
  id: string;
  x: number;
  y: number;
  facing: number;
  character: Character;
  searched: boolean;
}

export interface AttackInfo {
  attacker: Character | null;
  weaponId: string;
  ammoId: string;
  /** Откуда пришёл урон (угол из цели на источник). */
  fromAngle: number;
  distance: number;
  cause: string;
}

export interface KillRecord {
  name: string;
  faction: string;
  headshot: boolean;
  weapon: string;
  distance: number;
  /** Убит босс (id из bosses.json). */
  bossId?: string;
}

let groundSeq = 0;

export class RaidWorld {
  readonly grid: WorldGrid;
  readonly map: ParsedMap;
  readonly rng: Rng;
  readonly night: boolean;
  /** Время с начала рейда (сек реального времени, с учётом ускорения отладки). */
  time = 0;
  duration: number;
  /** Час начала рейда (игровые часы). */
  readonly startHour: number;
  readonly characters: Character[] = [];
  readonly player: Character;
  readonly spawnGroup: string;
  readonly sounds: SoundSystem;
  readonly smokes: SmokeCloud[] = [];
  /** Исследованные тайлы (туман войны). */
  readonly explored: Uint8Array;
  newlyExplored: number[] = [];
  /** Что игрок услышал в этом кадре (для индикаторов и звука). */
  playerHeard: HeardSound[] = [];
  readonly playerVision = new VisibilityPolygon();
  readonly perception: PerceptionBalance = Balance.perception;
  readonly healthCfg = Balance.health as unknown as HealthConfig;
  noclip = false;
  godMode = false;
  readonly combat: CombatSystem;
  readonly effects: WorldEffect[] = [];
  readonly groundItems: GroundItem[] = [];
  readonly bodies: Body[] = [];
  readonly spatial = new SpatialHash<Character>(96);
  readonly projectileHost: ProjectileHost;
  readonly playerSkills: Skills | null;
  /** Статистика игрока за рейд. */
  readonly playerStats = { kills: [] as KillRecord[], damageDealt: 0, damageLog: [] as DamageLogEntry[], killer: null as KillerInfo | null, sprintMeters: 0, shots: 0, hits: 0 };
  /** Сообщения игроку (сцена забирает). */
  playerMessages: string[] = [];
  /**
   * Реплики персонажей (текстовые пузыри). subtitle — реплика видна игроку, только если он её
   * услышал (heard); говорящего не видно — строкой внизу экрана.
   */
  readonly speech: Array<{ id: string; text: string; until: number; subtitle?: boolean; heard?: boolean }> = [];
  readonly switchesOn = new Set<string>();
  private readonly hearingCfg: HearingConfig;
  private readonly movementCtx: MovementContext;
  private readonly movementCtxAi: MovementContext;
  private readonly tmpChars: Character[] = [];
  /** Слушатели звуков (ИИ регистрирует обработчик). */
  soundListeners: Array<(ev: SoundEvent) => void> = [];
  /** Обработчики смерти (ИИ, лут, квесты). */
  deathListeners: Array<(victim: Character, info: AttackInfo) => void> = [];

  /** Правила режима игры. */
  readonly mode: ModeDef;

  constructor(readonly setup: RaidSetup) {
    this.mode = setup.mode ?? modeOf(setup.casual ? 'casual' : 'hardcore');
    this.map = setup.map;
    this.grid = setup.map.grid;
    this.rng = new Rng(setup.request.seed);
    this.night = setup.request.night || !!setup.map.props.alwaysNight;
    this.duration = setup.request.durationOverride ?? setup.raidMinutes * 60;
    this.startHour = this.night ? this.rng.pick([22, 23, 0, 1]) : this.rng.int(9, 15);
    this.sounds = new SoundSystem(this.perception.sound.types, this.grid.tileSize);
    this.hearingCfg = this.perception.sound.hearing as HearingConfig;
    this.explored = new Uint8Array(this.grid.width * this.grid.height);
    this.playerSkills = setup.playerSkills;

    const pb = Balance.player;
    this.player = new Character({
      id: 'player',
      name: setup.playerName,
      faction: 'player',
      isPlayer: true,
      equipment: setup.playerEquipment,
      radius: pb.radius * this.grid.tileSize,
    });
    this.player.health = setup.playerHealth ?? createHealth(this.healthCfg);
    const spawn = this.pickSpawn();
    this.spawnGroup = spawn.group;
    this.player.x = spawn.x;
    this.player.y = spawn.y;
    this.player.eyeX = spawn.x;
    this.player.eyeY = spawn.y;
    this.player.facing = Math.atan2(this.grid.pixelHeight / 2 - spawn.y, this.grid.pixelWidth / 2 - spawn.x);
    this.player.intent.lookAngle = this.player.facing;
    this.player.activeSlot = this.player.equipment.slots.primary ? 'primary' : this.player.equipment.slots.holster ? 'holster' : 'melee';
    this.characters.push(this.player);

    const base: MovementContext = {
      grid: this.grid,
      sounds: this.sounds,
      time: 0,
      player: pb,
      world: Balance.world,
      noclip: false,
      leanOffset: this.perception.vision.leanOffset,
      hooks: this.movementHooks(),
    };
    this.movementCtx = base;
    this.movementCtxAi = { ...base };
    this.combat = new CombatSystem(this);
    this.projectileHost = {
      grid: this.grid,
      rng: this.rng,
      time: 0,
      charactersAlong: (x0, y0, x1, y1) => {
        this.tmpChars.length = 0;
        // запас — радиус тела и высунувшаяся при выглядывании голова
        const pad = 36;
        return this.spatial.queryRect(Math.min(x0, x1) - pad, Math.min(y0, y1) - pad, Math.max(x0, x1) + pad, Math.max(y0, y1) + pad, this.tmpChars);
      },
      onCharacterHit: (p: Projectile, ch, x, y, lean) => this.combat.onProjectileHit(p, ch, x, y, lean),
      onShieldHit: (p, ch, x, y) => this.combat.onShieldHit(p, ch, x, y),
      // свита босса и сам босс не попадают друг в друга (у остального ИИ — как раньше)
      friendly: (p, ch) => {
        const squad = ch.tags.squad;
        if (!squad) return false;
        const sh = this.characterById(p.shooterId);
        return !!sh && sh !== ch && sh.tags.squad === squad;
      },
      onImpact: (p, x, y, mat, kind) => this.combat.onImpact(p, x, y, mat, kind),
    };
  }

  private pickSpawn() {
    const spawns = this.map.spawns;
    if (!spawns.length) return { x: this.grid.pixelWidth / 2, y: this.grid.pixelHeight / 2, group: 'any' };
    // Карта может задать группу точек игрока (бункер: рейд начинается во входном тамбуре)
    const only = this.map.props.playerSpawnGroup ? String(this.map.props.playerSpawnGroup) : '';
    const pool = only ? spawns.filter((s) => s.group === only) : spawns;
    return this.rng.pick(pool.length ? pool : spawns);
  }

  // ===================== Навыки =====================
  skillBonus(ch: Character, effect: string): number {
    return ch.isPlayer ? skillBonus(this.playerSkills, effect) : 0;
  }

  skillLevel(ch: Character, id: string): number {
    return ch.isPlayer ? (this.playerSkills?.[id]?.level ?? 0) : 10;
  }

  /** Рост навыка игрока от действия (ключ из skills.json → gains). */
  gainAction(ch: Character, action: keyof typeof SKILLS_CFG.gains, mult = 1, skillOverride?: string): void {
    if (!ch.isPlayer || !this.playerSkills) return;
    const g = SKILLS_CFG.gains[action];
    const id = skillOverride ?? g.skill;
    if (!id) return;
    const r = gainSkill(this.playerSkills, id, g.points * mult);
    if (r.leveled) G.bus.emit('skill_up', { skill: id, level: r.level });
  }

  recoilSkillMult(ch: Character): number {
    const cls = ch.activeWeapon ? items().get(ch.activeWeapon.id).weapon?.class : undefined;
    const base = this.skillBonus(ch, 'recoil') + (cls ? this.skillBonus(ch, `recoil_${cls}`) : 0);
    return clamp(1 + base, 0.5, 1);
  }

  reloadSkillMult(ch: Character): number {
    const cls = ch.activeWeapon ? items().get(ch.activeWeapon.id).weapon?.class : undefined;
    const b = this.skillBonus(ch, 'reloadSpeed') + (cls ? this.skillBonus(ch, `reload_${cls}`) : 0);
    return 1 / (1 + b);
  }

  strengthLevel(ch: Character): number {
    return this.skillLevel(ch, 'strength');
  }

  // ===================== Движение и выносливость =====================
  protected movementHooks(): MovementHooks {
    const w = Balance.player.weight;
    return {
      speedMult: (ch) => this.weightSpeedMult(ch) * this.healthSpeedMult(ch),
      canSprint: (ch) => ch.weight < this.weightLimits(ch).heavy && this.healthCanSprint(ch),
      staminaDrainMult: (ch) =>
        (ch.weight >= this.weightLimits(ch).heavy ? w.heavyStaminaMult : ch.weight >= this.weightLimits(ch).light ? w.lightStaminaMult : 1) * (1 + this.skillBonus(ch, 'staminaDrain')),
      staminaRegenMult: (ch) => 1 + this.skillBonus(ch, 'staminaRegen') + (ch.health ? effectValue(ch.health, 'staminaRegen') : 0),
      stepNoiseMult: (ch) => Math.max(0.3, 1 + this.skillBonus(ch, 'stepNoise')),
      busy: (ch) => this.isBusy(ch),
    };
  }

  weightLimits(ch: Character): { light: number; heavy: number; critical: number } {
    const w = Balance.player.weight;
    const bonus = this.skillBonus(ch, 'carryKg') + (ch.health ? effectValue(ch.health, 'carryWeight') : 0);
    return { light: w.lightOverload + bonus, heavy: w.heavyOverload + bonus, critical: w.critical + bonus };
  }

  weightSpeedMult(ch: Character): number {
    const w = Balance.player.weight;
    const lim = this.weightLimits(ch);
    if (ch.weight >= lim.critical) return w.criticalSpeedMult;
    if (ch.weight >= lim.heavy) return w.heavySpeedMult;
    if (ch.weight >= lim.light) {
      const k = (ch.weight - lim.light) / Math.max(1, lim.heavy - lim.light);
      return 1 - (1 - w.lightSpeedMult) * (0.4 + 0.6 * k);
    }
    return 1;
  }

  private healthSpeedMult(ch: Character): number {
    const h = ch.health;
    if (!h) return 1;
    const hc = Balance.health;
    let m = 1;
    for (const leg of LEGS) {
      if (isBlack(h.parts[leg])) m = Math.min(m, hc.blackPenalty.legSpeedMult);
      else if (h.parts[leg].fracture && !painSuppressed(h)) m = Math.min(m, hc.fracture.legSpeedMult);
    }
    return m;
  }

  private healthCanSprint(ch: Character): boolean {
    const h = ch.health;
    if (!h) return true;
    // Под обезболом можно бежать даже со сломанной или «чёрной» ногой.
    if (painSuppressed(h)) return true;
    return !LEGS.some((l) => isBlack(h.parts[l]) || h.parts[l].fracture);
  }

  isBusy(ch: Character): boolean {
    return !!ch.action?.slow;
  }

  // ===================== Длительные действия =====================
  startAction(ch: Character, a: Omit<TimedAction, 'elapsed'>): void {
    this.cancelAction(ch);
    ch.action = { ...a, elapsed: 0 };
  }

  cancelAction(ch: Character): void {
    const a = ch.action;
    if (!a) return;
    ch.action = null;
    a.onCancel?.();
  }

  protected updateActions(ch: Character, dt: number): void {
    const a = ch.action;
    if (!a) return;
    if (a.cancelOnSprint && ch.sprinting) {
      this.cancelAction(ch);
      return;
    }
    a.elapsed += dt;
    a.onTick?.(dt, Math.min(1, a.elapsed / a.duration));
    if (ch.action === a && a.elapsed >= a.duration) {
      ch.action = null;
      a.onComplete();
    }
  }

  // ===================== Взаимодействие =====================
  findInteraction(ch: Character): Interaction | null {
    const ts = this.grid.tileSize;
    const reach = 1.35 * ts;
    let best: Interaction | null = null;
    let bestScore = Infinity;
    const consider = (inter: Interaction, x: number, y: number) => {
      const d = Math.hypot(x - ch.x, y - ch.y);
      if (d > reach + ts * 0.5) return;
      const ang = Math.abs(angleDiff(ch.facing, Math.atan2(y - ch.y, x - ch.x)));
      if (d > ts * 0.6 && ang > Math.PI * 0.45) return;
      const score = d + ang * ts;
      if (score < bestScore) {
        bestScore = score;
        best = inter;
      }
    };
    const tx0 = this.grid.toTile(ch.x);
    const ty0 = this.grid.toTile(ch.y);
    for (let ty = ty0 - 2; ty <= ty0 + 2; ty++)
      for (let tx = tx0 - 2; tx <= tx0 + 2; tx++) {
        const door = this.grid.doorAtTile(tx, ty);
        if (door) consider({ kind: 'door', door }, this.grid.tileCenter(tx), this.grid.tileCenter(ty));
      }
    for (const sw of this.map.switches) consider({ kind: 'switch', sw }, this.grid.tileCenter(sw.tx), this.grid.tileCenter(sw.ty));
    for (const b of this.bodies) if (b.character !== ch) consider({ kind: 'body', id: b.id }, b.x, b.y);
    for (const g of this.groundItems) consider({ kind: 'loot', id: g.id }, g.x, g.y);
    for (const extra of this.extraInteractions(ch)) consider(extra.inter, extra.x, extra.y);
    return best;
  }

  /** Дополнительные объекты (контейнеры, квестовые предметы, платные выходы) — подключает RaidSession. */
  extraInteractionProviders: Array<(ch: Character) => Array<{ inter: Interaction; x: number; y: number }>> = [];
  protected extraInteractions(ch: Character): Array<{ inter: Interaction; x: number; y: number }> {
    const out: Array<{ inter: Interaction; x: number; y: number }> = [];
    for (const p of this.extraInteractionProviders) out.push(...p(ch));
    return out;
  }

  /** Есть ли у персонажа ключ (с оставшимися использованиями). */
  findKey(ch: Character, keyId: string): ItemInstance | null {
    return allItems(ch.equipment).find((it) => it.id === keyId && (it.res ?? 1) > 0) ?? null;
  }

  /** Обработчики взаимодействий, не относящихся к дверям/рубильникам. */
  interactHandlers: Array<(ch: Character, inter: Interaction) => boolean> = [];

  interact(ch: Character, inter: Interaction): void {
    switch (inter.kind) {
      case 'door': {
        const door = inter.door;
        const x = this.grid.tileCenter(door.tx);
        const y = this.grid.tileCenter(door.ty);
        if (door.locked) {
          const key = door.keyId ? this.findKey(ch, door.keyId) : null;
          if (!key) {
            this.sounds.emit('door', x, y, ch.id, this.time, { radiusMult: 0.4, tag: 'locked' });
            if (ch.isPlayer) this.notifyPlayer(t('raid.interactLocked'));
            return;
          }
          this.startAction(ch, {
            kind: 'unlock',
            label: t('raid.unlocking'),
            duration: Balance.world.doors.unlockTime,
            slow: true,
            cancelOnSprint: true,
            blocksFire: true,
            onComplete: () => {
              door.locked = false;
              door.unlockedThisRaid = true;
              key.res = Math.max(0, (key.res ?? 1) - 1);
              this.sounds.emit('door_unlock', x, y, ch.id, this.time);
              G.bus.emit('door_unlocked', { doorIndex: door.index, keyId: key.id, byId: ch.id });
              this.toggleDoor(ch, door);
            },
          });
          return;
        }
        this.toggleDoor(ch, door);
        return;
      }
      case 'switch': {
        if (this.switchesOn.has(inter.sw.id)) return;
        this.switchesOn.add(inter.sw.id);
        this.sounds.emit('switch', this.grid.tileCenter(inter.sw.tx), this.grid.tileCenter(inter.sw.ty), ch.id, this.time);
        G.bus.emit('switch_activated', { switchId: inter.sw.id });
        if (ch.isPlayer) this.notifyPlayer(t('raid.switchOn'));
        return;
      }
      default:
        for (const h of this.interactHandlers) if (h(ch, inter)) return;
    }
  }

  toggleDoor(ch: Character, door: DoorState): void {
    const x = this.grid.tileCenter(door.tx);
    const y = this.grid.tileCenter(door.ty);
    if (door.open) {
      const ts = this.grid.tileSize;
      for (const c of this.characters) {
        if (!c.alive) continue;
        if (Math.abs(c.x - x) < ts * 0.5 + c.radius && Math.abs(c.y - y) < ts * 0.5 + c.radius) return;
      }
    }
    this.grid.setDoorOpen(door, !door.open);
    this.sounds.emit('door', x, y, ch.id, this.time, { radiusMult: door.material.id === 'door_metal' ? 1.2 : 1 });
    if (door.open) G.bus.emit('door_opened', { doorIndex: door.index, byId: ch.id });
  }

  notifyPlayer(text: string): void {
    this.playerMessages.push(text);
  }

  /** Реплика: пузырь над персонажем + звук голоса (radiusMult < 1 — тихо, слышно только рядом). */
  say(ch: Character, text: string, seconds = 3, opts: { radiusMult?: number; subtitle?: boolean } = {}): void {
    if (!text) return;
    const ex = this.speech.find((s) => s.id === ch.id);
    if (ex) {
      ex.text = text;
      ex.until = this.time + seconds;
      ex.subtitle = opts.subtitle;
      ex.heard = ch.isPlayer;
    } else this.speech.push({ id: ch.id, text, until: this.time + seconds, subtitle: opts.subtitle, heard: ch.isPlayer });
    this.sounds.emit('voice', ch.x, ch.y, ch.id, this.time, { radiusMult: opts.radiusMult ?? 1 });
  }

  // ===================== Персонажи =====================
  characterById(id: string): Character | null {
    return this.characters.find((c) => c.id === id) ?? null;
  }

  /** Создать персонажа (ИИ) с экипировкой. */
  spawnCharacter(opts: { name: string; faction: Faction; x: number; y: number; equipment: Equipment; facing?: number }): Character {
    const ch = new Character({ name: opts.name, faction: opts.faction, equipment: opts.equipment, radius: Balance.player.radius * this.grid.tileSize });
    ch.x = opts.x;
    ch.y = opts.y;
    ch.eyeX = opts.x;
    ch.eyeY = opts.y;
    ch.facing = opts.facing ?? this.rng.range(-Math.PI, Math.PI);
    ch.intent.lookAngle = ch.facing;
    ch.health = createHealth(this.healthCfg);
    ch.activeSlot = ch.equipment.slots.primary ? 'primary' : ch.equipment.slots.holster ? 'holster' : 'melee';
    this.characters.push(ch);
    return ch;
  }

  /**
   * Щит третьего персонажа перекрывает линию (для обзора ИИ: боец за щитом не видит сквозь
   * него и не виден сквозь него). Носители щита — единицы, проверка дешёвая.
   */
  shieldBlocksLine(x0: number, y0: number, x1: number, y1: number, a: Character, b: Character): boolean {
    for (const c of this.characters) {
      if (c === a || c === b || !c.alive || !shieldActive(c.shield)) continue;
      if (shieldSegmentHit(x0, y0, x1, y1, c.x, c.y, c.facing, c.shield.radiusPx, c.shield.cfg.arcDeg) >= 0) return true;
      if (shieldSegmentHit(x1, y1, x0, y0, c.x, c.y, c.facing, c.shield.radiusPx, c.shield.cfg.arcDeg) >= 0) return true;
    }
    return false;
  }

  /** Убрать персонажа из рейда (ИИ ушёл через эвакуацию). */
  removeCharacter(ch: Character): void {
    const i = this.characters.indexOf(ch);
    if (i >= 0) this.characters.splice(i, 1);
    ch.alive = false;
  }

  /** Выбросить предмет на землю рядом с персонажем. */
  dropItem(ch: Character | { x: number; y: number }, item: ItemInstance): GroundItem {
    const a = this.rng.range(0, Math.PI * 2);
    const r = this.rng.range(6, 16);
    let x = ch.x + Math.cos(a) * r;
    let y = ch.y + Math.sin(a) * r;
    if (this.grid.isSolid(this.grid.toTile(x), this.grid.toTile(y))) {
      x = ch.x;
      y = ch.y;
    }
    const g: GroundItem = { id: `g${++groundSeq}`, x, y, item };
    this.groundItems.push(g);
    if ('markInventoryChanged' in ch) (ch as Character).markInventoryChanged();
    return g;
  }

  /**
   * Нанести урон персонажу (пуля, осколок, нож, взрыв). Общая модель брони/здоровья для всех.
   */
  damageCharacter(target: Character, part: BodyPartId, sub: HeadSubzone | null, stats: HitProjectileStats, info: AttackInfo): HitOutcome | null {
    if (!target.alive) return null;
    if (target.isPlayer && this.godMode) return null;
    let s = stats;
    const byAi = target.isPlayer && !!info.attacker && !info.attacker.isPlayer;
    // Режим: ИИ наносит игроку меньше урона
    if (byAi && this.mode.aiDamageMult !== 1) s = { ...stats, damage: stats.damage * this.mode.aiDamageMult };
    const headWasFull = target.health.parts.head.hp >= target.health.parts.head.max;
    // Навык «Здоровье»: меньше шанс кровотечения
    if (target.isPlayer) {
      const b = 1 + this.skillBonus(target, 'bleedChance');
      s = { ...s, lightBleedChance: s.lightBleedChance * b, heavyBleedChance: s.heavyBleedChance * b };
    }
    const out = applyHit(items(), target.equipment, target.health, part, sub, s, this.combat.hitCfg, this.rng, info.cause);
    // «Обычный»: попадание в целую голову не убивает — 1 HP головы и контузия
    if (byAi && this.mode.headSurvive && headWasFull && target.health.dead && target.health.deathPart === 'head') {
      target.health.dead = false;
      target.health.deathPart = null;
      target.health.deathCause = null;
      target.health.parts.head.hp = 1;
      out.damage.killed = false;
      if (this.mode.contusionSec > 0) addEffect(target.health, 'contusion', this.mode.contusionSec, 1);
    }
    target.lastHurtTime = this.time;
    target.lastAttackerId = info.attacker?.id ?? null;
    const weaponName = info.weaponId && items().has(info.weaponId) ? items().get(info.weaponId).short : info.cause;
    const ammoName = info.ammoId && items().has(info.ammoId) ? items().get(info.ammoId).name : '';
    if (target.isPlayer) {
      this.playerStats.damageLog.push({
        time: this.time,
        part,
        damage: out.damage.dealt,
        source: info.attacker ? info.attacker.name : info.cause,
        weapon: weaponName,
        ammo: ammoName,
        penetrated: out.penetrated,
      });
      if (this.playerStats.damageLog.length > Balance.health.damageLogSize) this.playerStats.damageLog.shift();
      this.gainAction(target, 'damageTaken', Math.min(3, out.damage.dealt / 20));
      if (out.damage.dealt > 3) this.sounds.emit('pain', target.x, target.y, target.id, this.time);
    }
    if (info.attacker?.isPlayer && !target.isPlayer) {
      this.playerStats.damageDealt += out.damage.dealt;
      this.playerStats.hits++;
    }
    G.bus.emit('hit', {
      targetId: target.id,
      shooterId: info.attacker?.id ?? '',
      part,
      damage: out.damage.dealt,
      penetrated: out.penetrated,
      armorHit: !!out.armor,
      ammoId: info.ammoId,
      weaponId: info.weaponId,
      x: target.x,
      y: target.y,
      fromAngle: info.fromAngle,
      distance: info.distance,
    });
    for (const h of this.hitListeners) h(target, out, info);
    if (target.health.dead) this.kill(target, info, part, weaponName, ammoName);
    return out;
  }

  hitListeners: Array<(target: Character, out: HitOutcome, info: AttackInfo) => void> = [];
  /** Попадания в щит (носитель, стрелявший, пробил ли щит). */
  shieldListeners: Array<(bearer: Character, attacker: Character | null, pierced: boolean) => void> = [];

  private kill(target: Character, info: AttackInfo, part: BodyPartId | null, weaponName: string, ammoName: string): void {
    if (!target.alive) return;
    target.alive = false;
    target.deathTime = this.time;
    this.cancelAction(target);
    target.vx = 0;
    target.vy = 0;
    this.bodies.push({ id: `b_${target.id}`, x: target.x, y: target.y, facing: target.facing, character: target, searched: false });
    // гарантированный лут, не влезший в снаряжение (босс), — рядом с телом
    for (const it of (target.tags.deathDrops as ItemInstance[] | undefined) ?? []) this.dropItem({ x: target.x, y: target.y }, it);
    target.tags.deathDrops = [];
    const headshot = part === 'head';
    if (info.attacker?.isPlayer && !target.isPlayer) {
      this.playerStats.kills.push({ name: target.name, faction: target.faction, headshot, weapon: weaponName, distance: info.distance / this.grid.tileSize, bossId: target.tags.isBoss ? (target.tags.bossId as string) : undefined });
      G.bus.emit('enemy_killed', {
        killerId: info.attacker.id,
        victimId: target.id,
        victimFaction: target.faction,
        victimName: target.name,
        weaponId: info.weaponId,
        ammoId: info.ammoId,
        part: part ?? '',
        distance: info.distance / this.grid.tileSize,
        mapId: this.map.id,
        night: this.night,
        headshot,
      });
      this.gainAction(info.attacker, 'kill', 1, weaponSkillFor(info.weaponId));
    }
    if (target.isPlayer) {
      const partName = part ? t(`body.${part}`) : '—';
      this.playerStats.killer = {
        // босс и свита — по имени («Убит: Директор», «Убит: Охранник Директора»)
        name: info.attacker ? (info.attacker.tags.squad ? info.attacker.name : `${info.attacker.name} (${t(`factions.${info.attacker.faction}`)})`) : causeName(target.health.deathCause ?? info.cause),
        faction: info.attacker?.faction ?? '',
        weapon: weaponName,
        ammo: ammoName,
        part: partName,
        cause: target.health.deathCause ?? info.cause,
      };
      G.bus.emit('player_died', { killerName: this.playerStats.killer.name, cause: this.playerStats.killer.cause });
    }
    G.bus.emit('character_died', { id: target.id, faction: target.faction });
    for (const l of this.deathListeners) l(target, info);
  }

  /** Смерть не от атаки (кровотечение, обезвоживание). */
  private killByHealth(ch: Character): void {
    const attacker = ch.lastAttackerId ? this.characterById(ch.lastAttackerId) : null;
    this.kill(ch, { attacker, weaponId: '', ammoId: '', fromAngle: 0, distance: 0, cause: ch.health.deathCause ?? 'bleeding' }, ch.health.deathPart, causeName(ch.health.deathCause ?? 'bleeding'), '');
  }

  // ===================== Предметы у персонажа =====================
  hasItemEquipped(ch: Character, category: string): boolean {
    const db = items();
    for (const it of Object.values(ch.equipment.slots)) if (it && db.get(it.id).category === category) return true;
    return false;
  }

  hasFlashlight(ch: Character): boolean {
    return !!this.combat.weaponStats(ch)?.flashlight;
  }

  // ===================== Обзор =====================
  get clockHours(): number {
    return (this.startHour + (this.time * 7) / 3600) % 24;
  }

  get timeLeft(): number {
    return Math.max(0, this.duration - this.time);
  }

  visionParamsFor(ch: Character): VisionParams {
    const v = this.perception.vision;
    const ts = this.grid.tileSize;
    let range = this.night ? v.nightRange : v.dayRange;
    let periphery = this.night ? v.nightPeripheryRadius : v.peripheryRadius;
    let extra: { fovDeg: number; range: number } | null = null;
    let fov = v.fovDeg;
    if (nvgActive(this, ch)) {
      range = v.nvg.range;
      fov = v.nvg.fovDeg;
      periphery = v.peripheryRadius;
      // засвеченный ПНВ (фонарь в лицо, вспышка) — почти ничего не видно
      if (nvgFlared(ch)) {
        range = v.nvg.flare.playerVisionRangeMeters;
        periphery = Math.min(periphery, range);
      }
    }
    if (ch.flashlightOn && this.hasFlashlight(ch)) extra = { fovDeg: v.flashlight.fovDeg, range: this.night ? v.flashlight.range : range };
    // Ослепление светошумовой — почти ничего не видно
    if (ch.health && hasEffect(ch.health, 'blind')) {
      range = 1.2;
      extra = null;
    }
    return makeVisionParams({ fovDeg: fov, coneStepDeg: v.coneStepDeg, outerStepDeg: v.outerStepDeg }, range, periphery, ts, extra);
  }

  computePlayerVision(): VisibilityPolygon {
    const p = this.player;
    const params = this.visionParamsFor(p);
    const w = this.grid.width;
    const explored = this.explored;
    const fresh = this.newlyExplored;
    computeVisibility(
      this.grid,
      p.eyeX || p.x,
      p.eyeY || p.y,
      p.facing,
      params,
      this.smokes,
      (tx, ty) => {
        const i = ty * w + tx;
        if (!explored[i]) {
          explored[i] = 1;
          fresh.push(i);
        }
      },
      this.playerVision,
    );
    return this.playerVision;
  }

  // ===================== Кадр =====================
  /** Системы, обновляемые каждый кадр (ИИ, эвакуация, лут и т.п.). */
  systems: Array<(dt: number) => void> = [];

  update(dt: number): void {
    this.time += dt;
    this.movementCtx.time = this.time;
    this.movementCtxAi.time = this.time;
    this.movementCtx.noclip = this.noclip;
    this.projectileHost.time = this.time;
    const db = items();
    this.spatial.rebuild(this.characters.filter((c) => c.alive));
    for (const ch of this.characters) {
      if (!ch.alive) continue;
      if (ch.weightDirty) {
        ch.weight = equipmentWeight(db, ch.equipment);
        ch.weightDirty = false;
      }
      const ox = ch.x;
      const oy = ch.y;
      updateMovement(ch, dt, ch.isPlayer ? this.movementCtx : this.movementCtxAi);
      if (ch.isPlayer) this.trackPlayerMovement(ch, Math.hypot(ch.x - ox, ch.y - oy) / this.grid.tileSize, dt);
      this.updateActions(ch, dt);
      // Здоровье
      const hr = tickHealth(ch.health, dt, this.healthCfg, this.rng, { sprinting: ch.sprinting, noSurvival: this.setup.request.practice || !ch.isPlayer });
      ch.hearingMult = hasEffect(ch.health, 'contusion') ? this.healthCfg.contusion.hearingMult : 1;
      ch.legsMax = Balance.player.stamina.legsMax + effectValue(ch.health, 'legsMax');
      if (hr.died) {
        if (ch.isPlayer && this.godMode) {
          ch.health.dead = false;
          fullHeal(ch.health);
        } else this.killByHealth(ch);
      }
    }
    this.combat.update(dt);
    updateFlashlightGlare(this, dt);
    for (const s of this.systems) s(dt);
    this.processSounds();
    for (let i = this.speech.length - 1; i >= 0; i--) if (this.speech[i].until < this.time) this.speech.splice(i, 1);
  }

  private trackPlayerMovement(ch: Character, meters: number, dt: number): void {
    if (ch.sprinting) {
      this.playerStats.sprintMeters += meters;
      this.gainAction(ch, 'sprintMeter', meters);
    } else if (ch.stance !== 'stand') this.gainAction(ch, 'crouchMeter', meters);
    if (ch.weight > this.weightLimits(ch).light) this.gainAction(ch, 'overweightSecond', dt);
  }

  /** Рассылает звуковые события слушателям: игроку (с индикаторами) и ИИ. */
  private processSounds(): void {
    const events = this.sounds.drain();
    this.playerHeard = [];
    const p = this.player;
    const listener = { x: p.x, y: p.y, hasHeadphones: this.hasItemEquipped(p, 'headphones'), hearingMult: p.hearingMult * this.headphoneMult(p) * (1 + this.skillBonus(p, 'hearing')) };
    for (const ev of events) {
      for (const l of this.soundListeners) l(ev);
      if (ev.sourceId === p.id) {
        this.playerHeard.push({ event: ev, intensity: 1, dir: 0, distance: 0, muffled: false, attenuation: 1 });
        continue;
      }
      if (!p.alive) continue;
      const heard = hearSound(this.grid, listener, ev, this.hearingCfg, this.rng);
      if (heard && heard.intensity >= this.perception.sound.indicator.minIntensity) this.playerHeard.push(heard);
    }
  }

  hearingCfgPublic(): HearingConfig {
    return this.hearingCfg;
  }

  private headphoneMult(ch: Character): number {
    const hp = ch.equipment.slots.headphones;
    let m = 1;
    if (hp) {
      const def = items().get(hp.id);
      m = clamp((def.headphones?.hearingMult ?? 1.3) / (this.perception.sound.hearing.headphonesMult || 1), 0.5, 2);
    }
    const helmet = ch.equipment.slots.helmet;
    if (helmet) m *= 1 - (items().get(helmet.id).armor?.hearingPenalty ?? 0);
    return m;
  }
}

function causeName(cause: string): string {
  const map: Record<string, string> = {
    bleeding: 'Кровопотеря',
    dehydration: 'Обезвоживание',
    exhaustion: 'Истощение',
    explosion: 'Взрыв',
    fragment: 'Осколки',
    melee: 'Холодное оружие',
    bullet: 'Огнестрельное ранение',
  };
  return map[cause] ?? cause;
}

function weaponSkillFor(weaponId: string): string | undefined {
  if (!weaponId || !items().has(weaponId)) return undefined;
  const cls = items().get(weaponId).weapon?.class;
  if (!cls) return undefined;
  return cls === 'pistol' ? 'pistol' : cls === 'shotgun' ? 'shotgun' : cls === 'sniper' ? 'sniper' : 'assault';
}
