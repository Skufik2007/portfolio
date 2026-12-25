// Облик корпусов: у каждого корпуса игрока и типа врага свой силуэт.
// Всё укладывается в прямоугольник hw x hh, чтобы навесные детали вставали на места.
import { rr } from "./parts";
import type { HullKind, Tank } from "./types";

const TAU = Math.PI * 2;

export type HullLook = "hover" | "veteran" | "fortress" | "apc" | "assault" | "flamer" | "arv" | "guard" | "classic";

export interface TankColors {
  body: string;
  turret: string;
  outline: string;
  tread: string;
}

export function hullLook(t: Tank, playerHull: HullKind | undefined): HullLook {
  if (t.kind === "player") return playerHull === "light" ? "hover" : playerHull === "heavy" ? "fortress" : "veteran";
  if (t.kind === "light") return "apc";
  if (t.kind === "heavy") return "assault";
  if (t.kind === "flamer") return "flamer";
  if (t.kind === "medic") return "arv";
  if (t.kind === "guard") return "guard";
  return "classic";
}

export function drawHullBody(ctx: CanvasRenderingContext2D, t: Tank, look: HullLook, c: TankColors, time = 0) {
  const hw = t.radius * 1.15;
  const hh = t.radius * 0.82;
  switch (look) {
    case "hover": {
      // «Ховер»: воздушная подушка, юбка дышит, на корме два вентилятора
      const pu = 1 + Math.sin(time * 8) * 0.03;
      ctx.fillStyle = c.tread;
      rr(ctx, (-hw - 3) * pu, (-hh - 3) * pu, (hw * 2 + 6) * pu, (hh * 2 + 6) * pu, hh * 0.9);
      ctx.fill();
      ctx.fillStyle = c.body;
      ctx.strokeStyle = c.outline;
      ctx.lineWidth = 2;
      rr(ctx, -hw, -hh, hw * 2, hh * 2, hh * 0.75);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.18)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hw * 0.55, -hh * 0.65);
      ctx.quadraticCurveTo(hw * 0.95, 0, hw * 0.55, hh * 0.65);
      ctx.stroke();
      for (const side of [-1, 1]) {
        const fx = -hw * 0.62;
        const fy = side * hh * 0.45;
        const fr = hh * 0.36;
        ctx.fillStyle = "#20241c";
        ctx.strokeStyle = c.outline;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(fx, fy, fr, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate(time * 20 * side);
        ctx.fillStyle = "rgba(200, 210, 190, 0.55)";
        ctx.fillRect(-fr * 0.85, -0.8, fr * 1.7, 1.6);
        ctx.fillRect(-0.8, -fr * 0.85, 1.6, fr * 1.7);
        ctx.restore();
      }
      break;
    }
    case "apc": {
      // БТР 6x6: раскачивается на ходу, лодочный корпус с острым носом
      ctx.translate(0, Math.sin(t.treadPhase * 0.12) * 0.5);
      drawWheels(ctx, t, c, hw, hh, [-0.62, 0, 0.62], 4.2);
      ctx.fillStyle = c.body;
      ctx.strokeStyle = c.outline;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-hw, -hh * 0.78);
      ctx.lineTo(hw * 0.5, -hh * 0.78);
      ctx.lineTo(hw + 3, -hh * 0.25);
      ctx.lineTo(hw + 3, hh * 0.25);
      ctx.lineTo(hw * 0.5, hh * 0.78);
      ctx.lineTo(-hw, hh * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hw * 0.5, -hh * 0.55);
      ctx.lineTo(hw * 0.5, hh * 0.55);
      ctx.stroke();
      // десантные люки на корме
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      rr(ctx, -hw + 3, -hh * 0.5, hw * 0.35, hh * 0.42, 1.5);
      ctx.fill();
      rr(ctx, -hw + 3, hh * 0.08, hw * 0.35, hh * 0.42, 1.5);
      ctx.fill();
      ctx.fillStyle = "rgba(255, 240, 190, 0.85)";
      ctx.fillRect(hw + 1, -hh * 0.22, 2, 2.5);
      ctx.fillRect(hw + 1, hh * 0.22 - 2.5, 2, 2.5);
      break;
    }
    case "veteran":
      drawTracks(ctx, t, c, hw, hh, 8);
      drawBox(ctx, c, hw, hh, 5);
      drawSlope(ctx, hw, hh);
      // «Ветеран»: ящики ЗИП на полках и запасные траки на лобовом листе
      ctx.strokeStyle = c.outline;
      ctx.lineWidth = 1;
      for (const side of [-1, 1]) {
        const y = side < 0 ? -hh + 1.5 : hh - 5.5;
        ctx.fillStyle = "#6b5a3a";
        rr(ctx, -hw * 0.78, y, hw * 0.45, 4, 1);
        ctx.fill();
        ctx.stroke();
        rr(ctx, -hw * 0.25, y, hw * 0.32, 4, 1);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = c.tread;
      rr(ctx, hw - 13, -hh * 0.55, 4, hh * 1.1, 1);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.15)";
      ctx.beginPath();
      for (let y = -hh * 0.55 + 3; y < hh * 0.55; y += 3) {
        ctx.moveTo(hw - 13, y);
        ctx.lineTo(hw - 9, y);
      }
      ctx.stroke();
      break;
    case "fortress":
      // «Крепость»: сдвоенные гусеницы, по две ленты на борт
      drawTracks(ctx, t, c, hw, hh, 15);
      ctx.strokeStyle = c.outline;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const side of [-1, 1]) {
        ctx.moveTo(-hw - 2, side * (hh + 2));
        ctx.lineTo(hw + 2, side * (hh + 2));
      }
      ctx.stroke();
      drawBox(ctx, c, hw, hh - 3, 4);
      drawSlope(ctx, hw, hh - 3);
      // моторное отделение: решётка на корме
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      rr(ctx, -hw + 3, -hh * 0.45, hw * 0.3, hh * 0.9, 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < 4; i++) {
        const x = -hw + 3 + (hw * 0.3 * i) / 4;
        ctx.moveTo(x, -hh * 0.45 + 1);
        ctx.lineTo(x, hh * 0.45 - 1);
      }
      ctx.stroke();
      break;
    case "assault":
      drawTracks(ctx, t, c, hw, hh, 9);
      drawBox(ctx, c, hw, hh, 4);
      // «Штурмовик»: приземистая рубка в корме, моторная решётка на носу
      ctx.fillStyle = shade(c.body, 0.08);
      ctx.strokeStyle = c.outline;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-hw * 0.85, -hh * 0.72);
      ctx.lineTo(hw * 0.2, -hh * 0.72);
      ctx.lineTo(hw * 0.42, -hh * 0.4);
      ctx.lineTo(hw * 0.42, hh * 0.4);
      ctx.lineTo(hw * 0.2, hh * 0.72);
      ctx.lineTo(-hw * 0.85, hh * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(-hw * 0.45, side * hh * 0.32, 3.6, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = "#1a1d16";
      ctx.fillRect(hw * 0.12, -hh * 0.55, 2, 4);
      ctx.fillRect(hw * 0.12, hh * 0.55 - 4, 2, 4);
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      rr(ctx, hw * 0.55, -hh * 0.55, hw * 0.32, hh * 1.1, 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < 4; i++) {
        const y = -hh * 0.55 + (hh * 1.1 * i) / 4;
        ctx.moveTo(hw * 0.55 + 1, y);
        ctx.lineTo(hw * 0.87 - 1, y);
      }
      ctx.stroke();
      break;
    case "flamer":
      drawTracks(ctx, t, c, hw, hh, 8);
      drawBox(ctx, c, hw, hh, 5);
      drawSlope(ctx, hw, hh);
      // «Факел»: два бака с горючим на корме; после взрыва остаётся обгорелый каркас
      for (const side of [-1, 1]) {
        const y = side < 0 ? -hh * 0.82 : hh * 0.07;
        ctx.fillStyle = t.tankBlown ? "#2a2420" : "#8a3a22";
        ctx.strokeStyle = c.outline;
        ctx.lineWidth = 1.5;
        rr(ctx, -hw - 5, y, hw * 0.6, hh * 0.75, 5);
        ctx.fill();
        ctx.stroke();
        if (!t.tankBlown) {
          ctx.fillStyle = "rgba(255, 170, 120, 0.4)";
          ctx.fillRect(-hw - 2, y + 2, hw * 0.6 - 6, 2.5);
        }
      }
      ctx.strokeStyle = "#20241c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-hw * 0.5, -hh * 0.3);
      ctx.quadraticCurveTo(-hw * 0.2, 0, -hw * 0.5, hh * 0.3);
      ctx.stroke();
      break;
    case "arv":
      drawTracks(ctx, t, c, hw, hh, 8);
      drawBox(ctx, c, hw, hh, 5);
      drawSlope(ctx, hw, hh);
      // «Тягач»: ремонтный отсек с красным крестом в корме
      ctx.fillStyle = shade(c.body, -0.15);
      rr(ctx, -hw * 0.9, -hh * 0.62, hw * 0.72, hh * 1.24, 3);
      ctx.fill();
      ctx.fillStyle = "#c94a3a";
      ctx.fillRect(-hw * 0.54 - 2.5, -7, 5, 14);
      ctx.fillRect(-hw * 0.54 - 7, -2.5, 14, 5);
      break;
    case "guard": {
      drawTracks(ctx, t, c, hw, hh, 9);
      drawBox(ctx, c, hw, hh, 5);
      // «Заслон»: эмиттеры щита по углам, гаснут, пока щит пробит
      const on = (t.shieldHp ?? 0) > 0;
      const glow = 0.6 + 0.4 * Math.sin(performance.now() / 200);
      for (const [kx, ky] of [[-0.75, -0.7], [-0.75, 0.7], [0.72, -0.7], [0.72, 0.7]]) {
        ctx.fillStyle = "#3a3e48";
        ctx.fillRect(kx * hw - 3.5, ky * hh - 3.5, 7, 7);
        ctx.fillStyle = `rgba(122, 208, 255, ${on ? glow : 0.15})`;
        ctx.fillRect(kx * hw - 1.5, ky * hh - 1.5, 3, 3);
      }
      break;
    }
    default:
      drawTracks(ctx, t, c, hw, hh, 8);
      drawBox(ctx, c, hw, hh, 5);
      drawSlope(ctx, hw, hh);
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      rr(ctx, -hw + 3, -hh + 3, hw * 0.42, hh * 2 - 6, 3);
      ctx.fill();
      break;
  }
}

// орудия врагов со своим обликом; false — рисуется обычная башня
export function drawEnemyGun(ctx: CanvasRenderingContext2D, t: Tank, c: TankColors): boolean {
  const rec = t.recoil;
  const r = t.radius;
  if (t.kind === "light") {
    // БТР: маленькая башенка с пулемётом
    ctx.fillStyle = "#20241c";
    ctx.fillRect(4 - rec, -1.5, r * 0.9 + 8, 3);
    ctx.fillStyle = c.turret;
    ctx.strokeStyle = c.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.arc(-1.5, 0, r * 0.16, 0, TAU);
    ctx.fill();
    return true;
  }
  if (t.kind === "medium") {
    // «Спарка»: два ствола из широкой башни
    for (const oy of [-3.8, 3.8]) {
      ctx.fillStyle = c.tread;
      ctx.fillRect(6 - rec, oy - 1.8, r * 1.05 + 8, 3.6);
      ctx.fillStyle = "#20241c";
      ctx.fillRect(6 - rec + r * 1.05 + 8, oy - 2.4, 3.5, 4.8);
    }
    ctx.fillStyle = c.turret;
    ctx.strokeStyle = c.outline;
    ctx.lineWidth = 2;
    rr(ctx, -r * 0.48, -r * 0.48, r * 0.9, r * 0.96, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.arc(-r * 0.15, 0, r * 0.2, 0, TAU);
    ctx.fill();
    return true;
  }
  if (t.kind === "flamer") {
    // «Факел»: короткий широкий брандспойт с горящим запальником
    const len = r * 0.75 + 6;
    ctx.fillStyle = "#20241c";
    ctx.fillRect(6 - rec, -4, len, 8);
    ctx.fillStyle = "#4a4a44";
    ctx.fillRect(4 - rec + len, -5.5, 5, 11);
    ctx.fillStyle = c.turret;
    ctx.strokeStyle = c.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.6, 0, TAU);
    ctx.fill();
    ctx.stroke();
    const fl = 0.6 + 0.4 * Math.sin(performance.now() / 33);
    ctx.fillStyle = `rgba(255, 170, 60, ${fl})`;
    ctx.beginPath();
    ctx.arc(11 - rec + len, 0, 2.6, 0, TAU);
    ctx.fill();
    return true;
  }
  if (t.kind === "medic") {
    // «Тягач»: поворотная крановая стрела, с крюка бьёт ремонтный луч
    ctx.fillStyle = c.turret;
    ctx.strokeStyle = c.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#c2a23a";
    ctx.fillRect(0, -3, r * 1.7, 6);
    ctx.fillStyle = "#e0c25a";
    ctx.fillRect(0, -3, r * 1.7, 2);
    ctx.fillStyle = "#20241c";
    ctx.fillRect(r * 1.7 - 2, -4.5, 6, 9);
    return true;
  }
  if (t.kind === "guard") {
    // «Заслон»: вращающееся кольцо-эмиттер вокруг ядра и спаренный пулемёт
    const on = (t.shieldHp ?? 0) > 0;
    const now = performance.now() / 1000;
    ctx.fillStyle = "#20241c";
    ctx.fillRect(4 - rec, -1.5, r * 0.95, 3);
    ctx.fillStyle = "#3a3e48";
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.35, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.rotate(now * (on ? 1.4 : 0.4));
    for (let i = 0; i < 3; i++) {
      ctx.rotate(TAU / 3);
      ctx.fillStyle = c.turret;
      ctx.strokeStyle = c.outline;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.66, -0.6, 0.6);
      ctx.arc(0, 0, r * 0.44, 0.6, -0.6, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = `rgba(122, 208, 255, ${on ? 0.5 + 0.4 * Math.sin(now * 6 + i * 2) : 0.15})`;
      ctx.beginPath();
      ctx.arc(r * 0.57, 0, 2, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    return true;
  }
  if (t.kind === "heavy") {
    // «Штурмовик»: короткая толстая гаубица из маски рубки
    const mx = r * 0.45;
    ctx.fillStyle = c.tread;
    ctx.fillRect(mx - rec, -5, r * 0.75 + 6, 10);
    ctx.fillStyle = "#20241c";
    ctx.fillRect(mx - rec + r * 0.75 + 5, -6.5, 4.5, 13);
    ctx.fillStyle = c.turret;
    ctx.strokeStyle = c.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mx, 0, 7.5, -Math.PI / 2, Math.PI / 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    return true;
  }
  return false;
}

function drawTracks(ctx: CanvasRenderingContext2D, t: Tank, c: TankColors, hw: number, hh: number, w: number) {
  ctx.fillStyle = c.tread;
  rr(ctx, -hw - 2, -hh - w / 2, hw * 2 + 4, w, 3);
  ctx.fill();
  rr(ctx, -hw - 2, hh - w / 2, hw * 2 + 4, w, 3);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 1;
  const phase = ((t.treadPhase % 7) + 7) % 7;
  ctx.beginPath();
  for (let x = -hw - 2 + phase; x < hw + 2; x += 7) {
    ctx.moveTo(x, -hh - w / 2 + 1);
    ctx.lineTo(x, -hh + w / 2 - 1);
    ctx.moveTo(x, hh - w / 2 + 1);
    ctx.lineTo(x, hh + w / 2 - 1);
  }
  ctx.stroke();
}

// колёса вместо гусениц; спица крутится вместе с ходом
function drawWheels(
  ctx: CanvasRenderingContext2D,
  t: Tank,
  c: TankColors,
  hw: number,
  hh: number,
  xs: number[],
  rad: number,
) {
  const spin = t.treadPhase / rad;
  for (const side of [-1, 1]) {
    for (const k of xs) {
      const x = k * hw;
      const y = side * hh;
      ctx.fillStyle = c.tread;
      rr(ctx, x - rad, y - rad * 0.7, rad * 2, rad * 1.4, rad * 0.5);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.18)";
      ctx.lineWidth = 1;
      // протектор бежит по колесу
      const off = ((spin * rad) % 4 + 4) % 4;
      ctx.beginPath();
      for (let px = x - rad + off; px < x + rad; px += 4) {
        ctx.moveTo(px, y - rad * 0.6);
        ctx.lineTo(px, y + rad * 0.6);
      }
      ctx.stroke();
    }
  }
}

function drawBox(ctx: CanvasRenderingContext2D, c: TankColors, hw: number, hh: number, rad: number) {
  ctx.fillStyle = c.body;
  rr(ctx, -hw, -hh, hw * 2, hh * 2, rad);
  ctx.fill();
  ctx.strokeStyle = c.outline;
  ctx.lineWidth = 2;
  rr(ctx, -hw, -hh, hw * 2, hh * 2, rad);
  ctx.stroke();
}

// наклонный лобовой лист
function drawSlope(ctx: CanvasRenderingContext2D, hw: number, hh: number) {
  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.beginPath();
  ctx.moveTo(hw - 9, -hh + 2);
  ctx.lineTo(hw - 2, -hh + 5);
  ctx.lineTo(hw - 2, hh - 5);
  ctx.lineTo(hw - 9, hh - 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.fillRect(hw - 6, -hh + 6, 2.5, hh * 2 - 12);
}

// осветлить (k > 0) или затемнить (k < 0) цвет #rrggbb
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}
