/**
 * Глобальное состояние игры: профиль, настройки, сохранения, ввод, звук, шина событий,
 * флаги отладки и параметры текущего/последнего рейда.
 */
import startJson from '../data/balance/start.json';
import { items } from '../config/GameData';
import { EventBus } from './EventBus';
import type { GameEvents } from './events';
import { InputManager } from './Input';
import { SaveSystem, getBrowserStorage, type StorageLike } from './SaveSystem';
import { SaveStore, slotKey } from './SaveStore';
import { CloudSaves } from '../platform/CloudSaves';
import { loadSettings, saveSettings, type Settings } from './Settings';
import type { TrailerHooks } from '../dev/TrailerScene';
import { AudioEngine } from '../systems/audio/AudioEngine';
import { createItem, type CreateItemOptions, type EquipSlot, type ItemInstance } from '../systems/inventory/Item';
import { autoPlace } from '../systems/inventory/Equipment';
import { repairGrids } from '../systems/inventory/Grid';
import {
  PROFILE_MIGRATIONS,
  PROFILE_SCHEMA,
  createBlankProfile,
  normalizeProfile,
  type Difficulty,
  type Profile,
} from '../systems/profile/Profile';

export interface DebugFlags {
  enabled: boolean;
  god: boolean;
  noclip: boolean;
  showAi: boolean;
  showSounds: boolean;
  revealMap: boolean;
  timeScale: number;
  /** Отладочная отрисовка босса: щит, зона, состояния, слот укрытия, линии огня свиты. */
  bossDebug: boolean;
}

export interface RaidRequest {
  mapId: string;
  night: boolean;
  /** Тренировочный рейд (тир): без потерь снаряжения. */
  practice: boolean;
  /** Переопределение длительности (сек), для отладки. */
  durationOverride?: number;
  seed: string;
  /** Обучение (после вступительного ролика): встреча в тире и пошаговые задачи. */
  tutorial?: boolean;
}

type StartEntry = CreateItemOptions & { id: string };

/** Отложенные хуки, которые подсистемы вешают на профиль (торговцы, квесты и т.п.). */
type ProfileHook = (p: Profile) => void;

export class GameState {
  readonly storage: StorageLike;
  /** Слоты сохранений и их копия в папке saves/. */
  readonly store: SaveStore;
  /** Текущий слот (1..SLOT_COUNT). */
  slot: number;
  /** Сохранение текущего слота. */
  saves: SaveSystem<Profile>;
  settings: Settings;
  profile: Profile | null = null;
  readonly input: InputManager;
  readonly audio = new AudioEngine();
  readonly bus = new EventBus<GameEvents>();
  readonly debug: DebugFlags;
  /** Сборка разработки или ?debug в адресе. */
  private readonly devFlag: boolean;
  raidRequest: RaidRequest | null = null;
  /** Результат последнего рейда для экрана итогов (заполняет RaidScene). */
  lastRaidResult: unknown = null;
  private newProfileHooks: ProfileHook[] = [];
  private loadProfileHooks: ProfileHook[] = [];
  /** Сцена ролика (только сборка разработки, адрес ?trailer): хуки постановки. В обычной игре всегда null. */
  trailer: TrailerHooks | null = null;
  /** Профиль живёт только в памяти (сцена ролика): saveProfile ничего не пишет. */
  private ephemeral = false;

  constructor() {
    this.storage = getBrowserStorage();
    // облако Яндекс Игр включается само, если SDK подключился (ysdk.init выполняется до старта игры)
    this.store = new SaveStore(this.storage, undefined, new CloudSaves());
    this.slot = this.store.lastSlot();
    this.saves = this.slotSaves(this.slot);
    this.settings = loadSettings(this.storage);
    this.input = new InputManager(this.settings.bindings);
    this.devFlag = import.meta.env.DEV || new URLSearchParams(location.search).has('debug');
    this.debug = { enabled: this.devFlag || (import.meta.env.DEV && this.settings.devMode), god: false, noclip: false, showAi: false, showSounds: false, revealMap: false, timeScale: 1, bossDebug: false };
  }

  /** Подсистема регистрирует инициализацию своих данных для нового профиля. */
  onNewProfile(hook: ProfileHook): void {
    this.newProfileHooks.push(hook);
  }

  /** Подсистема регистрирует дозаполнение/обработку при загрузке профиля. */
  onLoadProfile(hook: ProfileHook): void {
    this.loadProfileHooks.push(hook);
  }

  private slotSaves(n: number): SaveSystem<Profile> {
    return new SaveSystem<Profile>(this.storage, slotKey(n), PROFILE_SCHEMA, PROFILE_MIGRATIONS);
  }

  /** Подключить папку сохранений и свести копии (вызывается при загрузке игры). */
  async initSaves(): Promise<void> {
    await this.store.init();
    this.slot = this.store.lastSlot();
    this.saves = this.slotSaves(this.slot);
  }

  /** Сделать слот текущим (профиль выгружается — затем loadProfile или newGame). */
  selectSlot(n: number): void {
    this.slot = n;
    this.saves = this.slotSaves(n);
    this.store.setLastSlot(n);
    this.profile = null;
  }

  loadSlot(n: number): Profile | null {
    this.selectSlot(n);
    return this.loadProfile();
  }

  /** Удалить слот (в папке сохранений файл переносится в saves/deleted/). */
  async deleteSlot(n: number): Promise<void> {
    await this.store.remove(n);
    if (n === this.slot) this.profile = null;
  }

  hasSave(): boolean {
    return this.saves.hasSave();
  }

  loadProfile(): Profile | null {
    const raw = this.saves.load();
    if (!raw) return null;
    this.profile = normalizeProfile(raw);
    // размеры предметов могли поменяться в обновлении — разложить наложившиеся
    const eq = this.profile.equipment;
    const eqGrids = [...eq.pockets, ...Object.values(eq.slots).flatMap((it) => it?.grids ?? [])];
    repairGrids(items(), [this.profile.stash, ...eqGrids], this.profile.stash);
    for (const h of this.loadProfileHooks) h(this.profile);
    return this.profile;
  }

  /** Новая игра в слоте (по умолчанию — текущем). Прежнее сохранение слота уходит в резервные копии. */
  newGame(nickname: string, difficulty: Difficulty, slot = this.slot): Profile {
    const overwrite = this.store.used(slot);
    this.selectSlot(slot);
    const p = createBlankProfile(nickname || 'Наёмник', difficulty);
    applyStartingKit(p);
    for (const h of this.newProfileHooks) h(p);
    for (const h of this.loadProfileHooks) h(p);
    this.profile = p;
    this.saveProfile(overwrite);
    return p;
  }

  /**
   * Записать профиль: в браузер (мгновенно) и в папку сохранений (в фоне).
   * backup — сохранить прежнюю версию в резервные копии независимо от интервала.
   */
  saveProfile(backup = false): void {
    if (!this.profile || this.ephemeral) return;
    const json = this.saves.serialize(this.profile);
    try {
      this.saves.write(json);
    } catch (e) {
      // браузер переполнен или запрещает хранилище — копия в папке всё равно уйдёт
      console.error('Не удалось записать сохранение в браузер', e);
    }
    this.store.mirror(this.slot, json, backup);
  }

  /**
   * Сцена ролика (только dev): подставить одноразовый профиль, который никогда не сохраняется
   * (слоты и папка saves/ не затрагиваются). Хуки новой игры выполняются как обычно.
   */
  beginEphemeralProfile(p: Profile): Profile {
    for (const h of this.newProfileHooks) h(p);
    for (const h of this.loadProfileHooks) h(p);
    this.ephemeral = true;
    this.profile = p;
    return p;
  }

  /** Загрузить сохранение из файла или резервной копии в слот (по умолчанию — текущий). */
  importProfile(text: string, slot = this.slot): Profile {
    const p = normalizeProfile(this.saves.parse(text));
    for (const h of this.loadProfileHooks) h(p);
    const overwrite = this.store.used(slot);
    this.selectSlot(slot);
    this.profile = p;
    this.saveProfile(overwrite);
    return p;
  }

  exportProfile(): string {
    if (!this.profile) throw new Error('Нет профиля');
    return this.saves.exportString(this.profile);
  }

  applySettings(): void {
    saveSettings(this.storage, this.settings);
    // отладка: сборка разработки, ?debug в адресе или «Режим тестирования» в настройках
    this.debug.enabled = this.devFlag || this.settings.devMode;
    if (!this.debug.enabled) this.debug.god = false;
    this.input.bindings = this.settings.bindings;
    this.audio.setVolumes(this.settings.masterVolume, this.settings.sfxVolume, this.settings.musicVolume);
    const canvas = document.querySelector('#game-root canvas') as HTMLCanvasElement | null;
    if (canvas) canvas.style.filter = `brightness(${this.settings.brightness}) contrast(${this.settings.gamma})`;
  }

  get casual(): boolean {
    return this.profile?.difficulty === 'casual';
  }
}

function make(entry: StartEntry): ItemInstance {
  const { id, ...opts } = entry;
  return createItem(items(), id, opts);
}

/** Выдаёт стартовый набор из start.json. */
export function applyStartingKit(p: Profile): void {
  const db = items();
  const eq = p.equipment;
  for (const [slot, entry] of Object.entries(startJson.equipment as Record<string, StartEntry>)) {
    eq.slots[slot as EquipSlot] = make(entry);
  }
  const rig = eq.slots.rig;
  if (rig?.grids) for (const e of startJson.rig as StartEntry[]) autoPlace(db, rig.grids.map((g) => ({ grid: g, owner: rig })), make(e));
  // Карманы 1×1: что не влезает — в рюкзак
  const bp = eq.slots.backpack;
  for (const e of startJson.pockets as StartEntry[]) {
    const it = make(e);
    const refs = [...eq.pockets.map((g) => ({ grid: g, owner: null })), ...(bp?.grids ?? []).map((g) => ({ grid: g, owner: bp }))];
    autoPlace(db, refs, it);
  }
  const sc = eq.slots.secure;
  if (sc?.grids) for (const e of startJson.secure as StartEntry[]) autoPlace(db, sc.grids.map((g) => ({ grid: g, owner: sc })), make(e));
  for (const e of startJson.stash as StartEntry[]) autoPlace(db, [{ grid: p.stash, owner: null }], make(e));
}

export const G = new GameState();
