// Контейнерный двор: асфальт с разметкой мест и мостовой кран, который бросает на поле контейнеры.
import { boxArt } from "./covers";
import { PIT, type Crane, type PitScene } from "./rooms";
import { blot, bolt, box, canvas, disc, hazard, INK, path, pick, spot, type G, type Rnd, type SceneEvents } from "./scenekit";
import type { Rect, Tank } from "./types";

const BW = 176;
const BH = 76;
const AIM = 1.35; // столько мигает место сброса

export function bakeAsphalt(g: G, x0: number, y0: number, x1: number, y1: number, rnd: Rnd) {
  g.fillStyle = "#4c4d47";
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
  const at = (): [number, number] => [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)];
  for (let i = 0; i < 70; i++) spot(g, pick(["34,35,32", "96,94,84", "58,56,48"], rnd()), ...at(), 60 + rnd() * 140, 40 + rnd() * 90, 0.3);
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = pick(["rgba(24,25,22,0.5)", "rgba(150,148,136,0.3)", "rgba(100,99,90,0.4)"], rnd());
    const [x, y] = at();
    g.fillRect(x, y, 1 + rnd() * 2.2, 1 + rnd() * 1.6);
  }
  // заплаты
  for (let i = 0; i < 13; i++) {
    const [x, y] = at();
    const [w, h] = [50 + rnd() * 130, 40 + rnd() * 90];
    g.fillStyle = pick(["rgba(30,31,28,0.55)", "rgba(110,108,96,0.28)"], rnd());
    g.fillRect(x, y, w, h);
    g.strokeStyle = "rgba(16,16,13,0.5)";
    g.lineWidth = 3;
    g.strokeRect(x, y, w, h);
  }
  // трещины, залитые битумом
  g.strokeStyle = "rgba(16,16,14,0.75)";
  g.lineWidth = 3;
  g.lineJoin = "round";
  for (let i = 0; i < 16; i++) {
    let [x, y] = at();
    const a = rnd() * 6.28;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += Math.cos(a + (rnd() - 0.5) * 1.5) * 26;
      y += Math.sin(a + (rnd() - 0.5) * 1.5) * 26;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // масло
  for (let i = 0; i < 12; i++) {
    const [x, y] = at();
    const r = 14 + rnd() * 26;
    g.fillStyle = "rgba(12,12,11,0.6)";
    blot(g, x, y, r, rnd, 0.35);
    g.fill();
    spot(g, "90,110,150", x - r * 0.2, y - r * 0.2, r * 0.6, r * 0.4, 0.22);
  }
}

// краска двора: места под контейнеры с номерами
export function paintBays(p: G, s: PitScene) {
  const l = PIT.side + 42;
  const t = PIT.top + 60;
  p.font = '900 46px "Arial Black", Arial, sans-serif';
  p.textAlign = "center";
  p.textBaseline = "middle";
  let n = 1;
  for (let y = t; y + 200 < s.h - PIT.bottom - 20; y += 224) {
    for (const [x, w] of [[l, 250], [l + 300, 200], [s.w - l - 500, 200], [s.w - l - 250, 250]]) {
      p.strokeStyle = "#e6b02e";
      p.lineWidth = 6;
      for (const [a, b, c, d] of [[x, y + 34, x, y], [x + w, y + 34, x + w, y], [x, y + 154, x, y + 188], [x + w, y + 154, x + w, y + 188]]) {
        p.beginPath();
        p.moveTo(a, b);
        p.lineTo(c, d);
        p.lineTo(c + (c === x ? 40 : -40), d);
        p.stroke();
      }
      p.fillStyle = "#e6b02e";
      p.fillText(String(n++).padStart(2, "0"), x + w / 2, y + 96);
    }
  }
}

// ---------- кран ----------

export function updateCrane(s: PitScene, c: Crane, me: Tank, dt: number, ev: SceneEvents) {
  c.t += dt;
  const to = (x: number, y: number) => {
    const d = Math.hypot(x - c.x, y - c.y);
    const v = Math.min(d, 330 * dt);
    if (d > 0.5) {
      c.x += ((x - c.x) / d) * v;
      c.y += ((y - c.y) / d) * v;
    }
    return d < 2;
  };
  const home = PIT.top + 90;
  if (c.stage === "wait") {
    if (c.t < 6 || !c.left || !me.alive || !ev.fighting()) return;
    // место у игрока, но не на люке и не вплотную к укрытиям: проехать должно быть можно
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * 6.28;
      const r = i * 8;
      const q: Rect = { x: me.x + Math.cos(a) * r - BW / 2, y: me.y - s.y + Math.sin(a) * r - BH / 2, w: BW, h: BH };
      if (q.y < PIT.top + 120 || q.y + BH > s.h - PIT.bottom - 90 || !ev.free({ ...q, y: q.y + s.y })) continue;
      c.target = q;
      c.stage = "go";
      c.t = 0;
      return;
    }
    c.t = 4;
  } else if (c.stage === "go" && c.target) {
    if (to(c.target.x + BW / 2, c.target.y + BH / 2)) {
      c.stage = "aim";
      c.t = 0;
      ev.beep(c.x, c.y + s.y);
    }
  } else if (c.stage === "aim" && c.target) {
    if (c.t < AIM) return;
    ev.drop({ ...c.target, y: c.target.y + s.y }, c.load ?? 0.5);
    s.show.cheer = Math.min(1, s.show.cheer + 0.4);
    c.target = null;
    c.load = null;
    c.left--;
    c.stage = "back";
    c.t = 0;
  } else if (to(s.w / 2, home) && c.t > 3) {
    c.load = Math.random();
    c.stage = "wait";
    c.t = 0;
  }
}

// тень балки и груза, метка места сброса
export function drawCraneGround(ctx: G, s: PitScene, c: Crane, time: number) {
  const y = c.y + s.y;
  ctx.fillStyle = "rgba(6,6,4,0.2)";
  for (const d of [-34, 14]) ctx.fillRect(PIT.side, y + d + 46, s.w - PIT.side * 2, 20);
  const fall = c.stage === "aim" ? Math.max(0, (c.t - AIM + 0.22) / 0.22) : 0;
  const q = c.target;
  if (q) {
    const hot = c.stage === "aim";
    ctx.fillStyle = `rgba(${hot ? "255,60,30" : "255,170,40"},${hot ? 0.2 + 0.16 * Math.sin(time * 22) : 0.12})`;
    ctx.fillRect(q.x, q.y + s.y, q.w, q.h);
    ctx.strokeStyle = hot ? (Math.sin(time * 22) > 0 ? "#ff4a2a" : "#ffd257") : "#e6a52a";
    ctx.lineWidth = 5;
    ctx.setLineDash([22, 12]);
    ctx.lineDashOffset = -time * 40;
    ctx.strokeRect(q.x - 6, q.y + s.y - 6, q.w + 12, q.h + 12);
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }
  if (c.load !== null) {
    const o = 30 * (1 - fall);
    ctx.fillStyle = `rgba(6,6,4,${0.3 + 0.25 * fall})`;
    ctx.fillRect(c.x - BW / 2 + o, y - BH / 2 + o * 1.5, BW, BH);
  }
}

export function drawCraneAir(ctx: G, s: PitScene, c: Crane, time: number) {
  const y = c.y + s.y;
  const fall = c.stage === "aim" ? Math.max(0, (c.t - AIM + 0.22) / 0.22) : 0;
  const sway = c.stage === "go" || c.stage === "back" ? Math.sin(time * 2.4) * 6 : Math.sin(time * 1.4) * 2;
  const x = c.x;
  if (c.load !== null) {
    // груз ближе к зрителю, чем поле: крупнее, при броске садится в свой размер
    const k = 1.16 - 0.16 * fall;
    const art = boxArt(c.load);
    ctx.save();
    ctx.translate(x + sway * (1 - fall), y - 8 * (1 - fall));
    ctx.scale(k, k);
    if (art) ctx.drawImage(art.c, -BW / 2 - art.pad, -BH / 2 - art.pad, BW + art.pad * 2, BH + art.pad * 2);
    ctx.restore();
    if (!fall) {
      ctx.strokeStyle = "#1a1b15";
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.moveTo(x + a * 20, y + b * 12);
        ctx.lineTo(x + sway + a * 84, y - 8 + b * 34);
      }
      ctx.stroke();
    }
  }
  // балки готовой картинкой: от трибуны до трибуны меняется только место
  const span = beams(s.w);
  if (span) ctx.drawImage(span, 0, y - 64, s.w, 128);
  // тележка с мигалкой
  const cart = trolley();
  if (cart) ctx.drawImage(cart, x - 40, y - 56, 80, 112);
  if (c.stage !== "wait") {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const a = time * 8;
    ctx.fillStyle = "rgba(255,150,40,0.14)";
    path(ctx, [x, y - 36, x + Math.cos(a - 0.3) * 150, y - 36 + Math.sin(a - 0.3) * 150, x + Math.cos(a + 0.3) * 150, y - 36 + Math.sin(a + 0.3) * 150]);
    ctx.fill();
    spot(ctx, "255,150,50", x, y - 36, 34, 34, 0.8);
    ctx.restore();
  }
}

const once = new Map<string, HTMLCanvasElement>();
function art(key: string, w: number, h: number, paint: (g: G) => void) {
  const old = once.get(key);
  if (old) return old;
  const made = canvas(w * 2, h * 2);
  if (!made) return null;
  made.g.scale(2, 2);
  paint(made.g);
  once.set(key, made.c);
  return made.c;
}

// две фермы: между ними видно поле
const beams = (w: number) => art(`span:${w}`, w, 128, (ctx) => {
  const y = 64;
  const x0 = 60;
  const len = w - 120;
  for (const d of [-42, 26]) {
    ctx.fillStyle = "#d9971f";
    ctx.fillRect(x0, y + d, len, 16);
    ctx.fillStyle = "rgba(255,240,190,0.45)";
    ctx.fillRect(x0, y + d, len, 2.5);
    ctx.fillStyle = "rgba(60,30,4,0.5)";
    ctx.fillRect(x0, y + d + 12, len, 4);
    ctx.strokeStyle = "rgba(50,28,6,0.65)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let a = 0, i = 0; a < len; a += 26, i++) {
      ctx.moveTo(x0 + a, y + d + (i % 2 ? 2 : 13));
      ctx.lineTo(x0 + a + 26, y + d + (i % 2 ? 13 : 2));
    }
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.strokeRect(x0, y + d, len, 16);
  }
  for (const ex of [x0 - 16, x0 + len - 32]) {
    box(ctx, ex, y - 58, 48, 116, 4, "#4a5341", INK, 3);
    hazard(ctx, ex + 6, y - 52, 36, 12, 9);
    hazard(ctx, ex + 6, y + 40, 36, 12, 9);
    for (const b of [-24, 24]) bolt(ctx, ex + 24, y + b, 5);
  }
});

const trolley = () => art("cart", 80, 112, (ctx) => {
  const x = 40;
  const y = 56;
  box(ctx, x - 34, y - 50, 68, 100, 5, "#39402f", INK, 3);
  box(ctx, x - 24, y - 20, 48, 40, 4, "#c07f18", INK, 2);
  for (const b of [-9, 0, 9]) {
    ctx.fillStyle = "rgba(20,16,8,0.7)";
    ctx.fillRect(x - 22, y + b - 1.5, 44, 3);
  }
  disc(ctx, x, y - 36, 7, "#ff8a2a");
});
