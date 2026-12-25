import { describe, expect, it } from 'vitest';
import { items } from '../src/config/GameData';
import { EventBus } from '../src/core/EventBus';
import type { GameEvents } from '../src/core/events';
import { MemoryStorage, SaveSystem } from '../src/core/SaveSystem';
import { QuestTracker, acceptQuest, completeQuest, countForHandover, handover, questById, questStatus, type QuestsState } from '../src/systems/progression/Quests';
import { createBlankProfile, normalizeProfile, PROFILE_MIGRATIONS, PROFILE_SCHEMA, type Profile } from '../src/systems/profile/Profile';
import { isMapUnlocked, unlockMap } from '../src/systems/profile/Locations';
import { autoPlace } from '../src/systems/inventory/Equipment';
import { createItem } from '../src/systems/inventory/Item';

const db = items();
const part1 = questById('q_qm_4')!;
const part2 = questById('q_qm_7')!;

function killEvent(map: string, faction = 'boss'): GameEvents['enemy_killed'] {
  return { killerId: 'player', victimId: 'b', victimFaction: faction, victimName: 'Директор', weaponId: 'w_p17', ammoId: 'a_9_ap', part: 'thorax', distance: 12, mapId: map, night: false, headshot: false };
}

function sink(p: Profile) {
  return { addXp: () => {}, addRep: () => {}, unlockLocation: (id: string) => void unlockMap(p, id) };
}

describe('Цепочка «Хозяин завода» → «Бумажный след»', () => {
  it('убийство Директора на Промзоне засчитывается (добил игрок), в бункере — нет', () => {
    const st: QuestsState = { q_qm_4: { status: 'active', progress: {} } };
    const bus = new EventBus<GameEvents>();
    const tr = new QuestTracker(st, bus, () => undefined, () => {});
    bus.emit('enemy_killed', killEvent('bunker'));
    expect(st.q_qm_4.progress.o1 ?? 0).toBe(0);
    bus.emit('enemy_killed', killEvent('zone_north', 'guard'));
    expect(st.q_qm_4.progress.o1 ?? 0).toBe(0);
    bus.emit('enemy_killed', killEvent('zone_north'));
    expect(st.q_qm_4.progress.o1).toBe(1);
    tr.dispose();
  });

  it('часть 2 открывается после части 1; сдача FIR-документов открывает бункер и даёт ключ', () => {
    const p = createBlankProfile('Тест', 'hardcore');
    p.level = 20;
    const st: QuestsState = { q_qm_2: { status: 'completed', progress: {} } };
    expect(questStatus(part2, st, p.level)).toBe('locked');
    st.q_qm_4 = { status: 'active', progress: { o1: 1 } };
    expect(completeQuest(db, part1, st, p.stash, sink(p))).toBe(true);
    expect(questStatus(part2, st, p.level)).toBe('available');
    expect(isMapUnlocked(p, 'bunker')).toBe(false);
    expect(acceptQuest(db, part2, st, p.stash)).toBe(true);
    // без метки «найдено в рейде» не принимаются
    autoPlace(db, [{ grid: p.stash, owner: null }], createItem(db, 'q_director_secret', { fir: false }));
    expect(countForHandover(db, part2.objectives[0], p.stash)).toBe(0);
    autoPlace(db, [{ grid: p.stash, owner: null }], createItem(db, 'q_director_secret', { fir: true }));
    expect(handover(db, part2, part2.objectives[0], st, p.stash)).toBe(1);
    expect(completeQuest(db, part2, st, p.stash, sink(p))).toBe(true);
    expect(isMapUnlocked(p, 'bunker')).toBe(true);
    const keys = p.stash.items.filter((x) => x.item.id === 'key_bunker_entrance');
    expect(keys.length).toBe(1);
  });

  it('документы, найденные до взятия части 2, сдаются сразу', () => {
    const p = createBlankProfile('Тест', 'hardcore');
    autoPlace(db, [{ grid: p.stash, owner: null }], createItem(db, 'q_director_secret', { fir: true }));
    const st: QuestsState = { q_qm_2: { status: 'completed', progress: {} }, q_qm_4: { status: 'completed', progress: { o1: 1 } } };
    expect(acceptQuest(db, part2, st, p.stash)).toBe(true);
    expect(countForHandover(db, part2.objectives[0], p.stash)).toBe(1);
  });

  it('документы нельзя продать/выставить (квестовые), ключ — можно', () => {
    expect(db.get('q_director_secret').category).toBe('quest');
    expect(db.get('key_bunker_entrance').key?.uses).toBe(10);
  });
});

describe('Сейв: закрытые локации', () => {
  const saveSys = () => new SaveSystem<Profile>(new MemoryStorage(), 'k', PROFILE_SCHEMA, PROFILE_MIGRATIONS);
  it('разблокировка бункера сохраняется', () => {
    const s = saveSys();
    const p = createBlankProfile('Тест', 'hardcore');
    unlockMap(p, 'bunker');
    s.save(p);
    const back = normalizeProfile(s.load() as Profile);
    expect(isMapUnlocked(back, 'bunker')).toBe(true);
    expect(isMapUnlocked(back, 'zone_north')).toBe(true);
  });

  it('старый сейв (схема 2) загружается: бункер закрыт, но открыт тем, кто уже бывал там', () => {
    const s = saveSys();
    const fresh = { ...createBlankProfile('Старый', 'hardcore'), ext: { quests: { q_qm_1: { status: 'completed', progress: {} } } } };
    const p1 = normalizeProfile(s.parse(JSON.stringify({ schema: 2, savedAt: 1, game: 'zona-otchuzhdeniya', data: fresh })));
    expect(isMapUnlocked(p1, 'bunker')).toBe(false);
    const veteran = { ...createBlankProfile('Ветеран', 'hardcore'), ext: { quests: { q_qm_6: { status: 'active', progress: {} } } } };
    const p2 = normalizeProfile(s.parse(JSON.stringify({ schema: 2, savedAt: 1, game: 'zona-otchuzhdeniya', data: veteran })));
    expect(isMapUnlocked(p2, 'bunker')).toBe(true);
  });

  it('совсем старый сейв (схема 1) проходит обе миграции', () => {
    const s = saveSys();
    const p = normalizeProfile(s.parse(JSON.stringify({ schema: 1, savedAt: 1, game: 'zona-otchuzhdeniya', data: { ...createBlankProfile('Древний', 'casual'), money: 5000 } })));
    expect(p.ext.legacyMoney).toBe(5000);
    expect(p.ext.unlockedMaps).toEqual([]);
  });
});
