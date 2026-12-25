// Комната-место «Боевая яма»: арена танковых боёв. Бетон, песок и разметка, трибуны за бронестеной,
// прожекторы, огненные чаши, люки подъёмников и остов прошлого чемпиона в середине.
// Раскладку строит rooms.ts (buildPit), здесь рисование и живой фон.
import { ANCHORS, drawChampion } from "./champion";
import { drawSmall, liveryOf } from "./covers";
import { bakeForge, bakeFurnaceBack, bakeFurnaces, drawBossHatch, drawForgeAir, drawMelt, FORGE_GAP, moveBossLift } from "./forge";
import { bakePad, drawHulk, drawPadAir, drawRadar, drawSock } from "./helipad";
import { LIFT_HALF, LIFT_RISE, mulberry32, PIT, topGate, type Hatch, type PitScene, type Prop, type SceneWreck } from "./rooms";
import { blot, bolt, box, canvas, chevron, disc, drawWreckTank, ease, emblem, fixed, flame, glow, GOLD, ground, hazard, INK, K, path, pick, put, shard, shelf, slab, smoke, spot, TAU, tread, tyre, unseen, type Cut, type G, type Paving, type Rnd, type SceneEvents } from "./scenekit";
import { bakeGrates, bakeMoat, drawMoat, drawSpouts, inMoat, updateMoat } from "./moat";
import { bakeBreach, bakeGates, bakeLeaves, bakePlinthRuin, bakeRemains, bakeThrone, drawThroneAir, REMAINS, SKY, TOWER, towerBowl } from "./throne";
import type { Obstacle, Tank, Track } from "./types";
import { bakeAsphalt, drawCraneAir, drawCraneGround, paintBays, updateCrane } from "./yard";

const RAIL = 86; // от края комнаты до перил: дальше бронестена и шины
const ROW = 17; // ряд трибуны
const SEAT = 13.5;
const AISLE = 236; // между лестницами
const ROWS = 5; // рядов в блоке зрителей
const OUT = 270; // трибуны за боковым краем комнаты, видны на широком экране
const LOW = 180; // и под нижней стеной
const NIGHT = "#0a0b07"; // дальше света нет
const BURNING = 4; // столько остовов и столько сломанных контейнеров горят разом
const LIVE_WRECKS = 6; // столько остовов рисуется отдельно, остальные уже на полу

// ---------- пол ----------

const BETON: Paving = { stone: ["#8e8773", "#878069", "#7f7964", "#948d79", "#7a7562"], steel: ["#5f6757", "#575f50"], k: 0.13 };
const PAVING: Record<PitScene["floor"], Paving> = {
  concrete: BETON,
  wet: BETON,
  asphalt: BETON,
  pad: { stone: ["#7f8374", "#767a6b", "#878b7c", "#6f7365"], steel: ["#5f6757", "#575f50"], k: 0.05 },
  forge: { stone: [], steel: ["#494d42", "#42463b", "#4f5449", "#3d4137"], k: 1 },
  gates: { stone: ["#57574e", "#4e4e46", "#5f5f55", "#494941"], steel: ["#4a4e43"], k: 0.06 },
};

// готовый пол умножается сам на себя: средние тона темнее, белая разметка остаётся светлой
function bakeFloor(g: G, s: PitScene) {
  bake(g, s);
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "multiply";
  g.globalAlpha = 0.3;
  g.drawImage(g.canvas, 0, 0);
  g.restore();
  // тень от боковых стен; у мест без своего пола её каждый кадр кладёт drawRoomLight
  for (const [x, a] of [[0, 70], [s.w, s.w - 70]]) {
    const q = g.createLinearGradient(x, 0, a, 0);
    q.addColorStop(0, "rgba(0,0,0,0.32)");
    q.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = q;
    g.fillRect(Math.min(x, a), 0, 70, s.h);
  }
}

function bake(g: G, s: PitScene) {
  const { w, h, hub } = s;
  const rnd = mulberry32(s.seed ^ 0x3c91);
  const rr = (a: number, b: number) => a + rnd() * (b - a);
  const x0 = PIT.side;
  const x1 = w - PIT.side;
  const y0 = PIT.top;
  const y1 = h - PIT.bottom;

  // бетонные плиты
  g.fillStyle = "#4a4738";
  g.fillRect(0, 0, w, h);
  const nx = 10;
  const ny = s.floor === "gates" ? 13 : 7;
  const sx = (x1 - x0) / nx;
  const sy = (y1 - y0) / ny;
  const asphalt = s.floor === "asphalt";
  const wet = s.floor === "wet";
  if (asphalt) bakeAsphalt(g, x0, y0, x1, y1, rnd);
  else for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) slab(g, x0 + i * sx, y0 + j * sy, sx, sy, rnd, PAVING[s.floor]);
  if (wet) {
    g.fillStyle = "rgba(38,58,58,0.3)";
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
  }
  if (!asphalt) for (let i = 0; i < 40; i++) spot(g, pick(["58,54,40", "160,150,124", "74,66,46"], rnd()), rr(x0, x1), rr(y0, y1), rr(50, 150), rr(40, 110), rr(0.12, 0.3));
  for (let i = 0; i < (asphalt ? 0 : 2600); i++) {
    g.fillStyle = pick(["rgba(40,36,26,0.4)", "rgba(196,186,160,0.35)", "rgba(110,102,82,0.5)"], rnd());
    const q = rr(0.8, 2.4);
    g.fillRect(rr(x0, x1), rr(y0, y1), q * 1.4, q);
  }

  // песок: наносы вдоль стен и языки на бетоне
  const run: { x: number; y: number; r: number }[] = [];
  for (let y = y0 - 10; y < y1 + 20; y += 38) for (const side of [0, 1]) if (rnd() < 0.86) run.push({ x: side ? x1 - rr(-6, 34) : x0 + rr(-6, 34), y: y + rr(-12, 12), r: rr(26, 62) });
  for (let x = x0; x < x1; x += 46) {
    if (Math.abs(x - w / 2) < 130) continue;
    if (rnd() < 0.8) run.push({ x: x + rr(-10, 10), y: y1 - rr(-8, 16), r: rr(20, 48) });
    if (rnd() < 0.6) run.push({ x: x + rr(-10, 10), y: y0 + rr(0, 14), r: rr(16, 34) });
  }
  for (const x of [x0 + 20, x1 - 20]) for (const y of [y0 + 24, y1 - 20]) for (let i = 0; i < 5; i++) run.push({ x: x + rr(-20, 20) + (x < w / 2 ? i * 17 : -i * 17), y: y + rr(-24, 24), r: rr(44, 74) - i * 5 });
  if (s.floor !== "forge" && s.floor !== "gates") sand(g, s.floor === "concrete" ? run : run.filter((_, i) => i % 3 === 0).map((q) => ({ ...q, r: q.r * 0.7 })), rnd);
  for (let k = 0; k < (s.floor === "concrete" ? 9 : 0); k++) {
    let x = rr(x0 + 120, x1 - 120);
    let y = rr(y0 + 60, y1 - 60);
    const a = rr(-0.5, 0.5);
    const tongue: typeof run = [];
    for (let i = 0; i < 7; i++) {
      tongue.push({ x, y, r: rr(12, 34) * (1 - Math.abs(i - 3) * 0.16) });
      x += Math.cos(a) * 26;
      y += Math.sin(a) * 26 + rr(-6, 6);
    }
    sand(g, tongue, rnd);
  }

  paint(g, s, rnd);
  if (s.floor === "pad") bakePad(g, s, rnd);
  if (s.floor === "forge") bakeForge(g, s, rnd);
  if (s.floor === "gates") bakeThrone(g, s, rnd);
  if (wet) puddles(g, x0, y0, x1, y1, rnd);
  if (s.champion) bakeHub(g, hub.x, hub.y, rnd);
  for (const q of s.hatches) hatchFrame(g, q);

  // следы прошлых боёв: кольца от заносов, колеи, гарь, выбоины
  const arc = (x: number, y: number, r: number, a: number, b: number) => {
    const n = Math.max(8, Math.round((r * Math.abs(b - a)) / 26));
    return Array.from({ length: n + 1 }, (_, i) => ({ x: x + Math.cos(a + ((b - a) * i) / n) * r, y: y + Math.sin(a + ((b - a) * i) / n) * r }));
  };
  if (s.champion) for (let i = 0; i < 4; i++) { const a = rr(0, TAU); treads(g, arc(hub.x, hub.y, PIT.ring + rr(56, 120), a, a + rr(0.9, 1.9))); }
  for (let i = 0; i < 6; i++) { const a = rr(0, TAU); treads(g, arc(rr(x0 + 130, x1 - 130), rr(y0 + 130, y1 - 130), rr(60, 230), a, a + rr(1, 2.6))); }
  for (let i = 0; i < 9; i++) burn(g, rr(x0 + 60, x1 - 60), rr(y0 + 60, y1 - 60), rr(28, 66), rnd);
  for (let i = 0; i < 7; i++) {
    const a = rr(0, TAU);
    scar(g, hub.x + Math.cos(a) * rr(360, 520), Math.min(y1 - 50, Math.max(y0 + 50, hub.y + Math.sin(a) * rr(300, 420))), rr(9, 19), rnd);
  }
  for (let i = 0; i < 90; i++) shard(g, rr(x0, x1), rr(y0, y1), rr(3, 8), rnd, ["#5c5f55", "#7b7564", "#3d3a30", "#a39c88"]);
  // гильзы
  for (let i = 0; i < 70; i++) {
    g.save();
    g.translate(rr(x0 + 30, x1 - 30), rr(y0 + 30, y1 - 30));
    g.rotate(rnd() * TAU);
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.fillRect(-3, 0, 8, 3);
    g.fillStyle = pick(["#d2a748", "#b88a34", "#e6c26a"], rnd());
    g.fillRect(-4, -1.5, 8, 3);
    g.restore();
  }

  bakeMoat(g, s, rnd);
  // свет вышек: середина ярче, углы под стенами темнее
  shade(g, x0, y0, x1, y1);
  g.save();
  g.globalCompositeOperation = "lighter";
  for (const [x, y] of [[0.3, 0.28], [0.7, 0.28], [0.3, 0.74], [0.7, 0.74]]) spot(g, "255,226,168", w * x, h * y, 420, 330, 0.08);
  spot(g, "255,214,150", hub.x, hub.y, 460, 400, 0.06);
  g.restore();

  bakeStands(g, s, rnd);
  bakeGrates(g, s);
  if (s.floor === "forge") bakeFurnaces(g, s, rnd);
}

// лужи: тёмная вода с отблеском прожекторов
function puddles(g: G, x0: number, y0: number, x1: number, y1: number, rnd: Rnd) {
  for (let i = 0; i < 22; i++) {
    const x = x0 + 50 + rnd() * (x1 - x0 - 100);
    const y = y0 + 40 + rnd() * (y1 - y0 - 80);
    const r = 18 + rnd() * 40;
    spot(g, "26,34,30", x, y, r * 1.8, r * 1.3, 0.5);
    g.save();
    g.translate(x, y);
    g.scale(1, 0.62);
    g.fillStyle = "rgba(44,78,80,0.85)";
    blot(g, 0, 0, r, rnd, 0.3);
    g.fill();
    g.clip();
    spot(g, "214,232,206", -r * 0.3, -r * 0.35, r * 0.7, r * 0.3, 0.55);
    g.restore();
  }
}

function sand(g: G, pts: { x: number; y: number; r: number }[], rnd: Rnd) {
  for (const p of pts) spot(g, "150,120,74", p.x, p.y, p.r * 1.75, p.r * 1.6, 0.55);
  g.fillStyle = "#a98c5a";
  for (const p of pts) {
    blot(g, p.x, p.y, p.r, rnd, 0.17);
    g.fill();
  }
  g.fillStyle = "#bb9e6b";
  for (const p of pts) {
    blot(g, p.x - 2, p.y - 3, p.r * 0.76, rnd, 0.15);
    g.fill();
  }
  // рябь
  g.lineWidth = 1.6;
  g.lineCap = "round";
  for (const p of pts) {
    if (p.r < 24) continue;
    for (let k = -1; k <= 1; k++) {
      const y = p.y + k * p.r * 0.38 + rnd() * 6;
      const l = p.r * (0.4 + rnd() * 0.3);
      for (const [d, c] of [[0, "rgba(230,208,162,0.5)"], [2.4, "rgba(112,88,50,0.32)"]] as const) {
        g.strokeStyle = c;
        g.beginPath();
        g.moveTo(p.x - l, y + d);
        g.quadraticCurveTo(p.x - l * 0.5, y + d - 6, p.x, y + d);
        g.quadraticCurveTo(p.x + l * 0.5, y + d + 6, p.x + l, y + d);
        g.stroke();
      }
    }
  }
  for (const p of pts) {
    for (let i = 0; i < 16; i++) {
      const a = rnd() * TAU;
      const d = p.r * (0.95 + rnd() * 0.7);
      g.fillStyle = pick(["#bb9e6b", "#a98c5a", "#cdb282"], rnd());
      g.fillRect(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1 + rnd() * 2, 1 + rnd());
    }
  }
}

// краска на отдельном холсте: потёртости стирают её, а не пол
function paint(g: G, s: PitScene, rnd: Rnd) {
  const { w, h, hub } = s;
  const made = canvas(w * K, h * K);
  if (!made) return;
  const p = made.g;
  p.scale(K, K);
  const l = PIT.side + 46;
  const t = PIT.top + 46;
  const b = h - PIT.bottom - 42;
  p.strokeStyle = s.floor === "gates" ? "#c9952c" : "#efe6cc";
  p.lineWidth = 9;
  p.lineJoin = "round";
  // рамка поля с разрывами у ворот
  for (const m of [0, 1]) {
    const x = (a: number) => (m ? w - a : a);
    p.beginPath();
    p.moveTo(x(w / 2 - topGate(s.floor) - 76), t);
    p.lineTo(x(l), t);
    p.lineTo(x(l), b);
    p.lineTo(x(w / 2 - 176), b);
    p.stroke();
  }
  if (s.champion) {
    p.beginPath();
    p.arc(hub.x, hub.y, PIT.ring + 56, 0, TAU);
    p.stroke();
    p.setLineDash([30, 20]);
    p.lineWidth = 7;
    for (const m of [-1, 1]) {
      p.beginPath();
      p.moveTo(hub.x + m * (PIT.ring + 60), hub.y);
      p.lineTo(m < 0 ? l : w - l, hub.y);
      p.stroke();
    }
    p.setLineDash([]);
  } else if (s.floor === "asphalt") paintBays(p, s);
  else if (!s.moat && !s.boss) emblem(p, hub.x, hub.y, 150, "#ebb02b", "rgba(0,0,0,0)");
  // дорога от ворот к кругу и от круга к воротам
  p.fillStyle = "#ebb02b";
  for (let i = 0; i < 3; i++) {
    chevron(p, w / 2, h - PIT.bottom - 34 - i * 40, 46, 17);
    if (s.floor !== "gates") chevron(p, w / 2, PIT.top + 126 - i * 40, 46, 17);
  }
  p.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 2200; i++) {
    blot(p, rnd() * w, rnd() * h, 1 + rnd() * rnd() * 9, rnd, 0.4);
    p.fill();
  }
  p.strokeStyle = "#000";
  for (let i = 0; i < 130; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const a = rnd() * TAU;
    const d = 30 + rnd() * 90;
    p.lineWidth = 1 + rnd() * 4;
    p.beginPath();
    p.moveTo(x, y);
    p.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    p.stroke();
  }
  for (let i = 0; i < 34; i++) spot(p, "0,0,0", rnd() * w, rnd() * h, 40 + rnd() * 110, 30 + rnd() * 80, 0.55);
  g.globalAlpha = 0.8;
  g.drawImage(made.c, 0, 0, w, h);
  g.globalAlpha = 1;
}

// круг подъёмной площадки: жёлто-чёрное кольцо, стальной обод, плиты лучами
function bakeHub(g: G, x: number, y: number, rnd: Rnd) {
  const R = PIT.ring + 22;
  spot(g, "18,15,8", x + 6, y + 10, R * 1.16, R * 1.16, 0.7);
  disc(g, x, y, R + 4, "#26251c");
  const n = 72;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const b = ((i + 1) / n) * TAU;
    g.fillStyle = i % 2 ? "#dba51f" : "#23221a";
    g.beginPath();
    g.arc(x, y, R, a, b);
    g.arc(x, y, R - 19, b + 0.03, a + 0.03, true);
    g.closePath();
    g.fill();
  }
  // обод
  disc(g, x, y, R - 19, "#1b1c16");
  disc(g, x, y, R - 22, "#5b6451");
  g.strokeStyle = "rgba(255,255,255,0.2)";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(x, y, R - 24, 2.6, 5.2);
  g.stroke();
  for (let i = 0; i < 36; i++) bolt(g, x + Math.cos((i / 36) * TAU) * (R - 33), y + Math.sin((i / 36) * TAU) * (R - 33), 2.6);
  // щель, из которой светит шахта
  disc(g, x, y, R - 43, "#15120b");
  g.save();
  g.globalCompositeOperation = "lighter";
  g.strokeStyle = "rgba(255,140,40,0.55)";
  g.lineWidth = 4;
  g.beginPath();
  g.arc(x, y, R - 46, 0, TAU);
  g.stroke();
  g.strokeStyle = "rgba(255,150,60,0.12)";
  g.lineWidth = 22;
  g.stroke();
  g.restore();
  const m = 16;
  for (let i = 0; i < m; i++) {
    const a = (i / m) * TAU + 0.012;
    const b = ((i + 1) / m) * TAU - 0.012;
    for (const [r0, r1, c] of [[R - 50, 168, i % 2 ? "#59605c" : "#525955"], [164, 0, i % 2 ? "#4c534f" : "#555c58"]] as const) {
      g.fillStyle = c;
      g.beginPath();
      g.arc(x, y, r0, a, b);
      g.arc(x, y, r1, b, a, true);
      g.closePath();
      g.fill();
    }
  }
  g.save();
  g.beginPath();
  g.arc(x, y, R - 50, 0, TAU);
  g.clip();
  tread(g, x - R, y - R, R * 2, R * 2);
  for (let i = 0; i < 26; i++) spot(g, pick(["40,38,28", "120,92,52", "24,22,16"], rnd()), x + (rnd() - 0.5) * R * 1.8, y + (rnd() - 0.5) * R * 1.8, 20 + rnd() * 60, 16 + rnd() * 44, 0.35);
  spot(g, "12,10,6", x, y, 250, 170, 0.8);
  g.restore();
  // потёртости на кольце
  for (let i = 0; i < 60; i++) {
    const a = rnd() * TAU;
    g.fillStyle = pick(["rgba(120,112,90,0.75)", "rgba(60,56,42,0.7)", "rgba(168,140,90,0.7)"], rnd());
    blot(g, x + Math.cos(a) * (R - rnd() * 20), y + Math.sin(a) * (R - rnd() * 20), 1 + rnd() * 5, rnd, 0.4);
    g.fill();
  }
  // кольца для цепей
  for (const a of ANCHORS) {
    const ax = x + Math.cos(a) * 246;
    const ay = y + Math.sin(a) * 246;
    box(g, ax - 11, ay - 11, 22, 22, 4, "#3c4335", INK);
    g.strokeStyle = "#aab394";
    g.lineWidth = 4;
    g.beginPath();
    g.arc(ax, ay, 6, 0, TAU);
    g.stroke();
  }
}

function hatchFrame(g: G, q: Hatch) {
  const R = 63;
  spot(g, "18,15,8", q.x + 4, q.y + 6, R * 1.6, R * 1.6, 0.6);
  box(g, q.x - R - 4, q.y - R - 4, R * 2 + 8, R * 2 + 8, 8, "#2a2a20");
  hazard(g, q.x - R, q.y - R, R * 2, 10);
  hazard(g, q.x - R, q.y + R - 10, R * 2, 10);
  hazard(g, q.x - R, q.y - R + 10, 10, R * 2 - 20);
  hazard(g, q.x + R - 10, q.y - R + 10, 10, R * 2 - 20);
  g.fillStyle = "#0f100b";
  g.fillRect(q.x - 53, q.y - 53, 106, 106);
  lids(g, q, q.y, 0);
}

// створки люка расходятся в стороны под пол, номер краской делится пополам
function lids(g: G, q: Hatch, y: number, off: number) {
  // открытая часть створки берётся куском готовой картинки: край уже под полом
  const w = 51 - Math.max(0, off - 1);
  if (w <= 0) return;
  for (const d of [-1, 1]) {
    const art = lidArt(q.no, d);
    const x = d < 0 ? q.x - 1 - off - w : q.x + 1 + off;
    if (art) g.drawImage(art.c, art.x + (d < 0 ? 51 - w : 0) * art.k, art.y, w * art.k, art.h, x, y - 52, w, 104);
  }
}

const lidArts = new Map<string, Cut | null>();
function lidArt(no: number, d: number) {
  const key = `${no}:${d}`;
  let art = lidArts.get(key);
  if (art === undefined) {
    art = fixed(51, 104, 2, (g) => {
      g.translate(d < 0 ? 52 : -1, 52);
      paintLid(g, no, d);
    });
    lidArts.set(key, art);
  }
  return art;
}

// створка в осях люка
function paintLid(g: G, no: number, d: number) {
  const x = d < 0 ? -52 : 1;
  g.fillStyle = "#5c6551";
  g.fillRect(x, -52, 51, 104);
  tread(g, x + 3, -49, 45, 98);
  g.fillStyle = "rgba(255,255,255,0.18)";
  g.fillRect(x, -52, 51, 2);
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.fillRect(x, 49, 51, 3);
  hazard(g, d < 0 ? x + 44 : x, -52, 7, 104, 8);
  for (const by of [-43, 43]) bolt(g, x + (d < 0 ? 9 : 42), by, 3);
  g.font = '900 60px "Arial Black", Arial, sans-serif';
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.lineWidth = 13;
  g.strokeStyle = "#23271d";
  g.strokeText(String(no), 0, 4);
  g.fillStyle = "#e9dfc6";
  g.fillText(String(no), 0, 4);
}

function treads(g: G, pts: { x: number; y: number }[]) {
  for (const side of [-17, 17]) {
    const line = () => {
      g.beginPath();
      pts.forEach((p, i) => {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        const n = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
        g.lineTo(p.x + Math.cos(n) * side, p.y + Math.sin(n) * side);
      });
      g.stroke();
    };
    g.lineCap = "butt";
    g.lineWidth = 11;
    g.strokeStyle = "rgba(32,27,16,0.18)";
    line();
    g.setLineDash([3, 5]);
    g.strokeStyle = "rgba(24,20,12,0.3)";
    line();
    g.setLineDash([]);
  }
}

function burn(g: G, x: number, y: number, r: number, rnd: Rnd) {
  spot(g, "18,15,10", x, y, r * 1.7, r * 1.6, 0.6);
  g.fillStyle = "rgba(20,16,10,0.3)";
  for (let i = 0; i < 16; i++) {
    const a = rnd() * TAU;
    const l = r * (0.9 + rnd() * 0.9);
    const q = 0.05 + rnd() * 0.06;
    path(g, [x + Math.cos(a - q) * r * 0.4, y + Math.sin(a - q) * r * 0.4, x + Math.cos(a) * l, y + Math.sin(a) * l, x + Math.cos(a + q) * r * 0.4, y + Math.sin(a + q) * r * 0.4]);
    g.fill();
  }
  spot(g, "8,7,5", x, y, r * 0.8, r * 0.75, 0.5);
}

// выбоина от взрыва в бетоне
function scar(g: G, x: number, y: number, r: number, rnd: Rnd) {
  spot(g, "18,14,9", x, y, r * 2.8, r * 2.7, 0.75);
  g.strokeStyle = "rgba(30,26,17,0.55)";
  g.lineWidth = 1.5;
  g.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + rnd() * 1.1;
    const l = r * (1.3 + rnd() * 1.5);
    const b = a + (rnd() - 0.5) * 0.7;
    g.moveTo(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7);
    g.lineTo(x + Math.cos(b) * l * 0.7, y + Math.sin(b) * l * 0.7);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
  }
  g.stroke();
  // сколы: дальний край ловит свет, ближний в тени
  g.fillStyle = "#6f6855";
  blot(g, x, y, r, rnd, 0.4);
  g.fill();
  g.fillStyle = "#4b4638";
  blot(g, x - r * 0.08, y - r * 0.1, r * 0.8, rnd, 0.34);
  g.fill();
  g.fillStyle = "#29261c";
  blot(g, x - r * 0.12, y - r * 0.14, r * 0.5, rnd, 0.3);
  g.fill();
  g.strokeStyle = "rgba(206,196,168,0.7)";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(x, y, r * 0.88, 0.1, 1.5);
  g.stroke();
  for (let i = 0; i < 9; i++) {
    const a = rnd() * TAU;
    const d = r * (1.1 + rnd() * 1.1);
    shard(g, x + Math.cos(a) * d, y + Math.sin(a) * d, 3 + rnd() * 5, rnd, ["#a89f88", "#8a836f", "#6b6555"]);
  }
}

// тень от стен и темнота по краям
function shade(g: G, x0: number, y0: number, x1: number, y1: number) {
  const band = (ax: number, ay: number, bx: number, by: number, x: number, y: number, w: number, h: number, a: number) => {
    const q = g.createLinearGradient(ax, ay, bx, by);
    q.addColorStop(0, `rgba(12,10,4,${a})`);
    q.addColorStop(1, "rgba(12,10,4,0)");
    g.fillStyle = q;
    g.fillRect(x, y, w, h);
  };
  band(0, y0, 0, y0 + 80, x0, y0, x1 - x0, 80, 0.55);
  band(x0, 0, x0 + 110, 0, x0, y0, 110, y1 - y0, 0.42);
  band(x1, 0, x1 - 90, 0, x1 - 90, y0, 90, y1 - y0, 0.32);
  band(0, y1, 0, y1 - 80, x0, y1 - 80, x1 - x0, 80, 0.36);
}

// ---------- стены, трибуны, ворота ----------

interface Side {
  horiz: boolean;
  from: number;
  to: number;
  rail: number;
  out: 1 | -1;
}

// от середины стены до конца башни у верхних ворот
const topEdge = (s: PitScene) => topGate(s.floor) + (s.floor === "gates" ? TOWER : 60);

function sidesOf(s: PitScene): Side[] {
  const { w, h } = s;
  const g0 = w / 2 - PIT.gate - 60;
  const g1 = w / 2 + PIT.gate + 60;
  const top = topEdge(s);
  // в литейной середину боковых трибун занимают печи
  const spans = s.floor === "forge" ? [[PIT.top, s.hub.y - FORGE_GAP], [s.hub.y + FORGE_GAP, h - PIT.bottom]] : [[PIT.top, h - PIT.bottom]];
  return [
    ...spans.flatMap(([from, to]): Side[] => [
      { horiz: false, from, to, rail: RAIL, out: -1 },
      { horiz: false, from, to, rail: w - RAIL, out: 1 },
    ]),
    { horiz: true, from: PIT.side, to: w / 2 - top, rail: RAIL, out: -1 },
    { horiz: true, from: w / 2 + top, to: w - PIT.side, rail: RAIL, out: -1 },
    { horiz: true, from: PIT.side, to: g0, rail: h - RAIL, out: 1 },
    { horiz: true, from: g1, to: w - PIT.side, rail: h - RAIL, out: 1 },
  ];
}

// мачты прожекторов по углам
function mastsOf(s: PitScene) {
  return [[62, 58], [s.w - 62, 58], [62, s.h - 62], [s.w - 62, s.h - 62]].map(([x, y]) => {
    const a = Math.atan2(s.hub.y - y, s.hub.x - x);
    return { x, y, a, lx: x + Math.cos(a) * 24, ly: y + Math.sin(a) * 24 };
  });
}

// прямоугольник трибуны: a вдоль стены, d от перил наружу
function strip(g: G, q: Side, a: number, d: number, la: number, ld: number) {
  const p = q.out > 0 ? q.rail + d : q.rail - d - ld;
  if (q.horiz) g.fillRect(a, p, la, ld);
  else g.fillRect(p, a, ld, la);
}

function tiers(g: G, q: Side, d0: number, d1: number) {
  const len = q.to - q.from;
  for (let d = d0, k = Math.round(d0 / ROW); d < d1; d += ROW, k++) {
    g.fillStyle = k % 2 ? "#2c3227" : "#343b2e";
    strip(g, q, q.from, d, len, ROW);
    g.fillStyle = "#4b5341";
    strip(g, q, q.from, d, len, 2);
    g.fillStyle = "rgba(0,0,0,0.35)";
    strip(g, q, q.from, d + ROW - 3, len, 3);
  }
  for (let a = q.from + AISLE / 2; a < q.to; a += AISLE) {
    g.fillStyle = "#59624d";
    strip(g, q, a - 12, d0, 24, d1 - d0);
    g.fillStyle = "rgba(0,0,0,0.4)";
    for (let d = d0; d < d1; d += ROW / 2) strip(g, q, a - 12, d, 24, 2);
    g.fillStyle = GOLD;
    strip(g, q, a - 13, d0, 2, d1 - d0);
    strip(g, q, a + 11, d0, 2, d1 - d0);
  }
}

const CLOTHES = ["#6f7455", "#5a6047", "#7f5c3c", "#8d4c36", "#52616a", "#9c8557", "#454b40", "#b0652a", "#d08a2c", "#6b6a62", "#3f4a52"] as const;
const HEADS = ["#d9aa80", "#b98258", "#8a5a3c", "#3a2b20", "#57432e", "#cbb68c", "#e0a22e", "#2b2620"] as const;

type Row = Pick<Side, "horiz" | "out">;

// зрители блока; hot: те, кто вскакивает с мест
function people(g: G, { horiz, out }: Row, rail: number, seed: number, hot: boolean) {
  const rnd = mulberry32(seed);
  for (let d = ROW * 0.52; d < ROW * ROWS; d += ROW) {
    for (let a = 19 + rnd() * 5; a < AISLE - 18; a += SEAT) {
      const [v, who, c, hd, up, j] = [rnd(), rnd(), rnd(), rnd(), rnd(), rnd()];
      if (v > 0.91 || who < 0.42 !== hot) continue;
      const b = a + (j - 0.5) * 3;
      const p = rail + out * d;
      const [x, y] = horiz ? [b, p] : [p, b];
      const lx = horiz ? 0 : -out;
      const ly = horiz ? -out : 0;
      const [rx, ry] = horiz ? [6.3, 4.5] : [4.5, 6.3];
      g.fillStyle = "rgba(0,0,0,0.45)";
      g.beginPath();
      g.ellipse(x + 1.6, y + 2.6, rx, ry, 0, 0, TAU);
      g.fill();
      g.fillStyle = pick(CLOTHES, c);
      g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0, TAU);
      g.fill();
      if (up < (hot ? 0.45 : 0.08)) {
        // руки вверх
        g.fillStyle = pick(HEADS, hd * 0.35);
        for (const e of [-1, 1]) {
          g.beginPath();
          g.arc(x + lx * 5.4 + (horiz ? e * 5 : 0), y + ly * 5.4 + (horiz ? 0 : e * 5), 1.9, 0, TAU);
          g.fill();
        }
      }
      disc(g, x + lx * 1.2, y + ly * 1.2 - 0.6, 3.3, pick(HEADS, hd));
      disc(g, x + lx * 1.2 - 0.9, y + ly * 1.2 - 1.6, 1.2, "rgba(255,255,255,0.22)");
    }
  }
}

// картинка блока между двумя лестницами: одна на все арены
const CZ = 1.6;
const M = 5; // запас под поднятые руки
const DEEP = ROW * ROWS + M * 2;
const fans = shelf(1536);
const crowdArt = new Map<string, Cut | null>();
function crowd(q: Row, v: number, hot: boolean): Cut | null {
  const key = [q.horiz, q.out, v, hot].join();
  let art = crowdArt.get(key);
  if (art === undefined) {
    art = fans(q.horiz ? AISLE : DEEP, q.horiz ? DEEP : AISLE, CZ, (g) => {
      const near = q.out > 0 ? M : DEEP - M;
      const far = DEEP - near;
      people(g, q, near, 4100 + v, hot);
      // у перил светлее, выше темнее
      g.globalCompositeOperation = "source-atop";
      const dark = q.horiz ? g.createLinearGradient(0, near, 0, far) : g.createLinearGradient(near, 0, far, 0);
      dark.addColorStop(0, "rgba(16,17,8,0.06)");
      dark.addColorStop(1, "rgba(16,17,8,0.46)");
      g.fillStyle = dark;
      g.fillRect(0, 0, AISLE, AISLE);
    });
    crowdArt.set(key, art);
  }
  return art;
}

// блоки зрителей вдоль стены; lift: насколько блок привстал
function seats(g: G, q: Side, d0: number, seed: number, hot: boolean, lift?: (i: number) => number) {
  const p = q.out > 0 ? q.rail + d0 - M : q.rail - d0 - DEEP + M;
  for (let i = 0, a = q.from - AISLE / 2; a < q.to; i++, a += AISLE) {
    const c = crowd(q, (seed + i * 2 + (d0 > 0 ? Math.round(d0 / ROW) : 0)) % 3, hot);
    if (!c) return;
    const from = Math.max(a, q.from);
    const len = Math.min(a + AISLE, q.to) - from;
    const k = lift ? -q.out * lift(i) : 0;
    if (q.horiz) g.drawImage(c.c, c.x + (from - a) * CZ, c.y, len * CZ, c.h, from, p + k, len, DEEP);
    else g.drawImage(c.c, c.x, c.y + (from - a) * CZ, c.w, len * CZ, p + k, from, DEEP, len);
  }
}

function bakeStands(g: G, s: PitScene, rnd: Rnd) {
  const { w, h } = s;
  const sides = sidesOf(s);
  g.fillStyle = "#1f241b";
  g.fillRect(0, 0, PIT.side - 20, h);
  g.fillRect(w - PIT.side + 20, 0, PIT.side - 20, h);
  const wide = topGate(s.floor);
  for (const m of [0, 1]) {
    g.fillRect(m ? w / 2 + wide : 0, 0, w / 2 - wide, PIT.top);
    g.fillRect(m ? w / 2 + PIT.gate : 0, h - PIT.bottom + 20, w / 2 - PIT.gate, PIT.bottom - 20);
  }
  sides.forEach((q, i) => {
    tiers(g, q, 0, ROW * 6);
    seats(g, q, 0, i, false);
  });

  // бронестена с боков и снизу: светлая кромка, стыки листов, болты, участки с полосой
  const wall = (x: number, y: number, lw: number, lh: number) => {
    const tall = lh > lw;
    const q = tall ? g.createLinearGradient(x, 0, x + lw, 0) : g.createLinearGradient(0, y, 0, y + lh);
    q.addColorStop(0, "#7d876b");
    q.addColorStop(0.2, "#5d6650");
    q.addColorStop(1, "#444c3a");
    g.fillStyle = q;
    g.fillRect(x, y, lw, lh);
    const len = tall ? lh : lw;
    for (let a = 0, i = 0; a < len; a += 92, i++) {
      const l = Math.min(92, len - a);
      if (i % 4 === 1) hazard(g, tall ? x + 3 : x + a + 6, tall ? y + a + 6 : y + 3, tall ? lw - 6 : l - 12, tall ? l - 12 : lh - 6, 12);
      g.fillStyle = "rgba(12,13,8,0.7)";
      if (tall) g.fillRect(x, y + a, lw, 2.5);
      else g.fillRect(x + a, y, 2.5, lh);
      for (const b of [9, l - 9]) {
        if (tall) bolt(g, x + lw / 2, y + a + b);
        else bolt(g, x + a + b, y + lh / 2);
      }
    }
    g.strokeStyle = INK;
    g.lineWidth = 2.5;
    g.strokeRect(x, y, lw, lh);
  };
  wall(RAIL, PIT.top, 20, h - PIT.top - PIT.bottom);
  wall(w - RAIL - 20, PIT.top, 20, h - PIT.top - PIT.bottom);
  for (const x of [PIT.side, w / 2 + PIT.gate + 60]) wall(x, h - RAIL - 20, w / 2 - PIT.gate - 60 - PIT.side, 20);

  // шины у подножия стен
  const row = (n: number, at: (i: number) => [number, number]) => {
    for (let i = 0; i < n; i++) {
      const [x, y] = at(i);
      const k = Math.floor(i / 4) % 3;
      tyre(g, x + (rnd() - 0.5) * 2, y + (rnd() - 0.5) * 2, 11, k === 1 ? "#d9d0b8" : k === 2 && rnd() < 0.7 ? "#c9661f" : "");
    }
  };
  const nv = Math.floor((h - PIT.top - PIT.bottom - 6) / 21.4);
  row(nv, (i) => [PIT.side - 9, PIT.top + 14 + i * 21.4]);
  row(nv, (i) => [w - PIT.side + 9, PIT.top + 14 + i * 21.4]);
  const nh = Math.floor((w / 2 - PIT.gate - 60 - PIT.side - 6) / 21.4);
  for (const x of [PIT.side, w / 2 + PIT.gate + 60]) row(nh, (i) => [x + 14 + i * 21.4, h - PIT.bottom + 9]);

  for (const x of [PIT.side, w / 2 + topEdge(s)]) facade(g, x, w / 2 - topEdge(s) - PIT.side);
  if (s.floor === "gates") bakeGates(g, s);
  else gate(g, w / 2, 0, PIT.top, true);
  gate(g, w / 2, h - PIT.bottom, PIT.bottom, false);
  const masts = mastsOf(s);
  masts.forEach((m, i) => mast(g, m, i < 2 ? 0 : h - PIT.bottom, i % 2 ? w - PIT.side : 0, i < 2 ? PIT.top : PIT.bottom));
  g.save();
  g.globalCompositeOperation = "lighter";
  for (const m of masts) spot(g, "255,238,196", m.lx, m.ly, 80, 80, 0.6);
  for (const b of towersOf(s)) spot(g, "255,150,60", b.x, b.y, 105, 96, 0.3);
  g.restore();
}

// верхняя стена видна спереди: листы, знамёна, лампы
function facade(g: G, x: number, len: number) {
  const top = RAIL;
  const face = RAIL + 9;
  const bot = PIT.top;
  g.fillStyle = "#79836a";
  g.fillRect(x, top, len, 9);
  g.fillStyle = "#a7b192";
  g.fillRect(x, top, len, 2);
  const q = g.createLinearGradient(0, face, 0, bot);
  q.addColorStop(0, "#545d49");
  q.addColorStop(1, "#2b3025");
  g.fillStyle = q;
  g.fillRect(x, face, len, bot - face);
  for (let a = 0; a < len; a += 64) {
    g.fillStyle = "rgba(10,11,7,0.65)";
    g.fillRect(x + a, face, 2.5, bot - face);
    for (const b of [8, 56]) for (const c of [5, bot - face - 6]) if (a + b < len) bolt(g, x + a + b, face + c, 1.8);
  }
  g.fillStyle = "#14160f";
  g.fillRect(x, bot - 3, len, 3);
  const n = len > 400 ? 4 : 2;
  for (let i = 0; i < n; i++) {
    const c = x + (len * (i + 0.5)) / n;
    if (i % 2 === (x < 400 ? 0 : 1)) banner(g, c, top + 3);
    else {
      box(g, c - 15, face + 6, 30, 9, 3, "#ffe7a8", "#23271d");
      g.save();
      g.globalCompositeOperation = "lighter";
      spot(g, "255,206,130", c, bot + 18, 78, 58, 0.42);
      spot(g, "255,230,170", c, face + 10, 30, 18, 0.6);
      g.restore();
    }
  }
}

function banner(g: G, x: number, y: number) {
  const w = 29;
  const h = 50;
  const cut = [x - w, y, x + w, y, x + w, y + h, x, y + h - 12, x - w, y + h];
  g.save();
  g.translate(5, 6);
  g.fillStyle = "rgba(10,8,3,0.45)";
  path(g, cut);
  g.fill();
  g.restore();
  const q = g.createLinearGradient(0, y, 0, y + h);
  q.addColorStop(0, "#f2ad31");
  q.addColorStop(0.55, "#e2831b");
  q.addColorStop(1, "#b9560f");
  g.fillStyle = q;
  path(g, cut);
  g.fill();
  g.save();
  g.clip();
  for (const [a, c] of [[-20, "rgba(60,20,0,0.22)"], [-8, "rgba(255,240,200,0.18)"], [9, "rgba(60,20,0,0.2)"], [21, "rgba(255,240,200,0.14)"]] as const) {
    g.fillStyle = c;
    g.fillRect(x + a - 3, y, 7, h);
  }
  g.restore();
  g.strokeStyle = "#4a2206";
  g.lineWidth = 2;
  path(g, cut);
  g.stroke();
  emblem(g, x, y + 19, 14, "#241405", "#ee9a24");
  box(g, x - w - 4, y - 3, w * 2 + 8, 5, 2, "#c9b27a", "#2b2210", 1.5);
}

function gate(g: G, x: number, y: number, d: number, top: boolean) {
  const W = PIT.gate;
  g.fillStyle = "#4d5546";
  g.fillRect(x - W, y, W * 2, d);
  tread(g, x - W, y, W * 2, d);
  g.fillStyle = "rgba(0,0,0,0.4)";
  for (let a = y + 28; a < y + d; a += 30) g.fillRect(x - W, a, W * 2, 2.5);
  hazard(g, x - W, y, 9, d);
  hazard(g, x + W - 9, y, 9, d);
  g.fillStyle = "rgba(235,176,43,0.8)";
  for (let i = 0; i < 2; i++) chevron(g, x, y + d - 28 - i * 38, 40, 15);
  // темнота в глубине проезда
  const q = g.createLinearGradient(0, top ? y : y + d, 0, top ? y + d : y);
  q.addColorStop(0, "rgba(8,8,4,0.6)");
  q.addColorStop(1, "rgba(8,8,4,0)");
  g.fillStyle = q;
  g.fillRect(x - W, y, W * 2, d);
  for (const m of [-1, 1]) {
    const tx = x + m * (W + 30) - 30;
    g.fillStyle = "rgba(10,8,3,0.4)";
    g.fillRect(tx + 6, y + 8, 60, d);
    box(g, tx, y, 60, d, 3, "#4a5341", INK, 3);
    box(g, tx + 7, y + 8, 46, d - (top ? 44 : 16), 3, "#5d6751", "rgba(0,0,0,0.4)");
    if (top) {
      // лицевая грань башни
      g.fillStyle = "#363d2e";
      g.fillRect(tx + 1, y + d - 28, 58, 27);
      hazard(g, tx + 5, y + d - 10, 50, 7, 8);
    } else hazard(g, tx + 7, y + 10, 46, 9, 9);
    for (const [a, b] of [[7, 7], [53, 7], [7, d - 34], [53, d - 34]]) bolt(g, tx + a, y + b, 2.8);
    // чаша на башне
    disc(g, tx + 30, y + 44, 17, "#23261d");
    g.strokeStyle = "#98a286";
    g.lineWidth = 3;
    g.beginPath();
    g.arc(tx + 30, y + 44, 16, 0, TAU);
    g.stroke();
    disc(g, tx + 30, y + 44, 11, "#7a2f0e");
  }
}

function mast(g: G, m: { x: number; y: number; a: number }, y: number, x: number, d: number) {
  g.fillStyle = "#262b20";
  g.fillRect(x, y, PIT.side, d);
  box(g, x + 6, y + 6, PIT.side - 12, d - 12, 5, "#333a2c", INK, 3);
  g.strokeStyle = "#6f7a60";
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(m.x - 42, m.y - 38);
  g.lineTo(m.x + 42, m.y + 38);
  g.moveTo(m.x + 42, m.y - 38);
  g.lineTo(m.x - 42, m.y + 38);
  g.stroke();
  g.strokeStyle = "rgba(0,0,0,0.35)";
  g.lineWidth = 1.5;
  g.strokeRect(m.x - 44, m.y - 40, 88, 80);
  disc(g, m.x, m.y, 19, "#4d5643");
  g.save();
  g.translate(m.x, m.y);
  g.rotate(m.a);
  g.fillStyle = "rgba(6,6,3,0.5)";
  g.fillRect(12, -40, 26, 92);
  box(g, 10, -46, 26, 92, 4, "#20241a", "#0d0f0a");
  for (let i = 0; i < 4; i++) box(g, 15, -42 + i * 21.5, 17, 18, 3, "#fff6d6", "#d9c48a");
  g.restore();
}

// ---------- картинки трибун ----------

// дальние ряды за краем комнаты
interface Pic {
  c: HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
  low: boolean;
  sky?: boolean; // выше края карты: видно, только пока камера поднята к воротам «Цитадели»
}
const standArt = new WeakMap<Prop[], Pic[]>();

function standsOf(s: PitScene): Pic[] {
  const old = standArt.get(s.props);
  if (old) return old;
  const { w, h } = s;
  const out: Pic[] = [];
  const picture = (x: number, y: number, pw: number, ph: number, low: boolean, draw: (g: G) => void) => {
    const made = canvas(pw * K, ph * K);
    if (!made) return;
    made.g.scale(K, K);
    made.g.translate(-x, -y);
    draw(made.g);
    out.push({ c: made.c, x, y, w: pw, h: ph, low });
  };
  const fill = (g: G, q: Side, deep: number, seed: number) => {
    tiers(g, q, ROW * ROWS, RAIL + deep);
    for (let d = ROW * ROWS; d < RAIL + deep; d += ROW * ROWS) for (const hot of [false, true]) seats(g, q, d, seed, hot);
  };
  // темнеют к краю, лестницы продолжают ближние
  for (const right of [false, true]) {
    const x = right ? w : -OUT;
    const q: Side = { horiz: false, from: PIT.top - AISLE, to: h + LOW, rail: right ? w - RAIL : RAIL, out: right ? 1 : -1 };
    picture(x, 0, OUT, h + LOW, false, (g) => {
      fill(g, q, OUT, right ? 1 : 0);
      if (s.floor === "forge") bakeFurnaceBack(g, s, right);
      const dark = g.createLinearGradient(right ? x : x + OUT, 0, right ? x + OUT : x, 0);
      dark.addColorStop(0, "rgba(10,11,7,0.42)");
      dark.addColorStop(1, NIGHT);
      g.fillStyle = dark;
      g.fillRect(x, 0, OUT, h + LOW);
    });
  }
  picture(0, h, w, LOW, true, (g) => {
    for (const [from, to] of [[PIT.side - AISLE, w / 2], [w / 2 + PIT.gate + 60 - AISLE, w + AISLE]]) {
      const q: Side = { horiz: true, from, to, rail: h - RAIL, out: 1 };
      g.save();
      g.beginPath();
      g.rect(from < w / 2 - AISLE ? 0 : w / 2, h, w / 2, LOW);
      g.clip();
      fill(g, q, LOW, 2);
      g.restore();
    }
    // въездной тоннель под трибуной
    g.fillStyle = "#14160f";
    g.fillRect(w / 2 - PIT.gate - 14, h, PIT.gate * 2 + 28, LOW);
    g.fillStyle = "#4d5546";
    g.fillRect(w / 2 - PIT.gate, h, PIT.gate * 2, LOW);
    const dark = g.createLinearGradient(0, h, 0, h + LOW);
    dark.addColorStop(0, "rgba(10,11,7,0.4)");
    dark.addColorStop(1, NIGHT);
    // балки на стыке с боковыми трибунами
    for (const x of [0, w - 12]) box(g, x, h - 4, 12, LOW + 8, 0, "#59624d", INK, 3);
    g.fillStyle = dark;
    g.fillRect(0, h, w, LOW);
  });
  if (s.floor === "gates") {
    // верхние ряды за воротами и сами ворота
    picture(-OUT, -SKY, w + OUT * 2, SKY, false, (g) => {
      fill(g, { horiz: true, from: -OUT, to: w + OUT, rail: RAIL, out: -1 }, SKY, 3);
      const dark = g.createLinearGradient(0, 0, 0, -SKY);
      dark.addColorStop(0, "rgba(10,11,7,0.42)");
      dark.addColorStop(1, NIGHT);
      for (const x of [-12, w]) box(g, x, -SKY, 12, SKY + 4, 0, "#59624d", INK, 3);
      g.fillStyle = dark;
      g.fillRect(-OUT, -SKY, w + OUT * 2, SKY);
      bakeGates(g, s);
      g.globalCompositeOperation = "lighter";
      for (const m of [-1, 1]) spot(g, "255,150,60", towerBowl(s, m).x, towerBowl(s, m).y, 105, 96, 0.3);
      g.globalCompositeOperation = "source-over";
      const far = g.createLinearGradient(0, -110, 0, -SKY);
      far.addColorStop(0, "rgba(10,11,7,0)");
      far.addColorStop(1, NIGHT);
      g.fillStyle = far;
      g.fillRect(-OUT, -SKY, w + OUT * 2, SKY - 110);
    });
    out[out.length - 1].sky = true;
  }
  standArt.set(s.props, out);
  return out;
}

// ---------- жизнь арены ----------

export function applaud(s: PitScene, k: number) {
  s.show.cheer = Math.min(1, s.show.cheer + k);
}

// подъёмник ждёт врага: left секунд до выхода
export function callLift(s: PitScene, x: number, y: number, left: number) {
  const q = hatchAt(s, x, y);
  if (q) q.call = Math.max(0.06, left);
}
// враг выезжает или передумал
export function releaseLift(s: PitScene, x: number, y: number) {
  const q = hatchAt(s, x, y);
  if (q) q.call = 0;
}
// ящик встаёт на площадку или его забрали
export function giftLift(s: PitScene, x: number, y: number, on: boolean) {
  const q = hatchAt(s, x, y);
  if (q) q.gift = on;
}
// люк занят ящиком или увозит остов
export function liftBusy(s: PitScene, x: number, y: number) {
  const q = hatchAt(s, x, y);
  return !!q && (q.gift || !!q.wreck);
}
const hatchAt = (s: PitScene, x: number, y: number) => s.hatches.find((k) => k.x === x && k.y + s.y === y);

// подбитый на люке танк площадка увозит вниз, чтобы люк остался рабочим
export function addWreck(s: PitScene, w: SceneWreck) {
  applaud(s, 0.7);
  const q = s.hatches.find((k) => Math.abs(k.x - w.x) < LIFT_HALF + 8 && Math.abs(k.y - w.y) < LIFT_HALF + 8);
  if (q && !q.gift && !q.wreck) {
    q.wreck = w;
    if (!q.open) q.rise = 1;
    return;
  }
  w.t = 9;
  s.wrecks.push(w);
  // горят только последние, остальные быстро догорают
  for (const k of s.wrecks.slice(0, -BURNING)) k.t = Math.min(k.t ?? 0, 1.5);
}

// давно остывшие остовы навсегда ложатся на холст пола и больше ничего не стоят
function settleWrecks(s: PitScene) {
  if (s.wrecks.length <= LIVE_WRECKS) return;
  const i = s.wrecks.findIndex((k) => !k.t && !(s.moat && inMoat(s.moat, k.x, k.y, k.r * 1.6)));
  if (i < 0 || i >= s.wrecks.length - BURNING) return;
  const [k] = s.wrecks.splice(i, 1);
  stamp(s, (g) => drawWreckTank(g, k, k.y));
}

export function updateScene(s: PitScene, tanks: readonly Tank[], dt: number, ev: SceneEvents) {
  for (let i = s.props.length - 1; i >= 0; i--) {
    const p = s.props[i];
    const y = p.y + s.y;
    const t = tanks.find((q) => q.alive && q.kind !== "heli" && Math.abs(q.x - p.x) < q.radius + p.r * 0.7 && Math.abs(q.y - y) < q.radius + p.r * 0.7);
    if (t) knock(s, i, Math.atan2(y - t.y, p.x - t.x), ev);
  }
  for (let i = s.fires.length - 1; i >= 0; i--) if ((s.fires[i].t -= dt) <= 0) s.fires.splice(i, 1);

  const w = s.show;
  const exit = ev.exit();
  if (exit && !w.exit) {
    applaud(s, 1);
    w.flare = 2.6;
  }
  w.exit = exit;
  w.cheer = Math.max(0.1, w.cheer - dt * 0.26);
  w.flare = Math.max(0, w.flare - dt);
  for (let i = w.snaps.length - 1; i >= 0; i--) if ((w.snaps[i].t -= dt) <= 0) w.snaps.splice(i, 1);
  if (Math.random() < dt * (0.8 + w.cheer * 15)) {
    const q = pick(sidesOf(s), Math.random());
    const a = q.from + Math.random() * (q.to - q.from);
    const p = q.rail + q.out * Math.random() * RAIL;
    w.snaps.push({ x: q.horiz ? a : p, y: q.horiz ? p : a, t: 0.16 });
  }

  // прожекторы ведут игрока и ближайшего к нему врага
  const me = tanks[0];
  const foe = tanks.slice(1).filter((q) => q.alive).sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
  [me, foe].forEach((q, i) => {
    const b = w.beams[i];
    // на выходе босса оба луча на нём
    const to = s.boss?.t ? s.boss.at : q?.alive ? { x: q.x, y: q.y - s.y } : s.hub;
    const k = 1 - Math.exp(-dt * (i ? 1.8 : 3.4));
    b.x += (to.x - b.x) * k;
    b.y += (to.y - b.y) * k;
  });

  for (const q of s.hatches) {
    const over = (t: Tank, pad: number) => t.alive && t.kind !== "heli" && Math.abs(t.x - q.x) < pad && Math.abs(t.y - q.y - s.y) < pad;
    const rider = tanks.find((t) => t.ride && over(t, 4));
    const open = () => (q.open = Math.min(1, q.open + dt / 0.36));
    if (rider?.ride) {
      q.open = 1;
      q.rise = 1 - rider.ride / LIFT_RISE;
    } else if (q.wreck) {
      if (open() === 1 && (q.rise -= dt / 1.2) <= 0) {
        q.rise = 0;
        q.wreck = null;
      }
    } else if (q.gift) {
      if (open() === 1) q.rise = Math.min(1, q.rise + dt / LIFT_RISE);
    } else if (q.call > 0) {
      q.call -= dt; // вызов обновляют каждый кадр: если очередь сняли, люк сам закроется
      if (q.call < 0.62) open();
      q.rise = Math.max(0, q.rise - dt / 0.4);
    } else if (q.open > 0 && !tanks.some((t) => over(t, LIFT_HALF + t.radius))) {
      q.open = Math.max(0, q.open - dt / 0.45);
      if (!q.open) q.rise = 0;
    }
  }
  if (s.boss?.lift) moveBossLift(s.boss.lift, s.boss.t, s.boss.lift.y + s.y, tanks, dt);
  for (const k of s.wrecks) if (k.t) k.t = Math.max(0, k.t - dt);
  settleWrecks(s);
  if (s.crane) updateCrane(s, s.crane, me, dt, ev);
  if (s.moat) updateMoat(s.moat, dt);
}

function stamp(s: PitScene, draw: (g: G, rnd: Rnd) => void) {
  const b = ground(s, bakeFloor);
  if (!b) return;
  b.g.save();
  // в воду ничего не печатается
  if (s.moat) {
    b.g.beginPath();
    b.g.rect(0, 0, s.w, s.h);
    for (const q of s.moat.water) b.g.rect(q.x, q.y, q.w, q.h);
    b.g.clip("evenodd");
  }
  draw(b.g, Math.random);
  b.g.restore();
}

// следы гусениц остаются на полу до конца боя
export function printTracks(s: PitScene, marks: readonly Track[]) {
  stamp(s, (g) => {
    g.fillStyle = "rgba(12,14,8,0.13)";
    for (const t of marks) {
      g.save();
      g.translate(t.x, t.y - s.y);
      g.rotate(t.angle);
      g.fillRect(-5, -1.5, 10, 3);
      g.restore();
    }
  });
}

// «Цитадель» вышибла ворота: пролом рисуется поверх створок и остаётся до конца
export function breakGate(s: PitScene) {
  if (!s.boss || s.boss.broken) return;
  s.boss.broken = true;
  stamp(s, (g, rnd) => bakeBreach(g, s, rnd));
  const g = standsOf(s).find((p) => p.sky)?.c.getContext("2d");
  if (g) bakeBreach(g, s, Math.random);
  for (const m of [-1, 1]) s.fires.push({ x: s.w / 2 + m * (PIT.titan - 26), y: 104, k: 0.8, t: 1e9, s: Math.random() });
  s.show.flare = 2.6;
  applaud(s, 1);
}
// створки упали на поле, мелочь под ними разлетелась
export function dropLeaves(s: PitScene, ev: SceneEvents) {
  stamp(s, (g, rnd) => bakeLeaves(g, s, rnd));
  for (let i = s.props.length - 1; i >= 0; i--) if (s.props[i].y < 460 && Math.abs(s.props[i].x - s.w / 2) < 580) knock(s, i, Math.PI / 2, ev);
}
// остов «Цитадели» догорает на полу
export function bossRemains(s: PitScene, x: number, y: number, hull: number) {
  stamp(s, (g, rnd) => bakeRemains(g, x, y - s.y, hull, rnd));
  for (const [a, b, k] of REMAINS) s.fires.push({ x: x + a, y: y - s.y + b, k, t: 26, s: Math.random() });
  s.show.flare = 2.6;
  applaud(s, 1);
}
// широкие следы сдвоенных гусениц: a, b — середины лент от оси босса
export function printBoss(s: PitScene, x: number, y: number, hull: number, lines: readonly number[]) {
  stamp(s, (g) => {
    g.translate(x, y - s.y);
    g.rotate(hull);
    g.fillStyle = "rgba(9,8,4,0.3)";
    for (const m of [-1, 1]) for (const d of lines) g.fillRect(-4, m * d - 16, 8, 32);
  });
}

// сбитая мелочь ложится обломками на пол
function knock(s: PitScene, i: number, dir: number, ev: SceneEvents) {
  const [p] = s.props.splice(i, 1);
  ev.thud(p.x, p.y + s.y);
  stamp(s, (g, rnd) => {
    if (p.kind === "tires") {
      for (let k = 0; k < 3; k++) {
        const a = dir + (k - 1) * 0.8 + (rnd() - 0.5) * 0.4;
        const d = 20 + rnd() * 26;
        tyre(g, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, p.r * 0.8, k === 1 ? "#d9d0b8" : "");
      }
    } else if (p.kind === "hurdle") {
      for (let k = 0; k < 4; k++) {
        g.save();
        g.translate(p.x + Math.cos(dir) * 16 + (rnd() - 0.5) * 36, p.y + Math.sin(dir) * 16 + (rnd() - 0.5) * 30);
        g.rotate(rnd() * TAU);
        g.fillStyle = "rgba(0,0,0,0.35)";
        g.fillRect(-9, -1, 20, 8);
        hazard(g, -10, -4, 20, 8, 6, "#e08a2a");
        g.restore();
      }
    } else {
      // конус на боку
      g.save();
      g.translate(p.x + Math.cos(dir) * 24, p.y + Math.sin(dir) * 24);
      g.rotate(dir);
      g.fillStyle = "#e07a22";
      path(g, [-6, -8, -6, 8, 16, 2, 16, -2]);
      g.fill();
      g.fillStyle = "#efe6cc";
      path(g, [0, -5.8, 0, 5.8, 5, 4.4, 5, -4.4]);
      g.fill();
      g.fillStyle = "#a94f14";
      g.fillRect(-9, -9, 4, 18);
      g.restore();
    }
  });
}

export function sceneBlast(s: PitScene, x: number, y: number, r: number, ev: SceneEvents) {
  const ly = y - s.y;
  if (s.moat && inMoat(s.moat, x, ly, -6)) s.moat.rings.push({ x, y: ly, t: 1 });
  else if (x > PIT.side && x < s.w - PIT.side && ly > PIT.top && ly < s.h - PIT.bottom) stamp(s, (g, rnd) => scar(g, x, ly, Math.max(9, Math.min(26, r * 0.19)), rnd));
  for (let i = s.props.length - 1; i >= 0; i--) {
    const p = s.props[i];
    if (Math.hypot(p.x - x, p.y - ly) < r * 0.8 + 10) knock(s, i, Math.atan2(p.y - ly, p.x - x), ev);
  }
  applaud(s, 0.1);
}

export function sceneCollapse(s: PitScene, o: Obstacle) {
  const y0 = o.y - s.y;
  // чашу опрокинули: угли догорают на полу
  if (o.look === "bowl") s.bowls = s.bowls.filter((b) => Math.abs(b.x - o.x - o.w / 2) > 30 || Math.abs(b.y - y0 - o.h / 2) > 30);
  const at = (rnd: Rnd, m: number): [number, number] => [o.x - m + rnd() * (o.w + m * 2), y0 - m + rnd() * (o.h + m * 2)];
  stamp(s, (g, rnd) => {
    if (o.look === "box") {
      const cols = [...liveryOf(o), "#2b2920", "#55513f"];
      spot(g, "18,14,8", o.x + o.w / 2, y0 + o.h / 2, o.w * 0.75, o.h * 0.85, 0.75);
      for (let i = 0; i < 46; i++) {
        // гнутые листы гофра
        const [x, y] = at(rnd, 14);
        const l = 12 + rnd() * 26;
        g.save();
        g.translate(x, y);
        g.rotate(rnd() * TAU);
        g.fillStyle = "rgba(0,0,0,0.35)";
        g.fillRect(-l / 2 + 3, -4, l, 14);
        g.fillStyle = pick(cols, rnd());
        g.fillRect(-l / 2, -7, l, 14);
        g.fillStyle = "rgba(0,0,0,0.28)";
        for (let a = -l / 2 + 3; a < l / 2 - 2; a += 6) g.fillRect(a, -7, 2.4, 14);
        g.restore();
      }
    } else if (o.look === "fuel") {
      // бак разорвало: копоть, две половины и рваные листы
      const [cx, cy] = [o.x + o.w / 2, y0 + o.h / 2];
      spot(g, "10,8,5", cx, cy, 150, 104, 0.95);
      burn(g, cx, cy, 66, rnd);
      for (const m of [-1, 1]) {
        g.save();
        g.translate(cx + m * 56, cy + (rnd() - 0.5) * 22);
        g.rotate((rnd() - 0.5) * 0.7);
        g.scale(m, 1);
        g.fillStyle = "rgba(0,0,0,0.5)";
        g.fillRect(-20, -24, 58, 58);
        g.fillStyle = "#54200f";
        g.strokeStyle = "#1c0d07";
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(-26, -20);
        g.lineTo(-12, -30);
        g.lineTo(12, -29);
        g.quadraticCurveTo(36, -28, 36, 0);
        g.quadraticCurveTo(36, 28, 12, 29);
        g.lineTo(-18, 27);
        g.lineTo(-10, 14);
        g.lineTo(-24, 5);
        g.lineTo(-9, -6);
        g.closePath();
        g.fill();
        g.stroke();
        spot(g, "12,8,5", -8, 2, 30, 30, 0.95);
        g.fillStyle = "rgba(225,96,48,0.5)";
        g.fillRect(4, -22, 20, 6);
        g.restore();
      }
      for (let i = 0; i < 22; i++) {
        const [x, y] = at(rnd, 60);
        shard(g, x, y, 4 + rnd() * 11, rnd, ["#8a3018", "#45190c", "#2a2a22", "#b9ae93"]);
      }
    } else if (o.look === "plinth") bakePlinthRuin(g, o.x + o.w / 2, y0 + o.h / 2, rnd);
    else if (o.look === "bowl") {
      spot(g, "10,8,5", o.x + 18, y0 + 18, 70, 62, 0.9);
      for (let i = 0; i < 16; i++) {
        const [x, y] = at(rnd, 26);
        shard(g, x, y, 5 + rnd() * 11, rnd, ["#48513f", "#22251b", "#a7b192"]);
      }
      for (let i = 0; i < 12; i++) {
        const [x, y] = at(rnd, 22);
        spot(g, "255,120,40", x, y, 5, 5, 0.9);
      }
    } else if (o.look === "bags") {
      sand(g, Array.from({ length: 5 }, () => { const [x, y] = at(rnd, 4); return { x, y, r: 12 + rnd() * 14 }; }), rnd);
      for (let i = 0; i < 7; i++) {
        const [x, y] = at(rnd, 10);
        g.save();
        g.translate(x, y);
        g.rotate(rnd() * TAU);
        box(g, -11, -5, 22, 10, 4, pick(["#927c51", "#a18a5c", "#7d6a45"], rnd()), "rgba(44,34,16,0.7)", 1.4);
        g.restore();
      }
    } else {
      spot(g, "24,20,13", o.x + o.w / 2, y0 + o.h / 2, o.w * 0.8 + 14, o.h * 0.8 + 14, 0.5);
      for (let i = 0; i < 44; i++) {
        const [x, y] = at(rnd, 12);
        shard(g, x, y, 5 + rnd() * 12, rnd, ["#b1aa95", "#8b8472", "#c9c2ac", "#6d6757"]);
      }
      g.strokeStyle = "#7d4a2b";
      g.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const [x, y] = at(rnd, 6);
        const a = rnd() * TAU;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10, x + Math.cos(a + 0.6) * 20, y + Math.sin(a + 0.6) * 20);
        g.stroke();
      }
    }
  });
  const k = o.look === "fuel" ? 1.1 : o.look === "box" || o.look === "bowl" ? 0.75 : 0;
  if (!k) return;
  s.fires.push({ x: o.x + o.w * 0.5, y: y0 + o.h * 0.5, k, t: 10, s: Math.random() });
  // вечные огни места не трогаем, гаснут только старые костры от контейнеров
  for (const f of s.fires.filter((q) => q.t < 1e6).slice(0, -2)) f.t = Math.min(f.t, 1.5);
}

// ---------- слои кадра ----------

export function drawSceneGround(ctx: G, s: PitScene, time: number, low: boolean) {
  const b = ground(s, bakeFloor);
  ctx.fillStyle = NIGHT;
  for (const x of [-OUT - 900, s.w + OUT - 1]) ctx.fillRect(x, s.y, 901, s.h + (low ? LOW : 0));
  if (!s.y) ctx.fillRect(-OUT, -400, s.w + OUT * 2, 400);
  for (const p of standsOf(s)) {
    if ((p.low && !low) || (p.sky && !s.boss?.t)) continue;
    // полоса ниже комнаты видна, только когда под ней ничего нет
    const h = p.low || low ? p.h : s.h;
    ctx.drawImage(p.c, 0, 0, p.c.width, (p.c.height * h) / p.h, p.x, p.y + s.y, p.w, h);
  }
  if (b) ctx.drawImage(b.c, 0, s.y, s.w, s.h);
  if (s.moat) {
    drawMoat(ctx, s, time);
    drawSpouts(ctx, s, time);
  }
  if (s.floor === "forge") drawMelt(ctx, s, time);
  // болельщики вскакивают блоками, на радостях выше
  const amp = 0.7 + s.show.cheer * 4.2;
  ctx.save();
  ctx.translate(0, s.y);
  sidesOf(s).forEach((q, i) => seats(ctx, q, 0, i, true, (k) => amp * Math.max(0, Math.sin(time * 7.2 - k * 1.7 + i * 2.3))));
  ctx.restore();
  for (const q of s.hatches) if (q.open > 0 || q.wreck) drawHatch(ctx, q, q.y + s.y);
  if (s.boss?.lift?.open) drawBossHatch(ctx, s.boss.lift, s.boss.lift.y + s.y);
}

// груз на площадке: виден в проёме люка, растёт и светлеет, пока едет наверх. up: 0 внизу, 1 вровень с полом
export function onLift(g: G, x: number, y: number, up: number, draw: () => void, half = LIFT_HALF) {
  const z = 0.6 + 0.4 * ease(up);
  g.save();
  g.beginPath();
  // у самого верха ствол уже выше пола: край люка его не режет
  const r = half + (up > 0.7 ? (up - 0.7) * 200 : 0);
  g.rect(x - r, y - r, r * 2, r * 2);
  g.clip();
  g.save();
  g.translate(x, y);
  g.scale(z, z);
  g.translate(-x, -y);
  draw();
  g.restore();
  g.fillStyle = `rgba(8,8,4,${0.62 * (1 - up)})`;
  g.fillRect(x - half, y - half, half * 2, half * 2);
  g.restore();
}

// вся тяжёлая живопись арены заранее, пока открыт магазин
export function warm(s: PitScene) {
  ground(s, bakeFloor);
  standsOf(s);
}

// шахта люка: стенки уходят вниз
let shaft: Cut | null = null;
function paintShaft(g: G) {
  g.translate(53, 53);
  g.fillStyle = "#0c0c08";
  g.fillRect(-53, -53, 106, 106);
  g.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const r = 51 - i * 6;
    g.strokeStyle = `rgba(${110 - i * 22},${104 - i * 22},${80 - i * 18},0.9)`;
    g.strokeRect(-r, -r, r * 2, r * 2);
  }
}
// площадка подъёмника
let deck: Cut | null = null;
function paintDeck(g: G) {
  g.translate(52, 52);
  box(g, -50, -50, 100, 100, 3, "#4a5241", "#14150f", 3);
  tread(g, -47, -47, 94, 94);
  hazard(g, -50, -50, 100, 6, 7);
  hazard(g, -50, 44, 100, 6, 7);
}

function drawHatch(g: G, q: Hatch, y: number) {
  shaft ??= fixed(106, 106, 2, paintShaft);
  deck ??= fixed(104, 104, 2, paintDeck);
  g.save();
  if (shaft) put(g, shaft, q.x - 53, y - 53);
  if (q.rise < 1) spot(g, "255,130,40", q.x, y, 53, 53, 0.35 * (1 - q.rise));
  // площадка поднимает тёмный силуэт танка
  const z = 0.6 + 0.4 * ease(q.rise);
  g.translate(q.x, y);
  g.scale(z, z);
  if (deck) put(g, deck, -52, -52);
  if (q.rise < 1) {
    g.fillStyle = `rgba(8,8,4,${0.5 * (1 - q.rise)})`;
    g.fillRect(-52, -52, 104, 104);
  }
  g.restore();
  lids(g, q, y, 52 * ease(q.open));
  const w = q.wreck;
  if (w) onLift(g, q.x, y, q.rise, () => drawWreckTank(g, w, y + w.y - q.y));
}

export function drawSceneProps(ctx: G, s: PitScene) {
  // пятна прожекторов лежат на полу, под танками: свет поверх танка выбеливал его краски
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  s.show.beams.forEach((b, i) => {
    const c = poolArt(BEAMS[i]);
    ctx.globalAlpha = s.boss?.t ? 0.08 : 0.14;
    if (c && !unseen(ctx, b.x, b.y + s.y, POOL)) ctx.drawImage(c, b.x - POOL, b.y + s.y - POOL, POOL * 2, POOL * 2);
  });
  ctx.restore();
  for (const w of s.wrecks) drawWreckTank(ctx, w, w.y + s.y);
  drawChampion(ctx, s, "base");
  drawHulk(ctx, s, "base");
  for (const p of s.props) drawSmall(ctx, p, p.y + s.y);
}
// тень и метка крана ложатся на укрытия, но под танки

// стволы чемпиона нависают над полом: танк проезжает под ними
export function drawSceneOver(ctx: G, s: PitScene, time: number) {
  drawChampion(ctx, s, "guns");
  drawHulk(ctx, s, "blades");
  if (s.tower) drawRadar(ctx, s.tower.x, s.tower.y + s.y, time);
  if (s.crane) drawCraneGround(ctx, s, s.crane, time);
}

// цвет и радиус пятна у луча за игроком и луча за врагом
const BEAMS = ["255,240,204", "255,196,120"];
const POOL = 112;

// луч прожектора: конус от лампы к кругу света на полу, у круга сходит на нет. Нарисован один раз
// и тянется картинкой: контур такого размера видеокарта каждый кадр считала дольше миллисекунды
const cones = new Map<string, HTMLCanvasElement>();
function coneArt(rgb: string) {
  const old = cones.get(rgb);
  if (old) return old;
  const made = canvas(256, 256);
  if (!made) return null;
  const { g } = made;
  const q = g.createLinearGradient(0, 0, 256, 0);
  q.addColorStop(0, `rgba(${rgb},0.2)`);
  q.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = q;
  // пять вложенных конусов: к краю луч мягче
  for (let i = 0; i < 5; i++) {
    const k = 1 - i * 0.05;
    path(g, [0, 128 - 14 * k, 256, 128 - 126 * k, 256, 128 + 126 * k, 0, 128 + 14 * k]);
    g.fill();
  }
  cones.set(rgb, made.c);
  return made.c;
}
function beam(g: G, x0: number, y0: number, x: number, y: number, r: number, rgb: string, a: number) {
  const c = coneArt(rgb);
  if (!c) return;
  g.save();
  g.translate(x0, y0);
  g.rotate(Math.atan2(y - y0, x - x0));
  g.globalAlpha = a;
  g.drawImage(c, 0, -r, Math.max(r * 1.2, Math.hypot(x - x0, y - y0)), r * 2);
  g.restore();
}

// пятно света: ровный круг с мягкой кромкой
const pools = new Map<string, HTMLCanvasElement>();
function poolArt(rgb: string) {
  const old = pools.get(rgb);
  if (old) return old;
  const made = canvas(256, 256);
  if (!made) return null;
  const q = made.g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [d, a] of [[0, 1], [0.6, 0.86], [0.88, 0.74], [0.97, 0.3], [1, 0]]) q.addColorStop(d, `rgba(${rgb},${a})`);
  made.g.fillStyle = q;
  made.g.fillRect(0, 0, 256, 256);
  pools.set(rgb, made.c);
  return made.c;
}

// чаши на башнях ворот
const towersOf = (s: PitScene) =>
  [-1, 1].flatMap((m) => {
    const x = s.w / 2 + m * (PIT.gate + 30);
    return [s.floor === "gates" ? towerBowl(s, m) : { x, y: 44 }, { x, y: s.h - PIT.bottom + 44 }];
  });

const FLAGS: readonly [number, number, string][] = [
  [0, 0.27, "#e0861f"], [0, 0.62, "#b34423"], [1, 0.36, "#b34423"], [1, 0.78, "#e0861f"],
];

export function drawSceneAir(ctx: G, s: PitScene, time: number) {
  if (s.crane) drawCraneAir(ctx, s, s.crane, time);
  if (s.floor === "pad") {
    drawPadAir(ctx, s, time);
    drawSock(ctx, PIT.side - 26, s.h * 0.44 + s.y, time, 1);
    drawSock(ctx, s.w - PIT.side + 26, s.h * 0.3 + s.y, time + 2, -1);
  }
  if (s.floor === "forge") drawForgeAir(ctx, s, time);
  if (s.floor === "gates") drawThroneAir(ctx, s, time);
  const w = s.show;
  const Y = s.y;
  const masts = mastsOf(s);
  const up = 1 + Math.min(1, w.flare) * 0.9;
  const old = s.wrecks.length - 5;
  const towers = towersOf(s);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  // прожекторы: ближняя к цели мачта сверху
  w.beams.forEach((b, i) => {
    const m = masts[i ? (b.x < s.w / 2 ? 1 : 0) : b.x < s.w / 2 ? 0 : 1];
    beam(ctx, m.lx, m.ly + Y, b.x, b.y + Y, POOL, BEAMS[i], 0.085);
  });
  s.bowls.forEach((b, i) => glow(ctx, b.x, b.y + Y, 130 * (0.7 + up * 0.3), time, i * 0.23, 0.28));
  for (const f of s.fires) glow(ctx, f.x, f.y + Y, 170 * f.k + 30, time, f.s, 0.3 * Math.min(1, f.t / 4));
  // остовы догорают: огонь слабеет и гаснет, у последних ещё тлеет дым
  const burn = (q: SceneWreck) => Math.min(1, (q.t ?? 0) / 5);
  s.wrecks.forEach((q) => burn(q) && glow(ctx, q.x, q.y + Y, 100, time, q.s, 0.3 * burn(q)));
  // сигнал у ворот: красный в бою, зелёный, когда можно ехать
  const lamp = w.exit ? "110,255,120" : "255,60,40";
  for (const m of [-1, 1]) spot(ctx, lamp, s.w / 2 + m * (topGate(s.floor) + (s.floor === "gates" ? 16 : 8)), PIT.top - 12 + Y, 34, 34, 0.75 + 0.2 * Math.sin(time * 5));
  // маяки над люком: враг едет наверх; зелёные: едет ящик
  for (const q of s.hatches) {
    const busy = q.call > 0 || (q.open === 1 && q.rise > 0 && q.rise < 1 && !q.wreck);
    if (!busy && !q.gift) continue;
    for (const m of [0, Math.PI]) {
      const a = time * 7 + m;
      ctx.fillStyle = q.gift ? "rgba(110,255,120,0.1)" : "rgba(255,150,40,0.16)";
      path(ctx, [q.x, q.y + Y, q.x + Math.cos(a - 0.32) * 130, q.y + Y + Math.sin(a - 0.32) * 130, q.x + Math.cos(a + 0.32) * 130, q.y + Y + Math.sin(a + 0.32) * 130]);
      ctx.fill();
    }
    const on = Math.sin(time * 16) > 0 ? 0.95 : 0.3;
    for (const [dx, dy] of [[-58, -58], [58, -58], [-58, 58], [58, 58]]) spot(ctx, q.gift ? "110,255,120" : "255,140,30", q.x + dx, q.y + dy + Y, 18, 18, on);
  }
  s.bowls.forEach((b, i) => flame(ctx, b.x, b.y + Y + 3, 0.85 * up, time, i * 0.37 + 0.1));
  towers.forEach((b, i) => flame(ctx, b.x, b.y + Y + 2, (s.floor === "gates" && b.y < 100 ? 1.05 : 0.55) * up, time, i * 0.21 + 0.05));
  for (const f of s.fires) flame(ctx, f.x, f.y + Y, f.k * Math.min(1, f.t / 4), time, f.s);
  s.wrecks.forEach((q) => burn(q) && flame(ctx, q.x, q.y + Y, 0.7 * burn(q), time, q.s));
  for (const q of w.snaps) {
    const a = q.t / 0.16;
    spot(ctx, "255,255,255", q.x, q.y + Y, 10 + a * 24, 10 + a * 24, a);
  }
  ctx.restore();
  for (const f of s.fires) smoke(ctx, f.x, f.y + Y, f.k * 0.8, time, f.s, 2);
  s.wrecks.forEach((q, i) => burn(q) && i >= old && smoke(ctx, q.x, q.y + Y, 0.5, time, q.s, 2));
  FLAGS.forEach(([right, v, col], i) => drawFlag(ctx, right ? s.w - 56 : 34, s.h * v + Y, time + i * 1.7, col));

  // искры от чаш и пыль
  ctx.fillStyle = "#ffb060";
  for (let i = 0; i < 24; i++) {
    const v = 22 + (i % 5) * 8;
    const x = (i * 173 + time * v) % s.w;
    const y = (((i * 311 - time * v * 0.6) % s.h) + s.h) % s.h;
    ctx.globalAlpha = 0.3 + 0.3 * Math.sin(time * 4 + i * 1.7);
    ctx.fillRect(x + Math.sin(time + i) * 14, y + Y, 2.4, 2.4);
  }
  ctx.globalAlpha = 1;
}

// флаг болельщика над трибуной
function drawFlag(g: G, x: number, y: number, time: number, col: string) {
  if (unseen(g, x, y, 70)) return;
  const n = 8;
  const wave = (i: number) => Math.sin(time * 6 - i * 0.9) * i * 0.75;
  for (const pass of [0, 1]) {
    const o = pass ? 0 : 9;
    g.fillStyle = pass ? col : "rgba(8,8,4,0.4)";
    g.beginPath();
    for (let i = 0; i <= n; i++) g.lineTo(x + o + i * 5.4, y + o - 13 + wave(i));
    for (let i = n; i >= 0; i--) g.lineTo(x + o + i * 5.4, y + o + 13 + wave(i));
    g.closePath();
    g.fill();
  }
  g.fillStyle = "rgba(30,16,4,0.85)";
  for (const d of [2, 5]) {
    g.beginPath();
    for (const [i, v] of [[d, -9], [d + 1.6, 0], [d, 9], [d - 1, 9], [d + 0.6, 0], [d - 1, -9]]) g.lineTo(x + i * 5.4, y + v + wave(i));
    g.closePath();
    g.fill();
  }
  g.fillStyle = "#cbbf9c";
  g.fillRect(x - 2.5, y - 16, 4, 38);
}
