// Вид ствола при синергиях усилений башни: накладки поверх ствола любого орудия.
// Геометрия ствола (BarrelGeom) задаётся в render.ts для каждой башни.
import { rr } from "./parts";
import { COMBO_DEFS, COMBOS, type ComboId, type ModSlot } from "./types";

const DARK = "#20241c";
const EDGE = "#1a2014";
const METAL = "#3a4232";

export interface BarrelGeom {
  a: number; // где ствол выходит из башни
  b: number; // конец трубы (без дульного устройства)
  hw: number; // половина толщины
  tip: number; // самая дальняя точка орудия
}

// первая собранная синергия из двух усилений башни
export function turretCombo(mods: ModSlot[]): ComboId | undefined {
  const ids: string[] = mods.map((m) => m.id);
  return COMBOS.find((c) => ids.includes(c.parts[0]) && ids.includes(c.parts[1]))?.id;
}

// синергии, которые меняют саму трубу: длиннее, тоньше или толще
export function barrelShape(combo: ComboId | undefined): { len: number; w: number } {
  if (combo === "apHe") return { len: 8, w: 1 };
  if (combo === "supersonic") return { len: 12, w: 0.65 };
  if (combo === "ramShell") return { len: 0, w: 1.3 };
  return { len: 0, w: 1 };
}

export function drawBarrelCombo(ctx: CanvasRenderingContext2D, combo: ComboId, g: BarrelGeom, time: number) {
  const { a, b, hw, tip } = g;
  const len = b - a;
  if (len <= 2) return;
  const col = COMBO_DEFS[combo].color;
  const at = (k: number) => a + k * len;
  ctx.save();
  ctx.lineJoin = "round";
  switch (combo) {
    case "superconduct": {
      // медные кольца в инее, по верху проскакивают искры
      for (const k of [0.15, 0.33, 0.51, 0.69, 0.87]) {
        const x = at(k);
        ctx.fillStyle = "#b0784a";
        ctx.strokeStyle = EDGE;
        ctx.lineWidth = 0.6;
        rr(ctx, x - 1.1, -hw - 1, 2.2, hw * 2 + 2, 0.6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "rgba(230,250,255,0.6)";
        ctx.fillRect(x - 1.1, -hw - 1, 2.2, 2);
      }
      if (Math.random() < 0.5) {
        glow(ctx, col, 6);
        zap(ctx, at(0.15), -hw - 1.2, at(0.87), -hw - 1.2, "#e6f6ff");
      }
      break;
    }
    case "electrolyte": {
      // два медных электрода вдоль дула, между концами зелёная дуга
      ctx.fillStyle = "#b08a5a";
      for (const s of [-1, 1]) ctx.fillRect(b - 6, s * (hw + 0.6) - 0.8, tip + 5 - (b - 6), 1.6);
      if (Math.random() < 0.7) {
        glow(ctx, col, 6);
        zap(ctx, tip + 4, -(hw + 0.6), tip + 4, hw + 0.6, col);
      }
      break;
    }
    case "splash": {
      // дырявый кожух: из отверстий светится и сочится кислота
      ctx.fillStyle = "#4a5226";
      ctx.strokeStyle = EDGE;
      ctx.lineWidth = 0.8;
      rr(ctx, at(0.05), -hw - 1, len * 0.85, hw * 2 + 2, 1.5);
      ctx.fill();
      ctx.stroke();
      glow(ctx, col, 4);
      ctx.fillStyle = col;
      for (let k = 0.12; k < 0.88; k += 0.15) {
        for (const s of [-1, 1]) {
          circle(ctx, at(k), s * hw * 0.55, 0.9);
          ctx.fill();
        }
      }
      ctx.shadowBlur = 0;
      drip(ctx, at(0.3), hw + 1.2, time, 0, col);
      drip(ctx, at(0.7), hw + 1.2, time, 0.4, col);
      break;
    }
    case "brittle": {
      // кольца-компрессоры пульсируют холодом
      glow(ctx, col, 5);
      for (let i = 0; i < 4; i++) {
        const x = at(0.12 + i * 0.22);
        const p = Math.sin(time * 6 - i) * 0.8;
        ctx.fillStyle = col;
        ctx.strokeStyle = EDGE;
        ctx.lineWidth = 0.6;
        rr(ctx, x - 1.2, -hw - 1.2 - p, 2.4, hw * 2 + 2.4 + p * 2, 0.8);
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case "bowling": {
      // пружина отката у казны сжимается и разжимается
      const squeeze = 1 - 0.15 * Math.max(0, Math.sin(time * 3));
      const span = len * 0.55 * squeeze;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= 12; i++) ctx.lineTo(a + (span * i) / 12, i % 2 ? -hw - 1 : hw + 1);
      ctx.stroke();
      break;
    }
    case "steam": {
      // клапаны на стволе, из них клубится пар
      [0.2, 0.5, 0.8].forEach((k, i) => {
        const x = at(k);
        ctx.fillStyle = METAL;
        ctx.strokeStyle = EDGE;
        ctx.lineWidth = 0.6;
        rr(ctx, x - 1.25, -hw - 2.5, 2.5, 2.5, 0.6);
        ctx.fill();
        ctx.stroke();
        const q = (time * 0.9 + i / 3) % 1;
        ctx.globalAlpha = (1 - q) * 0.55;
        ctx.fillStyle = "rgb(235,245,240)";
        circle(ctx, x + q * 2, -hw - 2.5 - q * 6, 1.2 + q * 3);
        ctx.fill();
        ctx.globalAlpha = 1;
      });
      break;
    }
    case "thermoshock": {
      // красно-голубая спираль бежит по стволу
      ctx.beginPath();
      ctx.rect(a, -hw, len, hw * 2);
      ctx.clip();
      const step = Math.max(4, hw * 1.8);
      const ph = (time * 6) % step;
      ctx.lineWidth = 1.6;
      for (let x = a - step * 2 + ph; x < b + step; x += step) {
        ctx.strokeStyle = "#ff7a4a";
        ctx.beginPath();
        ctx.moveTo(x, hw);
        ctx.lineTo(x + step / 2, -hw);
        ctx.stroke();
        ctx.strokeStyle = "#bfe9ff";
        ctx.beginPath();
        ctx.moveTo(x + step / 2, hw);
        ctx.lineTo(x + step, -hw);
        ctx.stroke();
      }
      break;
    }
    case "napalm": {
      // трубка запальника под дулом, на конце пляшет огонёк
      ctx.fillStyle = METAL;
      ctx.strokeStyle = EDGE;
      ctx.lineWidth = 0.6;
      rr(ctx, b - 8, hw + 0.4, 7, 2.6, 1);
      ctx.fill();
      ctx.stroke();
      const f = 0.6 + 0.4 * Math.sin(time * 24);
      glow(ctx, "#ff7a3a", 6);
      ctx.fillStyle = `rgba(255, ${140 + 90 * f}, 60, 0.9)`;
      circle(ctx, b, hw + 1.7, 1.3 * f + 0.4);
      ctx.fill();
      break;
    }
    case "chainReaction": {
      // гранёный ствол из призм, между гранями проскакивает разряд
      const n = 4;
      const w = len / n;
      const h = hw + 1.4;
      for (let i = 0; i < n; i++) {
        const x = a + i * w;
        const c = Math.min(2, w * 0.3);
        ctx.beginPath();
        ctx.moveTo(x, -hw);
        ctx.lineTo(x + c, -h);
        ctx.lineTo(x + w - c, -h);
        ctx.lineTo(x + w, -hw);
        ctx.lineTo(x + w, hw);
        ctx.lineTo(x + w - c, h);
        ctx.lineTo(x + c, h);
        ctx.lineTo(x, hw);
        ctx.closePath();
        ctx.fillStyle = "#4a6a64";
        ctx.strokeStyle = EDGE;
        ctx.lineWidth = 0.6;
        ctx.fill();
        ctx.stroke();
      }
      if (Math.random() < 0.6) {
        const i = Math.floor(Math.random() * n);
        glow(ctx, col, 6);
        zap(ctx, a + i * w + w / 2, -h, a + i * w + w, h, "#e6f6ff");
      }
      break;
    }
    case "billiard": {
      // отбойные кольца скользят по стволу к дулу
      for (let i = 0; i < 3; i++) {
        const x = a + (((time * 10 + i * 9) % 27) / 27) * len;
        ctx.fillStyle = col;
        ctx.strokeStyle = EDGE;
        ctx.lineWidth = 0.6;
        rr(ctx, x - 1, -hw - 1.4, 2, hw * 2 + 2.8, 0.6);
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case "apHe": {
      // ствол длиннее (barrelShape), тяжёлый дульный тормоз и оранжевая метка
      ctx.fillStyle = DARK;
      ctx.strokeStyle = EDGE;
      ctx.lineWidth = 0.6;
      rr(ctx, tip - 1, -hw - 2.1, 6, hw * 2 + 4.2, 1);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(tip, -hw - 0.6, 4, 1.4);
      ctx.fillRect(tip, hw - 0.8, 4, 1.4);
      ctx.fillStyle = col;
      ctx.fillRect(at(0.55), -hw, 3, hw * 2);
      break;
    }
    case "shrapnel": {
      // решётчатый кожух вокруг ствола
      const x0 = at(0.05);
      const x1 = b - len * 0.05;
      const h = hw + 1.2;
      ctx.strokeStyle = col;
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      for (let x = x0; x < x1 - 0.5; x += 3) {
        const x2 = Math.min(x + 3, x1);
        ctx.moveTo(x, -h);
        ctx.lineTo(x2, h);
        ctx.moveTo(x2, -h);
        ctx.lineTo(x, h);
      }
      ctx.rect(x0, -h, x1 - x0, h * 2);
      ctx.stroke();
      break;
    }
    case "supersonic": {
      // ствол тоньше и длиннее (barrelShape), с дула срывается конус удара
      const q = (time * 2) % 1;
      ctx.globalAlpha = 1 - q;
      ctx.strokeStyle = col;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(tip + q * 4, -hw - 1 - q * 4);
      ctx.lineTo(tip + 2 + q * 6, 0);
      ctx.lineTo(tip + q * 4, hw + 1 + q * 4);
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case "ramShell": {
      // толстый ствол (barrelShape), кольца-ускорители загораются по очереди
      for (let i = 0; i < 4; i++) {
        const x = at(0.12 + i * 0.22);
        const on = (((time * 3 - i * 0.3) % 1) + 1) % 1 < 0.3;
        if (on) glow(ctx, col, 6);
        ctx.fillStyle = on ? col : "#3a3440";
        ctx.strokeStyle = EDGE;
        ctx.lineWidth = 0.6;
        rr(ctx, x - 1, -hw - 1, 2, hw * 2 + 2, 0.6);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

function glow(ctx: CanvasRenderingContext2D, color: string, blur: number) {
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2);
}

function zap(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < 5; i++) {
    const k = i / 5;
    ctx.lineTo(x1 + (x2 - x1) * k + (Math.random() - 0.5) * 2, y1 + (y2 - y1) * k + (Math.random() - 0.5) * 2);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

// капля срывается с точки и падает, тая
function drip(ctx: CanvasRenderingContext2D, x: number, y: number, time: number, ph: number, color: string) {
  const k = (time * 1.4 + ph) % 1;
  ctx.globalAlpha = 1 - k;
  ctx.fillStyle = color;
  circle(ctx, x, y + k * 6, 0.7);
  ctx.fill();
  ctx.globalAlpha = 1;
}
