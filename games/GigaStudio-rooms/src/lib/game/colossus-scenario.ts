// Сценарий-тест боя с «Колоссом»: только для dev-сборки, запускается из консоли браузера
// как __colossusTest(). Прокручивает кадры вручную, без реального времени, и проверяет
// появление, части, сбитие ноги, фазы, залп, дронов, луч, ядро и победу.
import type { Engine } from "./engine";
import type { ColossusFight, Tank } from "./types";

type Internals = {
  colossus: ColossusFight | null;
  enemies: Tank[];
  spawnQueue: unknown[];
  player: Tank;
  keys: Set<string>;
  last: number;
  wave: number;
  locWave0: number;
  godMode: boolean;
  screen: string;
  run: { bosses: string[] };
  mines: unknown[];
  loop(ts: number): void;
  start(hull?: string): void;
  map: { w: number; h: number };
  dbgPortMap(): void;
  dbgWave(n: number): void;
  startWave(): void;
  damageEnemy(e: Tank, dmg: number, trueDmg?: boolean, pen?: number): void;
};

type Check = { name: string; ok: boolean; info: string };

export function runColossusScenario(engine: Engine): { passed: number; failed: number; checks: Check[] } {
  const g = engine as unknown as Internals;
  const checks: Check[] = [];
  const check = (name: string, ok: boolean, info = "") => checks.push({ name, ok, info });
  const step = (sec: number, until?: () => boolean): number => {
    const n = Math.round(sec * 60);
    for (let i = 0; i < n; i++) {
      g.loop(g.last + 1000 / 60);
      if (until?.()) return (i + 1) / 60;
    }
    return -1;
  };
  const part = (c: ColossusFight, s: string) => c.parts.find((t) => t.spart === s);

  // последняя волна Порта (15-я комната, на старой карте 20-я волна), игрок бессмертен и не стреляет сам
  g.start("medium");
  g.screen = "playing";
  g.dbgPortMap();
  for (const e of g.enemies) e.alive = false;
  g.spawnQueue = [];
  if ("room" in g.map) {
    g.dbgWave(15); // сразу арена «Колосса»
    // в центр: у входа стена сразу за танком, и длину луча там не измерить
    g.player.x = g.map.w / 2;
    g.player.y = g.map.h / 2;
  } else {
    g.player.x = 1500;
    g.player.y = 1300;
    g.wave = g.locWave0 + 19;
  }
  g.startWave();
  g.godMode = true;
  g.keys.clear();

  let c = g.colossus;
  check("появился на последней волне Порта", !!c, c ? `hp ${Math.round(c.maxHp)}` : "colossus = null");
  if (!c) return report(checks);

  const tIntro = step(12, () => c!.stage === "fight");
  check("выход из моря завершается", tIntro > 0, `за ${tIntro.toFixed(1)} с`);
  const kinds = c.parts.map((t) => t.spart).join(",");
  check("10 частей-хитбоксов", c.parts.length === 10, kinds);
  check("корпус последним (слабые места первыми)", c.parts[c.parts.length - 1].spart === "hull", kinds);
  const core = part(c, "core");
  check("ядро закрыто в начале", !!core?.buried);

  // эталонный урон по корпусу для сравнения со слабыми местами
  const hull = part(c, "hull")!;
  const rad = part(c, "rad")!;
  check("радиаторы закрыты без перегрева", !!rad.buried);
  let hp0 = c.hp;
  g.damageEnemy(hull, 300);
  const dHull = hp0 - c.hp;

  // сбить одну ногу
  const legT = c.parts.find((t) => t.spart === "leg")!;
  const leg = c.legs[legT.sx ?? 0];
  hp0 = c.hp;
  for (let i = 0; i < 200 && !leg.dead; i++) g.damageEnemy(legT, 400, true);
  check("нога сбивается", leg.dead, `снято с корпуса ${(((hp0 - c.hp) / c.maxHp) * 100).toFixed(1)}%`);
  check("сбитая нога неуязвима", !!legT.buried);
  check("шагает на 5 ногах", step(3) < 0 && c.stage === "fight", `фаза ${c.phase}`);

  // фаза 2: залп и дроны
  c.hp = c.maxHp * 0.6;
  let sawRockets = false;
  let sawDrones = false;
  const t2 = step(40, () => {
    sawRockets ||= c!.rockets.length > 0;
    sawDrones ||= c!.drones.length > 0;
    return c!.phase === 2 && sawRockets && sawDrones;
  });
  check("фаза 2 при hp < 65%", c.phase === 2, `фаза ${c.phase}`);
  check("в фазе 2 есть залп и дроны", t2 > 0, `ракеты ${sawRockets}, дроны ${sawDrones}`);
  check("мин на карте не больше 12", g.mines.length <= 12, `${g.mines.length}`);
  // после залпа перегрев открывает радиаторы
  const tHeat = step(30, () => !rad.buried);
  check("перегрев открывает радиаторы", tHeat >= 0, `heat ${c.heat.toFixed(2)}`);
  if (!rad.buried) {
    hp0 = c.hp;
    g.damageEnemy(rad, 300);
    const dRad = hp0 - c.hp;
    check("радиатор уязвимее корпуса", dRad > dHull * 1.5, `корпус -${dHull.toFixed(0)}, радиатор -${dRad.toFixed(0)}`);
  }

  // фаза 3: цикл луча, потом открытое ядро
  c.hp = c.maxHp * 0.28;
  const tFire = step(30, () => c!.beam === "fire");
  check("фаза 3 при hp < 30%", c.phase === 3, `фаза ${c.phase}`);
  check("луч заряжается и стреляет", tFire > 0, `beam ${c.beam}`);
  // ящики на пути луч прожигает, поэтому длину берём наибольшую за выстрел
  let maxLen = 0;
  const tCore = step(8, () => {
    if (c!.beam === "fire") maxLen = Math.max(maxLen, c!.beamLen);
    return c!.beam === "core" && !core?.buried;
  });
  check("луч бьёт далеко", maxLen > 300, `наибольшая длина ${Math.round(maxLen)}`);
  check("после луча ядро открывается", tCore > 0, `beam ${c.beam}, core ${c.core.toFixed(2)}`);
  if (core && !core.buried) {
    hp0 = c.hp;
    g.damageEnemy(core, 300);
    const dCore = hp0 - c.hp;
    check("ядро уязвимее корпуса", dCore > dHull * 2, `ядро -${dCore.toFixed(0)}, корпус -${dHull.toFixed(0)}`);
  }

  // добить и дождаться экрана победы
  for (let i = 0; i < 400 && c.hp > 0; i++) g.damageEnemy(hull, 2000, true);
  check("переходит в гибель", c.stage === "death", `stage ${c.stage}`);
  const tWin = step(12, () => g.screen === "victory");
  check("экран победы", tWin > 0, `screen ${g.screen}`);
  check("босс записан в итоги", g.run.bosses.includes("«Колосс»"), g.run.bosses.join(", "));
  c = g.colossus;
  check("бой убран после победы", !c || c.stage === "death");
  return report(checks);
}

function report(checks: Check[]) {
  const failed = checks.filter((c) => !c.ok).length;
  console.table(checks.map((c) => ({ "": c.ok ? "OK" : "FAIL", проверка: c.name, данные: c.info })));
  return { passed: checks.length - failed, failed, checks };
}
