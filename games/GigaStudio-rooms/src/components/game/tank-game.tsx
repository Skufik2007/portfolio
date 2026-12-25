"use client";

import { GraduationCap, Play, Settings } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Engine } from "@/lib/game/engine";
import { langFromCode, setLang, t, type Lang } from "@/lib/i18n";
import { DebugPanel } from "./debug-panel";
import { Hud } from "./hud";
import { UiIcon } from "./icons";
import { BootLogo, HangarScreen, HullPicker, MenuScreen, placeName } from "./menu";
import { LegendaryScreen, ShopScreen, WorkshopScreen } from "./shop";
import { TouchControls } from "./touch-controls";
import { GameButton, hudScale, Kbd, Overlay, Title, UiScaleContext, useViewport } from "./ui-kit";
import { cloudSaved, initCloudSave, SAVE_KEYS } from "@/lib/cloud-save";
import {
  DEFAULT_LANG,
  getSdkLang,
  onRewardedAds,
  onSdkMute,
  onSdkPause,
  sdkGameplay,
  sdkGameReady,
  sdkHappyTime,
  showFullscreenAd,
  showRewardedAd,
} from "@/lib/platform";
import { ACH_DEFS, ACH_IDS, CAMO_NAMES, type AchId, type MetaState } from "@/lib/game/meta";
import {
  COMBO_DEFS,
  getAmmo,
  HULL_MOD_DEFS,
  LEGENDARY_DEFS,
  MOD_DEFS,
  type ComboDef,
  type HudState,
  type HullModId,
  type ModId,
  type RunStats,
} from "@/lib/game/types";

const INITIAL_HUD: HudState = {
  screen: "menu",
  tut: null,
  trained: false,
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
  offerBoss: true,
  catalyst: 0,
  banner: null,
  muted: false,
  run: { time: 0, dmg: {}, kills: {}, best: 0, bestTag: "other", taken: 0, bosses: [] },
  record: null,
  meta: { done: [], kills: 0, camo: "base", start: null, hull: "medium", tut: true },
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

// настройки игрока: хранятся в браузере между запусками
interface GameSettings {
  shake: number; // 0..1.5
  volume: number; // 0..1
  sfxVol: number; // 0..1, эффекты боя
  musicVol: number; // 0..1, музыка
  tankVol: number; // 0..1, двигатель и гусеницы
  alertVol: number; // 0..1, сигналы и тревога
  ui: number; // 0.8..1.3
  dmgNumbers: boolean;
  lang: "auto" | Lang; // auto: язык площадки (Яндекс: требование 2.14)
}
const DEFAULT_SETTINGS: GameSettings = { shake: 1, volume: 1, sfxVol: 1, musicVol: 0.2, tankVol: 0.35, alertVol: 1, ui: 1, dmgNumbers: true, lang: "auto" };
const SETTINGS_KEY = SAVE_KEYS.settings;

// сколько ждём язык и облако площадки перед меню или первым боем, мс: её скрипт бывает медленным, игрок ждать не должен
const BOOT_MS = 1500;
const within = (p: Promise<unknown>, ms: number) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, ms))]);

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
  const [booted, setBooted] = useState(false); // меню или первый бой уже показаны
  const [logoGone, setLogoGone] = useState(false); // название с экрана загрузки погасло
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [sdkLang, setSdkLang] = useState<Lang | null>(null); // язык платформы, если выбран «Авто»; пока она молчит, язык браузера
  const [rewardedAds, setRewardedAds] = useState(false); // площадка сейчас показывает рекламу за награду
  const [showSettings, setShowSettings] = useState(false);
  const [showAch, setShowAch] = useState(false);
  const [showHangar, setShowHangar] = useState(false);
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
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __engine?: Engine }).__engine = engine;
      // сценарий-тест боя с «Колоссом»: __colossusTest() в консоли
      void import("@/lib/game/colossus-scenario").then((m) => {
        (window as unknown as { __colossusTest?: () => unknown }).__colossusTest = () => m.runColossusScenario(engine);
      });
    }
    // площадка (Яндекс Игры, CrazyGames): язык и облачные сохранения.
    // После слияния с облаком настройки и прогресс перечитываются
    let platformLang = langFromCode(navigator.language);
    setSdkLang(platformLang);
    const langReady = getSdkLang().then((code) => {
      platformLang = langFromCode(code);
      setSdkLang(platformLang);
    });
    const cloudReady = initCloudSave(() => {
      const merged = loadSettings();
      engine.applySettings(merged);
      setSettings(merged);
      engine.reloadMeta();
    });
    // Новичок сразу попадает в бой с обучением на поле, остальные в меню с одной кнопкой.
    // Прежде чем считать игрока новичком, недолго ждём облако: прогресс может быть с другого устройства.
    // Опоздавший ответ ничего не портит: слияние не теряет прогресс ни с одной стороны
    let gone = false;
    void (async () => {
      await within(engine.meta.tut ? langReady : Promise.all([langReady, cloudReady]), BOOT_MS);
      if (gone) return;
      void sdkGameReady();
      setBooted(true);
      // комната по ссылке ?room=arena, moat, yard (и pit-2, moat-2, yard-2), boss-heli, boss-super, boss-citadel
      // или village, только в режиме разработки
      const sample = process.env.NODE_ENV !== "production" ? new URLSearchParams(location.search).get("room") : null;
      if (sample) {
        if (sample === "village") engine.dbgVillage();
        else engine.dbgArena(sample === "arena" ? "pit" : sample);
        return;
      }
      if (engine.meta.tut) return;
      const chosen = loadSettings().lang;
      setLang(chosen === "ru" || chosen === "en" ? chosen : platformLang);
      engine.start();
    })();
    const offPause = onSdkPause(
      () => engine.setExternalPause(true),
      () => engine.setExternalPause(false),
    );
    const offMute = onSdkMute((muted) => engine.siteMute(muted));
    const offRewarded = onRewardedAds(setRewardedAds);
    return () => {
      gone = true;
      offPause();
      offMute();
      offRewarded();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // плашки HUD над танком становятся прозрачными: танк не прячется под ними у края карты
  useEffect(() => {
    if (hud.screen !== "playing") return;
    const root = canvasRef.current?.parentElement;
    if (!root) return;
    let raf = 0;
    let at = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      // замер плашек заставляет браузер пересчитать страницу: восьми раз в секунду хватает
      if (now - at < 120) return;
      at = now;
      const engine = engineRef.current;
      const canvas = canvasRef.current;
      if (!engine || !canvas) return;
      const c = canvas.getBoundingClientRect();
      const ps = engine.playerScreen();
      const x = c.left + ps.x;
      const y = c.top + ps.y;
      root.querySelectorAll<HTMLElement>("[data-hud-fade]").forEach((el) => {
        const r = el.getBoundingClientRect();
        const over = r.width > 0 && x > r.left - ps.r && x < r.right + ps.r && y > r.top - ps.r && y < r.bottom + ps.r;
        el.style.opacity = over ? "0.25" : "";
      });
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      root.querySelectorAll<HTMLElement>("[data-hud-fade]").forEach((el) => (el.style.opacity = ""));
    };
  }, [hud.screen]);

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
  const view = useViewport();
  const uiScale = settings.ui * hudScale(view.w, view.h);
  // миникарта рисуется на холсте: ей нужен тот же масштаб, что и остальному HUD
  useEffect(() => {
    if (engineRef.current) engineRef.current.uiScale = uiScale;
  }, [uiScale]);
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
  // выход из магазина в бой: логическая пауза между волнами, здесь полноэкранная реклама
  const leaveShop = () => void runAd(() => showFullscreenAd(muteForAd), () => engineRef.current?.closeShop());
  const rewarded = (after: () => void) =>
    void runAd(
      () => showRewardedAd(muteForAd),
      (ok) => {
        if (ok) after();
        else setAdFailSeq((n) => n + 1);
      },
    );
  const reviveForAd = () => rewarded(() => engineRef.current?.revive());
  const doubleCashForAd = () => rewarded(() => engineRef.current?.doubleWaveCash());

  const startFight = () => {
    setShowHangar(false);
    engineRef.current?.start();
  };
  const playing = hud.screen === "playing";
  const canRevive = hud.reviveReady && rewardedAds;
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
          hint={hud.tut && !hud.tut.ok ? hud.tut.step : null}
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

      <UiScaleContext.Provider value={settings.ui}>
      {hud.screen === "shop" && (
        <ShopScreen
          hud={hud}
          adBusy={adBusy}
          rewardedAds={rewardedAds}
          actions={{
            buy: (id, replace) => engineRef.current?.buyUpgrade(id, replace),
            reroll: () => engineRef.current?.rerollShop(),
            leave: leaveShop,
            doubleCash: doubleCashForAd,
            setT2Mod: (id) => engineRef.current?.setT2Mod(id),
            setMineMod: (id) => engineRef.current?.setMineMod(id),
            setDrone: (i, patch) => engineRef.current?.setDrone(i, patch),
          }}
        />
      )}

      {hud.screen === "legendary" && hud.legendaryOffer && (
        <LegendaryScreen offer={hud.legendaryOffer} boss={hud.offerBoss} onPick={(id) => engineRef.current?.chooseLegendary(id)} />
      )}

      {hud.screen === "workshop" && (
        <WorkshopScreen mk3={hud.mk2} onPick={(k) => (hud.mk2 ? engineRef.current?.chooseMk3(k) : engineRef.current?.chooseMk2(k))} />
      )}

      {sdkLang && !logoGone && <BootLogo hide={booted} onHidden={() => setLogoGone(true)} />}
      {hud.screen === "menu" && booted && !showHangar && (
        <MenuScreen
          hud={hud}
          onStart={startFight}
          onHangar={() => setShowHangar(true)}
          onAchievements={() => setShowAch(true)}
          onSettings={() => setShowSettings(true)}
          onMute={() => engineRef.current?.toggleMute()}
        />
      )}
      {hud.screen === "menu" && showHangar && (
        <HangarScreen
          hud={hud}
          onHull={(k) => engineRef.current?.setHull(k)}
          onCamo={(c) => engineRef.current?.setCamo(c)}
          onGun={(w) => engineRef.current?.setStartWeapon(w)}
          onStart={startFight}
          onClose={() => setShowHangar(false)}
        />
      )}

      {hud.screen === "paused" && (
        <Overlay header={<Title>{t("Пауза")}</Title>}>
          <p className="text-center text-sm text-[#c6ccb8]">{t("Волна {wave} · счёт {score}", { wave: hud.wave, score: hud.score })}</p>
          {!isTouch && <Controls emp={hud.emp.owned} />}
          <div className="mt-4 space-y-2 pb-3">
            <GameButton primary className="w-full !text-base" onClick={() => engineRef.current?.resume()}>
              <Play className="h-4 w-4" fill="currentColor" /> {t("Продолжить")}
            </GameButton>
            <div className="flex gap-2">
              <GameButton className="flex-1" onClick={() => engineRef.current?.start(hud.hull)}>{t("Заново")}</GameButton>
              <GameButton className="flex-1" onClick={() => engineRef.current?.toMenu()}>{t("В меню")}</GameButton>
            </div>
            <GameButton className="w-full" onClick={() => setShowSettings(true)}>
              <Settings className="h-4 w-4" strokeWidth={2.6} /> {t("Настройки")}
            </GameButton>
          </div>
        </Overlay>
      )}

      {hud.screen === "gameover" && (
        <Overlay
          header={
            <>
              <Title color="#ff7a63">{t("Машина уничтожена")}</Title>
              {record && (
                <p className={`text-center text-sm ${record.isNew ? "font-black text-[#ffd257]" : "text-[#c6ccb8]"}`}>
                  {record.isNew
                    ? t("Новый рекорд!")
                    : t("Рекорд: {score} · {loc}, комната {wave}", { score: record.prev?.score ?? 0, loc: placeName(record.prev?.location ?? 1), wave: record.prev?.wave ?? 0 })}
                </p>
              )}
            </>
          }
          footer={
            <div className="space-y-2">
              <HullPicker compact value={hud.hull} onPick={(k) => engineRef.current?.setHull(k)} />
              {canRevive && (
                <GameButton primary className="w-full" onClick={reviveForAd} disabled={adBusy}>{t("Вернуться в бой за рекламу")}</GameButton>
              )}
              <div className="flex gap-2">
                <GameButton primary={!canRevive} className="flex-[2]" onClick={() => engineRef.current?.start(hud.hull)} disabled={adBusy}>{t("Ещё раз")}</GameButton>
                <GameButton className="flex-1" onClick={() => engineRef.current?.toMenu()} disabled={adBusy}>{t("В меню")}</GameButton>
              </div>
            </div>
          }
        >
          <div className="grid grid-cols-4 gap-2 text-center">
            <Stat label={t("Счёт")} value={hud.score} />
            <Stat label={hud.location === 3 ? t("Порт") : hud.location === 2 ? t("Промзона") : t("Волна")} value={hud.wave} />
            <Stat label={t("Цели")} value={hud.kills} />
            <Stat label={t("Время")} value={fmtTime(hud.run.time)} />
          </div>
          <RunSummary run={hud.run} legendaries={hud.legendaries.map((id) => t(LEGENDARY_DEFS[id].name))} />
        </Overlay>
      )}

      {hud.screen === "victory" && (
        <Overlay
          header={
            <>
              <Title color="#ffd257">{t("Победа")}</Title>
              <p className="text-center text-sm text-white/90">{t("Порт взят, «Колосс» повержен")}</p>
              {record && (
                <p className={`text-center text-sm ${record.isNew ? "font-black text-[#ffd257]" : "text-[#c6ccb8]"}`}>
                  {record.isNew ? t("Новый рекорд!") : t("Рекорд: {score}", { score: record.prev?.score ?? 0 })}
                </p>
              )}
            </>
          }
          footer={
            <div className="flex gap-2">
              <GameButton primary className="flex-[2]" onClick={() => engineRef.current?.start(hud.hull)}>{t("Новый забег")}</GameButton>
              <GameButton className="flex-1" onClick={() => engineRef.current?.toMenu()}>{t("В меню")}</GameButton>
            </div>
          }
        >
          <div className="grid grid-cols-4 gap-2 text-center">
            <Stat label={t("Счёт")} value={hud.score} />
            <Stat label={t("Порт")} value={hud.wave} />
            <Stat label={t("Цели")} value={hud.kills} />
            <Stat label={t("Время")} value={fmtTime(hud.run.time)} />
          </div>
          <RunSummary run={hud.run} legendaries={hud.legendaries.map((id) => t(LEGENDARY_DEFS[id].name))} />
        </Overlay>
      )}

      {showAch && hud.screen === "menu" && <AchPanel meta={hud.meta} onClose={() => setShowAch(false)} />}
      {showSettings && (hud.screen === "menu" || hud.screen === "paused") && (
        <SettingsPanel
          value={settings}
          onChange={changeSettings}
          onClose={() => setShowSettings(false)}
          onTraining={
            hud.screen === "menu"
              ? () => {
                  setShowSettings(false);
                  engineRef.current?.start(undefined, true);
                }
              : undefined
          }
        />
      )}
      </UiScaleContext.Provider>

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
          <Hud
            hud={hud}
            isTouch={isTouch}
            compact={compact}
            onMute={() => engineRef.current?.toggleMute()}
            onPause={() => engineRef.current?.pause()}
            onSkipTutorial={() => engineRef.current?.finishTutorial()}
          />

          {/* Большой босс: имя внизу на выезде, полоса брони в Hud */}
          {hud.boss?.title && (
            <div className="pointer-events-none absolute inset-x-0 bottom-[20%] flex justify-center [animation:banner-pop_3s_ease_forwards]">
              <div className="text-center">
                <div className="text-6xl font-black uppercase tracking-[0.25em] text-red-500 drop-shadow-[0_3px_14px_rgba(0,0,0,0.95)]">
                  {hud.boss.name}
                </div>
                <div className="mt-2 text-sm uppercase tracking-[0.4em] text-white/75">{hud.boss.sub}</div>
              </div>
            </div>
          )}
          {/* Баннер волны */}
          {hud.banner && (
            <div
              key={hud.banner.id}
              className={`pointer-events-none absolute inset-x-0 flex justify-center [animation:banner-pop_2.6s_ease_forwards] ${hud.boss?.bar ? "top-[27%]" : "top-[17%]"}`}
            >
              <div className="text-center">
                <div className="text-4xl font-black uppercase tracking-[0.18em] text-amber-300 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                  {hud.banner.title}
                </div>
                <div className="text-stamp mt-1 text-sm font-bold uppercase tracking-[0.14em] text-white/90">
                  {hud.banner.sub}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {synergy && (
        <div key={synergy.seq} className="pointer-events-none absolute inset-0 z-50">
          <div className="absolute inset-x-0 top-[24%] flex flex-col items-center gap-2 [animation:synergy-pop_4.5s_ease_forwards]">
            {synergy.ids.map((id) => {
              const def = COMBO_DEFS[id];
              return (
                <div
                  key={id}
                  className="plate px-8 py-2.5 text-center"
                  style={{ "--edge-a": def.color, "--edge-b": def.color } as React.CSSProperties}
                >
                  <div className="text-sm font-bold text-[#c6ccb8]">
                    {t("Синергия")}
                  </div>
                  <div
                    className="mt-0.5 text-2xl font-black uppercase tracking-[0.1em]"
                    style={{ color: def.color }}
                  >
                    {t(def.name)}
                  </div>
                  <div className="mt-0.5 text-sm text-white/85">{partNames(def)}</div>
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
                <span className="text-[#a9b296]"> · </span>
                {t(COMBO_DEFS[id].desc)}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* админ-меню (F2): в разработке и в сборке с NEXT_PUBLIC_ADMIN=1, в сборки для площадок не попадает */}
      {(process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_ADMIN === "1") && <DebugPanel engineRef={engineRef} hud={hud} />}

      {ach && (
        <div key={ach.seq} className={`pointer-events-none absolute z-50 flex [animation:hint-rise_4s_ease_forwards] ${playing ? "left-4 top-[214px]" : "inset-x-0 top-0 justify-center"}`}>
          <div className={`plate px-5 text-center ${playing ? "py-2" : "flex items-baseline gap-2 py-0.5"}`} style={{ "--edge-a": "#ffd257", "--edge-b": "#c97d10" } as React.CSSProperties}>
            <div className="text-sm font-bold text-[#c6ccb8]">{t("Достижение")}</div>
            <div className="text-stamp text-lg font-black leading-6 text-[#ffd257]">{t(ACH_DEFS[ach.id].name)}</div>
            <div className="text-sm text-white/85">{rewardText(ach.id)}</div>
          </div>
        </div>
      )}

      {adFail && (
        <div key={adFailSeq} className="pointer-events-none absolute inset-x-0 top-16 z-50 flex justify-center">
          <div className="plate px-5 py-2 text-sm font-bold text-white/90">{t("Реклама сейчас недоступна, попробуйте позже")}</div>
        </div>
      )}

      {needRotate && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-[#0c0f0a] p-8 text-center">
          <div className="h-16 w-10 rotate-90 rounded-lg border-2 border-amber-300/80" />
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-white/80">{t("Поверните устройство горизонтально")}</p>
        </div>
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
    <div className="mt-3 space-y-3 text-sm">
      {run.bosses.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs font-bold text-[#a9b296]">{t("Боссы")}</div>
          <div className="flex flex-wrap gap-1.5">
            {run.bosses.map((b, i) => (
              <span key={i} className="flex items-center gap-1.5 rounded-[5px] border-2 border-[#0d100a] bg-[#4a211b] px-2 py-0.5 text-xs font-bold text-[#ffc4b5]">
                <UiIcon id="skull" size={16} /> {t(b)}
              </span>
            ))}
          </div>
        </div>
      )}
      {rows.length > 0 && (
        <div>
          <div className="mb-1.5 flex justify-between text-xs font-bold text-[#a9b296]">
            <span>{t("Урон")}</span>
            <span>{t("убийства")}</span>
          </div>
          <div className="space-y-1.5">
            {rows.map(([tag, v]) => (
              <div key={tag}>
                <div className="flex items-center justify-between text-xs text-white/80">
                  <span>{srcName(tag)}</span>
                  <span className="font-mono">
                    {Math.round(v)} <span className="text-[#a9b296]">· {Math.round((v / total) * 100)}%</span>
                    <span className="ml-3 inline-block w-8 text-right text-amber-300">{run.kills[tag] ?? 0}</span>
                  </span>
                </div>
                <div className="mt-0.5 h-1.5 overflow-hidden rounded-[2px] bg-black/60">
                  <div className="h-full bg-[#f3a92a]" style={{ width: `${(v / total) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-[5px] border-2 border-[#0d100a] bg-[#171b13] px-3 py-1.5">
          <div className="text-[#a9b296]">{t("Лучший удар")}</div>
          <div className="mt-0.5 font-mono text-amber-300">
            {Math.round(run.best)} <span className="text-[#a9b296]">{run.best > 0 ? srcName(run.bestTag) : ""}</span>
          </div>
        </div>
        <div className="rounded-[5px] border-2 border-[#0d100a] bg-[#171b13] px-3 py-1.5">
          <div className="text-[#a9b296]">{t("Получено урона")}</div>
          <div className="mt-0.5 font-mono text-red-300">{Math.round(run.taken)}</div>
        </div>
      </div>
      {legendaries.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs font-bold text-[#a9b296]">{t("Легендарки")}</div>
          <div className="flex flex-wrap gap-1.5">
            {legendaries.map((n) => (
              <span key={n} className="rounded-[5px] border-2 border-[#0d100a] bg-[#4d4524] px-2 py-0.5 text-xs font-bold text-[#ffd257]">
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

// управление на экране паузы: в меню и в бою его больше не перечисляем
function Controls({ emp }: { emp: boolean }) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1.5 text-[13px] text-white/90">
      <span><Kbd>W</Kbd> <Kbd>A</Kbd> <Kbd>S</Kbd> <Kbd>D</Kbd> {t("— корпус")}</span>
      <span>{t("Мышь — башня")}</span>
      <span>{t("ЛКМ — огонь")}</span>
      <span><Kbd>Shift</Kbd> {t("— рывок")}</span>
      {emp && <span><Kbd>E</Kbd> {t("— ЭМИ")}</span>}
      <span><Kbd>P</Kbd> {t("— пауза")}</span>
      <span><Kbd>M</Kbd> {t("— звук")}</span>
    </div>
  );
}

function AchPanel({ meta, onClose }: { meta: MetaState; onClose: () => void }) {
  return (
    <Overlay
      header={
        <>
          <Title>{t("Достижения")}</Title>
          <p className="text-center text-xs font-bold text-[#a9b296]">
            {t("Открыто {done} из {total} · убийств за все забеги: {kills}", { done: meta.done.length, total: ACH_IDS.length, kills: meta.kills })}
          </p>
        </>
      }
      footer={<GameButton primary className="w-full" onClick={onClose}>{t("Готово")}</GameButton>}
    >
      <div className="space-y-1.5">
        {ACH_IDS.map((id) => {
          const done = meta.done.includes(id);
          return (
            <div
              key={id}
              className={`flex items-center gap-3 rounded-[5px] border-2 border-[#0d100a] px-2.5 py-1.5 ${done ? "bg-[#4d4524]" : "bg-[#171b13]"}`}
            >
              <span className={done ? "" : "opacity-30 grayscale"}><UiIcon id="score" size={26} /></span>
              <div className="min-w-0 flex-1">
                <div className={`text-sm font-bold ${done ? "text-amber-200" : "text-white/80"}`}>{t(ACH_DEFS[id].name)}</div>
                <div className="text-xs text-[#c6ccb8]">{t(ACH_DEFS[id].desc)}</div>
              </div>
              <div className={`max-w-[42%] text-right text-xs ${done ? "text-amber-300" : "text-[#a9b296]"}`}>{rewardText(id)}</div>
            </div>
          );
        })}
      </div>
    </Overlay>
  );
}

function SettingsPanel({
  value,
  onChange,
  onClose,
  onTraining,
}: {
  value: GameSettings;
  onChange: (patch: Partial<GameSettings>) => void;
  onClose: () => void;
  onTraining?: () => void; // пройти обучение ещё раз, только из меню
}) {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <Overlay
      header={<Title>{t("Настройки")}</Title>}
      footer={
        <div className="flex gap-2">
          <GameButton onClick={() => onChange(DEFAULT_SETTINGS)}>{t("Сбросить")}</GameButton>
          {onTraining && (
            <GameButton onClick={onTraining}>
              <GraduationCap className="h-4 w-4" strokeWidth={2.6} /> {t("Обучение")}
            </GameButton>
          )}
          <GameButton primary className="flex-1" onClick={onClose}>{t("Готово")}</GameButton>
        </div>
      }
    >
      <div className="space-y-2.5">
        <SettingSlider label={t("Тряска экрана")} value={value.shake} min={0} max={1.5} step={0.05} text={pct(value.shake)} onChange={(v) => onChange({ shake: v })} />
        <SettingSlider label={t("Громкость")} value={value.volume} min={0} max={1} step={0.05} text={pct(value.volume)} onChange={(v) => onChange({ volume: v })} />
        <SettingSlider label={t("Музыка")} value={value.musicVol} min={0} max={1} step={0.05} text={pct(value.musicVol)} onChange={(v) => onChange({ musicVol: v })} />
        <SettingSlider label={t("Эффекты боя")} value={value.sfxVol} min={0} max={1} step={0.05} text={pct(value.sfxVol)} onChange={(v) => onChange({ sfxVol: v })} />
        <SettingSlider label={t("Двигатель танка")} value={value.tankVol} min={0} max={1} step={0.05} text={pct(value.tankVol)} onChange={(v) => onChange({ tankVol: v })} />
        <SettingSlider label={t("Сигналы и тревога")} value={value.alertVol} min={0} max={1} step={0.05} text={pct(value.alertVol)} onChange={(v) => onChange({ alertVol: v })} />
        <SettingSlider label={t("Масштаб интерфейса")} value={value.ui} min={0.8} max={1.3} step={0.05} text={pct(value.ui)} onChange={(v) => onChange({ ui: v })} />
        <label className="flex cursor-pointer items-center justify-between text-sm font-bold text-white/90">
          <span>{t("Цифры урона")}</span>
          <input
            type="checkbox"
            checked={value.dmgNumbers}
            onChange={(e) => onChange({ dmgNumbers: e.target.checked })}
            className="h-5 w-5 accent-amber-400"
          />
        </label>
        <div className="flex items-center justify-between text-sm font-bold text-white/90">
          <span>{t("Язык")}</span>
          <div className="flex gap-1">
            {(["auto", "ru", "en"] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => onChange({ lang: l })}
                className={`rounded-[5px] border-2 border-[#0d100a] px-3 py-1 text-xs font-black uppercase ${
                  value.lang === l ? "bg-[#ffb52e] text-[#2a1a00]" : "bg-[#3d4535] text-white/85 hover:bg-[#4b5541]"
                }`}
              >
                {l === "auto" ? t("Авто") : l}
              </button>
            ))}
          </div>
        </div>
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
    <label className="flex items-center gap-3 text-sm font-bold text-white/90">
      <span className="w-44 shrink-0">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="min-w-0 flex-1 accent-amber-400"
      />
      <span className="w-12 text-right tabular-nums text-[#ffd257]">{text}</span>
    </label>
  );
}

// «Электро + Крио» из частей синергии
function partNames(def: ComboDef): string {
  return def.parts
    .map((p) => (p in MOD_DEFS ? t(MOD_DEFS[p as ModId].name) : t(HULL_MOD_DEFS[p as HullModId].name)))
    .join(" + ");
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="tile flex-col py-2" style={{ "--c": "#c98a1e" } as React.CSSProperties}>
      <div className="text-2xl font-black leading-7 tabular-nums text-[#ffd257]">{value}</div>
      <div className="text-xs font-bold text-[#c6ccb8]">{label}</div>
    </div>
  );
}
