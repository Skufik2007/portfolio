/**
 * Сессия рейда: собирает RaidWorld, ИИ, лут, контейнеры, эвакуацию, квестовые зоны и применяет
 * итог рейда к профилю (FIR, потеря снаряжения, опыт, здоровье, статистика).
 * Не зависит от Phaser.
 */
import { TRADERS_CFG } from '../economy/Traders';
import { Balance, items } from '../../config/GameData';
import { G, type RaidRequest } from '../../core/GameState';
import { keyLabel } from '../../core/Input';
import { now as nowMs } from '../../core/Clock';
import { Rng } from '../../core/Rng';
import { dist } from '../../core/math';
import { t } from '../../i18n';
import { autoPlace, characterGrids, allItems, createEquipment, equipmentWeight, type Equipment } from '../inventory/Equipment';
import { checkRaidAchievements } from '../progression/Achievements';
import { cloneItem, forEachNested, type GridState, type ItemInstance } from '../inventory/Item';
import { removeFromGrid } from '../inventory/Grid';
import { MagLoader } from '../inventory/MagLoader';
import { removeFromSource, unloadMagazine, type ItemSource } from '../inventory/InventoryOps';
import { createHealth, fullHeal, BODY_PARTS, type HealthConfig, type HealthState } from '../health/BodyParts';
import { addXp, killXp, PROGRESSION } from '../progression/Experience';
import { profileHealth, profileSkills } from '../profile/ProfileExt';
import type { Profile } from '../profile/Profile';
import { modeOf } from '../profile/GameMode';
import { parseTiledMap, type ParsedMap, type TiledMapJson, type QuestZoneDef } from '../world/TiledLoader';
import { AiDirector } from '../ai/AiDirector';
import { createBrain } from '../ai/AiBrain';
import { spendCurrency, countCurrency } from '../economy/Currency';
import { ExtractionSystem } from './ExtractionSystem';
import { autoBindQuickSlots } from '../inventory/QuickSlots';
import { LOOT, containerType, fillGrid, rollTable } from './LootSpawner';
import { RaidWorld, type Body, type Interaction } from './RaidWorld';
import type { RaidOutcome, RaidResult } from './RaidResult';
import type { Character } from './Character';

export interface LootContainer {
  id: string;
  tx: number;
  ty: number;
  table: string;
  name: string;
  grid: GridState;
  searched: boolean;
  /** Уже «проявленные» при обыске предметы. */
  revealed: Set<string>;
}

/** Цель открытого обыска (контейнер или тело). */
export type SearchTarget = { kind: 'container'; c: LootContainer } | { kind: 'body'; b: Body };

import { questHooks } from './QuestHooks';
export { questHooks };

/** Хуки страховки (регистрируются экономикой). */
export const insuranceHooks = {
  onLost: (_items: ItemInstance[], _raidMinutes: number): void => {},
};

/** Строки заданий для экрана J (регистрирует модуль квестов). */
export const questLineProvider = { lines: (): Array<{ title: string; objectives: string[] }> => [] };

/** Хуки начала/конца рейда (квесты, статистика). */
export const raidHooks = {
  onStart: [] as Array<(s: RaidSession) => void>,
  onFinish: [] as Array<(s: RaidSession, r: RaidResult) => void>,
  onDispose: [] as Array<(s: RaidSession) => void>,
};

const SOLID_CONTAINERS = new Set(['weapon_box', 'safe', 'fridge', 'tool_box', 'computer', 'cash_register', 'range_weapons', 'range_ammo']);

export class RaidSession {
  readonly world: RaidWorld;
  readonly director: AiDirector;
  readonly extraction: ExtractionSystem;
  readonly containers = new Map<string, LootContainer>();
  readonly magLoader = new MagLoader(items());
  readonly map: ParsedMap;
  /** Предметы, подобранные в этом рейде (для FIR). */
  readonly picked = new Set<string>();
  readonly xp: Record<string, number> = {};
  search: SearchTarget | null = null;
  private searchTimer = 0;
  private searchSoundTimer = 0;
  private readonly subs: Array<() => void> = [];
  private readonly practice: boolean;
  private readonly examined: Set<string>;
  private readonly equipment: Equipment;
  private zonesInside = new Set<string>();
  private questItemGround = new Map<string, string>();
  readonly rng: Rng;

  constructor(
    readonly profile: Profile,
    readonly request: RaidRequest,
    mapJson: TiledMapJson,
    casual: boolean,
  ) {
    this.practice = request.practice;
    this.map = parseTiledMap(mapJson, { materials: Balance.world.materials, surfaces: Balance.world.surfaces, solidContainerTables: SOLID_CONTAINERS });
    this.examined = new Set(profile.examined);
    this.equipment = this.practice ? cloneEquipment(profile.equipment) : profile.equipment;
    const health: HealthState = this.practice ? createHealth(Balance.health as unknown as HealthConfig) : profileHealth(profile);
    if (!this.practice) {
      // Максимумы после хирургии восстанавливаются только в убежище/после рейда; кровотечения из прошлого рейда не переносим
      for (const p of BODY_PARTS) {
        health.parts[p].lightBleed = false;
        health.parts[p].heavyBleed = false;
      }
    }
    this.world = new RaidWorld({
      request,
      map: this.map,
      casual,
      mode: modeOf(casual ? 'casual' : 'hardcore'),
      playerName: profile.nickname,
      playerEquipment: this.equipment,
      playerHealth: health,
      playerSkills: profileSkills(profile),
      raidMinutes: this.map.raidMinutes,
    });
    this.rng = this.world.rng.fork('session');
    const w = this.world;
    autoBindQuickSlots(this.equipment);

    // --- Контейнеры и лут ---
    for (const c of this.map.containers) {
      const ct = containerType(c.table);
      const grid: GridState = { w: ct.grid[0], h: ct.grid[1], items: [] };
      const luck = w.skillBonus(w.player, 'lootLuck');
      fillGrid(items(), grid, rollTable(items(), c.table, this.rng, { fir: true, luck }));
      this.containers.set(c.id, { id: c.id, tx: c.tx, ty: c.ty, table: c.table, name: c.name || ct.name, grid, searched: ct.searchPerItem === 0, revealed: new Set() });
    }
    for (const s of this.map.lootSpots) {
      for (const it of rollTable(items(), s.table, this.rng, { fir: true })) {
        const g = w.dropItem({ x: w.grid.tileCenter(s.tx), y: w.grid.tileCenter(s.ty) }, it);
        g.x = w.grid.tileCenter(s.tx) + this.rng.range(-8, 8);
        g.y = w.grid.tileCenter(s.ty) + this.rng.range(-8, 8);
      }
    }
    for (const q of this.map.questItems) {
      // сюжетный предмет — только пока нужен по заданию и его ещё нет у игрока
      if (!questHooks.needsItem(q.item) || questHooks.playerHas(q.item) || !items().has(q.item)) continue;
      // «ночной» предмет (привезли ночным составом и т. п.) — только в ночном рейде
      if (q.night && !w.night) continue;
      const it = { uid: `q_${q.item}_${Date.now()}`, id: q.item, count: 1, fir: true };
      const g = w.dropItem({ x: w.grid.tileCenter(q.tx), y: w.grid.tileCenter(q.ty) }, it);
      g.x = w.grid.tileCenter(q.tx);
      g.y = w.grid.tileCenter(q.ty);
      this.questItemGround.set(g.id, q.item);
    }

    // --- ИИ ---
    this.director = new AiDirector(w, createBrain, this.rng.fork('ai'), { countMult: this.world.mode.aiCountMult });
    // --- Эвакуация ---
    this.extraction = new ExtractionSystem(w, this.rng.fork('extract'), casual);

    // --- Подключение к миру ---
    w.systems.push((dt) => this.director.update(dt));
    w.systems.push((dt) => this.extraction.update(dt));
    w.systems.push((dt) => this.updateSearch(dt));
    w.systems.push((dt) => this.updateMagLoader(dt));
    w.systems.push(() => this.updateZones());
    w.extraInteractionProviders.push((ch) => this.interactionsNear(ch));
    w.interactHandlers.push((ch, inter) => this.handleInteract(ch, inter));
    this.subs.push(
      G.bus.on('enemy_killed', (e) => {
        this.addXp(`Убийства`, killXp(e.victimFaction, e.headshot));
      }),
    );
    for (const h of raidHooks.onStart) h(this);
  }

  private addXp(key: string, amount: number): void {
    if (amount <= 0) return;
    this.xp[key] = (this.xp[key] ?? 0) + amount;
  }

  get totalXp(): number {
    return Object.values(this.xp).reduce((a, b) => a + b, 0);
  }

  // ===================== Взаимодействия =====================
  private interactionsNear(ch: Character): Array<{ inter: Interaction; x: number; y: number }> {
    const w = this.world;
    const out: Array<{ inter: Interaction; x: number; y: number }> = [];
    const tx = w.grid.toTile(ch.x);
    const ty = w.grid.toTile(ch.y);
    for (const c of this.containers.values()) {
      if (Math.abs(c.tx - tx) > 2 || Math.abs(c.ty - ty) > 2) continue;
      out.push({ inter: { kind: 'container', id: c.id }, x: w.grid.tileCenter(c.tx), y: w.grid.tileCenter(c.ty) });
    }
    if (ch.isPlayer) {
      const pay = this.extraction.payableHere();
      if (pay) out.push({ inter: { kind: 'extract_pay', id: pay.def.id }, x: ch.x + Math.cos(ch.facing) * 10, y: ch.y + Math.sin(ch.facing) * 10 });
    }
    return out;
  }

  /** Открыть обыск — сцена показывает оверлей. */
  onOpenSearch: ((target: SearchTarget) => void) | null = null;

  private handleInteract(ch: Character, inter: Interaction): boolean {
    if (!ch.isPlayer) return false;
    const w = this.world;
    switch (inter.kind) {
      case 'container': {
        const c = this.containers.get(inter.id);
        if (!c) return true;
        this.search = { kind: 'container', c };
        this.onOpenSearch?.(this.search);
        return true;
      }
      case 'body': {
        const b = w.bodies.find((x) => x.id === inter.id);
        if (!b) return true;
        this.search = { kind: 'body', b };
        this.onOpenSearch?.(this.search);
        return true;
      }
      case 'loot': {
        const g = w.groundItems.find((x) => x.id === inter.id);
        if (!g) return true;
        this.pickupGround(g.id);
        return true;
      }
      case 'extract_pay': {
        const ex = this.extraction.available.find((e) => e.def.id === inter.id);
        if (!ex) return true;
        const grids = characterGrids(ch.equipment, { includeSecure: true });
        const cur = ex.def.currency === 'money_usd' ? 'USD' : ex.def.currency === 'money_eur' ? 'EUR' : 'K';
        for (const r of grids) {
          if (countCurrency(r.grid, cur) >= ex.def.cost && spendCurrency(r.grid, cur, ex.def.cost)) {
            ex.paid = true;
            ch.markInventoryChanged();
            w.notifyPlayer(`Оплачено: ${ex.def.cost.toLocaleString('ru-RU')} К`);
            return true;
          }
        }
        // Сумма из нескольких мест
        const total = grids.reduce((s, r) => s + countCurrency(r.grid, cur), 0);
        if (total >= ex.def.cost) {
          let left = ex.def.cost;
          for (const r of grids) {
            const have = countCurrency(r.grid, cur);
            const take = Math.min(have, left);
            if (take > 0 && spendCurrency(r.grid, cur, take)) left -= take;
          }
          ex.paid = true;
          ch.markInventoryChanged();
          w.notifyPlayer(`Оплачено: ${ex.def.cost.toLocaleString('ru-RU')} К`);
        } else w.notifyPlayer('Недостаточно денег');
        return true;
      }
      default:
        return false;
    }
  }

  /** Подобрать предмет с земли в инвентарь игрока. */
  pickupGround(groundId: string): boolean {
    const w = this.world;
    const g = w.groundItems.find((x) => x.id === groundId);
    if (!g) return false;
    const p = w.player;
    if (!autoPlace(items(), characterGrids(p.equipment, { includeSecure: true }), g.item)) {
      w.notifyPlayer(t('raid.inventoryFull'));
      return false;
    }
    w.groundItems.splice(w.groundItems.indexOf(g), 1);
    this.markTaken(g.item);
    p.markInventoryChanged();
    w.sounds.emit('pickup', p.x, p.y, p.id, w.time);
    const q = this.questItemGround.get(groundId);
    if (q) {
      this.addXp('Квестовые предметы', PROGRESSION.xp.questItem);
      w.notifyPlayer(t('raid.questItemFound', { name: items().get(q).name }));
    }
    G.bus.emit('item_picked', { characterId: p.id, defId: g.item.id, uid: g.item.uid, fir: true });
    return true;
  }

  /** Предмет взят игроком в рейде — помечаем FIR (включая вложенные). */
  markTaken(item: ItemInstance): void {
    forEachNested(item, (it) => {
      it.fir = true;
      this.picked.add(it.uid);
    });
  }

  promptFor(inter: Interaction): string {
    const w = this.world;
    switch (inter.kind) {
      case 'door': {
        const d = inter.door;
        if (d.locked) {
          const key = d.keyId ? w.findKey(w.player, d.keyId) : null;
          return key ? t('raid.interactUnlock', { key: items().get(key.id).short }) : t('raid.interactLocked');
        }
        return d.open ? t('raid.interactClose') : t('raid.interactOpen');
      }
      case 'switch':
        return w.switchesOn.has(inter.sw.id) ? '' : t('raid.interactSwitch', { name: inter.sw.name });
      case 'container': {
        const c = this.containers.get(inter.id);
        return c ? `${t('raid.interactSearch')} — ${c.name}` : '';
      }
      case 'body':
        return t('raid.interactBody');
      case 'loot': {
        const g = w.groundItems.find((x) => x.id === inter.id);
        if (!g) return '';
        const known = this.isKnown(g.item);
        const pick = t('raid.interactPickup', { name: known ? items().get(g.item.id).short : '?' });
        return known ? pick : `${pick} · ${t('raid.interactExamine', { key: keyLabel(G.settings.bindings.examine) })}`;
      }
      case 'extract_pay': {
        const ex = this.extraction.available.find((e) => e.def.id === inter.id);
        return ex ? `${t('raid.interactExtract')} (${ex.def.cost.toLocaleString('ru-RU')} К)` : '';
      }
      default:
        return '';
    }
  }

  // ===================== Обыск =====================
  isKnown(item: ItemInstance): boolean {
    return item.examined !== false || this.examined.has(item.id);
  }

  /** Сколько типов предметов уже осмотрено (растёт после каждого осмотра). */
  get knownCount(): number {
    return this.examined.size;
  }

  /** Предметы под обыском в порядке обнаружения: по сеткам, в каждой — слева направо, сверху вниз. */
  searchItems(target: SearchTarget): ItemInstance[] {
    const order = (g: GridState) => [...g.items].sort((a, b) => a.y - b.y || a.x - b.x).map((p) => p.item);
    if (target.kind === 'container') return order(target.c.grid);
    const out: ItemInstance[] = [];
    for (const r of characterGrids(target.b.character.equipment, { includeSecure: false })) out.push(...order(r.grid));
    return out;
  }

  /** Предмет, который обыскивается прямо сейчас (следующий скрытый), или null. */
  searchingNow(target: SearchTarget): ItemInstance | null {
    return this.searchItems(target).find((it) => this.isHidden(target, it)) ?? null;
  }

  isHidden(target: SearchTarget, item: ItemInstance): boolean {
    if (target.kind === 'container') return !target.c.searched && !target.c.revealed.has(item.uid);
    const rev = (target.b.character.tags.revealed as Set<string> | undefined) ?? new Set<string>();
    return !target.b.searched && !rev.has(item.uid);
  }

  closeSearch(): void {
    this.search = null;
  }

  private updateSearch(dt: number): void {
    const s = this.search;
    const w = this.world;
    const p = w.player;
    if (!s) return;
    // Отошёл — обыск прерывается
    const tx = s.kind === 'container' ? w.grid.tileCenter(s.c.tx) : s.b.x;
    const ty = s.kind === 'container' ? w.grid.tileCenter(s.c.ty) : s.b.y;
    if (!p.alive || dist(p.x, p.y, tx, ty) > w.grid.tileSize * 2.2) {
      this.search = null;
      return;
    }
    const all = this.searchItems(s);
    let revealed: Set<string>;
    if (s.kind === 'container') revealed = s.c.revealed;
    else {
      revealed = (s.b.character.tags.revealed as Set<string> | undefined) ?? new Set<string>();
      s.b.character.tags.revealed = revealed;
    }
    const done = s.kind === 'container' ? s.c.searched : s.b.searched;
    if (done) return;
    const hidden = all.filter((it) => !revealed.has(it.uid));
    const per = (s.kind === 'container' ? containerType(s.c.table).searchPerItem : LOOT.containers.body.searchPerItem) / (1 + w.skillBonus(p, 'searchSpeed'));
    this.searchSoundTimer -= dt;
    if (this.searchSoundTimer <= 0) {
      this.searchSoundTimer = 1.1;
      w.sounds.emit('search', p.x, p.y, p.id, w.time);
    }
    if (!hidden.length) {
      if (s.kind === 'container') {
        s.c.searched = true;
        this.addXp('Обыск', PROGRESSION.xp.containerSearched);
        G.bus.emit('container_searched', { containerId: s.c.id, table: s.c.table });
      } else {
        s.b.searched = true;
        this.addXp('Обыск тел', PROGRESSION.xp.bodySearched);
        G.bus.emit('body_searched', { bodyId: s.b.id });
      }
      return;
    }
    this.searchTimer += dt;
    if (this.searchTimer >= per) {
      this.searchTimer = 0;
      revealed.add(hidden[0].uid);
      w.gainAction(p, 'searchItem');
    }
  }

  // ===================== Магазины =====================
  startLoadAmmo(mag: ItemInstance, ammo: ItemInstance, src: ItemSource): void {
    const w = this.world;
    const speed = 1 + w.skillBonus(w.player, 'magLoadSpeed');
    this.magLoader.startLoad(mag, ammo, src, speed);
  }

  startUnload(mag: ItemInstance): void {
    const w = this.world;
    const p = w.player;
    const per = Balance.combat.reload.unloadTimePerRound;
    this.magLoader.startUnload(mag, per, (ammoId) => {
      const round = { uid: `${ammoId}_${Math.random().toString(36).slice(2)}`, id: ammoId, count: 1, fir: mag.fir };
      if (autoPlace(items(), characterGrids(p.equipment, { includeSecure: true }), round)) return true;
      w.dropItem(p, round);
      return true;
    });
  }

  private updateMagLoader(dt: number): void {
    if (!this.magLoader.busy) return;
    const w = this.world;
    const p = w.player;
    // Стрельба/перезарядка прерывают зарядку
    if (p.intent.fire || p.action?.kind === 'reload') {
      this.magLoader.cancel();
      return;
    }
    const n = this.magLoader.update(dt);
    if (n > 0) {
      p.markInventoryChanged();
      w.sounds.emit('reload', p.x, p.y, p.id, w.time, { radiusMult: 0.4, tag: 'round_in' });
      w.gainAction(p, 'magLoadRound', n);
    }
  }

  // ===================== Осмотр =====================
  examine(item: ItemInstance): void {
    const w = this.world;
    const p = w.player;
    if (this.isKnown(item)) return;
    const time = 2 / (1 + w.skillBonus(p, 'examineSpeed'));
    w.startAction(p, {
      kind: 'examine',
      label: t('raid.examining'),
      duration: time,
      slow: false,
      cancelOnSprint: true,
      blocksFire: true,
      onComplete: () => {
        item.examined = true;
        if (!this.examined.has(item.id)) {
          this.examined.add(item.id);
          this.profile.examined.push(item.id);
          this.addXp('Осмотр предметов', PROGRESSION.xp.examine);
        }
        w.gainAction(p, 'examine');
        G.bus.emit('item_examined', { defId: item.id });
      },
    });
  }

  // ===================== Квестовые зоны =====================
  currentQuestZones(): QuestZoneDef[] {
    const p = this.world.player;
    return this.map.questZones.filter((z) => p.x >= z.rect.x && p.y >= z.rect.y && p.x <= z.rect.x + z.rect.w && p.y <= z.rect.y + z.rect.h);
  }

  private updateZones(): void {
    const now = new Set(this.currentQuestZones().map((z) => z.id));
    for (const id of now) if (!this.zonesInside.has(id)) G.bus.emit('zone_entered', { zoneId: id });
    for (const id of this.zonesInside) if (!now.has(id)) G.bus.emit('zone_left', { zoneId: id });
    this.zonesInside = now;
  }

  /** Установить квестовый предмет (маркер/маяк) в текущей квестовой зоне. */
  placeQuestItem(item: ItemInstance, src: ItemSource): boolean {
    const w = this.world;
    const p = w.player;
    const zone = this.currentQuestZones().find((z) => questHooks.placeable(item.id, z.id));
    if (!zone) {
      w.notifyPlayer('Здесь это не нужно');
      return false;
    }
    w.startAction(p, {
      kind: 'place',
      label: 'Установка…',
      duration: 4,
      slow: true,
      cancelOnSprint: true,
      blocksFire: true,
      onComplete: () => {
        removeFromSource(src, item);
        p.markInventoryChanged();
        w.notifyPlayer(`Установлено: ${items().get(item.id).name}`);
        G.bus.emit('item_placed_in_zone', { zoneId: zone.id, defId: item.id, uid: item.uid });
      },
    });
    return true;
  }

  // ===================== Кадр и завершение =====================
  update(dt: number): void {
    this.world.update(dt);
  }

  extractLines(): string[] {
    return this.extraction.lines();
  }

  checkEnd(): { outcome: RaidOutcome; extractName: string | null } | null {
    const w = this.world;
    if (this.extraction.completed) {
      const minutes = w.time / 60;
      const rt = minutes < PROGRESSION.runThrough.minutes && this.totalXp < PROGRESSION.runThrough.maxXp && !this.practice;
      return { outcome: rt ? 'runthrough' : 'survived', extractName: this.extraction.completed.def.name };
    }
    if (w.timeLeft <= 0) return { outcome: this.practice ? 'survived' : 'mia', extractName: null };
    return null;
  }

  finish(outcome: RaidOutcome, extractName: string | null): RaidResult {
    const w = this.world;
    const db = items();
    const p = this.profile;
    const minutes = w.time / 60;
    const survived = outcome === 'survived' || outcome === 'runthrough';
    if (survived) {
      if (outcome === 'runthrough') this.addXp('Проскочил', PROGRESSION.xp.runthrough);
      else this.addXp('Выживание', Math.round(PROGRESSION.xp.survived + PROGRESSION.xp.survivedPerMinute * minutes));
    } else this.addXp('Время в рейде', Math.round(PROGRESSION.xp.diedPerMinute * minutes));
    // Стоимость добычи — подобранное и оставшееся на игроке
    let lootValue = 0;
    for (const it of allItems(this.equipment)) if (this.picked.has(it.uid)) lootValue += db.get(it.id).price * it.count;
    const result: RaidResult = {
      outcome,
      mapId: this.map.id,
      mapName: this.map.name,
      night: w.night,
      practice: this.practice,
      timeInRaid: w.time,
      extractName,
      kills: w.playerStats.kills.map((k) => ({ name: k.name, faction: k.faction, headshot: k.headshot, weapon: k.weapon })),
      damageDealt: w.playerStats.damageDealt,
      xpGained: this.practice ? 0 : this.totalXp,
      xpBreakdown: this.practice ? {} : { ...this.xp },
      lootValue: survived ? lootValue : 0,
      lostValue: 0,
      killer: w.playerStats.killer,
      damageLog: w.playerStats.damageLog.slice(),
      questNotes: [],
    };
    if (this.practice) return result;

    // --- Применение к профилю ---
    const exitWeight = equipmentWeight(db, this.equipment);
    p.stats.raids++;
    p.stats.timeInRaid += w.time;
    p.stats.damageDealt += w.playerStats.damageDealt;
    for (const k of w.playerStats.kills) {
      if (k.bossId) {
        const bk = (p.ext.bossKills ??= {}) as Record<string, number>;
        const first = !bk[k.bossId];
        bk[k.bossId] = (bk[k.bossId] ?? 0) + 1;
        if (first) for (const tr of TRADERS_CFG.traders) if (tr.requiresBossKill === k.bossId) result.questNotes.push(`Появился новый торговец: ${tr.name}`);
      }
      p.stats.kills++;
      p.stats.killsByFaction[k.faction] = (p.stats.killsByFaction[k.faction] ?? 0) + 1;
      if (k.headshot) p.stats.headshots++;
    }
    const health = w.player.health;
    if (survived) {
      p.stats.survived++;
      p.stats.lootValue += lootValue;
      // FIR: подобранные в рейде предметы (кроме «проскочил»)
      for (const it of allItems(this.equipment)) if (this.picked.has(it.uid)) it.fir = outcome !== 'runthrough';
      for (const part of BODY_PARTS) {
        const ps = health.parts[part];
        ps.max = ps.baseMax;
        ps.hp = Math.min(ps.hp, ps.max);
      }
    } else {
      if (outcome === 'died') p.stats.died++;
      else p.stats.mia++;
      // Потеря всего, кроме защищённого контейнера; застрахованное — на возврат
      const lost: ItemInstance[] = [];
      for (const [slot, it] of Object.entries(this.equipment.slots)) {
        if (!it || slot === 'secure') continue;
        lost.push(it);
      }
      for (const g of this.equipment.pockets) for (const pl of g.items) lost.push(pl.item);
      let lostValue = 0;
      for (const it of lost) forEachNested(it, (x) => (lostValue += db.get(x.id).price * x.count));
      result.lostValue = lostValue;
      insuranceHooks.onLost(lost.map((it) => cloneItem(it, false)), minutes);
      const secure = this.equipment.slots.secure;
      const fresh = createEquipment();
      fresh.slots.secure = secure;
      Object.assign(this.equipment, fresh);
      // После гибели персонаж «вытаскивается» раненым: 50% HP, без кровотечений
      fullHeal(health);
      for (const part of BODY_PARTS) health.parts[part].hp = Math.max(1, Math.round(health.parts[part].max * 0.5));
      health.energy = Math.min(health.energy, 50);
      health.hydration = Math.min(health.hydration, 50);
    }
    for (const h of raidHooks.onFinish) h(this, result);
    // достижения по итогам рейда
    for (const a of checkRaidAchievements(p, { survived, night: w.night, weightKg: exitWeight, kills: w.playerStats.kills })) result.questNotes.push(`Достижение: ${a.icon} ${a.name}`);
    // Опыт (включая начисленный хуками); бонус режима — отдельной строкой
    if (w.mode.xpMult !== 1 && this.totalXp > 0) this.addXp(`Бонус режима «${w.mode.name}»`, Math.round(this.totalXp * (w.mode.xpMult - 1)));
    result.xpGained = this.totalXp;
    result.xpBreakdown = { ...this.xp };
    const levels = addXp(p, this.totalXp);
    for (const l of levels) G.bus.emit('level_up', { level: l });
    p.ext.healthTick = nowMs();
    return result;
  }

  /** Начислить опыт из внешней системы (квесты и т.п.). */
  grantXp(key: string, amount: number): void {
    this.addXp(key, amount);
  }

  debugKillAll(): void {
    const w = this.world;
    for (const ch of w.characters) {
      if (ch.isPlayer || !ch.alive) continue;
      w.damageCharacter(ch, 'head', 'face', { damage: 999, penetration: 999, armorDamagePct: 0, lightBleedChance: 0, heavyBleedChance: 0, fragmentationChance: 0 }, { attacker: w.player, weaponId: '', ammoId: '', fromAngle: 0, distance: 0, cause: 'debug' });
    }
  }

  /** Отладочная отрисовка ИИ (состояния, конусы, пути). */
  drawDebug(g: { lineStyle: (w: number, c: number, a?: number) => unknown; strokeCircle: (x: number, y: number, r: number) => unknown; lineBetween: (a: number, b: number, c: number, d: number) => unknown; beginPath: () => unknown; moveTo: (x: number, y: number) => unknown; lineTo: (x: number, y: number) => unknown; strokePath: () => unknown }): void {
    const w = this.world;
    const ts = w.grid.tileSize;
    for (const ch of w.characters) {
      if (ch.isPlayer || !ch.alive) continue;
      const debug = ch.tags.debug as { path?: Array<{ x: number; y: number }>; target?: { x: number; y: number } } | undefined;
      const vr = ((ch.tags.visionRange as number | undefined) ?? 20) * ts;
      const half = (((ch.tags.fovDeg as number | undefined) ?? 110) * Math.PI) / 360;
      g.lineStyle(1, 0xff4040, 0.35);
      g.beginPath();
      g.moveTo(ch.x, ch.y);
      g.lineTo(ch.x + Math.cos(ch.facing - half) * vr, ch.y + Math.sin(ch.facing - half) * vr);
      g.moveTo(ch.x, ch.y);
      g.lineTo(ch.x + Math.cos(ch.facing + half) * vr, ch.y + Math.sin(ch.facing + half) * vr);
      g.strokePath();
      if (debug?.path?.length) {
        g.lineStyle(1, 0x40ff80, 0.6);
        g.beginPath();
        g.moveTo(ch.x, ch.y);
        for (const pt of debug.path) g.lineTo(pt.x, pt.y);
        g.strokePath();
      }
      if (debug?.target) {
        g.lineStyle(1, 0xffe040, 0.7);
        g.strokeCircle(debug.target.x, debug.target.y, 8);
      }
    }
    for (const ex of this.extraction.available) {
      g.lineStyle(1, 0x60c0ff, 0.6);
      g.strokeCircle(ex.def.rect.x + ex.def.rect.w / 2, ex.def.rect.y + ex.def.rect.h / 2, Math.max(ex.def.rect.w, ex.def.rect.h) / 2);
    }
  }

  dispose(): void {
    for (const off of this.subs) off();
    this.extraction.dispose();
    for (const h of raidHooks.onDispose) h(this);
  }

  /** Вспомогательное: убрать предмет из сетки контейнера. */
  removeFromContainer(c: LootContainer, item: ItemInstance): void {
    removeFromGrid(c.grid, item);
  }

  unloadToGround(mag: ItemInstance): void {
    for (const pack of unloadMagazine(items(), mag, !!mag.fir)) this.world.dropItem(this.world.player, pack);
  }
}

function cloneEquipment(eq: Equipment): Equipment {
  return JSON.parse(JSON.stringify(eq)) as Equipment;
}
