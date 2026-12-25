import { describe, expect, it } from 'vitest';
import { items } from '../src/config/GameData';
import { allItems } from '../src/systems/inventory/Equipment';
import { createTradersState, sellPrice, traderDef } from '../src/systems/economy/Traders';
import { PRESETS, freePresetWait, takeFreePreset } from '../src/systems/economy/Presets';
import { QUESTS } from '../src/systems/progression/Quests';
import { createBlankProfile } from '../src/systems/profile/Profile';
import { loadMap } from './helpers';

const db = items();

describe('Сюжет и задания', () => {
  it('у каждого задания есть предыстория, ссылки на задания и предметы корректны', () => {
    const ids = new Set(QUESTS.map((q) => q.id));
    expect(ids.size).toBe(QUESTS.length);
    for (const q of QUESTS) {
      expect(q.story, q.id).toBeTruthy();
      expect(traderDef(q.trader), q.id).toBeTruthy();
      for (const r of q.requires) expect(ids.has(r), `${q.id} → ${r}`).toBe(true);
      for (const o of q.objectives) if (o.item) expect(db.has(o.item), `${q.id}: ${o.item}`).toBe(true);
    }
  });

  it('основная линия — непрерывная цепочка глав 1..N, каждая требует предыдущую', () => {
    const main = QUESTS.filter((q) => q.main).sort((a, b) => (a.chapter ?? 0) - (b.chapter ?? 0));
    expect(main.length).toBeGreaterThanOrEqual(7);
    main.forEach((q, i) => {
      expect(q.chapter).toBe(i + 1);
      expect(q.outro, q.id).toBeTruthy();
      if (i > 0) expect(q.requires).toContain(main[i - 1].id);
    });
    // финал — документы из бункера, перед ним — Бен, ещё раньше — Директор
    const last = main[main.length - 1];
    expect(last.objectives.some((o) => o.item === 'q_object12_archive')).toBe(true);
    expect(main.some((q) => q.objectives.some((o) => o.type === 'kill' && o.faction === 'boss' && o.map === 'bunker'))).toBe(true);
    expect(main.some((q) => q.objectives.some((o) => o.type === 'kill' && o.faction === 'boss' && o.map === 'zone_north'))).toBe(true);
  });

  it('сюжетные предметы лежат на картах или выпадают с боссов', () => {
    const onMaps = new Set([...loadMap('zone_north.tmj').questItems, ...loadMap('bunker.tmj').questItems].map((q) => q.item));
    expect(onMaps.has('q_waybill')).toBe(true);
    expect(onMaps.has('q_object12_archive')).toBe(true);
    for (const q of QUESTS)
      for (const o of q.objectives) if (o.type === 'handover' && o.item?.startsWith('q_')) expect(o.hint, `${q.id}: подсказка для ${o.item}`).toBeTruthy();
  });
});

describe('Бесплатный базовый комплект', () => {
  it('выдаётся без денег, раз в 5 минут, вещи казённые и не продаются', () => {
    const preset = PRESETS.find((p) => p.freeCooldownSec)!;
    expect(preset).toBeTruthy();
    expect(preset.freeCooldownSec).toBe(300);
    const p = createBlankProfile('Тест', 'hardcore');
    const r = takeFreePreset(db, { stash: p.stash, equipment: p.equipment }, preset, 'equip');
    expect(r.ok).toBe(true);
    const got = allItems(p.equipment).filter((x) => x.issued);
    expect(got.length).toBeGreaterThan(0);
    const st = createTradersState();
    for (const it of got) expect(sellPrice(db, traderDef('fence'), st.fence, 1, it)).toBeNull();
    const t0 = 1_000_000;
    expect(freePresetWait(preset, undefined, t0)).toBe(0);
    expect(freePresetWait(preset, t0, t0 + 60_000)).toBe(240);
    expect(freePresetWait(preset, t0, t0 + 300_000)).toBe(0);
  });
});

describe('Сюжетный лут с боссов', () => {
  it('документы — только по взятому заданию и один раз; ключ — после взятия, потом изредка и если нет своего', async () => {
    const { questHooks, rollGatedLoot } = await import('../src/systems/raid/QuestHooks');
    const { Rng } = await import('../src/core/Rng');
    const rng = new Rng('loot');
    const saved = { ...questHooks };
    const docs = { item: 'q_director_secret', chance: 1, questOnly: true };
    const key = { item: 'key_bunker_entrance', chance: 1, whileQuest: 'q_qm_7', afterQuest: { chance: 0.35, ifPlayerLacks: true } };
    const roll = (g: typeof docs | typeof key, n = 400) => Array.from({ length: n }, () => rollGatedLoot(g, rng)).filter(Boolean).length;
    try {
      // задание не взято
      questHooks.needsItem = () => false;
      questHooks.questState = () => 'none';
      questHooks.playerHas = () => false;
      expect(roll(docs)).toBe(0);
      expect(roll(key)).toBe(0);
      // задание взято
      questHooks.needsItem = () => true;
      questHooks.questState = () => 'active';
      expect(roll(docs)).toBe(400);
      expect(roll(key)).toBe(400);
      // документы уже у игрока — второй раз не выпадают
      questHooks.playerHas = (id) => id === 'q_director_secret';
      expect(roll(docs)).toBe(0);
      // задание выполнено: документов нет; ключ — изредка и только если своего нет
      questHooks.needsItem = () => false;
      questHooks.questState = () => 'completed';
      questHooks.playerHas = () => false;
      expect(roll(docs)).toBe(0);
      const n = roll(key);
      expect(n).toBeGreaterThan(80);
      expect(n).toBeLessThan(200);
      questHooks.playerHas = (id) => id === 'key_bunker_entrance';
      expect(roll(key)).toBe(0);
    } finally {
      Object.assign(questHooks, saved);
    }
  });

  it('квестовые предметы нельзя положить в защищённый контейнер', async () => {
    const { containerAccepts, createItem: mk } = await import('../src/systems/inventory/Item');
    const doc = mk(db, 'q_director_secret', { examined: true });
    for (const id of ['sc_alpha', 'sc_beta', 'sc_gamma', 'case_items']) expect(containerAccepts(db, db.get(id), doc), id).toBe(false);
  });
});

describe('Ночные задания', () => {
  it('ночные цели засчитываются только в ночном рейде', async () => {
    const { QuestTracker } = await import('../src/systems/progression/Quests');
    const { EventBus } = await import('../src/core/EventBus');
    for (const night of [false, true]) {
      const st = { q_rm_6: { status: 'active' as const, progress: {} as Record<string, number> } };
      const bus = new EventBus();
      const tr = new QuestTracker(st, bus as never, () => undefined, () => {}, night);
      bus.emit('zone_entered' as never, { zoneId: 'qz_church' } as never);
      tr.onExtracted('zone_north');
      expect(st.q_rm_6.progress.o1 ?? 0).toBe(night ? 1 : 0);
      expect(st.q_rm_6.progress.o2 ?? 0).toBe(night ? 1 : 0);
      tr.dispose();
    }
  });

  it('накладная «Спецгруза» появляется только ночью', () => {
    const q = loadMap('zone_north.tmj').questItems.find((x) => x.item === 'q_waybill')!;
    expect(q.night).toBe(true);
  });
});
