/**
 * Директор ИИ: расставляет ИИ по зонам карты (группы диких, рейдеры, мишени тира), боссов со свитой
 * по конфигу data/ai/bosses.json (Директор со щитом, Бен с тактическим отрядом), запускает волны
 * по таймеру, создаёт «мозги» для каждого персонажа.
 */
import { AI_CFG, type AiProfile } from './AiConfig';
import { items } from '../../config/GameData';
import type { Rng } from '../../core/Rng';
import type { AiZoneDef, PxRect } from '../world/TiledLoader';
import type { Character, Faction } from '../raid/Character';
import type { RaidWorld } from '../raid/RaidWorld';
import { generateLoadout } from './Loadouts';
import { BEN_BOSSES, BOSSES, benBossesForMap, bossesForMap, type BenConfig, type BossConfig } from './boss/BossConfig';
import type { BossSquad } from './boss/BossSquad';
import { spawnBossSquad } from './boss/BossSpawner';
import { spawnBenSquad } from './squad/BenSpawner';
import type { TacticalSquad } from './squad/TacticalSquad';

export { AI_CFG, type AiProfile } from './AiConfig';

/** Фабрика «мозга» (подключается модулем поведения ИИ). */
export type BrainFactory = (w: RaidWorld, ch: Character, profile: AiProfile, zone: PxRect, groupId: string) => { update(dt: number): void };

export interface DirectorOptions {
  /** Множитель количества ИИ (режим игры, отладка). */
  countMult: number;
}

export class AiDirector {
  readonly brains = new Map<string, { update(dt: number): void }>();
  private pendingWaves: Array<AiZoneDef & { time: number }> = [];
  private groupSeq = 0;
  readonly bossSpawned: boolean;
  /** Группы боссов со щитом и охраной (data/ai/bosses.json, brain: director). */
  readonly squads: BossSquad[] = [];
  /** Тактические отряды (Бен со штурмовой группой, brain: ben). */
  readonly benSquads: TacticalSquad[] = [];
  private pendingBosses: Array<{ cfg: BossConfig; time: number }> = [];
  private pendingBens: Array<{ cfg: BenConfig; time: number }> = [];

  constructor(
    private readonly w: RaidWorld,
    private readonly brainFactory: BrainFactory | null,
    private readonly rng: Rng,
    opts: DirectorOptions,
  ) {
    let boss = false;
    for (const z of w.map.aiZones) {
      // боссы — только из bosses.json (старые зоны faction=boss с карты больше не спавнятся)
      if (z.faction === 'boss' || z.faction === 'guard') {
        console.warn(`Устаревшая зона босса «${z.name}» на карте ${w.map.id} пропущена: боссы задаются в data/ai/bosses.json`);
        continue;
      }
      const nightMult = w.night ? (this.profile(z.faction).nightCountMult ?? 1) : 1;
      const count = z.faction === 'dummy' ? z.count : Math.max(0, Math.round(z.count * opts.countMult * nightMult * rng.range(0.7, 1.3)));
      this.spawnGroup(z, count);
    }
    // Боссы со свитой: шанс и задержка — из конфига (не «всегда»)
    for (const cfg of bossesForMap(w.map.id)) {
      if (!rng.chance(cfg.spawnChance)) continue;
      boss = true;
      if (cfg.spawnDelaySec > 0) this.pendingBosses.push({ cfg, time: cfg.spawnDelaySec });
      else this.spawnSquad(cfg);
    }
    for (const cfg of benBossesForMap(w.map.id)) {
      if (!rng.chance(cfg.spawnChance)) continue;
      boss = true;
      if (cfg.spawnDelaySec > 0) this.pendingBens.push({ cfg, time: cfg.spawnDelaySec });
      else this.spawnBen(cfg);
    }
    this.bossSpawned = boss;
    this.pendingWaves = w.map.aiWaves.map((x) => ({ ...x }));
    this.spawnRoamers(opts.countMult);
  }

  /** ИИ-наёмники: появляются на краях карты (точки спавна игроков), бродят и уходят к выходу. */
  private spawnRoamers(mult: number): void {
    const w = this.w;
    const min = Number(w.map.props.pmcMin ?? 0);
    const max = Number(w.map.props.pmcMax ?? 0);
    if (max <= 0) return;
    const count = Math.max(0, Math.round(this.rng.int(min, max) * mult));
    const ts = w.grid.tileSize;
    const spawns = this.rng.shuffle(w.map.spawns.filter((s) => Math.hypot(s.x - w.player.x, s.y - w.player.y) > 50 * ts));
    const prof = this.profile('pmc');
    const whole = { x: ts * 2, y: ts * 2, w: w.grid.pixelWidth - ts * 4, h: w.grid.pixelHeight - ts * 4 };
    for (let i = 0; i < count && i < spawns.length; i++) {
      const sp = spawns[i];
      const ch = this.spawnOne('pmc', 'pmc', sp.x, sp.y, whole, `pmc${i}`);
      const [a, b] = prof.leaveAtFraction ?? [0.6, 0.85];
      ch.tags.leaveAt = w.duration * this.rng.range(a, b);
    }
  }

  private profile(faction: string): AiProfile {
    return AI_CFG.profiles[faction] ?? AI_CFG.profiles.wild;
  }

  private spawnGroup(z: AiZoneDef, count: number): Character[] {
    const out: Character[] = [];
    const prof = this.profile(z.faction);
    const groupId = `grp${++this.groupSeq}`;
    let left = count;
    while (left > 0) {
      const size = Math.min(left, this.rng.int(prof.group[0], prof.group[1]));
      const anchor = this.randomPoint(z.rect);
      if (!anchor) break;
      for (let i = 0; i < size; i++) {
        const pt = i === 0 ? anchor : this.near(anchor.x, anchor.y, 3) ?? anchor;
        out.push(this.spawnOne(z.faction as Faction, z.loadout || z.faction, pt.x, pt.y, z.rect, `${groupId}_${left}`));
      }
      left -= size;
    }
    return out;
  }

  private spawnOne(faction: Faction, loadout: string, x: number, y: number, zone: PxRect, groupId: string): Character {
    const prof = this.profile(faction);
    const eq = generateLoadout(items(), loadout, this.rng);
    const ch = this.w.spawnCharacter({ name: this.rng.pick(prof.names), faction, x, y, equipment: eq });
    ch.tags.group = groupId;
    ch.tags.profile = faction;
    if (prof.static) ch.facing = Math.PI; // мишени смотрят на огневой рубеж
    if (this.brainFactory && !prof.static) this.brains.set(ch.id, this.brainFactory(this.w, ch, prof, zone, groupId));
    return ch;
  }

  private randomPoint(r: PxRect): { x: number; y: number } | null {
    const g = this.w.grid;
    const ts = g.tileSize;
    const spot = g.findWalkableIn(Math.floor(r.x / ts), Math.floor(r.y / ts), Math.max(1, Math.floor(r.w / ts)), Math.max(1, Math.floor(r.h / ts)), () => this.rng.next());
    if (!spot) return null;
    // Не спавнить в поле зрения/рядом с игроком
    const cx = g.tileCenter(spot.tx);
    const cy = g.tileCenter(spot.ty);
    if (Math.hypot(cx - this.w.player.x, cy - this.w.player.y) < 20 * ts && r.w > ts) return this.randomPointFar(r, 4);
    return { x: cx, y: cy };
  }

  private randomPointFar(r: PxRect, tries: number): { x: number; y: number } | null {
    const g = this.w.grid;
    const ts = g.tileSize;
    for (let i = 0; i < tries; i++) {
      const spot = g.findWalkableIn(Math.floor(r.x / ts), Math.floor(r.y / ts), Math.max(1, Math.floor(r.w / ts)), Math.max(1, Math.floor(r.h / ts)), () => this.rng.next());
      if (!spot) continue;
      const cx = g.tileCenter(spot.tx);
      const cy = g.tileCenter(spot.ty);
      if (Math.hypot(cx - this.w.player.x, cy - this.w.player.y) >= 20 * ts) return { x: cx, y: cy };
    }
    return null;
  }

  private near(x: number, y: number, radiusTiles: number): { x: number; y: number } | null {
    const g = this.w.grid;
    const tx = g.toTile(x);
    const ty = g.toTile(y);
    const spot = g.findWalkableIn(tx - radiusTiles, ty - radiusTiles, radiusTiles * 2 + 1, radiusTiles * 2 + 1, () => this.rng.next(), 30);
    return spot ? { x: g.tileCenter(spot.tx), y: g.tileCenter(spot.ty) } : null;
  }

  private spawnSquad(cfg: BossConfig, at?: { x: number; y: number }): BossSquad | null {
    if (!this.brainFactory) return null; // без мозгов (тесты движения) — не создаём
    const sq = spawnBossSquad(this.w, cfg, this.rng.fork(cfg.id), this.brains, at);
    if (sq) this.squads.push(sq);
    return sq;
  }

  private spawnBen(cfg: BenConfig, at?: { x: number; y: number }): TacticalSquad | null {
    if (!this.brainFactory) return null;
    const sq = spawnBenSquad(this.w, cfg, this.rng.fork(cfg.id), this.brains, at);
    if (sq) this.benSquads.push(sq);
    return sq;
  }

  // ===================== Отладка босса =====================
  /** Заспавнить группу первого босса этой карты рядом с точкой (Директор или Бен). */
  debugSpawnBossNear(x: number, y: number): Character | null {
    const a = this.rng.range(0, Math.PI * 2);
    const d = 9 * this.w.grid.tileSize;
    const at = { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d };
    const cfg = bossesForMap(this.w.map.id)[0];
    if (cfg) return this.spawnSquad(cfg, at)?.boss ?? null;
    const ben = benBossesForMap(this.w.map.id)[0];
    return ben ? (this.spawnBen(ben, at)?.commander ?? null) : null;
  }

  /** Заспавнить любого босса с группой рядом с точкой (отладка, тир). Возвращает имя босса. */
  debugSpawnBossByIdNear(id: string, x: number, y: number): string | null {
    const a = this.rng.range(0, Math.PI * 2);
    const d = 12 * this.w.grid.tileSize;
    const at = { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d };
    const dir = BOSSES.find((b) => b.id === id);
    if (dir) return this.spawnSquad(dir, at)?.boss?.name ?? null;
    const ben = BEN_BOSSES.find((b) => b.id === id);
    if (ben) return this.spawnBen(ben, at)?.commander?.name ?? null;
    return null;
  }

  /** Заспавнить Бена с отрядом рядом с точкой (на любой карте). */
  debugSpawnBenNear(x: number, y: number): TacticalSquad | null {
    const cfg = benBossesForMap(this.w.map.id)[0] ?? BEN_BOSSES[0];
    if (!cfg) return null;
    const a = this.rng.range(0, Math.PI * 2);
    const d = 12 * this.w.grid.tileSize;
    return this.spawnBen(cfg, { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d });
  }

  /** Убить свиту Бена (проверка режима охотника). Возвращает, сколько бойцов убито. */
  debugKillBenSquad(): number {
    let n = 0;
    for (const sq of this.benSquads)
      for (const m of sq.alive()) {
        const p = this.w.player;
        const fromAngle = Math.atan2(p.y - m.y, p.x - m.x);
        this.w.damageCharacter(m, 'head', 'face', { damage: 9999, penetration: 999, armorDamagePct: 0, lightBleedChance: 0, heavyBleedChance: 0, fragmentationChance: 0 }, { attacker: p, weaponId: '', ammoId: '', fromAngle, distance: Math.hypot(p.x - m.x, p.y - m.y), cause: 'debug' });
        n++;
      }
    return n;
  }

  // ===================== Сцена ролика (только dev) =====================
  /** Убрать весь ИИ рейда без следа (трупов нет): сцена ролика расставляет своих. */
  devClearAll(): void {
    for (const ch of [...this.w.characters]) if (!ch.isPlayer) this.w.removeCharacter(ch);
    this.brains.clear();
    this.squads.length = 0;
    this.benSquads.length = 0;
    this.pendingBosses.length = 0;
    this.pendingBens.length = 0;
    this.pendingWaves.length = 0;
  }

  /** Мародёр или рейдер без «мозга» — стоит на месте, пока его не разбудят devAwaken. */
  devSpawnWild(x: number, y: number, facing: number, makeKit: (eq: Character['equipment']) => void, faction: 'wild' | 'raider' = 'wild'): Character {
    const prof = this.profile(faction);
    const eq = generateLoadout(items(), faction, this.rng);
    makeKit(eq);
    const ch = this.w.spawnCharacter({ name: this.rng.pick(prof.names), faction, x, y, equipment: eq, facing });
    ch.tags.group = 'trailer';
    ch.tags.profile = faction;
    return ch;
  }

  /** Дать дикому «мозг» и сразу бросить его в бой с целью. */
  devAwaken(ch: Character, target: Character): void {
    if (!this.brainFactory || this.brains.has(ch.id)) return;
    const ts = this.w.grid.tileSize;
    const zone = { x: ch.x - 14 * ts, y: ch.y - 14 * ts, w: 28 * ts, h: 28 * ts };
    const brain = this.brainFactory(this.w, ch, this.profile((ch.tags.profile as Faction) ?? 'wild'), zone, 'trailer');
    this.brains.set(ch.id, brain);
    (brain as { devEngage?: (t: Character) => void }).devEngage?.(target);
  }

  /** Бен с отрядом в заданной точке (зона обитания — квадрат вокруг неё). */
  devSpawnBen(at: { x: number; y: number }): TacticalSquad | null {
    const cfg = benBossesForMap(this.w.map.id)[0] ?? BEN_BOSSES[0];
    return cfg ? this.spawnBen(cfg, at) : null;
  }

  aliveBosses(): Character[] {
    return [...this.squads.map((s) => s.boss), ...this.benSquads.map((s) => s.commander)].filter((b): b is Character => !!b && b.alive);
  }

  update(dt: number): void {
    for (let i = this.pendingBosses.length - 1; i >= 0; i--) {
      if (this.w.time < this.pendingBosses[i].time) continue;
      this.spawnSquad(this.pendingBosses[i].cfg);
      this.pendingBosses.splice(i, 1);
    }
    for (let i = this.pendingBens.length - 1; i >= 0; i--) {
      if (this.w.time < this.pendingBens[i].time) continue;
      this.spawnBen(this.pendingBens[i].cfg);
      this.pendingBens.splice(i, 1);
    }
    const alive = (id: string) => !!this.w.characterById(id)?.alive;
    for (const sq of this.squads) sq.update(dt, this.w.time, alive);
    for (const sq of this.benSquads) sq.update(dt, alive);
    for (let i = this.pendingWaves.length - 1; i >= 0; i--) {
      const wv = this.pendingWaves[i];
      if (this.w.time >= wv.time) {
        this.pendingWaves.splice(i, 1);
        this.spawnGroup(wv, wv.count);
      }
    }
    for (const [id, brain] of this.brains) {
      const ch = this.w.characterById(id);
      if (!ch || !ch.alive) {
        this.brains.delete(id);
        continue;
      }
      brain.update(dt);
    }
  }
}
