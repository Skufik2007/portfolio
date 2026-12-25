"use client";

import { Pause, Volume2, VolumeX } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { t } from "@/lib/i18n";
import { AMMO, COMBO_DEFS, getAmmo, HULL_MOD_DEFS, LEGENDARY_DEFS, MOD_DEFS, type HudState } from "@/lib/game/types";
import { GunIcon, ItemIcon, LegendaryIcon, UiIcon } from "./icons";
import { TutorialPlate } from "./tutorial-plate";
import { Kbd, SegBar, Tile } from "./ui-kit";

// Боевой HUD. Рисуется под 1280×720, самый мелкий текст 14px (см. hudScale).
// Плашки с data-hud-fade становятся прозрачными, когда под ними танк игрока.

const ROOMS = 15; // комнат на этаже, босс каждые пять

export function Hud({
  hud,
  isTouch,
  compact,
  onMute,
  onPause,
  onSkipTutorial,
}: {
  hud: HudState;
  isTouch: boolean;
  compact: boolean;
  onMute: () => void;
  onPause: () => void;
  onSkipTutorial: () => void;
}) {
  // подсказка управления нужна только в начале забега
  const hints = !isTouch && hud.location === 1 && hud.wave === 1 && hud.run.time < 16 && !hud.trained;
  const { tut } = hud;
  return (
    <>
      {tut ? (
        <TutorialPlate tut={tut} isTouch={isTouch} onSkip={onSkipTutorial} />
      ) : (
        <>
          <div data-hud-fade className="pointer-events-none absolute left-4 top-4 w-[272px] transition-opacity duration-200">
            <ArmorPlate hud={hud} />
            <StatusRow hud={hud} />
          </div>
          <div data-hud-fade className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 transition-opacity duration-200">
            <FloorPlate hud={hud} />
          </div>
        </>
      )}

      <div className="absolute right-4 top-4 flex gap-2">
        <button type="button" onClick={onMute} className="btn h-10 w-10" aria-label={hud.muted ? t("Включить звук") : t("Выключить звук")}>
          {hud.muted ? <VolumeX className="h-5 w-5" strokeWidth={2.6} /> : <Volume2 className="h-5 w-5" strokeWidth={2.6} />}
        </button>
        <button type="button" onClick={onPause} className="btn h-10 w-10" aria-label={t("Пауза")}>
          <Pause className="h-5 w-5" fill="currentColor" strokeWidth={1} />
        </button>
      </div>

      {hud.boss?.bar && <BossBar boss={hud.boss} />}

      <div data-hud-fade className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 transition-opacity duration-200">
        <ActionBar hud={hud} isTouch={isTouch} />
      </div>

      {!compact && !tut && (
        <div data-hud-fade className="pointer-events-none absolute bottom-4 left-4 transition-opacity duration-200">
          {hints && <Hints />}
          <BuildPlate hud={hud} />
        </div>
      )}

      {!compact && hud.combos.length > 0 && (
        <div data-hud-fade className="pointer-events-none absolute bottom-4 right-4 flex max-w-[230px] flex-col items-end gap-1 transition-opacity duration-200">
          {hud.combos.slice(0, 6).map((id) => (
            <div key={id} className="plate px-2.5 py-0.5 text-sm font-bold" style={{ color: COMBO_DEFS[id].color, "--cut": "6px" } as CSSProperties}>
              {t(COMBO_DEFS[id].name)}
            </div>
          ))}
          {hud.combos.length > 6 && <div className="text-stamp pr-1 text-sm font-bold text-white/80">+{hud.combos.length - 6}</div>}
        </div>
      )}
    </>
  );
}

function ArmorPlate({ hud }: { hud: HudState }) {
  const k = hud.hp / hud.maxHp;
  const color = k > 0.55 ? "#58c45e" : k > 0.25 ? "#f5a623" : "#e8412f";
  return (
    <div className="plate px-3 pb-2.5 pt-2">
      <div className="flex items-center gap-2">
        <UiIcon id="armor" size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex items-end justify-between">
            <span className="text-stamp text-2xl font-black leading-6 tabular-nums">
              {Math.round(hud.hp)}
              <span className="text-sm font-bold text-white/65"> / {hud.maxHp}</span>
            </span>
            {hud.shield.owned && (
              <span className="flex items-center gap-[3px] pb-0.5">
                {Array.from({ length: hud.shield.max }).map((_, i) => (
                  <span key={i} className={`h-3 w-2 -skew-x-12 rounded-[1px] border border-[#0d100a] ${i < hud.shield.charges ? "bg-sky-300" : "bg-white/15"}`} />
                ))}
                {hud.shield.broken && <span className="ml-1 text-sm font-bold tabular-nums text-sky-200">{Math.ceil(hud.shield.cd)}</span>}
              </span>
            )}
          </div>
          <div className="mt-1">
            <SegBar frac={k} color={color} cuts={Math.round(hud.maxHp / 20)} height={16} flash />
          </div>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="tile h-6 w-11 shrink-0 text-sm font-black text-sky-100" style={{ "--c": "#5fb4e8" } as CSSProperties}>
          {hud.level}
        </span>
        <SegBar frac={hud.xpNext ? hud.xp / hud.xpNext : 1} color="#5fb4e8" height={10} />
        {!hud.xpNext && <span className="text-sm font-black text-sky-200">{t("МАКС")}</span>}
      </div>
      <div className="mt-2 flex items-center justify-between text-base font-black tabular-nums">
        <span className="text-stamp flex items-center gap-1.5 text-xl text-[#ffd257]">
          <UiIcon id="coin" size={26} />
          {hud.money}
        </span>
        <span className="flex items-center gap-1 text-white/90">
          <UiIcon id="skull" size={20} />
          {hud.kills}
        </span>
        <span className="flex items-center gap-1 text-white/90">
          <UiIcon id="score" size={20} />
          {hud.score}
        </span>
      </div>
    </div>
  );
}

// модули корпуса с собственной готовностью: ячейка заполняется снизу вверх
function StatusRow({ hud }: { hud: HudState }) {
  const rows: { id: "aps" | "capacitor" | "stealth" | "emergency"; frac: number; text: string }[] = [];
  if (hud.aps.owned) rows.push({ id: "aps", frac: hud.aps.cd <= 0 ? 1 : 1 - hud.aps.cd / hud.aps.cdMax, text: hud.aps.cd > 0 ? `${Math.ceil(hud.aps.cd)}` : "" });
  if (hud.capacitor.owned) rows.push({ id: "capacitor", frac: hud.capacitor.charge, text: `${Math.round(hud.capacitor.charge * 100)}` });
  if (hud.stealth.owned) rows.push({ id: "stealth", frac: hud.stealth.on ? 1 : hud.stealth.charge, text: "" });
  if (hud.emergency.owned) rows.push({ id: "emergency", frac: hud.emergency.left > 0 ? 1 : 0, text: hud.emergency.left > 1 ? `×${hud.emergency.left}` : "" });
  if (!rows.length) return null;
  return (
    <div className="mt-2 flex gap-1.5">
      {rows.map((r) => (
        <Charge key={r.id} size={44} frac={r.frac} color={HULL_MOD_DEFS[r.id].color} text={r.text}>
          <ItemIcon id={r.id} size={32} />
        </Charge>
      ))}
    </div>
  );
}

// ячейка с зарядкой: пока не готово, верх затемнён; готовая светится рамкой
function Charge({ size, frac, color, text, children }: { size: number; frac: number; color: string; text?: string; children: ReactNode }) {
  const f = Math.max(0, Math.min(1, frac));
  const ready = f >= 0.999;
  return (
    <div
      className="tile"
      style={{ width: size, height: size, "--c": ready ? color : "#6c7560", boxShadow: ready ? `0 0 9px ${color}77, inset 0 2px 5px rgba(0,0,0,0.6)` : undefined } as CSSProperties}
    >
      {children}
      <div className="absolute inset-x-0 top-0 bg-black/65" style={{ height: `${(1 - f) * 100}%` }} />
      {text && <span className="text-stamp absolute bottom-0 right-1 text-sm font-black tabular-nums text-white">{text}</span>}
    </div>
  );
}

function FloorPlate({ hud }: { hud: HudState }) {
  const name = hud.location === 3 ? t("Порт") : hud.location === 2 ? t("Промзона") : t("Арена");
  return (
    <div className="plate px-4 pb-2 pt-1.5">
      <div className="flex items-center justify-between gap-6">
        <span className="text-stamp text-base font-black uppercase leading-5 tracking-[0.06em] text-[#ffe2a0]">
          {name} <span className="tabular-nums text-white">{hud.wave}/{ROOMS}</span>
        </span>
        <span className="text-stamp flex items-center gap-1 text-lg font-black leading-5 tabular-nums" aria-label={t("врагов: {n}", { n: hud.enemiesLeft })}>
          <UiIcon id="enemy" size={22} />
          {hud.enemiesLeft}
        </span>
      </div>
      <div className="mt-1 flex h-[22px] items-center gap-[3px]">
        {Array.from({ length: ROOMS }).map((_, i) => {
          const n = i + 1;
          const now = n === hud.wave;
          const done = n < hud.wave;
          if (n % 5 === 0) {
            return (
              <span key={n} className={`flex h-[22px] w-[22px] items-center justify-center rounded border-2 border-[#0d100a] ${now ? "bg-[#e8412f]" : done ? "bg-[#c98a1e]" : "bg-[#3a4033]"}`}>
                <UiIcon id="skull" size={16} />
              </span>
            );
          }
          return <span key={n} className={`h-[10px] w-[13px] rounded-[2px] border border-[#0d100a] ${now ? "bg-white" : done ? "bg-[#f3a92a]" : "bg-[#4a5240]"}`} />;
        })}
      </div>
    </div>
  );
}

function BossBar({ boss }: { boss: NonNullable<HudState["boss"]> }) {
  const tag = boss.tag ?? (boss.phase === 3 ? t("реактор вразнос") : boss.phase === 2 ? t("ярость") : "");
  return (
    <div className="pointer-events-none absolute left-1/2 top-[86px] w-[min(600px,calc(100%-600px))] min-w-[340px] -translate-x-1/2">
      <div className="plate flex items-center gap-2.5 px-3 pb-2 pt-1.5" style={{ "--edge-a": "#c4604f", "--edge-b": "#54231c", "--fill-a": "#3a211d", "--fill-b": "#211411" } as CSSProperties}>
        <UiIcon id="skull" size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-stamp truncate text-base font-black uppercase leading-5 tracking-[0.05em]">{boss.name}</span>
            <span className="truncate text-sm font-bold uppercase text-[#ffb27a]">{tag}</span>
          </div>
          <div className="mt-1">
            <SegBar frac={boss.hp / boss.maxHp} color={boss.phase >= 2 ? "#ff8126" : "#dc3726"} cuts={10} height={16} flash />
          </div>
        </div>
      </div>
    </div>
  );
}

function ActionBar({ hud, isTouch }: { hud: HudState; isTouch: boolean }) {
  // у танка один ствол, в бою он не переключается
  const gun = hud.owned[0];
  return (
    <div className="flex items-end gap-2">
      <div className="flex flex-col items-center" role="img" aria-label={t(getAmmo(gun).name)}>
        <Charge size={68} frac={hud.reload} color={AMMO.find((a) => a.kind === gun)?.color ?? "#ffb52e"}>
          <GunIcon kind={gun} size={54} />
          {hud.heat.on && (
            <span className="absolute inset-x-1 bottom-1 z-10 h-[7px] overflow-hidden rounded-sm border border-[#0d100a] bg-black/70">
              <span className={`block h-full ${hud.heat.over ? "bg-red-500" : "bg-orange-400"}`} style={{ width: `${hud.heat.frac * 100}%` }} />
            </span>
          )}
        </Charge>
        {!isTouch && <span className="mt-1 flex h-5 items-center text-sm"><Kbd>{t("ЛКМ")}</Kbd></span>}
      </div>
      {!isTouch && (
        <div className="flex flex-col items-center">
          <Charge size={56} frac={hud.dash.charges > 0 ? 1 : 1 - hud.dash.cd / hud.dash.cdMax} color="#ffc93d" text={hud.dash.maxCharges > 1 ? `×${hud.dash.charges}` : ""}>
            <UiIcon id="dash" size={42} />
          </Charge>
          <span className="mt-1 flex h-5 items-center text-sm"><Kbd>Shift</Kbd></span>
        </div>
      )}
      {!isTouch && hud.emp.owned && (
        <div className="flex flex-col items-center">
          <Charge size={56} frac={hud.emp.cd <= 0 ? 1 : 1 - hud.emp.cd / hud.emp.cdMax} color={HULL_MOD_DEFS.emp.color} text={hud.emp.cd > 0 ? `${Math.ceil(hud.emp.cd)}` : ""}>
            <ItemIcon id="emp" size={42} />
          </Charge>
          <span className="mt-1 flex h-5 items-center text-sm"><Kbd>E</Kbd></span>
        </div>
      )}
    </div>
  );
}

function BuildPlate({ hud }: { hud: HudState }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      {hud.legendaries.length > 0 && (
        <div className="flex gap-1.5">
          {hud.legendaries.map((id) => (
            <Tile key={id} size={42} color={LEGENDARY_DEFS[id].color} title={t(LEGENDARY_DEFS[id].name)}>
              <LegendaryIcon id={id} size={32} />
            </Tile>
          ))}
        </div>
      )}
      <div className="plate flex flex-col gap-1.5 p-2">
        <div className="flex gap-1.5">
          {Array.from({ length: hud.modSlots }).map((_, i) => {
            const m = hud.mods[i];
            return (
              <Tile key={i} size={42} color={m && MOD_DEFS[m.id].color} level={m?.level} maxLevel={m && MOD_DEFS[m.id].maxLevel}>
                {m && <ItemIcon id={m.id} size={31} />}
              </Tile>
            );
          })}
        </div>
        <div className="flex gap-1.5">
          {Array.from({ length: hud.hullSlots }).map((_, i) => {
            const m = hud.hullMods[i];
            return (
              <Tile key={i} size={34} color={m && HULL_MOD_DEFS[m.id].color} level={m?.level} maxLevel={m && HULL_MOD_DEFS[m.id].maxLevel}>
                {m && <ItemIcon id={m.id} size={25} />}
              </Tile>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Hints() {
  return (
    <div className="text-stamp mb-3 space-y-1 text-sm font-bold text-white/95">
      <div><Kbd>W</Kbd> <Kbd>A</Kbd> <Kbd>S</Kbd> <Kbd>D</Kbd> {t("— корпус")}</div>
      <div>{t("Мышь — башня")} · {t("ЛКМ — огонь")}</div>
      <div><Kbd>Shift</Kbd> {t("— рывок")} · <Kbd>P</Kbd> {t("— пауза")}</div>
    </div>
  );
}
