"use client";

import { Settings, Volume2, VolumeX } from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { SAVE_KEYS } from "@/lib/cloud-save";
import { ACH_IDS, CAMO_NAMES, unlockedCamos, unlockedWeapons, type CamoId } from "@/lib/game/meta";
import { getAmmo, HULLS, type AmmoKind, type HudState, type HullKind, type RunRecord } from "@/lib/game/types";
import { GunIcon, TankIcon, UiIcon } from "./icons";
import { GameButton, Overlay, SectionLabel, StageFrame, Tile, Title } from "./ui-kit";

// Главное меню: фон рисует движок (комната 1 и танк игрока крупным планом),
// поверх только название, одна большая кнопка и три маленькие. Корпус, расцветка и орудие в ангаре.

const HULL_KINDS = Object.keys(HULLS) as HullKind[];
const HULL_COLOR = "#ffd257";

function readRecord(): RunRecord | null {
  try {
    const raw = localStorage.getItem(SAVE_KEYS.record);
    return raw ? (JSON.parse(raw) as RunRecord) : null;
  } catch {
    return null;
  }
}

export const placeName = (location: number) => (location === 3 ? t("Порт") : location === 2 ? t("Промзона") : t("Арена"));

const MENU_SHADE =
  "linear-gradient(180deg, rgba(8,10,6,0.72), rgba(8,10,6,0) 38%, rgba(8,10,6,0) 62%, rgba(8,10,6,0.78)), radial-gradient(ellipse 46% 52% at 50% 48%, rgba(255,214,140,0.2), rgba(255,190,90,0.05) 60%, rgba(8,10,6,0.45) 100%)";

function Logo() {
  return (
    <h1 className="absolute inset-x-0 top-5 text-center font-black uppercase">
      <span className="text-stamp block pl-[0.42em] text-[26px] leading-8 tracking-[0.42em] text-[#f1ead2]">{t("Стальной")}</span>
      <span className="logo-steel block pl-[0.06em] text-[74px] leading-[70px] tracking-[0.06em]">{t("Рубеж")}</span>
    </h1>
  );
}

// пока площадка не ответила: название там же, где в меню; с началом боя гаснет
export function BootLogo({ hide, onHidden }: { hide: boolean; onHidden: () => void }) {
  return (
    <div className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${hide ? "opacity-0" : ""}`} onTransitionEnd={onHidden}>
      <StageFrame style={{ background: MENU_SHADE }}>
        <Logo />
      </StageFrame>
    </div>
  );
}

export function MenuScreen({
  hud,
  onStart,
  onHangar,
  onAchievements,
  onSettings,
  onMute,
}: {
  hud: HudState;
  onStart: () => void;
  onHangar: () => void;
  onAchievements: () => void;
  onSettings: () => void;
  onMute: () => void;
}) {
  const [record] = useState(readRecord);
  return (
    <StageFrame className="menu-in" style={{ background: MENU_SHADE }}>
      <Logo />

      <div className="pointer-events-auto absolute right-3 top-3 flex gap-2">
        <button type="button" onClick={onMute} className="btn h-10 w-10" aria-label={hud.muted ? t("Включить звук") : t("Выключить звук")}>
          {hud.muted ? <VolumeX className="h-5 w-5" strokeWidth={2.6} /> : <Volume2 className="h-5 w-5" strokeWidth={2.6} />}
        </button>
        <button type="button" onClick={onSettings} className="btn h-10 w-10" aria-label={t("Настройки")}>
          <Settings className="h-5 w-5" strokeWidth={2.6} />
        </button>
      </div>

      <div className="absolute inset-x-0 bottom-4 flex flex-col items-center">
        <div className="pointer-events-auto flex items-center gap-3">
          <GameButton onClick={onHangar} className="w-[224px] !py-2.5">
            <TankIcon hull={hud.hull} size={26} /> {t("Ангар")}
          </GameButton>
          <button type="button" onClick={onStart} className="btn btn-primary btn-go h-[72px] w-[270px] pb-1 text-[34px] leading-none" autoFocus>
            {t("В бой")}
          </button>
          <GameButton onClick={onAchievements} className="w-[224px] !px-2 !py-2.5">
            <UiIcon id="score" size={24} /> {t("Достижения")}{" "}
            <span className="tabular-nums text-[#ffd257]">{hud.meta.done.length}/{ACH_IDS.length}</span>
          </GameButton>
        </div>
        <p className="text-stamp mt-2 h-5 text-sm font-bold text-[#e6e2cd]">
          {record && t("Рекорд: {score} · {loc}, комната {wave}", { score: record.score, loc: placeName(record.location), wave: record.wave })}
        </p>
      </div>
    </StageFrame>
  );
}

// три корпуса плитками; compact: только картинка и имя (экран поражения)
export function HullPicker({ value, onPick, compact }: { value: HullKind; onPick: (k: HullKind) => void; compact?: boolean }) {
  return (
    <div className={`grid grid-cols-3 ${compact ? "gap-2" : "gap-3"}`}>
      {HULL_KINDS.map((k) => {
        const h = HULLS[k];
        const active = value === k;
        return (
          <button
            key={k}
            type="button"
            onClick={() => onPick(k)}
            aria-pressed={active}
            title={t(h.desc)}
            className={`plate flex items-center text-left hover:brightness-110 ${compact ? "justify-center gap-1.5 px-2 py-1" : "gap-2 p-2.5"}`}
            style={(active ? { "--edge-a": HULL_COLOR, "--edge-b": "#c97d10", "--fill-a": "#4d4524", "--fill-b": "#2b2714" } : {}) as CSSProperties}
          >
            <TankIcon hull={k} size={compact ? 34 : 76} />
            {compact ? (
              <span className={`text-sm font-black ${active ? "text-[#ffd257]" : "text-white/90"}`}>{t(h.name)}</span>
            ) : (
              <span className="min-w-0 flex-1">
                <span className={`block text-base font-black leading-tight ${active ? "text-[#ffd257]" : "text-white"}`}>{t(h.name)}</span>
                <span className="mt-0.5 block text-xs leading-[1.2] text-[#c6ccb8]">{t(h.desc)}</span>
                <span className="mt-1 flex flex-wrap gap-x-2.5 text-xs font-bold leading-[1.3] text-white/90">
                  <span>{t("броня {n}", { n: h.hp })}</span>
                  <span>{t("скорость {n}", { n: h.speed })}</span>
                  <span>{t("слотов {n}", { n: h.slots })}</span>
                </span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function HangarScreen({
  hud,
  onHull,
  onCamo,
  onGun,
  onStart,
  onClose,
}: {
  hud: HudState;
  onHull: (k: HullKind) => void;
  onCamo: (c: CamoId) => void;
  onGun: (w: AmmoKind | null) => void;
  onStart: () => void;
  onClose: () => void;
}) {
  const { meta } = hud;
  const guns: (AmmoKind | null)[] = [null, ...unlockedWeapons(meta)];
  return (
    <Overlay
      wide
      header={<Title>{t("Ангар")}</Title>}
      footer={
        <div className="flex gap-2">
          <GameButton onClick={onClose} className="w-[190px]">{t("Назад")}</GameButton>
          <GameButton primary onClick={onStart} className="flex-1 !text-xl">{t("В бой")}</GameButton>
        </div>
      }
    >
      <SectionLabel>{t("Корпус")}</SectionLabel>
      <div className="mt-1.5"><HullPicker value={hud.hull} onPick={onHull} /></div>
      <div className="mt-4 grid grid-cols-2 gap-6">
        <section>
          <SectionLabel>{t("Расцветка")}</SectionLabel>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {unlockedCamos(meta).map((c) => (
              <Chip key={c} active={meta.camo === c} onClick={() => onCamo(c)}>{t(CAMO_NAMES[c])}</Chip>
            ))}
          </div>
        </section>
        <section>
          <SectionLabel>{t("Орудие на старте")}</SectionLabel>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {guns.map((w) => {
              const kind = w ?? "ap";
              const active = (meta.start ?? "ap") === kind;
              const name = t(getAmmo(kind).name);
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => onGun(w)}
                  aria-pressed={active}
                  aria-label={name}
                  title={name}
                  className={`rounded-[6px] outline outline-2 ${active ? "outline-[#ffc93d]" : "opacity-70 outline-transparent hover:opacity-100"}`}
                >
                  <Tile size={46} color="#ffb52e"><GunIcon kind={kind} size={36} /></Tile>
                </button>
              );
            })}
          </div>
        </section>
      </div>
      <p className="mt-4 text-xs text-[#a9b296]">{t("Новые расцветки и орудия открывают достижения.")}</p>
    </Overlay>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-[5px] border-2 border-[#0d100a] px-3 py-1.5 text-xs font-bold ${active ? "bg-[#ffb52e] text-[#2a1a00]" : "bg-[#3d4535] text-white/85 hover:bg-[#4b5541]"}`}
    >
      {children}
    </button>
  );
}
