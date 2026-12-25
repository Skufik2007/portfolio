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
const PORT_ENEMIES = [
  ["autocannon", "Автопушка"],
  ["quad", "Счетверёнка"],
  ["twin", "Спарка"],
  ["coastal", "Береговое"],
] as const;
const STATS: StatId[] =["armor", "reload", "damage", "range", "bulletspeed", "vitality"];

// меню отладки: F2 открывает и закрывает
export function DebugPanel({ engineRef, hud }: { engineRef: RefObject<Engine | null>; hud: HudState }) {
  const [open, setOpen] = useState(false);
  const [wave, setWave] = useState("15");
  const [port, setPort] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "F2") {
        e.preventDefault();
        // флаг Порта читаем из движка при открытии: во время отрисовки ref трогать нельзя
        setPort(engineRef.current?.dbgPort ?? false);
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [engineRef]);

  const eng = () => engineRef.current;
  const modLvl = (id: string) => hud.mods.find((m) => m.id === id)?.level ?? 0;
  const hullLvl = (id: string) => hud.hullMods.find((m) => m.id === id)?.level ?? 0;
  const weapon = hud.owned[1] ?? null;

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="absolute right-2 bottom-2 cursor-pointer rounded border border-white/15 bg-black/60 px-2 py-0.5 text-[10px] tracking-widest text-white/50 hover:text-white"
      >
        DEBUG F2
      </button>
    );
  }

  return (
    <div
      className="absolute top-2 right-2 bottom-2 z-50 flex w-[340px] cursor-auto flex-col overflow-y-auto rounded-md border border-white/15 bg-black/85 p-3 text-[12px] text-white/85"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-[0.3em] text-amber-300">Отладка</span>
        <button className="cursor-pointer text-white/50 hover:text-white" onClick={() => setOpen(false)}>
          закрыть (F2)
        </button>
      </div>

      <Section title="Танк">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={hud.god} onChange={(e) => eng()?.dbgGod(e.target.checked)} />
          Бессмертие
        </label>
        <Row>
          <Btn onClick={() => eng()?.dbgHeal()}>Полная броня</Btn>
          <Btn onClick={() => eng()?.dbgMoney(500)}>+500$</Btn>
          <Btn onClick={() => eng()?.dbgMoney(5000)}>+5000$</Btn>
        </Row>
        <div className="text-white/50">
          Деньги: {hud.money}$ · броня {hud.hp}/{hud.maxHp}
        </div>
      </Section>

      <Section title="Волны">
        <Row>
          <input
            value={wave}
            onChange={(e) => setWave(e.target.value.replace(/\D/g, ""))}
            className="w-14 rounded border border-white/20 bg-black/50 px-1.5 py-0.5"
          />
          <Btn onClick={() => eng()?.dbgWave(Number(wave) || 1)}>Перейти к волне</Btn>
        </Row>
        <Row>
          <Btn onClick={() => eng()?.dbgWave(15)}>К боссу (15)</Btn>
          <Btn onClick={() => eng()?.dbgKillAll()}>Убить всех</Btn>
          <Btn onClick={() => eng()?.dbgZone()}>В Промзону</Btn>
          <Btn onClick={() => eng()?.dbgPortMap()}>В Порт</Btn>
        </Row>
        <div className="text-white/50">Сейчас волна {hud.wave}</div>
      </Section>

      <Section title="Враги Порта">
        <Row>
          {PORT_ENEMIES.map(([kind, name]) => (
            <Btn key={kind} onClick={() => eng()?.dbgSpawn(kind)}>
              {name}
            </Btn>
          ))}
        </Row>
        <Row>
          <Btn
            active={port}
            onClick={() => {
              eng()?.dbgSetPort(!port);
              setPort(!port);
            }}
          >
            Волны с составом Порта
          </Btn>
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
