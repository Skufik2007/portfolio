import { put, shelf, type Cut } from "./scenekit";
import type { HullKind } from "./types";

export type Mk1Variant = "field" | "assault" | "expedition";
export type Mk1Colors = { body: string; turret: string; outline: string; tread: string };

const TAU = Math.PI * 2;
const VARIANTS: Mk1Variant[] = ["field", "assault", "expedition"];
const PALETTES = {
  field: { body: "#687e47", turret: "#58713d", outline: "#26351d", tread: "#171b14", mode: "blob" },
  assault: { body: "#4c5b45", turret: "#42513c", outline: "#1b281b", tread: "#111610", mode: "stripe" },
  expedition: { body: "#a48d5e", turret: "#927b50", outline: "#493c26", tread: "#211e17", mode: "sand" },
} as const;

export function randomMk1Variants(): Record<HullKind, Mk1Variant> {
  return {
    light: VARIANTS[Math.floor(Math.random() * VARIANTS.length)],
    medium: VARIANTS[Math.floor(Math.random() * VARIANTS.length)],
    heavy: VARIANTS[Math.floor(Math.random() * VARIANTS.length)],
  };
}

export function mk1Colors(variant: Mk1Variant): Mk1Colors {
  const { body, turret, outline, tread } = PALETTES[variant];
  return { body, turret, outline, tread };
}

function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function rng(seed: number) {
  let a = seed | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Все размеры — в игровых единицах старого корпуса, хитбокс не затрагивается. */
function painter(g: CanvasRenderingContext2D, r: number, variant: Mk1Variant) {
  const P = PALETTES[variant];
  const hw = r * 1.15;
  const hh = r * 0.82;
  const rr = (x: number, y: number, w: number, h: number, rad: number) => {
    rad = Math.max(0, Math.min(rad, Math.abs(w) / 2, Math.abs(h) / 2));
    g.beginPath(); g.moveTo(x + rad, y); g.arcTo(x + w, y, x + w, y + h, rad);
    g.arcTo(x + w, y + h, x, y + h, rad); g.arcTo(x, y + h, x, y, rad);
    g.arcTo(x, y, x + w, y, rad); g.closePath();
  };
  const poly = (a: number[]) => {
    g.beginPath(); g.moveTo(a[0], a[1]);
    for (let i = 2; i < a.length; i += 2) g.lineTo(a[i], a[i + 1]);
    g.closePath();
  };
  const circle = (x: number, y: number, rad: number) => { g.beginPath(); g.arc(x, y, rad, 0, TAU); };
  const armor = (path: () => void, color: string, seed = 1) => {
    path(); g.save(); g.clip();
    const grad = g.createLinearGradient(-hw, -hh, hw, hh);
    grad.addColorStop(0, shade(color, 0.17)); grad.addColorStop(0.45, color); grad.addColorStop(1, shade(color, -0.2));
    g.fillStyle = grad; g.fillRect(-100, -80, 200, 160);
    const random = rng(seed);
    if (P.mode === "blob") {
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? "rgba(35,48,24,.34)" : "rgba(183,174,110,.17)";
        g.beginPath(); g.ellipse((random() - 0.5) * hw * 2.3, (random() - 0.5) * hh * 2.3,
          hw * (0.13 + random() * 0.23), hh * (0.12 + random() * 0.24), random() * 2, 0, TAU); g.fill();
      }
    } else if (P.mode === "stripe") {
      g.strokeStyle = "rgba(25,34,25,.32)"; g.lineWidth = 5;
      for (let i = -5; i < 7; i++) { g.beginPath(); g.moveTo(-hw * 1.5 + i * 12, -hh * 1.5); g.lineTo(-hw * 1.5 + i * 12 + 18, hh * 1.5); g.stroke(); }
      g.strokeStyle = "rgba(151,143,94,.12)"; g.lineWidth = 2;
      for (let i = -4; i < 7; i++) { g.beginPath(); g.moveTo(-hw * 1.5 + i * 15, -hh * 1.5); g.lineTo(-hw * 1.5 + i * 15 + 18, hh * 1.5); g.stroke(); }
    } else {
      for (let i = 0; i < 7; i++) {
        g.fillStyle = i % 2 ? "rgba(81,67,39,.23)" : "rgba(224,207,153,.2)";
        g.beginPath(); g.ellipse((random() - 0.5) * hw * 2.4, (random() - 0.5) * hh * 2.4,
          hw * (0.12 + random() * 0.22), hh * (0.08 + random() * 0.18), random() * 3, 0, TAU); g.fill();
      }
    }
    for (let i = 0; i < 34; i++) {
      const x = (random() - 0.5) * hw * 2.4, y = (random() - 0.5) * hh * 2.4, l = 0.5 + random() * 2.2;
      g.strokeStyle = random() > 0.45 ? "rgba(225,222,183,.2)" : "rgba(28,29,20,.28)";
      g.lineWidth = 0.22 + random() * 0.28; g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (random() - 0.5) * 0.8); g.stroke();
    }
    g.restore(); path(); g.strokeStyle = P.outline; g.lineWidth = 0.65; g.stroke();
  };
  const plate = (x: number, y: number, w: number, h: number, color: string = P.body, seed = 4, rad = 0.7) => armor(() => rr(x, y, w, h, rad), color, seed);
  const bolt = (x: number, y: number) => {
    circle(x, y, 0.43); g.fillStyle = "#273021"; g.fill();
    circle(x - 0.12, y - 0.13, 0.15); g.fillStyle = "rgba(255,255,255,.38)"; g.fill();
  };
  const grill = (x: number, y: number, w: number, h: number, n = 6) => {
    rr(x, y, w, h, 0.5); g.fillStyle = "#171d15"; g.fill(); g.strokeStyle = P.outline; g.lineWidth = 0.4; g.stroke();
    g.strokeStyle = shade(P.body, 0.16); g.lineWidth = 0.35; g.beginPath();
    for (let i = 1; i < n; i++) { const xx = x + w * i / n; g.moveTo(xx, y + 0.4); g.lineTo(xx, y + h - 0.4); } g.stroke();
  };
  const lamp = (x: number, y: number) => {
    plate(x - 1, y - 1.25, 2, 2.5, shade(P.body, -0.12), 8, 0.4);
    circle(x + 0.25, y, 0.72); g.fillStyle = "#f7e7ac"; g.fill();
    circle(x + 0.05, y - 0.2, 0.22); g.fillStyle = "#fff9db"; g.fill();
  };
  const antenna = (x: number, y: number, len = 11, t = 0) => {
    circle(x, y, 0.7); g.fillStyle = "#2c3326"; g.fill();
    const sway = Math.sin(t * 2 + x) * 1.3; g.strokeStyle = "#13180f"; g.lineWidth = 0.38;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x - len * 0.55, y + sway * 0.3, x - len, y + sway); g.stroke();
  };
  // вентилятор: гнездо, крутящиеся лопасти и решётка сверху
  const fanLayer = (rad: number, layer: number) => {
    if (layer === 0) {
      circle(0.4, 0.6, rad + 0.3); g.fillStyle = "rgba(0,0,0,.25)"; g.fill();
      circle(0, 0, rad); g.fillStyle = "#242a22"; g.fill(); g.strokeStyle = P.outline; g.lineWidth = 0.6; g.stroke();
      circle(0, 0, rad * 0.75); g.fillStyle = "#10140f"; g.fill();
    } else if (layer === 1) {
      g.fillStyle = "#707967";
      for (let i = 0; i < 6; i++) { g.rotate(TAU / 6); poly([0, -0.3, rad * 0.66, -rad * 0.18, rad * 0.66, rad * 0.08]); g.fill(); }
    } else {
      circle(0, 0, rad * 0.18); g.fillStyle = "#939b83"; g.fill(); g.strokeStyle = "#4a5541"; g.lineWidth = 0.3;
      g.beginPath(); g.moveTo(-rad * 0.72, 0); g.lineTo(rad * 0.72, 0); g.moveTo(0, -rad * 0.72); g.lineTo(0, rad * 0.72); g.stroke();
    }
  };
  const fan = (x: number, y: number, rad: number, t: number) => {
    const m = rad + 2;
    g.save(); g.translate(x, y);
    for (const layer of [0, 1, 2]) {
      g.save(); if (layer === 1) g.rotate(t);
      sprite(g, `fan:${variant}:${rad}:${layer}`, -m, -m, m * 2, m * 2, q => { q.translate(m, m); painter(q, r, variant).fanLayer(rad, layer); });
      g.restore();
    }
    g.restore();
  };
  // гусеница целиком, off: сдвиг звеньев
  const links = (x0: number, x1: number, y: number, w: number, off: number) => {
    rr(x0, y - w / 2, x1 - x0, w, w * 0.32); g.fillStyle = P.tread; g.fill(); g.strokeStyle = P.outline; g.lineWidth = 0.55; g.stroke();
    g.save(); rr(x0, y - w / 2, x1 - x0, w, w * 0.32); g.clip(); const step = w * 0.36;
    for (let x = x0 - step + off; x < x1; x += step) {
      g.fillStyle = "#30362b"; g.fillRect(x, y + 0.35 - w / 2, step * 0.64, w - 0.7);
      g.fillStyle = "#596151"; g.fillRect(x, y + 0.35 - w / 2, step * 0.13, w - 0.7);
      g.fillStyle = "#747b68"; g.fillRect(x + step * 0.22, y - 0.42, step * 0.25, 0.84);
    }
    g.restore();
  };
  // ход гусеницы: шесть готовых картинок на шаг звена вместо обрезки по контуру и сотни заливок на кадр
  const track = (x0: number, x1: number, y: number, w: number, phase = 0) => {
    const step = w * 0.36, i = Math.min(5, Math.floor((phase / step - Math.floor(phase / step)) * 6));
    sprite(g, `track:${variant}:${x1 - x0}:${w}:${i}`, x0 - 1, y - w / 2 - 1, x1 - x0 + 2, w + 2,
      q => painter(q, r, variant).links(1, x1 - x0 + 1, w / 2 + 1, w, step * i / 6));
  };
  const hem = () => {
    rr(-hw - 2, -hh - 2, hw * 2 + 4, hh * 2 + 4, hh * 0.85);
    g.fillStyle = "#242a21"; g.fill(); g.strokeStyle = P.outline; g.lineWidth = 0.7; g.stroke(); g.strokeStyle = "#11150f"; g.lineWidth = 0.35;
    for (let x = -hw; x < hw; x += 2.3) { g.beginPath(); g.moveTo(x, -hh - 2); g.lineTo(x + 0.4, -hh - 0.8); g.moveTo(x, hh + 2); g.lineTo(x + 0.4, hh + 0.8); g.stroke(); }
  };
  const skirt = (t: number) => {
    const pulse = 1 + Math.sin(t * 7) * 0.018;
    g.save(); g.scale(pulse, pulse);
    sprite(g, `skirt:${variant}:${r}`, -hw - 3, -hh - 3, hw * 2 + 6, hh * 2 + 6, q => { q.translate(hw + 3, hh + 3); painter(q, r, variant).hem(); });
    g.restore();
  };
  const cable = (x0: number, x1: number, y: number) => {
    g.strokeStyle = "#26251e"; g.lineWidth = 1; g.lineCap = "round"; g.beginPath(); g.moveTo(x0, y);
    for (let x = x0; x <= x1; x += 1) g.lineTo(x, y + Math.sin(x * 0.55) * 0.35); g.stroke();
    g.strokeStyle = "#746b54"; g.lineWidth = 0.25; g.stroke(); g.lineCap = "butt";
  };
  const crate = (x: number, y: number, w = 8, h = 5, seed = 3) => {
    plate(x, y, w, h, "#6d5c3c", seed, 0.6); g.strokeStyle = "#3d3323"; g.lineWidth = 0.55; g.beginPath();
    g.moveTo(x + 1, y + 1); g.lineTo(x + w - 1, y + h - 1); g.moveTo(x + w - 1, y + 1); g.lineTo(x + 1, y + h - 1); g.stroke();
    g.fillStyle = "#93805a"; g.fillRect(x + w * 0.43, y, w * 0.14, h);
  };
  const jerry = (x: number, y: number, s = 1) => {
    g.save(); g.translate(x, y); g.scale(s, s); plate(-2.5, -3.5, 5, 7, "#596043", 5, 0.7);
    g.strokeStyle = "#313825"; g.lineWidth = 0.5; g.beginPath(); g.moveTo(-1.8, -2.5); g.lineTo(1.8, 2.5); g.moveTo(1.8, -2.5); g.lineTo(-1.8, 2.5); g.stroke();
    g.fillStyle = "#242a20"; g.fillRect(-1.2, -4, 2.4, 0.8); g.restore();
  };
  const spareLinks = (x: number, y: number, n = 5, vertical = false) => {
    for (let i = 0; i < n; i++) {
      const xx = x + (vertical ? 0 : i * 2.8), yy = y + (vertical ? i * 2.8 : 0);
      plate(xx, yy, 2.4, 2.3, "#343a30", i + 2, 0.35); g.fillStyle = "#68705e"; g.fillRect(xx + 0.3, yy + 0.9, 1.8, 0.45);
    }
  };
  const reactiveSide = (y: number, n = 6) => {
    const total = hw * 1.65, w = total / n;
    for (let i = 0; i < n; i++) { const x = -hw * 0.82 + i * w; plate(x, y - (y > 0 ? 3.3 : 0), w - 0.55, 3.3, shade(P.body, 0.04), i + 11, 0.35); bolt(x + 0.8, y + (y > 0 ? -1.5 : 1.5)); }
  };
  const smoke = (x: number, y: number, side: number) => {
    g.save(); g.translate(x, y); g.rotate(side * 0.35);
    for (let i = 0; i < 3; i++) { g.save(); g.translate(i * 1.25 * side, 0); g.rotate(side * 0.8); plate(-0.65, -1.6, 1.3, 3.2, "#343c31", i, 0.35); circle(0, -1.4, 0.48); g.fillStyle = "#161b15"; g.fill(); g.restore(); }
    g.restore();
  };
  const tarp = (x: number, y: number, w = 10, h = 6) => {
    poly([x, y + 1, x + 1, y, x + w - 1, y + 0.4, x + w, y + h - 1, x + w - 2, y + h, x + 0.5, y + h - 0.3]);
    g.fillStyle = "#777054"; g.fill(); g.strokeStyle = "#3e3c2e"; g.lineWidth = 0.45; g.stroke(); g.strokeStyle = "#aaa078"; g.lineWidth = 0.25;
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x + 1, y + i * h / 4); g.quadraticCurveTo(x + w * 0.5, y + i * h / 4 + 0.8, x + w - 1, y + i * h / 4); g.stroke(); }
    g.fillStyle = "#373b2c"; g.fillRect(x + w * 0.3, y, w * 0.12, h); g.fillRect(x + w * 0.7, y, w * 0.12, h);
  };
  const log = (x: number, y: number, len = 18) => {
    rr(x, y - 1.1, len, 2.2, 1); g.fillStyle = "#735738"; g.fill(); g.strokeStyle = "#3c3022"; g.lineWidth = 0.45; g.stroke();
    circle(x + len - 0.7, y, 0.85); g.fillStyle = "#9a7950"; g.fill(); circle(x + len - 0.7, y, 0.42); g.strokeStyle = "#5d452e"; g.stroke();
    g.fillStyle = "#31382b"; g.fillRect(x + 4, y - 1.3, 1, 2.6); g.fillRect(x + len - 5, y - 1.3, 1, 2.6);
  };
  const drum = (x: number, y: number, rad = 3.3) => {
    circle(x, y, rad); g.fillStyle = "#6c6846"; g.fill(); g.strokeStyle = P.outline; g.lineWidth = 0.55; g.stroke();
    circle(x, y, rad * 0.72); g.strokeStyle = "#969064"; g.lineWidth = 0.5; g.stroke(); g.fillStyle = "#2c3226"; g.fillRect(x - rad, y - 0.5, rad * 2, 1);
    circle(x + 1, y - 1, 0.45); g.fillStyle = "#24291f"; g.fill();
  };
  const sensor = (x: number, y: number) => {
    plate(x - 3, y - 2.2, 6, 4.4, "#38473b", 6, 0.7); circle(x + 1.5, y, 1.15); g.fillStyle = "#17252a"; g.fill();
    circle(x + 1.7, y - 0.15, 0.68); g.fillStyle = "#7fc1c4"; g.fill(); circle(x + 1.9, y - 0.4, 0.22); g.fillStyle = "#d8ffff"; g.fill();
  };
  const tool = (x: number, y: number, len = 12) => {
    g.strokeStyle = "#725538"; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y); g.stroke();
    plate(x + len - 1, y - 1.3, 3, 2.6, "#737b6e", 4, 0.35);
  };
  const plow = (x: number, width: number, heavy = false) => {
    g.save(); g.translate(x, 0);
    armor(() => poly([0, -width * 0.55, 4, -width * 0.45, 5, width * 0.45, 0, width * 0.55, -1, width * 0.4, -1, -width * 0.4]), shade(P.body, -0.09), 29);
    g.strokeStyle = "#93998b"; g.lineWidth = 0.55; g.beginPath(); g.moveTo(4, -width * 0.45); g.lineTo(5, width * 0.45); g.stroke();
    for (let i = -2; i <= 2; i++) { const yy = i * width * 0.18; poly([4.3, yy - 1, heavy ? 8 : 6.5, yy, 4.3, yy + 1]); g.fillStyle = "#626b61"; g.fill(); g.strokeStyle = P.outline; g.lineWidth = 0.35; g.stroke(); }
    g.restore();
  };
  return { rr, circle, armor, plate, bolt, grill, lamp, antenna, fan, fanLayer, track, links, skirt, hem, cable, crate, jerry, spareLinks, reactiveSide, smoke, tarp, log, drum, sensor, tool, plow, hw, hh, P };
}

// слои корпуса: "static" кэшируется в спрайт, "under" (гусеницы, юбка) и "over" (вентиляторы, антенны) рисуются живьём каждый кадр
type HullLayer = "static" | "under" | "over";

function paintMk1Hull(g: CanvasRenderingContext2D, kind: HullKind, r: number, variant: Mk1Variant, time: number, treadPhase: number, layer: HullLayer) {
  const p = painter(g, r, variant), { hw, hh, P } = p;
  const st = layer === "static";
  if (kind === "light") {
    if (layer === "under") p.skirt(time);
    if (layer === "over") {
      p.fan(-hw * 0.6, -hh * 0.43, hh * 0.34, time * 9); p.fan(-hw * 0.6, hh * 0.43, hh * 0.34, -time * 9);
      if (variant === "field") { p.antenna(-hw + 2, -hh * 0.65, 13, time); p.antenna(-hw + 2, hh * 0.65, 10, time + 2); }
      return;
    }
    if (!st) return;
    p.armor(() => p.rr(-hw, -hh, hw * 2, hh * 2, hh * 0.72), P.body, 12);
    p.grill(-hw + 3, -5, 4.5, 10, 6);
    p.lamp(hw - 2, -3.2); p.lamp(hw - 2, 3.2);
    if (variant === "field") { p.sensor(hw * 0.46, -hh * 0.35); p.cable(-2, hw - 5, hh - 2); }
    if (variant === "assault") { for (const s of [-1, 1]) for (let i = 0; i < 4; i++) p.plate(-4 + i * 5, s * hh - (s > 0 ? 2.7 : -0.1), 4.5, 2.6, shade(P.body, 0.03), i, 0.35); p.plate(hw - 1, -hh * 0.45, 3, hh * 0.9, shade(P.body, -0.08), 3, 0.5); }
    if (variant === "expedition") { p.jerry(-hw + 1, -4, 0.85); p.jerry(-hw + 1, 4, 0.85); p.tarp(-2, -hh + 1, 11, 4); for (const s of [-1, 1]) { p.plate(hw * 0.45, s * hh * 0.42 - 1.2, hw * 0.45, 2.4, "#8b805c", 4, 0.3); for (let i = 0; i < 4; i++) p.bolt(hw * 0.48 + i * 2.3, s * hh * 0.42); } }
  } else if (kind === "medium") {
    if (layer === "under") { for (const s of [-1, 1]) p.track(-hw - 1, hw + 1, s * (hh - 1), 7, treadPhase * s); return; }
    if (!st) return;
    p.armor(() => p.rr(-hw, -hh, hw * 2, hh * 2, 4), P.body, 15);
    g.beginPath(); g.moveTo(hw - 7, -hh + 2); g.lineTo(hw - 1, -hh + 5); g.lineTo(hw - 1, hh - 5); g.lineTo(hw - 7, hh - 2); g.closePath(); g.fillStyle = "rgba(255,255,255,.1)"; g.fill();
    p.grill(-hw + 3, -6, 6, 12, 7); p.lamp(hw - 2, -hh + 5); p.lamp(hw - 2, hh - 5);
    if (variant === "field") { for (const s of [-1, 1]) { p.crate(-hw + 3, s * hh - (s > 0 ? 4.2 : -0.4), 8, 4.2, 4); p.crate(-hw + 12, s * hh - (s > 0 ? 4.2 : -0.4), 6, 4.2, 6); } p.spareLinks(hw - 5, -5.5, 5, true); p.cable(-hw + 14, hw - 9, -hh + 3); p.tool(-hw + 13, hh - 3, 12); }
    if (variant === "assault") { p.reactiveSide(-hh + 0.2, 6); p.reactiveSide(hh - 0.2, 6); for (let i = 0; i < 4; i++) p.plate(hw - 6, -hh + 5 + i * 5.4, 4, 4.8, shade(P.body, 0.05), i, 0.35); }
    if (variant === "expedition") { p.plow(hw - 2, hh * 1.5); p.circle(-hw * 0.48, 0, 3.1); g.fillStyle = "#2a3027"; g.fill(); p.circle(-hw * 0.48, 0, 1.7); g.fillStyle = "#121711"; g.fill(); p.cable(-hw * 0.48 + 2, hw - 6, 1); p.crate(-hw + 2, -hh + 2, 6, 5, 8); p.tool(-hw + 12, hh - 3, 12); }
  } else {
    if (layer === "under") { for (const s of [-1, 1]) for (const d of [hh - 1, hh - 7]) p.track(-hw - 1, hw + 1, s * d, 5.2, treadPhase * s); return; }
    if (!st) return;
    p.armor(() => p.rr(-hw, -hh + 2, hw * 2, (hh - 2) * 2, 4), P.body, 18);
    p.grill(-hw + 3, -6, 6.5, 12, 7); p.lamp(hw - 1.5, -hh + 6); p.lamp(hw - 1.5, hh - 6);
    if (variant === "field") { for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const w = hw * 1.75 / 6, x = -hw * 0.87 + i * w; p.plate(x, s * hh - (s > 0 ? 4.5 : 0), w - 0.45, 4.5, shade(P.body, -0.02), i, 0.35); p.bolt(x + 0.8, s * hh - (s > 0 ? 2.1 : -2.1)); } p.spareLinks(hw - 5, -7, 6, true); p.crate(-r * 0.65, -r * 0.48, 6, r * 0.96, 5); }
    if (variant === "assault") { p.reactiveSide(-hh + 2.2, 7); p.reactiveSide(hh - 2.2, 7); for (let i = 0; i < 5; i++) p.plate(hw - 6, -hh + 6 + i * 5.1, 4.2, 4.5, shade(P.body, 0.06), i, 0.35); p.plow(hw - 1, hh * 1.8, true); }
    if (variant === "expedition") { p.drum(-hw + 1, -4, 3.2); p.drum(-hw + 1, 4, 3.2); p.log(-hw * 0.4, -hh + 2, hw * 1.15); p.log(-hw * 0.4, hh - 2, hw * 1.15); p.tarp(-5, -hh + 3, 12, 5); p.crate(hw * 0.15, hh - 7, 9, 5, 9); }
  }
}

function paintMk1TurretDetails(g: CanvasRenderingContext2D, r: number, variant: Mk1Variant, time: number, live: boolean) {
  const p = painter(g, r, variant);
  // антенна качается: рисуется живьём, остальное в кэше
  if (live) { if (variant === "field") p.antenna(-r * 0.48, -r * 0.25, 9, time); return; }
  if (variant === "field") { p.plate(1, -r * 0.53, 3, 1.6, "#394b3b", 5, 0.4); p.circle(3, -r * 0.53 + 0.8, 0.45); g.fillStyle = "#9fc6bd"; g.fill(); }
  if (variant === "assault") { p.smoke(-1, -r * 0.58, -1); p.smoke(-1, r * 0.58, 1); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) p.plate(-4 + i * 3, s * r * 0.54 - (s > 0 ? 2.2 : 0), 2.6, 2.2, shade(p.P.turret, 0.05), i, 0.3); }
  if (variant === "expedition") { p.crate(-r * 0.67, -3.8, 5, 7.6, 7); p.tarp(-2, r * 0.37, 8, 3.2); }
}

// Процедурная текстура строится один раз на комплект, а не сотни операций каждый кадр.
// Картинка вдвое плотнее экрана: сжатая сильнее рябит и мылится, увеличенная расплывается
const DENSITY = [1.5, 2, 3, 4, 6, 8, 12];
const kit = shelf(1024);
const sprites = new Map<string, Cut | null>();
function sprite(g: CanvasRenderingContext2D, id: string, x: number, y: number, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  const m = g.getTransform();
  const px = Math.hypot(m.a, m.b);
  const k = DENSITY.find(d => d >= px * 1.7) ?? 12;
  const key = `${id}:${k}`;
  let art = sprites.get(key);
  if (art === undefined) sprites.set(key, art = kit(w, h, k, paint));
  if (art) put(g, art, x, y);
}
const body = (g: CanvasRenderingContext2D, id: string, r: number, camo: string, paint: (g: CanvasRenderingContext2D) => void) =>
  sprite(g, `${id}:${r}:${camo}`, -r * 2.5, -r * 2.5, r * 5, r * 5, q => { q.translate(r * 2.5, r * 2.5); if (camo) q.filter = camo; paint(q); });

// фильтр ставится, только когда он есть: разбор даже пустого стоил полмиллисекунды на кадр
export function drawMk1Hull(g: CanvasRenderingContext2D, kind: HullKind, r: number, variant: Mk1Variant, time: number, treadPhase: number, camo = "") {
  // кэш: только неподвижная часть; гусеницы и юбка под ней, вентиляторы и антенны над ней рисуются каждый кадр
  g.save();
  if (camo) g.filter = camo;
  paintMk1Hull(g, kind, r, variant, time, treadPhase, "under");
  g.restore();
  body(g, `hull:${kind}:${variant}`, r, camo, q => paintMk1Hull(q, kind, r, variant, 0, 0, "static"));
  g.save();
  if (camo) g.filter = camo;
  paintMk1Hull(g, kind, r, variant, time, treadPhase, "over");
  g.restore();
}

export function drawMk1TurretDetails(g: CanvasRenderingContext2D, r: number, variant: Mk1Variant, time: number, camo = "") {
  body(g, `turret:${variant}`, r, camo, q => paintMk1TurretDetails(q, r, variant, 0, false));
  if (variant === "field") {
    g.save();
    if (camo) g.filter = camo;
    paintMk1TurretDetails(g, r, variant, time, true);
    g.restore();
  }
}
