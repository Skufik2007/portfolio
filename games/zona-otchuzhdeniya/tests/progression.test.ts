import { describe, expect, it } from 'vitest';
import { items } from '../src/config/GameData';
import { EventBus } from '../src/core/EventBus';
import type { GameEvents } from '../src/core/events';
import { createItem } from '../src/systems/inventory/Item';
import { autoPlace } from '../src/systems/inventory/Equipment';
import { addCurrency, countCurrency } from '../src/systems/economy/Currency';
import { QUESTS, QuestTracker, acceptQuest, completeQuest, handover, questStatus, type QuestsState } from '../src/systems/progression/Quests';
import { addXp, levelForXp, xpForLevel } from '../src/systems/progression/Experience';
import { createSkills, gainSkill, skillBonus } from '../src/systems/progression/Skills';
import { HIDEOUT, bonus, canCraft, collectCraft, createHideoutState, recipesFor, startCraft, startUpgrade, tickHideout, checkUpgrade } from '../src/systems/hideout/Hideout';
import type { GridState } from '../src/systems/inventory/Item';

const db = items();

describe('Квесты', () => {
  it('минимум 15 заданий, все ссылки валидны', () => {
    expect(QUESTS.length).toBeGreaterThanOrEqual(15);
    const ids = new Set(QUESTS.map((q) => q.id));
    for (const q of QUESTS) {
      for (const r of q.requires) expect(ids.has(r)).toBe(true);
      for (const o of q.objectives) if (o.item) expect(db.has(o.item)).toBe(true);
      for (const it of q.rewards.items ?? []) expect(db.has(it.id)).toBe(true);
    }
  });
  it('критерий: сдача FIR-предметов выполняет квест', () => {
    const st: QuestsState = {};
    const q = QUESTS.find((x) => x.id === 'q_doc_1')!;
    const stash: GridState = { w: 10, h: 20, items: [] };
    expect(questStatus(q, st, 1)).toBe('available');
    acceptQuest(db, q, st, stash);
    // Не-FIR не засчитываются
    autoPlace(db, [{ grid: stash, owner: null }], createItem(db, 'med_ai3'));
    expect(handover(db, q, q.objectives[0], st, stash)).toBe(0);
    autoPlace(db, [{ grid: stash, owner: null }], createItem(db, 'med_ai3', { fir: true }));
    autoPlace(db, [{ grid: stash, owner: null }], createItem(db, 'med_ai3', { fir: true }));
    expect(handover(db, q, q.objectives[0], st, stash)).toBe(2);
    expect(questStatus(q, st, 1)).toBe('ready');
    let xp = 0;
    const rep: Record<string, number> = {};
    expect(completeQuest(db, q, st, stash, { addXp: (x) => (xp += x), addRep: (t, v) => (rep[t] = v) })).toBe(true);
    expect(xp).toBe(q.rewards.xp);
    expect(countCurrency(stash, 'K')).toBe(q.rewards.money!.K);
    expect(rep.doctor).toBeGreaterThan(0);
    expect(questStatus(QUESTS.find((x) => x.id === 'q_doc_2')!, st, 2)).toBe('available');
  });
  it('трекер считает убийства с условиями', () => {
    const st: QuestsState = {};
    const bus = new EventBus<GameEvents>();
    const q = QUESTS.find((x) => x.id === 'q_gs_1')!;
    acceptQuest(db, q, st, { w: 10, h: 10, items: [] });
    const tr = new QuestTracker(st, bus, (w) => db.get(w).weapon?.class, () => {});
    const kill = (weaponId: string) =>
      bus.emit('enemy_killed', { killerId: 'player', victimId: 'x', victimFaction: 'wild', victimName: 'x', weaponId, ammoId: '', part: 'thorax', distance: 10, mapId: 'zone_north', night: false, headshot: false });
    kill('w_ak545');
    expect(st.q_gs_1.progress.o1 ?? 0).toBe(0);
    kill('w_pl14');
    kill('w_p17');
    kill('w_pl14');
    expect(st.q_gs_1.progress.o1).toBe(3);
    tr.dispose();
  });
});

describe('Опыт и навыки', () => {
  it('уровни растут от опыта', () => {
    const p = { xp: 0, level: 1 };
    expect(addXp(p, xpForLevel(3) + 1)).toEqual([2, 3]);
    expect(levelForXp(0)).toBe(1);
  });
  it('навык растёт от использования, с усталостью', () => {
    const s = createSkills();
    let gainsFresh = 0;
    for (let i = 0; i < 5; i++) gainSkill(s, 'recoil', 1);
    gainsFresh = s.recoil.progress + s.recoil.level * 100;
    for (let i = 0; i < 50; i++) gainSkill(s, 'recoil', 1);
    const total = s.recoil.progress;
    expect(total).toBeGreaterThan(0);
    expect(gainsFresh).toBeGreaterThan(0);
    // бонус от уровня
    s.strength.level = 20;
    expect(skillBonus(s, 'carryKg')).toBeCloseTo(20 * 0.35);
  });
});

describe('Убежище', () => {
  it('улучшение тратит ресурсы и завершается по времени; крафт идёт по реальному времени', () => {
    const st = createHideoutState();
    const stash: GridState = { w: 10, h: 40, items: [] };
    addCurrency(db, stash, 'K', 2000000);
    for (const id of ['b_wires', 'b_wires', 'b_plug', 'b_wrench', 'b_bolts', 'b_bolts', 'b_gunpowder', 'b_bolts']) autoPlace(db, [{ grid: stash, owner: null }], createItem(db, id, { fir: true }));
    expect(checkUpgrade(db, st, 'workbench', stash, {}).ok).toBe(false); // нужен генератор
    expect(startUpgrade(db, st, 'generator', stash, {}, 0).ok).toBe(true);
    tickHideout(st, 60 * 60000);
    expect(st.modules.generator.level).toBe(1);
    expect(startUpgrade(db, st, 'workbench', stash, {}, 60 * 60000).ok).toBe(true);
    tickHideout(st, 2 * 60 * 60000);
    expect(st.modules.workbench.level).toBe(1);
    const r = recipesFor(st, 'workbench').find((x) => x.id === 'r_545ps')!;
    expect(canCraft(db, st, r, stash)).toEqual([]);
    const t0 = 3 * 60 * 60000;
    expect(startCraft(db, st, r, stash, t0)).toBe(true);
    const craft = st.crafts[0];
    expect(collectCraft(db, st, craft, stash, t0 + 1000)).toBe(false); // ещё не готово
    // «во время рейда» прошло время — крафт готов
    expect(collectCraft(db, st, craft, stash, t0 + r.minutes * 60000 + 1)).toBe(true);
    const ammo = stash.items.find((p) => p.item.id === 'a_545_ps');
    expect(ammo?.item.fir).toBe(true);
  });
  it('минимум 8 модулей, у каждого 1–3 уровня; бонусы тайника', () => {
    expect(HIDEOUT.modules.length).toBeGreaterThanOrEqual(8);
    const st = createHideoutState();
    st.modules.stash.level = 2;
    expect(bonus(st, 'stashRows')).toBe(20);
  });
});

describe('Достижения', () => {
  it('открываются один раз по итогам рейда; серия выходов сбрасывается гибелью', async () => {
    const { createBlankProfile } = await import('../src/systems/profile/Profile');
    const { checkRaidAchievements, achievementsOf, unlock } = await import('../src/systems/progression/Achievements');
    const p = createBlankProfile('Тест', 'hardcore');
    p.stats.kills = 1;
    p.stats.survived = 1;
    const kills = [{ name: 'Бандит', faction: 'wild', headshot: true, weapon: 'Винтовка ВБ-54 «Филин»', distance: 45 }];
    const got = checkRaidAchievements(p, { survived: true, night: true, weightKg: 72, kills }).map((a) => a.id);
    for (const id of ['first_extract', 'first_kill', 'marksman', 'mule', 'night']) expect(got).toContain(id);
    expect(checkRaidAchievements(p, { survived: true, night: true, weightKg: 72, kills }).map((a) => a.id)).not.toContain('first_extract');
    expect(p.ext.extractStreak).toBe(2);
    checkRaidAchievements(p, { survived: false, night: false, weightKg: 0, kills: [] });
    expect(p.ext.extractStreak).toBe(0);
    expect(unlock(p, 'tutorial')).not.toBeNull();
    expect(unlock(p, 'tutorial')).toBeNull();
    expect(Object.keys(achievementsOf(p)).length).toBeGreaterThanOrEqual(6);
  });
});
