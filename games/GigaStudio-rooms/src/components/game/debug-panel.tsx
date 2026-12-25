"use client";

import { useEffect, useState, type RefObject } from "react";
import type { Engine } from "@/lib/game/engine";
import {
  HULL_MOD_DEFS,
  HULL_MOD_IDS,
  HULLS,
  LEGENDARY_DEFS,
  LEGENDARY_IDS,
  EPIC_IDS,
  MOD_DEFS,
  MOD_IDS,
  UPGRADE_DEFS,
  type HudState,
  type StatId,
  type WeaponId,
} from "@/lib/game/types";

const WEAPONS = (Object.keys(UPGRADE_DEFS) as (keyof typeof UPGRADE_DEFS)[]).filter(
  (id) => UPGRADE_DEFS[id].weapon,
) as WeaponId[];
const STATS: StatId[] = ["armor", "reload", "damage", "range", "bulletspeed", "vitality"];

const FLOORS = [
  [1, "Арена"],
  [2, "Промзона"],
  [3, "Порт"],
] as const;
const BOSSES: Record<number, Record<number, string>> = {
  1: { 5: "Крокодил", 10: "Бункер", 15: "Цитадель" },
  2: { 5: "Бронепоезд", 10: "Крот", 15: "Молох" },
  3: { 5: "Контейнеровоз", 10: "Подлодка", 15: "Колосс" },
};
const ARENAS = [
  ["pit", "Яма"],
  ["pit-2", "Яма 2"],
  ["moat", "Ров"],
  ["moat-2", "Ров 2"],
  ["yard", "Двор"],
  ["yard-2", "Двор 2"],
  ["maze", "Лабиринт"],
  ["zigzag", "Зигзаг"],
  ["fortress", "Крепость"],
] as const;
const HULL_IDS = Object.keys(HULLS) as (keyof typeof HULLS)[];

// админ-меню: F2 открывает и закрывает, бой на это время стоит
export function DebugPanel({ engineRef, hud }: { engineRef: RefObject<Engine | null>; hud: HudState }) {
  const [open, setOpen] = useState(false);
  const [floor, setFloor] = useState<1 | 2 | 3>(1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "F2") return;
      e.preventDefault();
      if (!e.repeat) setOpen((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    const engine = engineRef.current;
    engine?.dbgHold(true);
    return () => engine?.dbgHold(false);
  }, [open, engineRef]);

  const eng = () => engineRef.current;
  // переход: меню закрывается, бой идёт дальше
  const go = (f: (e: Engine) => void) => {
    const e = eng();
    if (e) f(e);
    setOpen(false);
  };
  const modLvl = (id: string) => hud.mods.find((m) => m.id === id)?.level ?? 0;
  const hullLvl = (id: string) => hud.hullMods.find((m) => m.id === id)?.level ?? 0;
  const weapon = hud.owned[0] === "ap" ? null : hud.owned[0];
  const mk = hud.mk3 ? 3 : hud.mk2 ? 2 : 1;
  const inRun = hud.screen !== "menu" && hud.screen !== "gameover";

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="absolute right-2 bottom-0.5 z-40 cursor-pointer rounded border border-white/15 bg-black/60 px-2 text-[10px] tracking-widest text-white/50 hover:text-white"
      >
        F2 АДМИН
      </button>
    );
  }

  return (
    <div
      className="absolute top-2 right-2 bottom-2 z-[60] flex w-[400px] max-w-[calc(100%-16px)] cursor-auto flex-col overflow-y-auto rounded-md border border-white/15 bg-black/90 p-3 text-[13px] text-white/85"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[12px] uppercase tracking-[0.3em] text-amber-300">Админ-меню</span>
        <Btn onClick={() => setOpen(false)}>Продолжить бой (F2)</Btn>
      </div>
      <div className="mb-2 text-[12px] text-white/50">Бой на паузе. Забег с читами не меняет рекорд и достижения.</div>

      <Section title="Комната">
        <Row>
          {FLOORS.map(([n, name]) => (
            <Btn key={n} active={floor === n} onClick={() => setFloor(n)}>
              {name}
            </Btn>
          ))}
        </Row>
        <div className="grid grid-cols-5 gap-1">
          {Array.from({ length: 15 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              onClick={() => go((e) => e.dbgGoto(floor, n))}
              className={`h-10 cursor-pointer rounded border leading-tight ${
                BOSSES[floor][n] ? "border-red-400/60 bg-red-500/20 hover:bg-red-500/40" : "border-white/20 hover:bg-white/15"
              }`}
            >
              {n}
              {BOSSES[floor][n] && <div className="truncate text-[9px] text-red-200">{BOSSES[floor][n]}</div>}
            </button>
          ))}
        </div>
        {floor === 1 && (
          <Row>
            {ARENAS.map(([id, name]) => (
              <Btn key={id} onClick={() => go((e) => e.dbgArena(id))}>
                {name}
              </Btn>
            ))}
          </Row>
        )}
        <Row>
          <Btn onClick={() => go((e) => e.dbgKillAll())}>Убить всех врагов</Btn>
        </Row>
      </Section>

      {!inRun && <div className="mb-3 text-amber-200">Танк настраивается в забеге: сначала выбери комнату.</div>}

      <Section title="Танк">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={hud.god} onChange={(e) => eng()?.dbgGod(e.target.checked)} />
          Неуязвимость
        </label>
        <Row>
          <Btn onClick={() => eng()?.dbgHeal()}>Починить</Btn>
          <Btn onClick={() => eng()?.dbgMoney(500)}>+500$</Btn>
          <Btn onClick={() => eng()?.dbgMoney(5000)}>+5000$</Btn>
          <Btn onClick={() => eng()?.dbgMax()}>Всё на максимум</Btn>
        </Row>
        <div className="text-white/50">
          Деньги: {hud.money}$ · броня {hud.hp}/{hud.maxHp}
        </div>
        <Row>
          {HULL_IDS.map((id) => (
            <Btn key={id} active={hud.hull === id} onClick={() => eng()?.dbgHull(id, mk)}>
              {HULLS[id].name}
            </Btn>
          ))}
          {[1, 2, 3].map((n) => (
            <Btn key={n} active={mk === n} onClick={() => eng()?.dbgHull(hud.hull, n)}>
              Mk.{"I".repeat(n)}
            </Btn>
          ))}
        </Row>
      </Section>

      <Section title="Орудие">
        <div className="flex flex-wrap gap-1">
          <Btn active={!weapon} onClick={() => eng()?.dbgWeapon(null)}>
            Только ББ
          </Btn>
          {WEAPONS.map((id) => (
            <Btn key={id} active={weapon === id.slice(2)} onClick={() => eng()?.dbgWeapon(id)}>
              {UPGRADE_DEFS[id].name}
            </Btn>
          ))}
        </div>
      </Section>

      <Section title={`Усиления башни (${hud.mods.length}/${hud.modSlots})`}>
        {MOD_IDS.map((id) => (
          <Levels
            key={id}
            name={MOD_DEFS[id].name}
            color={MOD_DEFS[id].color}
            max={MOD_DEFS[id].maxLevel}
            level={modLvl(id)}
            onSet={(l) => eng()?.dbgMod(id, l)}
          />
        ))}
      </Section>

      <Section title={`Модули корпуса (${hud.hullMods.length}/${HULLS[hud.hull].slots})`}>
        {HULL_MOD_IDS.map((id) => (
          <Levels
            key={id}
            name={HULL_MOD_DEFS[id].name}
            color={HULL_MOD_DEFS[id].color}
            max={HULL_MOD_DEFS[id].maxLevel}
            level={hullLvl(id)}
            onSet={(l) => eng()?.dbgHullMod(id, l)}
          />
        ))}
      </Section>

      <Section title="Легендарные">
        {[...LEGENDARY_IDS, ...EPIC_IDS].map((id) => (
          <label key={id} className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={hud.legendaries.includes(id)}
              onChange={(e) => eng()?.dbgLegendary(id, e.target.checked)}
            />
            <span style={{ color: LEGENDARY_DEFS[id].color }}>{LEGENDARY_DEFS[id].name}</span>
          </label>
        ))}
      </Section>

      <Section title="Прокачка">
        {STATS.map((id) => (
          <Levels
            key={id}
            name={UPGRADE_DEFS[id].name}
            max={UPGRADE_DEFS[id].maxLevel}
            level={hud.upgrades[id]}
            onSet={(l) => eng()?.dbgStat(id, l)}
          />
        ))}
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-col gap-1.5 border-t border-white/10 pt-2">
      <div className="text-[10px] uppercase tracking-[0.25em] text-white/45">{title}</div>
      {children}
    </div>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-1">{children}</div>;
}

function Btn({ children, onClick, active }: { children: React.ReactNode; onClick: () => void; active?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`cursor-pointer rounded border px-2 py-0.5 ${
        active ? "border-amber-300 bg-amber-300/20 text-amber-200" : "border-white/20 hover:bg-white/10"
      }`}
    >
      {children}
    </button>
  );
}

// строка с кнопками уровней 0..max, 0 снимает
function Levels({
  name,
  color,
  max,
  level,
  onSet,
}: {
  name: string;
  color?: string;
  max: number;
  level: number;
  onSet: (l: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="truncate" style={color ? { color } : undefined}>
        {name}
      </span>
      <div className="flex shrink-0 gap-0.5">
        {Array.from({ length: max + 1 }, (_, l) => (
          <button
            key={l}
            onClick={() => onSet(l)}
            className={`h-5 w-5 cursor-pointer rounded border text-[11px] ${
              l === level ? "border-amber-300 bg-amber-300/25 text-amber-200" : "border-white/15 text-white/60 hover:bg-white/10"
            }`}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}
