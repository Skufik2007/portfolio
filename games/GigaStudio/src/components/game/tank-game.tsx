"use client";

import { Pause, Play, Settings, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Engine } from "@/lib/game/engine";
import { langFromCode, setLang, t, type Lang } from "@/lib/i18n";
import { DebugPanel } from "./debug-panel";
import { TouchControls } from "./touch-controls";
import { cloudSaved, initCloudSave, SAVE_KEYS } from "@/lib/cloud-save";
import {
  getSdkLang,
  onSdkMute,
  onSdkPause,
  sdkGameplay,
  sdkGameReady,
  sdkHappyTime,
  showFullscreenAd,
  showRewardedAd,
  DEFAULT_LANG,
} from "@/lib/platform";
import { ACH_DEFS, ACH_IDS, CAMO_NAMES, unlockedCamos, unlockedWeapons, type AchId, type MetaState } from "@/lib/game/meta";
import {
  COMBO_DEFS,
  combosWith,
  DRONE_WEAPONS,
  getAmmo,
  HULL_MOD_DEFS,
  HULLS,
  MK2,
  MK3,
  LEGENDARY_DEFS,
  MOD_DEFS,
  UPGRADE_DEFS,
  type ComboDef,
  type HudState,
  type HullKind,
  type HullModId,
  type ModId,
  type ModSlot,
  type RunStats,
  type ShopOffer,
  type StatId,
} from "@/lib/game/types";

const INITIAL_HUD: HudState = {
  screen: "menu",
  location: 1,
  hullName: "Средний",
  exitOpen: false,
  hp: 100,
  maxHp: 100,
  ammo: 0,
  reload: 1,
  score: 0,
  money: 0,
  kills: 0,
  level: 1,
  xp: 0,
  xpNext: 40,
  rerollCost: 40,
  wave: 1,
  enemiesLeft: 0,
  owned: ["ap"],
  upgrades: {
    armor: 0,
    speed: 0,
    reload: 0,
    damage: 0,
    range: 0,
    bulletspeed: 0,
    vitality: 0,
    aps: 0,
    droneDmg: 0,
    droneRate: 0,
    droneRange: 0,
  },
  shop: null,
  mods: [],
  modSlots: 2,
  dash: { cd: 0, cdMax: 3.5, charges: 1, maxCharges: 1 },
  hull: "medium",
  hullMods: [],
  hullSlots: 3,
  shield: { owned: false, charges: 0, max: 0, broken: false, cd: 0 },
  stealth: { owned: false, on: false, charge: 0 },
  drones: [],
  mineMod: null,
  t2Mod: null,
  mk2: false,
  mk3: false,
  combos: [],
  synergy: null,
  legendaries: [],
  legendaryOffer: null,
  catalyst: 0,
  banner: null,
  muted: false,
  run: { time: 0, dmg: {}, kills: {}, best: 0, bestTag: "other", taken: 0, bosses: [] },
  record: null,
  meta: { done: [], kills: 0, camo: "base", start: null },
  achToast: null,
  aps: { owned: false, cd: 0, cdMax: 12 },
  emp: { owned: false, cd: 0, cdMax: 15 },
  heat: { on: false, frac: 0, over: false },
  capacitor: { owned: false, charge: 0 },
  emergency: { owned: false, left: 0 },
  boss: null,
  god: false,
  reviveReady: false,
  waveCashX2: 0,
};

const AMMO_DOT: Record<string, string> = {
  ap: "bg-amber-300",
  he: "bg-orange-400",
  mg: "bg-yellow-100",
  rocket: "bg-red-400",
  shotgun: "bg-lime-300",
  rail: "bg-sky-300",
  mlrs: "bg-orange-300",
  flame: "bg-orange-500",
  laser: "bg-rose-400",
};

// настройки игрока: хранятся в браузере между запусками
interface GameSettings {
  shake: number; // 0..1.5
  volume: number; // 0..1
  sfxVol: number; // 0..1, эффекты боя
  tankVol: number; // 0..1, двигатель и гусеницы
  alertVol: number; // 0..1, сигналы и тревога
  ui: number; // 0.8..1.3
  dmgNumbers: boolean;
  lang: "auto" | Lang; // auto: язык площадки (Яндекс: требование 2.14)
}
const DEFAULT_SETTINGS: GameSettings = { shake: 1, volume: 1, sfxVol: 1, tankVol: 0.35, alertVol: 1, ui: 1, dmgNumbers: true, lang: "auto" };
const SETTINGS_KEY = SAVE_KEYS.settings;

function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<GameSettings>) };
  } catch {
    // нет хранилища: остаются настройки по умолчанию
  }
  return DEFAULT_SETTINGS;
}

const COARSE = "(pointer: coarse)";
function subscribeCoarse(cb: () => void) {
  const mq = window.matchMedia(COARSE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
function subscribeResize(cb: () => void) {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
}

export function TankGame() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const lastHudJsonRef = useRef<string>("");
  const [hud, setHud] = useState<HudState>(INITIAL_HUD);
  const [hull, setHull] = useState<HullKind>("medium");
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [sdkLang, setSdkLang] = useState<Lang | null>(null); // язык платформы, если выбран «Авто»
  const [showSettings, setShowSettings] = useState(false);
  const [showAch, setShowAch] = useState(false);
  // плашка нового достижения висит 4 с
  const [seenAch, setSeenAch] = useState(0);
  const ach = hud.achToast && hud.achToast.seq !== seenAch ? hud.achToast : null;
  useEffect(() => {
    if (!ach) return;
    const tm = setTimeout(() => setSeenAch(ach.seq), 4000);
    return () => clearTimeout(tm);
  }, [ach]);
  const record = hud.record;
  const changeSettings = (patch: Partial<GameSettings>) => {
    setSettings((old) => {
      const next = { ...old, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
        cloudSaved();
      } catch {
        // не сохранилось: действует до перезагрузки
      }
      engineRef.current?.applySettings(next);
      return next;
    });
  };
  // плашка синергии висит несколько секунд, потом прячется
  const [seenSynergy, setSeenSynergy] = useState(0);
  const synergy = hud.synergy && hud.synergy.seq !== seenSynergy ? hud.synergy : null;
  useEffect(() => {
    if (!synergy) return;
    const t = setTimeout(() => setSeenSynergy(synergy.seq), 4500);
    return () => clearTimeout(t);
  }, [synergy]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // не перерисовываем HUD, если ничего не изменилось
    const engine = new Engine(canvas, {
      onHud: (next) => {
        const json = JSON.stringify(next);
        if (json === lastHudJsonRef.current) return;
        lastHudJsonRef.current = json;
        setHud(next);
      },
    });
    engineRef.current = engine;
    const saved = loadSettings();
    engine.applySettings(saved);
    setSettings(saved);
    // для отладки из консоли браузера, в продакшен-сборку не попадает
    // (кроме сборки для съёмки обложек с NEXT_PUBLIC_CAPTURE=1)
    if (process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_CAPTURE === "1") {
      (window as unknown as { __engine?: Engine }).__engine = engine;
      // сценарий-тест боя с «Колоссом»: __colossusTest() в консоли
      void import("@/lib/game/colossus-scenario").then((m) => {
        (window as unknown as { __colossusTest?: () => unknown }).__colossusTest = () => m.runColossusScenario(engine);
      });
    }
    // площадка (Яндекс Игры, CrazyGames): игра готова, пауза и звук площадки
    void sdkGameReady();
    void getSdkLang().then((code) => setSdkLang(langFromCode(code)));
    // облачные сохранения: после слияния перечитать настройки и прогресс
    void initCloudSave(() => {
      const merged = loadSettings();
      engine.applySettings(merged);
      setSettings(merged);
      engine.reloadMeta();
    });
    const offPause = onSdkPause(
      () => engine.setExternalPause(true),
      () => engine.setExternalPause(false),
    );
    const offMute = onSdkMute((muted) => engine.siteMute(muted));
    return () => {
      offPause();
      offMute();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // разметка геймплея для платформы: бой идёт только на экране "playing"
  useEffect(() => {
    void sdkGameplay(hud.screen === "playing");
  }, [hud.screen]);

  // побит прежний рекорд: праздничный эффект площадки (на первом забеге не считается)
  const beatRecord = !!record?.isNew && !!record.prev;
  useEffect(() => {
    if (beatRecord) sdkHappyTime();
  }, [beatRecord]);

  // язык: выбранный в настройках или язык платформы; применяется до отрисовки,
  // чтобы t() в этом же рендере и в движке уже давали нужный язык
  const lang: Lang = settings.lang === "ru" || settings.lang === "en" ? settings.lang : (sdkLang ?? DEFAULT_LANG);
  setLang(lang);
  // заголовок вкладки: Next выставляет <title> из metadata уже после гидрации,
  // поэтому следим за <head> и возвращаем заголовок на нужном языке
  useEffect(() => {
    const want = t("Стальной Рубеж — танковый бой с видом сверху");
    const apply = () => {
      if (document.title !== want) document.title = want;
    };
    apply();
    const obs = new MutationObserver(apply);
    obs.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => obs.disconnect();
  }, [lang]);

  // сенсорный экран: стики вместо клавиатуры и мыши. Включается по грубому указателю
  // или первому касанию, выключается, когда игрок берёт мышь
  const coarse = useSyncExternalStore(subscribeCoarse, () => window.matchMedia(COARSE).matches, () => false);
  const portrait = useSyncExternalStore(subscribeResize, () => window.innerHeight > window.innerWidth, () => false);
  const [pointerKind, setPointerKind] = useState<"touch" | "mouse" | null>(null);
  const isTouch = pointerKind ? pointerKind === "touch" : coarse;
  // телефон в альбомной ориентации: интерфейс мельче, панель слотов спрятана, чтобы не закрывать правый стик
  const shortScreen = useSyncExternalStore(subscribeResize, () => window.innerHeight < 560, () => false);
  const compact = isTouch && shortScreen;
  const uiScale = settings.ui * (compact ? 0.8 : 1);
  const getEngine = useCallback(() => engineRef.current, []);
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "touch" || e.pointerType === "mouse") setPointerKind(e.pointerType);
    };
    window.addEventListener("pointerdown", onPointer, true);
    return () => window.removeEventListener("pointerdown", onPointer, true);
  }, []);
  // на телефоне в портретной ориентации бой ставится на паузу до поворота
  const needRotate = isTouch && portrait;
  useEffect(() => {
    if (needRotate) engineRef.current?.pause();
  }, [needRotate]);

  // реклама: пока идёт показ, кнопки с рекламой не нажимаются повторно
  const [adBusy, setAdBusy] = useState(false);
  // реклама за награду не показалась (нет рекламы, блокировщик): короткая плашка, награды нет
  const [adFailSeq, setAdFailSeq] = useState(0);
  const [seenAdFail, setSeenAdFail] = useState(0);
  const adFail = adFailSeq !== seenAdFail;
  useEffect(() => {
    if (!adFail) return;
    const tm = setTimeout(() => setSeenAdFail(adFailSeq), 3000);
    return () => clearTimeout(tm);
  }, [adFail, adFailSeq]);
  const muteForAd = (on: boolean) => engineRef.current?.holdAudio(on);
  const runAd = async (show: () => Promise<boolean>, after: (ok: boolean) => void) => {
    if (adBusy) return;
    setAdBusy(true);
    try {
      after(await show());
    } finally {
      setAdBusy(false);
    }
  };
  const rewarded = (after: () => void) =>
    void runAd(
      () => showRewardedAd(muteForAd),
      (ok) => {
        if (ok) after();
        else setAdFailSeq((n) => n + 1);
      },
    );
  // выход из магазина в бой: логическая пауза между волнами, здесь полноэкранная реклама
  const leaveShop = () => void runAd(() => showFullscreenAd(muteForAd), () => engineRef.current?.closeShop());
  const reviveForAd = () => rewarded(() => engineRef.current?.revive());
  const doubleCashForAd = () => rewarded(() => engineRef.current?.doubleWaveCash());

  const playing = hud.screen === "playing";
  const apsReady = hud.aps.cd <= 0;
  const ownedUpgrades = (Object.keys(hud.upgrades) as StatId[]).filter(
    (id) => hud.upgrades[id] > 0,
  );
  const ownedIds: string[] = [...hud.mods.map((m) => m.id), ...hud.hullMods.map((m) => m.id)];

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className={`fixed inset-0 select-none overflow-hidden bg-[#0c0f0a] text-white ${
        playing ? "cursor-none" : ""
      }`}
    >
      <canvas ref={canvasRef} className="block" />
      {isTouch && playing && (
        <TouchControls
          getEngine={getEngine}
          empOwned={hud.emp.owned}
          empReady={hud.emp.cd <= 0}
          dashReady={hud.dash.charges > 0}
        />
      )}

      {/* Виньетка */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse at center, transparent 52%, rgba(0,0,0,0.45) 100%)",
        }}
      />

      <div
        className="ui-scale absolute left-0 top-0"
        style={{
          width: `${100 / uiScale}%`,
          height: `${100 / uiScale}%`,
          transform: `scale(${uiScale})`,
          transformOrigin: "0 0",
        }}
      >
      {playing && (
        <>
          {/* HP и счёт */}
          <div className="pointer-events-none absolute left-4 top-4 w-60">
            <div className="rounded-lg border border-white/10 bg-black/65 px-3 py-2 ">
              <div className="mb-1.5 flex items-center justify-between text-[11px] uppercase tracking-widest text-white/60">
                <span>{t("Броня")}</span>
                <span className="font-mono text-white/90">
                  {Math.round(hud.hp)}/{hud.maxHp}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-[width] duration-150 ${
                    hud.hp / hud.maxHp > 0.55
                      ? "bg-emerald-400"
                      : hud.hp / hud.maxHp > 0.25
                        ? "bg-amber-400"
                        : "bg-red-500"
                  }`}
                  style={{ width: `${(hud.hp / hud.maxHp) * 100}%` }}
                />
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span className="font-mono text-[11px] font-bold text-yellow-200">
                  {t("УР {level}", { level: hud.level })}
                </span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-sky-300 transition-[width] duration-200"
                    style={{ width: `${hud.xpNext ? (hud.xp / hud.xpNext) * 100 : 100}%` }}
                  />
                </div>
                <span className="w-14 text-right font-mono text-[10px] text-white/50">
                  {hud.xpNext ? `${hud.xp}/${hud.xpNext}` : t("МАКС")}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between font-mono text-xs text-white/75">
                <span>
                  {t("СЧЁТ")} <span className="text-amber-300">{hud.score}</span>
                </span>
                <span>
                  {t("ЦЕЛИ")} <span className="text-amber-300">{hud.kills}</span>
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between font-mono text-xs text-white/75">
                <span>{t("КАЗНА")}</span>
                <span className="font-bold text-yellow-300">{hud.money}$</span>
              </div>
              {hud.aps.owned && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[10px] uppercase tracking-widest text-white/60">
                    {t("КАЗ")}
                  </span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full ${
                        apsReady ? "bg-sky-400" : "bg-sky-400/50"
                      }`}
                      style={{
                        width: `${
                          apsReady
                            ? 100
                            : (1 - hud.aps.cd / hud.aps.cdMax) * 100
                        }%`,
                      }}
                    />
                  </div>
                  <span
                    className={`w-14 text-right font-mono text-[10px] ${
                      apsReady ? "text-sky-300" : "text-white/50"
                    }`}
                  >
                    {apsReady ? t("ГОТОВ") : t("{n} с", { n: Math.ceil(hud.aps.cd) })}
                  </span>
                </div>
              )}
              {hud.heat.on && (
                <MeterRow
                  label={t("НАГРЕВ")}
                  frac={hud.heat.frac}
                  ready={!hud.heat.over}
                  text={hud.heat.over ? t("ПЕРЕГРЕВ") : `${Math.round(hud.heat.frac * 100)}%`}
                  color={hud.heat.over ? "bg-red-500" : "bg-orange-400"}
                  textColor="text-orange-300"
                />
              )}
              {hud.emp.owned && (
                <MeterRow
                  label={t("ЭМИ [E]")}
                  frac={hud.emp.cd <= 0 ? 1 : 1 - hud.emp.cd / hud.emp.cdMax}
                  ready={hud.emp.cd <= 0}
                  text={hud.emp.cd <= 0 ? t("ГОТОВ") : t("{n} с", { n: Math.ceil(hud.emp.cd) })}
                  color="bg-blue-400"
                  textColor="text-blue-300"
                />
              )}
              {hud.capacitor.owned && (
                <MeterRow
                  label={t("ЗАРЯД")}
                  frac={hud.capacitor.charge}
                  ready={hud.capacitor.charge >= 1}
                  text={`${Math.round(hud.capacitor.charge * 100)}%`}
                  color="bg-fuchsia-400"
                  textColor="text-fuchsia-300"
                />
              )}
              {hud.emergency.owned && (
                <div className="mt-1 flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-white/60">
                  <span>{t("Аварийка")}</span>
                  <span className={hud.emergency.left > 0 ? "text-yellow-300" : "text-white/40"}>
                    {hud.emergency.left > 0 ? t("готова x{n}", { n: hud.emergency.left }) : t("израсходована")}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Волна */}
          <div className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2">
            <div className="rounded-lg border border-white/10 bg-black/65 px-4 py-1.5 text-center ">
              <span className="text-[11px] uppercase tracking-[0.25em] text-white/60">
                {hud.location === 3 ? t("Порт · Волна {wave}", { wave: hud.wave }) : hud.location === 2 ? t("Промзона · Волна {wave}", { wave: hud.wave }) : t("Волна {wave}", { wave: hud.wave })}
              </span>
              <span className="mx-2 text-white/25">|</span>
              <span className="font-mono text-xs text-white/85">
                {t("врагов: {n}", { n: hud.enemiesLeft })}
              </span>
            </div>
          </div>

          {/* Кнопки */}
          <div className="absolute right-4 top-4 flex gap-2">
            <button
              type="button"
              onClick={() => engineRef.current?.toggleMute()}
              className="rounded-lg border border-white/10 bg-black/65 p-2 text-white/80  transition hover:bg-black/65 hover:text-white"
              aria-label={hud.muted ? t("Включить звук") : t("Выключить звук")}
            >
              {hud.muted ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.pause()}
              className="rounded-lg border border-white/10 bg-black/65 p-2 text-white/80  transition hover:bg-black/65 hover:text-white"
              aria-label={t("Пауза")}
            >
              <Pause className="h-4 w-4" />
            </button>
          </div>

          {/* Орудие: у танка один ствол, в бою не переключается */}
          <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2">
            <div className="flex items-end gap-2">
              {hud.owned.map((kind, i) => {
                const spec = getAmmo(kind);
                const active = hud.ammo === i;
                return (
                  <div
                    key={spec.kind}
                    className={`w-[124px] rounded-lg border px-2.5 py-2 text-left ${
                      active ? "border-amber-400/80 bg-amber-400/15" : "border-white/10 bg-black/65"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-block h-2 w-2 rounded-full ${AMMO_DOT[spec.kind]}`}
                      />
                      <span
                        className={`font-mono text-sm font-bold ${
                          active ? "text-amber-300" : "text-white/85"
                        }`}
                      >
                        {t(spec.short)}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-white/50">
                      {t(spec.name)}
                    </div>
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full ${active ? "bg-amber-400" : "bg-white/30"}`}
                        style={{
                          width: `${active ? hud.reload * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Слоты башни и рывок */}
          <div className={`pointer-events-none absolute bottom-4 right-4 w-52 ${compact ? "hidden" : ""}`}>
            <div className="rounded-lg border border-white/10 bg-black/65 px-3 py-2 ">
              {hud.legendaries.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1">
                  {hud.legendaries.map((id) => (
                    <span
                      key={id}
                      className="rounded border px-1.5 py-0.5 text-[10px] font-bold"
                      style={{
                        color: LEGENDARY_DEFS[id].color,
                        borderColor: `${LEGENDARY_DEFS[id].color}66`,
                      }}
                    >
                      ★ {t(LEGENDARY_DEFS[id].name)}
                    </span>
                  ))}
                </div>
              )}
              <div className="text-[10px] uppercase tracking-widest text-white/50">
                {t("Слоты башни")}
              </div>
              <div className="mt-1.5 flex gap-1.5">
                {Array.from({ length: hud.modSlots }).map((_, i) => (
                  <ModChip key={i} slot={hud.mods[i]} />
                ))}
              </div>
              <div className="mt-2 text-[10px] uppercase tracking-widest text-white/50">
                {t("Корпус · {name}", { name: hud.hullName.toLowerCase() })}
              </div>
              <div className="mt-1.5 flex gap-1.5">
                {Array.from({ length: hud.hullSlots }).map((_, i) => {
                  const m = hud.hullMods[i];
                  return (
                    <SlotChip
                      key={i}
                      item={m && { ...HULL_MOD_DEFS[m.id], level: m.level }}
                    />
                  );
                })}
              </div>
              {hud.combos.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {hud.combos.map((id) => (
                    <span
                      key={id}
                      className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                      style={{ color: COMBO_DEFS[id].color, background: `${COMBO_DEFS[id].color}1f` }}
                    >
                      {t(COMBO_DEFS[id].name)}
                    </span>
                  ))}
                </div>
              )}
              {hud.shield.owned && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="w-12 text-[10px] uppercase tracking-widest text-white/60">
                    {t("Щит")}
                  </span>
                  <div className="flex flex-1 gap-0.5">
                    {Array.from({ length: hud.shield.max }).map((_, i) => (
                      <span
                        key={i}
                        className={`h-1.5 flex-1 rounded-full ${
                          i < hud.shield.charges ? "bg-sky-300" : "bg-white/10"
                        }`}
                      />
                    ))}
                  </div>
                  {hud.shield.broken && (
                    <span className="font-mono text-[10px] text-white/50">
                      {t("{n} с", { n: Math.ceil(hud.shield.cd) })}
                    </span>
                  )}
                </div>
              )}
              {hud.stealth.owned && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="w-12 text-[10px] uppercase tracking-widest text-white/60">
                    {t("Невид.")}
                  </span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full ${
                        hud.stealth.on ? "bg-violet-300" : "bg-violet-300/45"
                      }`}
                      style={{ width: `${(hud.stealth.on ? 1 : hud.stealth.charge) * 100}%` }}
                    />
                  </div>
                </div>
              )}
              <div className="mt-2 flex items-center gap-2">
                <span className="text-[10px] uppercase tracking-widest text-white/60">
                  {t("Рывок")}
                </span>
                {hud.dash.maxCharges > 1 && (
                  <span className="font-mono text-[10px] text-amber-200">
                    {hud.dash.charges}/{hud.dash.maxCharges}
                  </span>
                )}
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full ${
                      hud.dash.charges > 0 ? "bg-amber-300" : "bg-amber-300/45"
                    }`}
                    style={{
                      width: `${
                        hud.dash.charges >= hud.dash.maxCharges
                          ? 100
                          : (1 - hud.dash.cd / hud.dash.cdMax) * 100
                      }%`,
                    }}
                  />
                </div>
                <Kbd>Shift</Kbd>
              </div>
            </div>
          </div>

          {/* Подсказки */}
          <div className={`pointer-events-none absolute bottom-4 left-4 hidden text-[11px] leading-5 text-white/45 ${isTouch ? "" : "md:block"}`}>
            <div>
              <Kbd>W</Kbd> <Kbd>A</Kbd> <Kbd>S</Kbd> <Kbd>D</Kbd> {t("— корпус")}
            </div>
            <div>{t("Мышь — башня")} · {t("ЛКМ — огонь")}</div>
            <div>
              <Kbd>Shift</Kbd> {t("— рывок")}
            </div>
            <div>
              <Kbd>Esc</Kbd> {t("— пауза")} · <Kbd>M</Kbd> {t("— звук")}
            </div>
          </div>

          {/* Большой босс: имя внизу на выезде, потом полоса брони */}
          {hud.boss?.title && (
            <div className="pointer-events-none absolute inset-x-0 bottom-[14%] flex justify-center [animation:banner-pop_3s_ease_forwards]">
              <div className="text-center">
                <div className="text-6xl font-black uppercase tracking-[0.25em] text-red-500 drop-shadow-[0_3px_14px_rgba(0,0,0,0.95)]">
                  {hud.boss.name}
                </div>
                <div className="mt-2 text-sm uppercase tracking-[0.4em] text-white/75">{hud.boss.sub}</div>
              </div>
            </div>
          )}
          {hud.boss?.bar && (
            <div className="pointer-events-none absolute inset-x-0 bottom-6 flex justify-center">
              <div className="w-[min(640px,80%)]">
                <div className="mb-1 flex justify-between text-[11px] uppercase tracking-[0.3em] text-white/70">
                  <span>{hud.boss.name}</span>
                  <span>{hud.boss.tag ?? (hud.boss.phase === 3 ? t("реактор вразнос") : hud.boss.phase === 2 ? t("ярость") : "")}</span>
                </div>
                <div className="h-3 overflow-hidden rounded-sm border border-white/20 bg-black/60">
                  <div
                    className={`h-full transition-[width] duration-150 ${hud.boss.phase >= 2 ? "bg-orange-500" : "bg-red-600"}`}
                    style={{ width: `${(hud.boss.hp / hud.boss.maxHp) * 100}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Баннер волны */}
          {hud.banner && (
            <div
              key={hud.banner.id}
              className="pointer-events-none absolute inset-x-0 top-[16%] flex justify-center [animation:banner-pop_2.6s_ease_forwards]"
            >
              <div className="text-center">
                <div className="text-4xl font-black uppercase tracking-[0.18em] text-amber-300 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                  {hud.banner.title}
                </div>
                <div className="mt-1 text-xs uppercase tracking-[0.3em] text-white/70">
                  {hud.banner.sub}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {hud.screen === "shop" && (
        <Overlay wide>
          <div className="flex items-baseline justify-between">
            <div className="text-[11px] uppercase tracking-[0.35em] text-amber-400/90">
              {t("Волна {wave} зачищена", { wave: hud.wave })}
            </div>
            <div className="font-mono text-lg font-bold text-yellow-300">
              {hud.money}$
            </div>
          </div>
          <h2 className="mt-1 text-3xl font-black uppercase tracking-[0.12em]">
            {t("Снабжение")}
          </h2>
          <p className="mt-2 text-sm text-white/60">
            {t("Тратьте добычу на улучшения и орудия — можно купить несколько, пока хватает денег.")}
          </p>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {hud.shop?.map((offer) => (
              <ShopCard
                key={offer.id}
                offer={offer}
                money={hud.money}
                slots={
                  offer.hullMod
                    ? hud.hullMods.map((m) => t(HULL_MOD_DEFS[m.id].name))
                    : hud.mods.map((m) => t(MOD_DEFS[m.id].name))
                }
                slotMax={offer.hullMod ? hud.hullSlots : hud.modSlots}
                combos={combosWith(offer.id, ownedIds)}
                onBuy={(replace) => engineRef.current?.buyUpgrade(offer.id, replace)}
              />
            ))}
            {hud.shop && hud.shop.length > 0 && (
              <div className="col-span-full flex justify-end">
                <button
                  type="button"
                  onClick={() => engineRef.current?.rerollShop()}
                  disabled={hud.money < hud.rerollCost}
                  className={`rounded-lg border px-4 py-2 text-xs font-bold uppercase tracking-wider transition ${
                    hud.money >= hud.rerollCost
                      ? "border-amber-400/60 text-amber-200 hover:bg-amber-400/10"
                      : "cursor-default border-white/10 text-white/35"
                  }`}
                >
                  {t("Новый ассортимент · {cost}$", { cost: hud.rerollCost })}
                </button>
              </div>
            )}
            {(!hud.shop || hud.shop.length === 0) && (
              <div className="col-span-full rounded-xl border border-white/10 bg-white/5 p-6 text-center text-sm text-white/55">
                {t("Всё выкуплено — арсенал полностью укомплектован.")}
              </div>
            )}
          </div>

          <div className="mt-5 rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="text-[11px] uppercase tracking-[0.25em] text-white/50">
              {t("Текущие улучшения")}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {hud.mods.map((m) => (
                <span
                  key={m.id}
                  className="rounded-full border border-sky-300/30 bg-sky-300/10 px-3 py-1 text-[11px] text-sky-100/90"
                >
                  {t("Башня: {name} · {level}/{max}", { name: t(MOD_DEFS[m.id].name), level: m.level, max: MOD_DEFS[m.id].maxLevel })}
                </span>
              ))}
              {hud.legendaries.map((id) => (
                <span
                  key={id}
                  className="rounded-full border px-3 py-1 text-[11px] font-bold"
                  style={{
                    color: LEGENDARY_DEFS[id].color,
                    borderColor: `${LEGENDARY_DEFS[id].color}66`,
                    background: `${LEGENDARY_DEFS[id].color}14`,
                  }}
                >
                  ★ {t(LEGENDARY_DEFS[id].name)}
                </span>
              ))}
              {hud.combos.map((id) => (
                <span
                  key={id}
                  className="rounded-full border px-3 py-1 text-[11px] font-bold"
                  style={{
                    color: COMBO_DEFS[id].color,
                    borderColor: `${COMBO_DEFS[id].color}55`,
                    background: `${COMBO_DEFS[id].color}14`,
                  }}
                >
                  {t("Синергия: {name}", { name: t(COMBO_DEFS[id].name) })}
                </span>
              ))}
              {hud.hullMods.map((m) => (
                <span
                  key={m.id}
                  className="rounded-full border border-violet-300/30 bg-violet-300/10 px-3 py-1 text-[11px] text-violet-100/90"
                >
                  {t("Корпус: {name} · {level}/{max}", { name: t(HULL_MOD_DEFS[m.id].name), level: m.level, max: HULL_MOD_DEFS[m.id].maxLevel })}
                </span>
              ))}
              {ownedUpgrades.map((id) => (
                <span
                  key={id}
                  className="rounded-full border border-emerald-300/25 bg-emerald-300/10 px-3 py-1 text-[11px] text-emerald-100/90"
                >
                  {t(UPGRADE_DEFS[id].name)} · {hud.upgrades[id]}/{UPGRADE_DEFS[id].maxLevel}
                </span>
              ))}
              {hud.owned[0] !== "ap" && (
                <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[11px] text-amber-200">
                  {t("Орудие: {name}", { name: t(getAmmo(hud.owned[0]).name) })}
                </span>
              )}
              {ownedUpgrades.length === 0 &&
                hud.mods.length === 0 &&
                hud.hullMods.length === 0 && (
                <span className="text-[11px] text-white/40">
                  {t("Пока ничего не куплено")}
                </span>
              )}
            </div>
            <p className="mt-2.5 text-[11px] text-white/45">
              {t("Улучшения действуют на любое установленное орудие — в том числе на новое, покупка орудия их не сбрасывает.")}
            </p>
          </div>

          {hud.mk2 && (
            <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4">
              <div className="text-[11px] uppercase tracking-[0.25em] text-white/50">
                {t("Вторая башня")}
              </div>
              <p className="mt-1 text-[11px] text-white/45">
                {t("Стреляет сама по ближайшему врагу, 60% урона. В слот ставится одно усиление из главной башни с его уровнем, остальные на вторую башню не действуют.")}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="w-20 text-xs text-white/70">{t("Слот")}</span>
                <ModPicker
                  mods={hud.mods}
                  value={hud.t2Mod}
                  onPick={(id) => engineRef.current?.setT2Mod(id)}
                />
              </div>
            </div>
          )}

          {(hud.drones.length > 0 || hud.hullMods.some((m) => m.id === "mines")) && (
            <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4">
              <div className="text-[11px] uppercase tracking-[0.25em] text-white/50">
                {t("Снаряжение мин и дронов")}
              </div>
              <p className="mt-1 text-[11px] text-white/45">
                {t("В слот ставится усиление, которое уже стоит в башне, с его уровнем.")}
              </p>
              {hud.hullMods.some((m) => m.id === "mines") && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="w-20 text-xs text-white/70">{t("Мины")}</span>
                  <ModPicker
                    mods={hud.mods}
                    value={hud.mineMod}
                    onPick={(id) => engineRef.current?.setMineMod(id)}
                  />
                </div>
              )}
              {hud.drones.map((d, i) => (
                <div key={i} className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="w-20 text-xs text-white/70">{t("Дрон {n}", { n: i + 1 })}</span>
                  {DRONE_WEAPONS.map((w) => (
                    <PickChip
                      key={w}
                      active={d.weapon === w}
                      onClick={() => engineRef.current?.setDrone(i, { weapon: w })}
                    >
                      {t(getAmmo(w).short)}
                    </PickChip>
                  ))}
                  <span className="mx-1 text-white/20">|</span>
                  <ModPicker
                    mods={hud.mods}
                    value={d.mod}
                    onPick={(id) => engineRef.current?.setDrone(i, { mod: id })}
                  />
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2">
            {hud.waveCashX2 > 0 && (
              <OverlayButton onClick={doubleCashForAd} disabled={adBusy}>
                {t("Удвоить награду за волну · +{n}$ за рекламу", { n: hud.waveCashX2 })}
              </OverlayButton>
            )}
            <OverlayButton primary onClick={leaveShop} disabled={adBusy}>
              {t("В бой — волна {n}", { n: hud.wave + 1 })}
            </OverlayButton>
          </div>
        </Overlay>
      )}

      {hud.screen === "legendary" && hud.legendaryOffer && (
        <Overlay wide>
          <div className="text-center text-[11px] uppercase tracking-[0.35em] text-yellow-300/90">
            {t("Трофей босса")}
          </div>
          <h2 className="mt-1 text-center text-3xl font-black uppercase tracking-[0.12em] text-yellow-200">
            {t("Усиление на выбор")}
          </h2>
          <p className="mt-2 text-center text-sm text-white/55">
            {t("Выберите одно. Слот не занимает и остаётся до конца забега.")}
          </p>
          <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-3">
            {hud.legendaryOffer.map((id) => {
              const def = LEGENDARY_DEFS[id];
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => engineRef.current?.chooseLegendary(id)}
                  className="flex flex-col rounded-xl border-2 bg-black/40 p-5 text-left transition hover:-translate-y-0.5 hover:bg-white/5"
                  style={{ borderColor: `${def.color}88` }}
                >
                  <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-yellow-300/80">
                    {def.epic ? t("◆ эпическое") : t("★ легендарное")}
                  </span>
                  <span className="mt-1 text-lg font-black leading-tight" style={{ color: def.color }}>
                    {t(def.name)}
                  </span>
                  <span className="mt-2 text-xs leading-relaxed text-white/65">{t(def.desc)}</span>
                  <span
                    className="mt-4 rounded-lg py-2 text-center text-xs font-bold uppercase tracking-wider"
                    style={{ background: `${def.color}22`, color: def.color }}
                  >
                    {t("Взять")}
                  </span>
                </button>
              );
            })}
          </div>
        </Overlay>
      )}

      {hud.screen === "workshop" && (
        <Overlay wide>
          <div className="text-center text-[11px] uppercase tracking-[0.35em] text-amber-300/90">
            {t("Мастерская")}
          </div>
          <h2 className="mt-1 text-center text-3xl font-black uppercase tracking-[0.12em] text-amber-200">
            {t("Новый корпус")}
          </h2>
          <p className="mt-2 text-center text-sm text-white/55">
            {hud.mk2
              ? t("Из обломков «Молоха» собран корпус Mk.III с третьей, кормовой башней. Сборка сохраняется: модули корпуса сверх новых слотов снимаются с возвратом 60%.")
              : t("Из обломков «Цитадели» собран корпус Mk.II. Сборка начинается с нуля: усиления, модули, прокачка, легендарки, орудия и деньги не переносятся, остаётся только уровень танка.")}
          </p>
          <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-3">
            {(Object.keys(MK2) as HullKind[]).map((k) => {
              const h = hud.mk2 ? MK3[k] : MK2[k];
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => (hud.mk2 ? engineRef.current?.chooseMk3(k) : engineRef.current?.chooseMk2(k))}
                  className="flex flex-col rounded-xl border-2 border-amber-300/40 bg-black/40 p-5 text-left transition hover:-translate-y-0.5 hover:bg-white/5"
                >
                  <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-amber-300/80">
                    {t(HULLS[k].name)} · {hud.mk2 ? "Mk.III" : "Mk.II"}
                  </span>
                  <span className="mt-1 text-lg font-black leading-tight text-amber-100">{t(h.name)}</span>
                  <span className="mt-2 text-xs leading-relaxed text-white/65">{t(h.desc)}</span>
                  <span className="mt-3 font-mono text-[11px] leading-relaxed text-white/55">
                    {t("слотов {slots} · броня {hp} · скорость {speed} · рывок {dash} с", { slots: h.slots, hp: h.hp, speed: h.speed, dash: h.dashCd })}
                  </span>
                  <span className="mt-4 rounded-lg bg-amber-300/15 py-2 text-center text-xs font-bold uppercase tracking-wider text-amber-200">
                    {t("Собрать")}
                  </span>
                </button>
              );
            })}
          </div>
        </Overlay>
      )}

      {hud.screen === "menu" && (
        <Overlay>
          <div className="text-[11px] uppercase tracking-[0.35em] text-amber-400/90">
            {t("Танковый тир · вид сверху")}
          </div>
          <h1 className="mt-2 text-5xl font-black uppercase tracking-wide">
            {t("Стальной")} <span className="text-amber-400">{t("Рубеж")}</span>
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-white/60">
            {t("Прорвитесь через три локации: Арену, Промзону и Порт, и одолейте их боссов. За уничтоженную технику платят: между волнами покупайте улучшения, модули и новое орудие, от рельсотрона до огнемёта.")}
          </p>

          <div className="mt-6 grid grid-cols-1 gap-x-8 gap-y-2 text-sm text-white/75 sm:grid-cols-2">
            <div>
              <Kbd>W</Kbd> <Kbd>A</Kbd> <Kbd>S</Kbd> <Kbd>D</Kbd> {t("— корпус")}
            </div>
            <div>{t("Мышь — башня")}</div>
            <div>{t("ЛКМ — огонь")}</div>
            <div>
              <Kbd>Shift</Kbd> {t("— рывок")}
            </div>
            <div>
              <Kbd>Esc</Kbd> {t("— пауза")} · <Kbd>M</Kbd> {t("— звук")}
            </div>
          </div>

          <div className="mt-6 text-[11px] uppercase tracking-[0.25em] text-white/50">
            {t("Корпус")}
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {(Object.keys(HULLS) as HullKind[]).map((k) => {
              const h = HULLS[k];
              const active = hull === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setHull(k)}
                  className={`rounded-xl border p-3 text-left transition ${
                    active
                      ? "border-amber-400/80 bg-amber-400/10"
                      : "border-white/10 bg-white/5 hover:bg-white/10"
                  }`}
                >
                  <div
                    className={`text-sm font-bold ${active ? "text-amber-300" : "text-white/90"}`}
                  >
                    {t(h.name)}
                  </div>
                  <div className="mt-1 min-h-[2.2rem] text-[10px] leading-snug text-white/50">
                    {t(h.desc)}
                  </div>
                  <div className="mt-1.5 space-y-0.5 font-mono text-[10px] text-white/65">
                    <div>{t("броня {n}", { n: h.hp })}</div>
                    <div>{t("скорость {n}", { n: h.speed })}</div>
                    <div>{t("слотов {n}", { n: h.slots })}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <MetaPicks meta={hud.meta} engineRef={engineRef} />

          <div className="mt-5 flex flex-wrap gap-2 text-[11px] text-white/55">
            <span className="rounded-full border border-yellow-300/25 bg-yellow-300/10 px-3 py-1 text-yellow-200/90">
              {t("Деньги за технику — магазин после каждой волны")}
            </span>
            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1">
              {t("Ящики и бочки тоже платят")}
            </span>
          </div>

          <button
            type="button"
            onClick={() => engineRef.current?.start(hull)}
            className="mt-7 w-full rounded-xl bg-amber-400 py-3.5 text-sm font-bold uppercase tracking-[0.25em] text-amber-950 transition hover:bg-amber-300"
          >
            {t("В бой")}
          </button>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="mt-2 w-full rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-bold uppercase tracking-[0.2em] text-white/75 transition hover:bg-white/10"
          >
            <Settings className="mr-2 inline h-4 w-4" /> {t("Настройки")}
          </button>
          <button
            type="button"
            onClick={() => setShowAch(true)}
            className="mt-2 w-full rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-bold uppercase tracking-[0.2em] text-white/75 transition hover:bg-white/10"
          >
            {t("Достижения {done}/{total}", { done: hud.meta.done.length, total: ACH_IDS.length })}
          </button>
          <p className="mt-3 text-center text-[11px] text-white/35">
            {isTouch
              ? t("Левый стик: езда · правый стик: прицел и огонь")
              : t("Нужны клавиатура и мышь · звук включится после первого клика")}
          </p>
        </Overlay>
      )}

      {synergy && (
        <div key={synergy.seq} className="pointer-events-none absolute inset-0 z-50">
          <div className="absolute inset-x-0 top-[24%] flex flex-col items-center gap-2 [animation:synergy-pop_4.5s_ease_forwards]">
            {synergy.ids.map((id) => {
              const def = COMBO_DEFS[id];
              return (
                <div
                  key={id}
                  className="rounded-xl border-2 bg-black/80 px-8 py-3 text-center shadow-[0_10px_40px_rgba(0,0,0,0.6)]"
                  style={{ borderColor: def.color }}
                >
                  <div className="text-[10px] font-bold uppercase tracking-[0.4em] text-white/60">
                    {t("Синергия")}
                  </div>
                  <div
                    className="mt-0.5 text-2xl font-black uppercase tracking-[0.1em]"
                    style={{ color: def.color }}
                  >
                    {t(def.name)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-white/55">{partNames(def)}</div>
                </div>
              );
            })}
          </div>
          <div className="absolute inset-x-0 bottom-[132px] flex flex-col items-center gap-1 [animation:hint-rise_4.5s_ease_forwards]">
            {synergy.ids.map((id) => (
              <div
                key={id}
                className="rounded-md bg-black/75 px-4 py-1.5 text-sm text-white/90"
              >
                <span className="font-bold" style={{ color: COMBO_DEFS[id].color }}>
                  {t(COMBO_DEFS[id].name)}
                </span>
                <span className="text-white/50"> · </span>
                {t(COMBO_DEFS[id].desc)}
              </div>
            ))}
          </div>
        </div>
      )}

      {hud.screen === "paused" && (
        <Overlay>
          <h2 className="text-center text-3xl font-black uppercase tracking-[0.2em]">
            {t("Пауза")}
          </h2>
          <p className="mt-2 text-center text-sm text-white/55">
            {t("Волна {wave} · счёт {score}", { wave: hud.wave, score: hud.score })}
          </p>
          <div className="mt-6 space-y-2">
            <OverlayButton primary onClick={() => engineRef.current?.resume()}>
              <Play className="mr-2 inline h-4 w-4" /> {t("Продолжить")}
            </OverlayButton>
            <div className="flex gap-2">
              <OverlayButton onClick={() => engineRef.current?.start(hud.hull)}>
                {t("Заново")}
              </OverlayButton>
              <OverlayButton onClick={() => engineRef.current?.toMenu()}>
                {t("В меню")}
              </OverlayButton>
            </div>
            <OverlayButton onClick={() => setShowSettings(true)}>
              <Settings className="mr-2 inline h-4 w-4" /> {t("Настройки")}
            </OverlayButton>
          </div>
        </Overlay>
      )}

      {hud.screen === "gameover" && (
        <Overlay>
          <h2 className="text-center text-3xl font-black uppercase tracking-[0.15em] text-red-400">
            {t("Машина уничтожена")}
          </h2>
          {record && (
            <p className={`mt-2 text-center text-sm ${record.isNew ? "font-bold text-amber-300" : "text-white/50"}`}>
              {record.isNew
                ? t("Новый рекорд!")
                : t("Рекорд: {score} · {loc}, волна {wave}", { score: record.prev?.score ?? 0, loc: record.prev?.location === 3 ? t("Порт") : record.prev?.location === 2 ? t("Промзона") : t("Рубеж"), wave: record.prev?.wave ?? 0 })}
            </p>
          )}
          <div className="mt-5 grid grid-cols-4 gap-2 text-center">
            <Stat label={t("Счёт")} value={hud.score} />
            <Stat label={hud.location === 3 ? t("Порт") : hud.location === 2 ? t("Промзона") : t("Волна")} value={hud.wave} />
            <Stat label={t("Цели")} value={hud.kills} />
            <Stat label={t("Время")} value={fmtTime(hud.run.time)} />
          </div>
          <RunSummary run={hud.run} legendaries={hud.legendaries.map((id) => t(LEGENDARY_DEFS[id].name))} />
          <div className="mt-6 space-y-2">
            {hud.reviveReady && (
              <OverlayButton primary onClick={reviveForAd} disabled={adBusy}>
                {t("Вернуться в бой за рекламу")}
              </OverlayButton>
            )}
            <OverlayButton primary={!hud.reviveReady} onClick={() => engineRef.current?.start(hud.hull)} disabled={adBusy}>
              {t("Ещё раз")}
            </OverlayButton>
            <OverlayButton onClick={() => engineRef.current?.toMenu()} disabled={adBusy}>
              {t("В меню")}
            </OverlayButton>
          </div>
        </Overlay>
      )}

      {hud.screen === "victory" && (
        <Overlay>
          <h2 className="text-center text-3xl font-black uppercase tracking-[0.15em] text-amber-300">
            {t("Победа")}
          </h2>
          <p className="mt-2 text-center text-sm text-white/70">{t("Порт взят, «Колосс» повержен")}</p>
          {record && (
            <p className={`mt-1 text-center text-sm ${record.isNew ? "font-bold text-amber-300" : "text-white/50"}`}>
              {record.isNew ? t("Новый рекорд!") : t("Рекорд: {score}", { score: record.prev?.score ?? 0 })}
            </p>
          )}
          <div className="mt-5 grid grid-cols-4 gap-2 text-center">
            <Stat label={t("Счёт")} value={hud.score} />
            <Stat label={t("Порт")} value={hud.wave} />
            <Stat label={t("Цели")} value={hud.kills} />
            <Stat label={t("Время")} value={fmtTime(hud.run.time)} />
          </div>
          <RunSummary run={hud.run} legendaries={hud.legendaries.map((id) => t(LEGENDARY_DEFS[id].name))} />
          <div className="mt-6 space-y-2">
            <OverlayButton primary onClick={() => engineRef.current?.start(hud.hull)}>
              {t("Новый забег")}
            </OverlayButton>
            <OverlayButton onClick={() => engineRef.current?.toMenu()}>
              {t("В меню")}
            </OverlayButton>
          </div>
        </Overlay>
      )}

      {/* меню отладки (F2), в продакшен-сборку не попадает */}
      {process.env.NODE_ENV !== "production" && <DebugPanel engineRef={engineRef} hud={hud} />}

      {showAch && hud.screen === "menu" && <AchPanel meta={hud.meta} onClose={() => setShowAch(false)} />}

      {ach && (
        <div key={ach.seq} className="pointer-events-none absolute inset-x-0 top-20 z-50 flex justify-center [animation:hint-rise_4s_ease_forwards]">
          <div className="rounded-xl border-2 border-amber-300/70 bg-black/85 px-6 py-2.5 text-center">
            <div className="text-[10px] font-bold uppercase tracking-[0.4em] text-amber-300/80">{t("Достижение")}</div>
            <div className="text-lg font-black text-amber-200">{t(ACH_DEFS[ach.id].name)}</div>
            <div className="text-[11px] text-white/60">{rewardText(ach.id)}</div>
          </div>
        </div>
      )}

      {adFail && (
        <div key={adFailSeq} className="pointer-events-none absolute inset-x-0 top-20 z-50 flex justify-center">
          <div className="rounded-xl border-2 border-white/30 bg-black/85 px-6 py-2.5 text-center text-sm font-bold text-white/80">
            {t("Реклама сейчас недоступна, попробуйте позже")}
          </div>
        </div>
      )}

      {needRotate && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#0c0f0a] p-8 text-center">
          <div className="h-16 w-10 rotate-90 rounded-lg border-2 border-amber-300/80" />
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-white/80">{t("Поверните устройство горизонтально")}</p>
        </div>
      )}

      {showSettings && (hud.screen === "menu" || hud.screen === "paused") && (
        <SettingsPanel value={settings} onChange={changeSettings} onClose={() => setShowSettings(false)} />
      )}
      </div>
    </div>
  );
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// название источника урона в итогах
function srcName(tag: string): string {
  const extra: Record<string, string> = {
    drone: "Дроны",
    burn: "Горение",
    acid: "Кислота",
    barrel: "Бочки и баллоны",
    sub: "Суббоеприпасы",
    frag: "Осколки",
    spike: "Ледяные шипы",
    other: "Прочее",
  };
  return t(extra[tag] ?? getAmmo(tag as Parameters<typeof getAmmo>[0]).name);
}

function RunSummary({ run, legendaries }: { run: RunStats; legendaries: string[] }) {
  const rows = Object.entries(run.dmg)
    .filter(([, v]) => v >= 1)
    .sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((acc, [, v]) => acc + v, 0) || 1;
  return (
    <div className="mt-5 space-y-4 text-sm">
      {run.bosses.length > 0 && (
        <div>
          <div className="mb-1.5 text-[11px] uppercase tracking-[0.25em] text-white/50">{t("Боссы")}</div>
          <div className="flex flex-wrap gap-1.5">
            {run.bosses.map((b, i) => (
              <span key={i} className="rounded-full border border-red-400/30 bg-red-400/10 px-3 py-0.5 text-xs text-red-200">
                {t(b)}
              </span>
            ))}
          </div>
        </div>
      )}
      {rows.length > 0 && (
        <div>
          <div className="mb-1.5 flex justify-between text-[11px] uppercase tracking-[0.25em] text-white/50">
            <span>{t("Урон")}</span>
            <span>{t("убийства")}</span>
          </div>
          <div className="space-y-1.5">
            {rows.map(([tag, v]) => (
              <div key={tag}>
                <div className="flex items-center justify-between text-xs text-white/80">
                  <span>{srcName(tag)}</span>
                  <span className="font-mono">
                    {Math.round(v)} <span className="text-white/40">· {Math.round((v / total) * 100)}%</span>
                    <span className="ml-3 inline-block w-8 text-right text-amber-300">{run.kills[tag] ?? 0}</span>
                  </span>
                </div>
                <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-amber-400/80" style={{ width: `${(v / total) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2">
          <div className="text-white/50">{t("Лучший удар")}</div>
          <div className="mt-0.5 font-mono text-amber-300">
            {Math.round(run.best)} <span className="text-white/45">{run.best > 0 ? srcName(run.bestTag) : ""}</span>
          </div>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2">
          <div className="text-white/50">{t("Получено урона")}</div>
          <div className="mt-0.5 font-mono text-red-300">{Math.round(run.taken)}</div>
        </div>
      </div>
      {legendaries.length > 0 && (
        <div>
          <div className="mb-1.5 text-[11px] uppercase tracking-[0.25em] text-white/50">{t("Легендарки")}</div>
          <div className="flex flex-wrap gap-1.5">
            {legendaries.map((n) => (
              <span key={n} className="rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-0.5 text-xs text-amber-200">
                {n}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function rewardText(id: AchId): string {
  const d = ACH_DEFS[id];
  if (d.camo) return d.legendary ? t("расцветка «{camo}» и новая легендарка", { camo: t(CAMO_NAMES[d.camo]) }) : t("расцветка «{camo}»", { camo: t(CAMO_NAMES[d.camo]) });
  if (d.weapon) return t("стартовое орудие: {name}", { name: t(getAmmo(d.weapon).name) });
  return t("новая легендарка в пуле (скоро)");
}

// выбор расцветки и стартового орудия в меню: только открытые
function MetaPicks({ meta, engineRef }: { meta: MetaState; engineRef: React.RefObject<Engine | null> }) {
  const camos = unlockedCamos(meta);
  const weapons = unlockedWeapons(meta);
  if (camos.length < 2 && !weapons.length) return null;
  const chip = (active: boolean) =>
    `rounded-lg border px-2.5 py-1 text-[11px] transition ${active ? "border-amber-400/80 bg-amber-400/10 text-amber-200" : "border-white/10 bg-white/5 text-white/70 hover:bg-white/10"}`;
  return (
    <div className="mt-4 space-y-3">
      {camos.length > 1 && (
        <div>
          <div className="text-[11px] uppercase tracking-[0.25em] text-white/50">{t("Расцветка")}</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {camos.map((c) => (
              <button key={c} type="button" className={chip(meta.camo === c)} onClick={() => engineRef.current?.setCamo(c)}>
                {t(CAMO_NAMES[c])}
              </button>
            ))}
          </div>
        </div>
      )}
      {weapons.length > 0 && (
        <div>
          <div className="text-[11px] uppercase tracking-[0.25em] text-white/50">{t("Орудие на старте")}</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button type="button" className={chip(!meta.start)} onClick={() => engineRef.current?.setStartWeapon(null)}>
              {t(getAmmo("ap").name)}
            </button>
            {weapons.map((w) => (
              <button key={w} type="button" className={chip(meta.start === w)} onClick={() => engineRef.current?.setStartWeapon(w)}>
                {t(getAmmo(w).name)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function AchPanel({ meta, onClose }: { meta: MetaState; onClose: () => void }) {
  return (
    <Overlay>
      <h2 className="text-center text-3xl font-black uppercase tracking-[0.15em]">{t("Достижения")}</h2>
      <p className="mt-2 text-center text-sm text-white/50">
        {t("Открыто {done} из {total} · убийств за все забеги: {kills}", { done: meta.done.length, total: ACH_IDS.length, kills: meta.kills })}
      </p>
      <div className="mt-5 space-y-1.5">
        {ACH_IDS.map((id) => {
          const done = meta.done.includes(id);
          return (
            <div
              key={id}
              className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${done ? "border-amber-400/40 bg-amber-400/10" : "border-white/10 bg-white/5"}`}
            >
              <div>
                <div className={`text-sm font-bold ${done ? "text-amber-200" : "text-white/80"}`}>{t(ACH_DEFS[id].name)}</div>
                <div className="text-[11px] text-white/50">{t(ACH_DEFS[id].desc)}</div>
              </div>
              <div className={`text-right text-[11px] ${done ? "text-amber-300" : "text-white/40"}`}>{rewardText(id)}</div>
            </div>
          );
        })}
      </div>
      <div className="mt-6">
        <OverlayButton primary onClick={onClose}>
          {t("Готово")}
        </OverlayButton>
      </div>
    </Overlay>
  );
}

function SettingsPanel({
  value,
  onChange,
  onClose,
}: {
  value: GameSettings;
  onChange: (patch: Partial<GameSettings>) => void;
  onClose: () => void;
}) {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <Overlay>
      <h2 className="text-center text-3xl font-black uppercase tracking-[0.2em]">{t("Настройки")}</h2>
      <div className="mt-6 space-y-5">
        <SettingSlider label={t("Тряска экрана")} value={value.shake} min={0} max={1.5} step={0.05} text={pct(value.shake)} onChange={(v) => onChange({ shake: v })} />
        <SettingSlider label={t("Громкость")} value={value.volume} min={0} max={1} step={0.05} text={pct(value.volume)} onChange={(v) => onChange({ volume: v })} />
        <SettingSlider label={t("Эффекты боя")} value={value.sfxVol} min={0} max={1} step={0.05} text={pct(value.sfxVol)} onChange={(v) => onChange({ sfxVol: v })} />
        <SettingSlider label={t("Двигатель танка")} value={value.tankVol} min={0} max={1} step={0.05} text={pct(value.tankVol)} onChange={(v) => onChange({ tankVol: v })} />
        <SettingSlider label={t("Сигналы и тревога")} value={value.alertVol} min={0} max={1} step={0.05} text={pct(value.alertVol)} onChange={(v) => onChange({ alertVol: v })} />
        <SettingSlider label={t("Масштаб интерфейса")} value={value.ui} min={0.8} max={1.3} step={0.05} text={pct(value.ui)} onChange={(v) => onChange({ ui: v })} />
        <label className="flex cursor-pointer items-center justify-between text-sm text-white/80">
          <span>{t("Цифры урона")}</span>
          <input
            type="checkbox"
            checked={value.dmgNumbers}
            onChange={(e) => onChange({ dmgNumbers: e.target.checked })}
            className="h-4 w-4 accent-amber-400"
          />
        </label>
        <div className="flex items-center justify-between text-sm text-white/80">
          <span>{t("Язык")}</span>
          <div className="flex gap-1">
            {(["auto", "ru", "en"] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => onChange({ lang: l })}
                className={`rounded-md border px-2.5 py-1 text-xs font-bold uppercase transition ${
                  value.lang === l ? "border-amber-400 bg-amber-400/15 text-amber-200" : "border-white/15 text-white/60 hover:bg-white/10"
                }`}
              >
                {l === "auto" ? t("Авто") : l}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-7 space-y-2">
        <OverlayButton primary onClick={onClose}>
          {t("Готово")}
        </OverlayButton>
        <OverlayButton onClick={() => onChange(DEFAULT_SETTINGS)}>{t("Сбросить")}</OverlayButton>
      </div>
    </Overlay>
  );
}

function SettingSlider({
  label,
  value,
  min,
  max,
  step,
  text,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  text: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-sm text-white/80">
        <span>{label}</span>
        <span className="font-mono text-amber-300">{text}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-amber-400"
      />
    </div>
  );
}

// «Электро + Крио» из частей синергии
function partNames(def: ComboDef): string {
  return def.parts
    .map((p) => (p in MOD_DEFS ? t(MOD_DEFS[p as ModId].name) : t(HULL_MOD_DEFS[p as HullModId].name)))
    .join(" + ");
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-white/85">
      {children}
    </kbd>
  );
}

function Overlay({
  children,
  wide,
}: {
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/75 p-4">
      <div
        className={`w-full ${wide ? "max-w-5xl" : "max-w-lg"} max-h-[92vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#12160f]/95 p-8 shadow-[0_20px_60px_rgba(0,0,0,0.6)]`}
      >
        {children}
      </div>
    </div>
  );
}

function ModChip({ slot }: { slot?: ModSlot }) {
  return <SlotChip item={slot && { ...MOD_DEFS[slot.id], level: slot.level }} />;
}

// полоска готовности модуля в HUD
function MeterRow({
  label,
  frac,
  ready,
  text,
  color,
  textColor,
}: {
  label: string;
  frac: number;
  ready: boolean;
  text: string;
  color: string;
  textColor: string;
}) {
  return (
    <div className="mt-2 flex items-center gap-2">
      <span className="text-[10px] uppercase tracking-widest text-white/60">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
        <div
          className={`h-full rounded-full ${color} ${ready ? "" : "opacity-50"}`}
          style={{ width: `${Math.max(0, Math.min(1, frac)) * 100}%` }}
        />
      </div>
      <span className={`w-14 text-right font-mono text-[10px] ${ready ? textColor : "text-white/50"}`}>
        {text}
      </span>
    </div>
  );
}

function SlotChip({
  item,
}: {
  item?: { short: string; color: string; level: number; maxLevel: number };
}) {
  if (!item) {
    return (
      <div className="flex h-9 flex-1 items-center justify-center rounded-md border border-dashed border-white/15 text-[10px] text-white/30">
        {t("пусто")}
      </div>
    );
  }
  const def = item;
  return (
    <div
      className="flex h-9 flex-1 flex-col justify-center rounded-md border px-2"
      style={{ borderColor: `${def.color}66`, background: `${def.color}14` }}
    >
      <div className="font-mono text-xs font-bold" style={{ color: def.color }}>
        {t(def.short)}
      </div>
      <div className="flex gap-0.5">
        {Array.from({ length: def.maxLevel }).map((_, i) => (
          <span
            key={i}
            className="h-1 flex-1 rounded-full"
            style={{ background: i < item.level ? def.color : "rgba(255,255,255,0.12)" }}
          />
        ))}
      </div>
    </div>
  );
}

function PickChip({
  active,
  color,
  onClick,
  children,
}: {
  active: boolean;
  color?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const c = color ?? "#fbbf24";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md border px-2 py-1 font-mono text-[11px] font-bold transition ${
        active ? "" : "border-white/10 bg-black/30 text-white/55 hover:text-white"
      }`}
      style={active ? { borderColor: c, color: c, background: `${c}22` } : undefined}
    >
      {children}
    </button>
  );
}

function ModPicker({
  mods,
  value,
  onPick,
}: {
  mods: ModSlot[];
  value: ModId | null;
  onPick: (id: ModId | null) => void;
}) {
  return (
    <>
      <PickChip active={value === null} onClick={() => onPick(null)}>
        {t("нет")}
      </PickChip>
      {mods.map((m) => (
        <PickChip
          key={m.id}
          active={value === m.id}
          color={MOD_DEFS[m.id].color}
          onClick={() => onPick(m.id)}
        >
          {t(MOD_DEFS[m.id].short)} {m.level}
        </PickChip>
      ))}
    </>
  );
}

function ShopCard({
  offer,
  money,
  slots,
  slotMax,
  combos,
  onBuy,
}: {
  offer: ShopOffer;
  money: number;
  slots: string[];
  slotMax: number;
  combos: ComboDef[];
  onBuy: (replace?: number) => void;
}) {
  const maxed = offer.level >= offer.maxLevel;
  const affordable = money >= offer.cost;
  // новое усиление при занятых слотах: игрок выбирает, что снять
  const needsSlot = (offer.mod || offer.hullMod) && offer.level === 0 && slots.length >= slotMax;
  const modColor = offer.mod
    ? MOD_DEFS[offer.id as ModId].color
    : offer.hullMod
      ? HULL_MOD_DEFS[offer.id as HullModId].color
      : undefined;
  return (
    <div
      className={`flex flex-col rounded-xl border p-4 transition ${
        maxed
          ? "border-white/10 bg-white/5 opacity-60"
          : affordable
            ? "border-amber-400/50 bg-amber-400/5"
            : "border-white/10 bg-white/5"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold leading-tight">{t(offer.name)}</span>
        {offer.weapon && (
          <span className="shrink-0 rounded-full bg-amber-400/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-300">
            {t("орудие")}
          </span>
        )}
        {offer.mod && (
          <span
            className="shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider"
            style={{ color: modColor, background: `${modColor}22` }}
          >
            {t("башня")}
          </span>
        )}
        {offer.hullMod && (
          <span
            className="shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider"
            style={{ color: modColor, background: `${modColor}22` }}
          >
            {t("корпус")}
          </span>
        )}
      </div>
      <div className="mt-1.5 min-h-[2.5rem] text-xs leading-snug text-white/55">
        {t(offer.desc)}
      </div>
      {combos.map((c) => (
        <div key={c.id} className="mt-1.5 text-[11px] font-bold" style={{ color: c.color }}>
          {t("+ синергия «{name}»", { name: t(c.name) })}
        </div>
      ))}
      {!offer.weapon && (
        <div className="mt-2 flex gap-1">
          {Array.from({ length: offer.maxLevel }).map((_, i) => (
            <span
              key={i}
              className={`h-1.5 flex-1 rounded-full ${
                i < offer.level ? "bg-amber-400" : "bg-white/10"
              }`}
            />
          ))}
        </div>
      )}
      {needsSlot && affordable ? (
        <div className="mt-3 space-y-1.5">
          <div className="text-center font-mono text-xs text-white/60">
            {t("{cost}$ · слоты заняты, заменить:", { cost: offer.cost })}
          </div>
          {slots.map((name, i) => (
            <button
              key={name}
              type="button"
              onClick={() => onBuy(i)}
              className="w-full rounded-lg bg-amber-400 py-1.5 text-xs font-bold text-amber-950 transition hover:bg-amber-300"
            >
              {t("вместо «{name}»", { name })}
            </button>
          ))}
        </div>
      ) : (
      <button
        type="button"
        onClick={() => onBuy()}
        disabled={maxed || !affordable}
        className={`mt-3 w-full rounded-lg py-2 font-mono text-sm font-bold transition ${
          maxed
            ? "cursor-default bg-white/5 text-white/40"
            : affordable
              ? "bg-amber-400 text-amber-950 hover:bg-amber-300"
              : "cursor-default bg-white/5 text-white/35"
        }`}
      >
        {maxed ? (offer.weapon ? t("Куплено") : t("Максимум")) : `${offer.cost}$`}
      </button>
      )}
    </div>
  );
}

function OverlayButton({
  children,
  onClick,
  primary,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`w-full rounded-xl py-3 text-sm font-bold uppercase tracking-[0.2em] transition disabled:cursor-default disabled:opacity-50 ${
        primary
          ? "bg-amber-400 text-amber-950 hover:bg-amber-300"
          : "border border-white/15 bg-white/5 text-white/80 hover:bg-white/10"
      }`}
    >
      {children}
    </button>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 py-3">
      <div className="font-mono text-2xl font-bold text-amber-300">{value}</div>
      <div className="mt-0.5 text-[10px] uppercase tracking-[0.25em] text-white/50">
        {label}
      </div>
    </div>
  );
}
