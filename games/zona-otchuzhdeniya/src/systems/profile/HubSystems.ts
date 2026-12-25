/**
 * Связка подсистем хаба с профилем: нормализация profile.ext, периодический «тик»
 * (перезавод торговцев, возврат страховки, барахолка, убежище, восстановление здоровья)
 * и хуки рейда (квесты, страховка, квестовые предметы).
 */
import { Balance, items } from '../../config/GameData';
import { now } from '../../core/Clock';
import { G } from '../../core/GameState';
import { Rng } from '../../core/Rng';
import { collectReady, createInsuranceState, processLoss, type InsuranceState } from '../economy/Insurance';
import { createFleaState, tickFlea, type FleaState } from '../economy/FleaMarket';
import { TRADERS_CFG, addRep, loyaltyLevel, normalizeTradersState, restockIfNeeded, traderDef, type TraderDef, type TradersState } from '../economy/Traders';
import { HIDEOUT, normalizeHideoutState, regenHealth, stashRows, tickHideout, bonus, type HideoutState } from '../hideout/Hideout';
import { QUESTS, QuestTracker, objectiveDone, objectiveTarget, objectiveText, type QuestsState } from '../progression/Quests';
import { questHooks, insuranceHooks, raidHooks, questLineProvider } from '../raid/RaidSession';
import { profileHealth, profileSkills } from './ProfileExt';
import { STASH_BASE_HEIGHT, type Profile } from './Profile';
import { gainSkill } from '../progression/Skills';
import { allItems } from '../inventory/Equipment';
import { forEachNested } from '../inventory/Item';

/**
 * Состояния подсистем нормализуются один раз, дальше отдаётся тот же объект. Раньше каждый вызов
 * (в том числе периодический hubTick) подменял его копией, и страница, державшая старый объект,
 * меняла уже не профиль: выручку барахолки можно было забрать дважды.
 */
const normalized = new WeakSet<object>();

function once<T extends object>(cur: unknown, make: () => T): T {
  if (cur && typeof cur === 'object' && normalized.has(cur)) return cur as T;
  const s = make();
  normalized.add(s);
  return s;
}

export function tradersOf(p: Profile): TradersState {
  const s = once(p.ext.traders, () => normalizeTradersState(p.ext.traders as TradersState | undefined));
  p.ext.traders = s;
  return s;
}

export function questsOf(p: Profile): QuestsState {
  const s = (p.ext.quests as QuestsState | undefined) ?? {};
  p.ext.quests = s;
  return s;
}

export function hideoutOf(p: Profile): HideoutState {
  const s = once(p.ext.hideout, () => normalizeHideoutState(p.ext.hideout as HideoutState | undefined));
  p.ext.hideout = s;
  return s;
}

export function insuranceOf(p: Profile): InsuranceState {
  const s = (p.ext.insurance as InsuranceState | undefined) ?? createInsuranceState();
  p.ext.insurance = s;
  return s;
}

export function fleaOf(p: Profile): FleaState {
  const s = once(p.ext.flea, () => ({ ...createFleaState(), ...((p.ext.flea as FleaState | undefined) ?? {}) }));
  p.ext.flea = s;
  return s;
}

/** Торговцы, доступные игроку (часть появляется только после убийства босса). */
export function availableTraders(p: Profile): TraderDef[] {
  const kills = (p.ext.bossKills as Record<string, number> | undefined) ?? {};
  return TRADERS_CFG.traders.filter((t) => !t.requiresBossKill || (kills[t.requiresBossKill] ?? 0) > 0);
}

/** Уровни лояльности всех торговцев (для требований убежища). */
export function traderLevels(p: Profile): Record<string, number> {
  const st = tradersOf(p);
  const out: Record<string, number> = {};
  for (const t of TRADERS_CFG.traders) out[t.id] = loyaltyLevel(t, st[t.id], p.level);
  return out;
}

export const ZONE_NAMES: Record<string, string> = {
  qz_tower: 'Старая вышка (лес)',
  qz_crash: 'Место крушения вертолёта',
  qz_church: 'Церковь (деревня)',
  qz_fuel_tanks: 'Топливные цистерны (АЗС)',
  qz_wagons: 'Грузовые вагоны (ж/д узел)',
  qz_lab: 'Заводская лаборатория',
  qz_bunker_lab: 'Лаборатория «Объекта-12»',
};

/** Нормализация всех подсистем профиля (вызывается при загрузке/создании). */
export function ensureExt(p: Profile): void {
  tradersOf(p);
  questsOf(p);
  const h = hideoutOf(p);
  insuranceOf(p);
  fleaOf(p);
  profileHealth(p);
  profileSkills(p);
  p.stash.h = Math.max(p.stash.h, stashRows(h, STASH_BASE_HEIGHT));
  if (!p.ext.healthTick) p.ext.healthTick = now();
}

export interface HubTickResult {
  changed: boolean;
  events: string[];
}

const rng = new Rng(`hub${Date.now()}`);

/** Периодическое обновление подсистем хаба. */
export function hubTick(p: Profile): HubTickResult {
  const t = now();
  const res: HubTickResult = { changed: false, events: [] };
  const db = items();
  const tr = tradersOf(p);
  for (const def of TRADERS_CFG.traders) {
    const before = tr[def.id].restockAt;
    restockIfNeeded(db, def, tr[def.id], t, rng);
    if (before && tr[def.id].restockAt !== before) res.events.push(`${def.name}: ассортимент обновлён`);
  }
  const ins = insuranceOf(p);
  const returned = collectReady(db, ins, p.stash, t);
  if (returned > 0) {
    res.changed = true;
    res.events.push(`Страховка: вернулось предметов — ${returned}`);
  }
  if (tickFlea(db, fleaOf(p), t, rng)) res.changed = true;
  const hid = hideoutOf(p);
  const ht = tickHideout(hid, t);
  if (ht.changed) {
    res.changed = true;
    res.events.push(...ht.events);
    p.stash.h = Math.max(p.stash.h, stashRows(hid, STASH_BASE_HEIGHT));
  }
  // Восстановление здоровья между рейдами
  const last = (p.ext.healthTick as number | undefined) ?? t;
  const hours = (t - last) / 3600000;
  if (hours > 1 / 120) {
    if (regenHealth(profileHealth(p), hours, Balance.health.betweenRaids, hid)) res.changed = true;
    p.ext.healthTick = t;
  }
  return res;
}

/** Спортзал: тренировка навыков «Сила» и «Выносливость» (раз в cooldown). */
export function gymTrain(p: Profile): boolean {
  const hid = hideoutOf(p);
  if (bonus(hid, 'gymTraining') <= 0 || now() < hid.gymReadyAt) return false;
  const skills = profileSkills(p);
  const cfg = HIDEOUT.gym;
  gainSkill(skills, 'strength', cfg.points);
  gainSkill(skills, 'endurance', cfg.points);
  hid.gymReadyAt = now() + cfg.cooldownMinutes * 60000;
  return true;
}

/** Регистрация хуков рейда (однократно при старте приложения). */
let registered = false;
export function registerHubHooks(): void {
  if (registered) return;
  registered = true;
  G.onNewProfile((p) => ensureExt(p));
  G.onLoadProfile((p) => ensureExt(p));
  questHooks.needsItem = (id) => {
    const p = G.profile;
    return !!p && QuestTracker.needsItem(questsOf(p), id);
  };
  questHooks.placeable = (itemId, zoneId) => {
    const p = G.profile;
    return !!p && QuestTracker.placeable(questsOf(p), itemId, zoneId);
  };
  questHooks.questState = (id) => {
    const p = G.profile;
    const st = p ? questsOf(p)[id]?.status : undefined;
    return st === 'completed' ? 'completed' : st === 'active' ? 'active' : 'none';
  };
  questHooks.playerHas = (itemId) => {
    const p = G.profile;
    if (!p) return false;
    if (allItems(p.equipment).some((x) => x.id === itemId)) return true;
    let found = false;
    for (const pl of p.stash.items) forEachNested(pl.item, (x) => (found ||= x.id === itemId));
    return found;
  };
  insuranceHooks.onLost = (lost, minutes) => {
    const p = G.profile;
    if (!p) return;
    processLoss(items(), insuranceOf(p), lost, minutes, rng, now());
  };
  questLineProvider.lines = () => {
    const p = G.profile;
    if (!p) return [];
    const st = questsOf(p);
    return QUESTS.filter((q) => st[q.id]?.status === 'active').map((q) => ({
      title: `${q.title} (${traderDef(q.trader).name})`,
      objectives: q.objectives.map((o) => `${objectiveDone(st[q.id], o) ? '✓' : ' '} ${objectiveText(items(), o, ZONE_NAMES)} — ${st[q.id]?.progress[o.id] ?? 0}/${objectiveTarget(o)}`),
    }));
  };
  // Трекер квестов на время рейда
  const trackers = new WeakMap<object, QuestTracker>();
  raidHooks.onStart.push((s) => {
    if (s.request.practice) return;
    const tracker = new QuestTracker(
      questsOf(s.profile),
      G.bus,
      (wid) => (wid && items().has(wid) ? items().get(wid).weapon?.class : undefined),
      (_title, text) => G.bus.emit('notify', { text: `Задание: ${text}`, kind: 'quest' }),
      s.world.night,
    );
    trackers.set(s, tracker);
  });
  raidHooks.onFinish.push((s, r) => {
    const tr = trackers.get(s);
    if (!tr) return;
    if (r.outcome === 'survived' || r.outcome === 'runthrough') tr.onExtracted(r.mapId);
    r.questNotes.push(...tr.notes);
  });
  raidHooks.onDispose.push((s) => {
    trackers.get(s)?.dispose();
    trackers.delete(s);
  });
}

export function addTraderRep(p: Profile, trader: string, value: number): void {
  addRep(tradersOf(p), trader, value);
}
