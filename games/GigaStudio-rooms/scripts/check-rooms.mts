// Проверка шаблонов комнат: формат, проходимость и точки появления на множестве случайных вариантов.
// Запуск: node --experimental-strip-types scripts/check-rooms.mts [вариантов на шаблон, по умолчанию 1000] [этаж, по умолчанию все]
// Полная проверка идёт минуты: этажи 1, 2 и 3 можно запускать одновременно
import {
  LANE,
  ROOM_TEMPLATES,
  ROOM_W,
  TRAINING_TEMPLATE,
  VILLAGE_TEMPLATE,
  buildRoom,
  generateRoom,
  gridErrors,
  gridWithSites,
  rectGap,
  templateErrors,
} from "../src/lib/game/rooms.ts";

const N = Number(process.argv[2] ?? 1000);
const FLOORS = ([1, 2, 3] as const).filter((f) => !process.argv[3] || f === Number(process.argv[3]));
let failed = 0;

for (const t of [...ROOM_TEMPLATES, TRAINING_TEMPLATE, VILLAGE_TEMPLATE].filter((q) => FLOORS.includes(q.floor))) {
  const fmt = templateErrors(t);
  if (fmt.length) {
    failed++;
    console.log(`ШАБЛОН ${t.id}:\n  ${fmt.join("\n  ")}`);
    continue;
  }
  let bad = 0;
  let fewSpawns = 0;
  let outside = 0;
  let narrow = 0;
  let firstErr = "";
  for (let i = 0; i < N; i++) {
    const m = buildRoom(t, i * 2654435761, i % 2 === 1);
    const err = gridErrors(m.room.grid);
    if (err.length) {
      bad++;
      firstErr ||= `${err.join("; ")}\n${m.room.grid.join("\n")}`;
    }
    // Порт: после открытия канала и доков арена остаётся связной, а блок стоит на плитах целиком или в стороне
    if (m.port) {
      const after = gridErrors(gridWithSites(m));
      const sites = [...(m.port.canalSite ? [m.port.canalSite] : []), ...(m.port.dockSites ?? [])];
      const cut = m.obstacles.some(
        (o) =>
          o.kind === "steel" &&
          sites.some(
            (q) =>
              o.x < q.x + q.w && o.x + o.w > q.x && o.y < q.y + q.h && o.y + o.h > q.y &&
              !(o.x >= q.x && o.y >= q.y && o.x + o.w <= q.x + q.w && o.y + o.h <= q.y + q.h),
          ),
      );
      const wetSpawn = m.spawns.some((s) => [...m.port!.water, ...sites].some((q) => s.x > q.x - 45 && s.x < q.x + q.w + 45 && s.y > q.y - 45 && s.y < q.y + q.h + 45));
      if (after.length || cut || wetSpawn) {
        bad++;
        firstErr ||= `вода арены: ${after.join("; ")}${cut ? " блок на краю плит" : ""}${wetSpawn ? " появление в воде" : ""}`;
      }
    }
    // арены: любой промежуток либо закрыт, либо проезжается танком игрока
    if (t.scene === "pit") {
      const q = [...m.obstacles.filter((o) => !o.door), ...(m.port?.deep ?? [])];
      // части сбитого вертолёта срослись в одно препятствие
      const same = (a: (typeof q)[number], b: (typeof q)[number]) => "look" in a && "look" in b && a.look === "hulk" && b.look === "hulk";
      if (q.some((a, k) => q.some((b, j) => j > k && !same(a, b) && rectGap(a, b) > 9 && rectGap(a, b) < LANE))) narrow++;
    }
    if (m.spawns.length < 3) fewSpawns++;
    for (const o of m.obstacles) {
      if (o.x < 0 || o.y < 0 || o.x + o.w > ROOM_W + 0.01 || o.y + o.h > m.h + 0.01 || o.w <= 0 || o.h <= 0) outside++;
    }
  }
  const ok = !bad && !fewSpawns && !outside && !narrow;
  if (!ok) failed++;
  console.log(
    `${ok ? "ок " : "ОШИБКА"} ${t.id.padEnd(18)} этаж ${t.floor} сложность ${t.tier}: непроходимых ${bad}, мало точек появления ${fewSpawns}, блоков за краем ${outside}, узких мест ${narrow}`,
  );
  if (firstErr) console.log(firstErr);
}

// генерация по этажам и номерам комнат: всегда годная комната
let genBad = 0;
for (const floor of FLOORS) {
  for (let room = 1; room <= 15; room++) {
    for (let s = 0; s < 200; s++) {
      const m = generateRoom(floor, room, s * 97 + room);
      if (gridErrors(m.room.grid).length || m.spawns.length < 3) genBad++;
    }
  }
}
console.log(`${genBad ? "ОШИБКА" : "ок "} generateRoom: негодных комнат ${genBad}`);
if (genBad) failed++;

process.exit(failed ? 1 : 0);
