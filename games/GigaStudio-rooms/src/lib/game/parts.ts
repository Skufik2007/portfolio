// Навесные детали танка игрока: каждое усиление башни и модуль корпуса видно на модели.
// Уровни 2-3 делают деталь крупнее, на 3-м она светится.
import { effLevel, HULL_MOD_DEFS, MOD_DEFS, type HullModId, type HullSlot, type ModId, type ModSlot, type Tank } from "./types";

const TAU = Math.PI * 2;

export function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
}

const METAL = "#3a4232";
const DARK = "#20241c";
const EDGE = "#1a2014";

// размытие тени браузер считает в точках холста и масштаб не учитывает:
// подгоняем под него, чтобы свечение было одним и в бою, и в меню
export function halo(ctx: CanvasRenderingContext2D, px: number) {
  const m = ctx.getTransform();
  ctx.shadowBlur = px * Math.hypot(m.a, m.b) * 0.5;
}

// свечение 3-го уровня
function glow(ctx: CanvasRenderingContext2D, color: string, lv: number) {
  ctx.shadowColor = color;
  halo(ctx, lv >= 3 ? 8 : 0);
}

// зигзаг молнии между двумя точками
function spark(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < 4; i++) {
    const k = i / 4;
    ctx.lineTo(x1 + (x2 - x1) * k + (Math.random() - 0.5) * 4, y1 + (y2 - y1) * k + (Math.random() - 0.5) * 4);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

// ---- корпус ----

// модули со своим местом: таран на носу, двигатель на корме, динамическая защита по бортам
const HULL_FIXED: HullModId[] = ["ram", "engine", "reactive"];

export function drawHullParts(ctx: CanvasRenderingContext2D, t: Tank, slots: HullSlot[], time: number) {
  if (!slots.length) return;
  const r = t.radius;
  const hw = r * 1.15;
  const hh = r * 0.82;
  const u = r / 20;
  // точки крепления на крыше, в стороне от башни: носовые углы и корма
  const mounts = [
    { x: hw - 7 * u, y: -hh + 6.5 * u },
    { x: hw - 7 * u, y: hh - 6.5 * u },
    { x: -hw + 6.5 * u, y: -hh + 6.5 * u },
    { x: -hw + 6.5 * u, y: hh - 6.5 * u },
    { x: -hw + 6 * u, y: 0 },
  ];
  let mi = 0;
  ctx.save();
  for (const s of slots) {
    // вид детали по прежней шкале 1..3: на 2-м и 3-м купленном уровне вид 2-го
    const lv = effLevel(s.level);
    const vis = Math.round(lv);
    const s1 = 1 + 0.14 * (lv - 1);
    const color = HULL_MOD_DEFS[s.id].color;
    if (HULL_FIXED.includes(s.id)) {
      drawFixedHullPart(ctx, s.id, vis, hw, hh, u * s1, color, time);
      continue;
    }
    const m = mounts[mi++ % mounts.length];
    ctx.save();
    ctx.translate(m.x, m.y);
    drawHullPart(ctx, s.id, vis, u * s1, color, time, Math.sign(m.y) || 1);
    ctx.restore();
  }
  ctx.restore();
}

function drawFixedHullPart(
  ctx: CanvasRenderingContext2D,
  id: HullModId,
  lv: number,
  hw: number,
  hh: number,
  u: number,
  color: string,
  time: number,
) {
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = EDGE;
  if (id === "ram") {
    // таранный нож: клин перед носом
    ctx.fillStyle = "#8a9098";
    glow(ctx, color, lv);
    ctx.beginPath();
    ctx.moveTo(hw - 1, -hh - 2);
    ctx.lineTo(hw + 6 * u, -hh * 0.45);
    ctx.lineTo(hw + 8 * u, 0);
    ctx.lineTo(hw + 6 * u, hh * 0.45);
    ctx.lineTo(hw - 1, hh + 2);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.beginPath();
    ctx.moveTo(hw + 6 * u, -hh * 0.45);
    ctx.lineTo(hw + 8 * u, 0);
    ctx.lineTo(hw + 6 * u, hh * 0.45);
    ctx.stroke();
  } else if (id === "engine") {
    // форсированный двигатель: выхлопные трубы на корме, из них дрожит жар
    const n = lv >= 2 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const y = n === 1 ? 0 : (i ? 1 : -1) * hh * 0.35;
      ctx.fillStyle = "#4a4a44";
      rr(ctx, -hw - 5 * u, y - 2.6 * u, 7 * u, 5.2 * u, 1.5);
      ctx.fill();
      ctx.stroke();
      const f = 0.5 + 0.5 * Math.sin(time * 30 + i * 2);
      ctx.fillStyle = `rgba(255, ${140 + 60 * f}, 60, ${0.35 + 0.35 * f})`;
      circle(ctx, -hw - 5.5 * u, y, (1.6 + f) * u);
      ctx.fill();
    }
  } else {
    // динамическая защита: ряд блоков вдоль бортов
    const n = 3 + lv;
    const w = (hw * 1.5) / n;
    ctx.fillStyle = "#6b6a52";
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const x = -hw * 0.75 + i * w;
        rr(ctx, x + 0.5, side * hh - (side > 0 ? 3.6 * u : 0), w - 1, 3.6 * u, 1);
        ctx.fill();
        ctx.stroke();
      }
    }
  }
  ctx.shadowBlur = 0;
}

function drawHullPart(
  ctx: CanvasRenderingContext2D,
  id: HullModId,
  lv: number,
  u: number,
  color: string,
  time: number,
  side: number,
) {
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = EDGE;
  const pulse = 0.5 + 0.5 * Math.sin(time * 4);
  switch (id) {
    case "shield": {
      // излучатель щита: тарелка с кольцом
      ctx.fillStyle = METAL;
      circle(ctx, 0, 0, 4 * u);
      ctx.fill();
      ctx.stroke();
      glow(ctx, color, lv);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.6 + 0.4 * pulse;
      ctx.lineWidth = 1.4;
      circle(ctx, 0, 0, 2.6 * u);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      circle(ctx, 0, 0, 1.2 * u);
      ctx.fill();
      break;
    }
    case "tesla": {
      // мачта теслы: медная катушка с шаром, иногда искрит
      ctx.fillStyle = "#b07a3a";
      circle(ctx, 0, 0, 4.2 * u);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#e0a860";
      ctx.lineWidth = 0.8;
      circle(ctx, 0, 0, 3 * u);
      ctx.stroke();
      glow(ctx, color, lv);
      ctx.fillStyle = color;
      circle(ctx, 0, 0, 1.8 * u);
      ctx.fill();
      if (Math.random() < 0.15 + 0.1 * lv) {
        const a = Math.random() * TAU;
        spark(ctx, 0, 0, Math.cos(a) * 9 * u, Math.sin(a) * 9 * u, "#dff4ff");
      }
      break;
    }
    case "mines": {
      // постановщик мин: ящик с полосами
      ctx.fillStyle = "#3d3a26";
      rr(ctx, -4.5 * u, -3.5 * u, 9 * u, 7 * u, 1.5);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 3 * u - 1.5 * u, -3 * u);
        ctx.lineTo(i * 3 * u + 1.5 * u, 3 * u);
        ctx.stroke();
      }
      break;
    }
    case "stealth": {
      // маскировочный блок: тёмная призма с линзой
      ctx.fillStyle = "#2a2833";
      ctx.beginPath();
      ctx.moveTo(-4 * u, -3.5 * u);
      ctx.lineTo(4 * u, 0);
      ctx.lineTo(-4 * u, 3.5 * u);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      glow(ctx, color, lv);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.5 + 0.5 * pulse;
      circle(ctx, -1 * u, 0, 1.4 * u);
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }
    case "repair": {
      // ремонтный блок: зелёный крест на плите
      ctx.fillStyle = METAL;
      rr(ctx, -4 * u, -4 * u, 8 * u, 8 * u, 1.5);
      ctx.fill();
      ctx.stroke();
      glow(ctx, color, lv);
      ctx.fillStyle = color;
      ctx.fillRect(-1 * u, -3 * u, 2 * u, 6 * u);
      ctx.fillRect(-3 * u, -1 * u, 6 * u, 2 * u);
      break;
    }
    case "aps": {
      // КАЗ: мини-турель, смотрит наружу
      ctx.fillStyle = METAL;
      circle(ctx, 0, 0, 3.4 * u);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = DARK;
      ctx.fillRect(-0.8 * u, side * 2 * u - (side < 0 ? 4 * u : 0), 1.6 * u, 4 * u);
      ctx.fillStyle = "#ff5a5a";
      circle(ctx, 0, 0, 1 * u);
      ctx.fill();
      break;
    }
    case "hangar": {
      // ангар дронов: посадочная площадка с кольцом
      ctx.fillStyle = "#33392c";
      rr(ctx, -4.5 * u, -4.5 * u, 9 * u, 9 * u, 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      circle(ctx, 0, 0, 3 * u);
      ctx.stroke();
      ctx.fillStyle = color;
      circle(ctx, 0, 0, 0.9 * u);
      ctx.fill();
      break;
    }
    case "deflector": {
      // дефлектор: антенна с дугой поля
      ctx.fillStyle = METAL;
      circle(ctx, 0, 0, 2.4 * u);
      ctx.fill();
      ctx.stroke();
      glow(ctx, color, lv);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.3;
      ctx.globalAlpha = 0.5 + 0.5 * pulse;
      ctx.beginPath();
      ctx.arc(0, 0, 5 * u, -0.9, 0.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 5 * u, Math.PI - 0.9, Math.PI + 0.9);
      ctx.stroke();
      ctx.globalAlpha = 1;
      break;
    }
    case "emergency": {
      // аварийная система: красный проблесковый маячок
      ctx.fillStyle = METAL;
      circle(ctx, 0, 0, 3 * u);
      ctx.fill();
      ctx.stroke();
      const on = Math.sin(time * 6) > 0;
      ctx.shadowColor = "#ff3a3a";
      halo(ctx, on ? 8 : 0);
      ctx.fillStyle = on ? "#ff4a3a" : "#7a2a22";
      circle(ctx, 0, 0, 1.9 * u);
      ctx.fill();
      break;
    }
    case "emp": {
      // ЭМИ: тарелка излучателя
      ctx.fillStyle = "#3a3448";
      circle(ctx, 0, 0, 4.2 * u);
      ctx.fill();
      ctx.stroke();
      glow(ctx, color, lv);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      for (const rad of [1.6, 3]) {
        circle(ctx, 0, 0, rad * u);
        ctx.stroke();
      }
      break;
    }
    case "capacitor": {
      // конденсатор: две батареи с полосой заряда
      for (const oy of [-2.2, 2.2]) {
        ctx.fillStyle = "#2e2a34";
        rr(ctx, -4.5 * u, oy * u - 1.8 * u, 9 * u, 3.6 * u, 1);
        ctx.fill();
        ctx.stroke();
        glow(ctx, color, lv);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.55 + 0.45 * pulse;
        ctx.fillRect(-3.5 * u, oy * u - 0.8 * u, 6 * u * (0.5 + 0.5 * pulse), 1.6 * u);
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 0;
      }
      break;
    }
    case "oil": {
      // масляный распылитель: бочка с форсункой
      ctx.fillStyle = "#4a3a26";
      circle(ctx, 0, 0, 4 * u);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#6a5638";
      circle(ctx, 0, 0, 2.6 * u);
      ctx.stroke();
      ctx.fillStyle = "#1a1612";
      circle(ctx, 0, 0, 1.2 * u);
      ctx.fill();
      break;
    }
    default:
      break;
  }
  ctx.shadowBlur = 0;
}

// ---- башня ----

// насколько широка башня под каждое орудие: детали крепятся к её бортам и корме
export function drawTurretParts(
  ctx: CanvasRenderingContext2D,
  t: Tank,
  slots: ModSlot[],
  time: number,
) {
  if (!slots.length) return;
  const r = t.radius;
  // башня одна на все орудия: модули по её борту (радиус круглой башни Mk.I)
  const th = r * 0.62;
  const u = r / 20;
  // левый борт, правый борт, корма башни
  const mounts = [
    { x: -1 * u, y: -th - 2.5 * u, side: -1 },
    { x: -1 * u, y: th + 2.5 * u, side: 1 },
    { x: -th - 3 * u, y: 0, side: 0 },
  ];
  ctx.save();
  slots.forEach((s, i) => {
    const m = mounts[i % mounts.length];
    ctx.save();
    ctx.translate(m.x, m.y);
    const lv = effLevel(s.level);
    drawTurretPart(ctx, s.id, Math.round(lv), u * (1 + 0.14 * (lv - 1)), MOD_DEFS[s.id].color, time, m.side);
    ctx.restore();
  });
  ctx.restore();
}

function drawTurretPart(
  ctx: CanvasRenderingContext2D,
  id: ModId,
  lv: number,
  u: number,
  color: string,
  time: number,
  side: number,
) {
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = EDGE;
  switch (id) {
    case "electro": {
      // рога-разрядник: с уровнем рога длиннее, дуга между концами чаще (на 3-м горит постоянно)
      ctx.fillStyle = METAL;
      rr(ctx, -4 * u, -1.6 * u, 4.5 * u, 3.2 * u, 1);
      ctx.fill();
      ctx.stroke();
      const l = (3 + lv * 1.3) * u;
      const s = (1.6 + lv * 0.5) * u;
      ctx.strokeStyle = "#b08a5a";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(0, -u);
      ctx.lineTo(l, -s);
      ctx.moveTo(0, u);
      ctx.lineTo(l, s);
      ctx.stroke();
      glow(ctx, color, lv);
      if (lv >= 3 || Math.random() < 0.2 + 0.25 * lv) zap(ctx, l, -s, l, s, u);
      ctx.fillStyle = color;
      circle(ctx, l, -s, 0.7 * u);
      ctx.fill();
      circle(ctx, l, s, 0.7 * u);
      ctx.fill();
      break;
    }
    case "acid": {
      // бак с кислотой; 2-й уровень: манометр, 3-й: два бака
      const ys = lv >= 3 ? [-1.7, 1.7] : [0];
      const h = (lv >= 3 ? 3 : 5.6) * u;
      for (const oy of ys) {
        const y = oy * u;
        ctx.fillStyle = "#2e3a24";
        ctx.strokeStyle = EDGE;
        rr(ctx, -5 * u, y - h / 2, 10 * u, h, 2);
        ctx.fill();
        ctx.stroke();
        glow(ctx, color, lv);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.75;
        rr(ctx, -4 * u, y - h / 2 + 0.8 * u, 8 * u, h - 1.6 * u, 1.5);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(240,255,200,0.85)";
        for (let i = 0; i < 2; i++) {
          const k = (time * 0.8 + i * 0.5 + oy) % 1;
          circle(ctx, -3 * u + k * 6 * u, y + Math.sin(k * 9 + i) * 0.5 * u, 0.5 * u);
          ctx.fill();
        }
      }
      if (lv >= 2) {
        ctx.fillStyle = METAL;
        ctx.strokeStyle = EDGE;
        circle(ctx, 5.8 * u, 0, 1.4 * u);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "#e8e8d0";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(5.8 * u, 0);
        ctx.lineTo(5.8 * u + Math.cos(time * 3) * u, -0.9 * u);
        ctx.stroke();
      }
      break;
    }
    case "cryo": {
      // радиатор холода: 3/5/7 рёбер в инее, пар гуще с уровнем
      ctx.fillStyle = "#3a4a56";
      rr(ctx, -4.5 * u, -2.6 * u, 9 * u, 5.2 * u, 1.5);
      ctx.fill();
      ctx.stroke();
      glow(ctx, color, lv);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      const n = [3, 5, 7][lv - 1] ?? 3;
      const step = 7.5 / n;
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * step * u;
        ctx.beginPath();
        ctx.moveTo(x, -2.1 * u);
        ctx.lineTo(x, 2.1 * u);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
      const pulse = 0.5 + 0.5 * Math.sin(time * 5);
      ctx.fillStyle = `rgba(230, 250, 255, ${0.12 + 0.08 * lv + 0.15 * pulse})`;
      circle(ctx, 0, (side || -1) * 3.4 * u, (1.8 + lv * 0.5 + pulse) * u);
      ctx.fill();
      break;
    }
    case "knock": {
      // поршни: 1/2/3 поршня бьют вперёд, на 3-м ударная дуга
      for (let i = 0; i < lv; i++) {
        const y = (i - (lv - 1) / 2) * 2.6 * u;
        ctx.fillStyle = METAL;
        ctx.strokeStyle = EDGE;
        rr(ctx, -4.5 * u, y - 1.1 * u, 5 * u, 2.2 * u, 0.8);
        ctx.fill();
        ctx.stroke();
        const p = Math.max(0, Math.sin(time * 8 + i * 2)) * 1.8 * u;
        ctx.fillStyle = "#9a9aa6";
        ctx.fillRect(0.5 * u, y - 0.4 * u, 1.5 * u + p, 0.8 * u);
        glow(ctx, color, lv);
        ctx.fillStyle = color;
        ctx.fillRect(2 * u + p, y - 1.2 * u, u, 2.4 * u);
        ctx.shadowBlur = 0;
      }
      if (lv >= 3) {
        const k = (time * 2) % 1;
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(3 * u, 0, (2 + k * 4) * u, -0.9, 0.9);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      break;
    }
    case "blast": {
      // снаряды в укладке: 1/2/3 штуки, мигают носики
      const ys = lv <= 1 ? [0] : lv === 2 ? [-1.5, 1.5] : [-2.6, 0, 2.6];
      ys.forEach((oy, i) => {
        const y = oy * u;
        ctx.fillStyle = "#6a5a3a";
        ctx.strokeStyle = EDGE;
        rr(ctx, -4 * u, y - 1.05 * u, 5.5 * u, 2.1 * u, 1);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#c8a050";
        ctx.fillRect(-2.5 * u, y - 1.05 * u, 0.7 * u, 2.1 * u);
        glow(ctx, color, lv);
        ctx.fillStyle = Math.sin(time * 6 + i) > 0 ? color : "#7a3020";
        circle(ctx, 2 * u, y, u);
        ctx.fill();
        ctx.shadowBlur = 0;
      });
      break;
    }
    case "fire": {
      // баллоны напалма: 2/3/4 баллона, шланг к запальнику, огонёк растёт
      const n = lv + 1;
      const ys: number[] = [];
      for (let i = 0; i < n; i++) ys.push((i - (n - 1) / 2) * 2.2 * u);
      ctx.fillStyle = "#8a3a1a";
      ctx.lineWidth = 0.9;
      for (const y of ys) {
        rr(ctx, -5 * u, y - 0.95 * u, 7 * u, 1.9 * u, 1);
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = "#2a2a2a";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(2 * u, ys[0]);
      ctx.quadraticCurveTo(4.5 * u, 0, 5.5 * u, 0);
      ctx.stroke();
      const f = 0.6 + 0.4 * Math.sin(time * 22);
      ctx.shadowColor = color;
      halo(ctx, lv >= 3 ? 10 : 4);
      ctx.fillStyle = `rgba(255, ${140 + 90 * f}, 60, 0.9)`;
      circle(ctx, 6 * u, 0, ((0.6 + 0.35 * lv) * f + 0.3) * u);
      ctx.fill();
      break;
    }
    case "ricochet": {
      // наклонная отражающая плита
      glow(ctx, color, lv);
      ctx.fillStyle = "#4a6a64";
      ctx.beginPath();
      ctx.moveTo(-5 * u, -2 * u);
      ctx.lineTo(4 * u, -3 * u);
      ctx.lineTo(5 * u, 2 * u);
      ctx.lineTo(-4 * u, 3 * u);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-3.5 * u, 1.5 * u);
      ctx.lineTo(3.5 * u, -1.5 * u);
      ctx.stroke();
      break;
    }
    case "pierce": {
      // бур: с уровнем длиннее и крутится быстрее
      ctx.fillStyle = METAL;
      rr(ctx, -5 * u, -2.2 * u, 3 * u, 4.4 * u, 1);
      ctx.fill();
      ctx.stroke();
      const tip = (4 + lv * 1.2) * u;
      const cone = () => {
        ctx.beginPath();
        ctx.moveTo(-2 * u, -2.6 * u);
        ctx.lineTo(tip, 0);
        ctx.lineTo(-2 * u, 2.6 * u);
        ctx.closePath();
      };
      glow(ctx, color, lv);
      ctx.fillStyle = "#8a8e96";
      cone();
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();
      ctx.save();
      cone();
      ctx.clip();
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.8;
      const ph = (time * (2 + lv * 2)) % 1;
      ctx.beginPath();
      for (let i = -1; i < 6 + lv; i++) {
        const x = (-2 + (i + ph) * 1.6) * u;
        ctx.moveTo(x, -3 * u);
        ctx.lineTo(x + 1.2 * u, 3 * u);
      }
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "cluster": {
      // барабан кассетных боеприпасов: 6/8/10 гнёзд, медленно вращается
      ctx.fillStyle = "#4a4226";
      circle(ctx, 0, 0, (3.4 + lv * 0.25) * u);
      ctx.fill();
      ctx.stroke();
      glow(ctx, color, lv);
      ctx.fillStyle = color;
      const n = [6, 8, 10][lv - 1] ?? 6;
      const rad = (2.2 + lv * 0.2) * u;
      for (let i = 0; i < n; i++) {
        const a = time * 1.5 + (i / n) * TAU;
        circle(ctx, Math.cos(a) * rad, Math.sin(a) * rad, 0.7 * u);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      ctx.fillStyle = DARK;
      circle(ctx, 0, 0, 0.8 * u);
      ctx.fill();
      break;
    }
    case "kinetic": {
      // кольца-ускорители на штанге: 2/3/4 кольца, огни бегут волной к дулу
      ctx.fillStyle = "#3a3440";
      ctx.fillRect(-5 * u, -0.6 * u, 10 * u, 1.2 * u);
      const n = lv + 1;
      const step = 8 / n;
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * step * u;
        ctx.fillStyle = "#2a2430";
        ctx.strokeStyle = EDGE;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(x, 0, 0.8 * u, 2.6 * u, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        if ((((time * 3 - i * 0.35) % 1) + 1) % 1 < 0.35) {
          glow(ctx, color, lv);
          ctx.strokeStyle = color;
          ctx.beginPath();
          ctx.ellipse(x, 0, 0.8 * u, 2.6 * u, 0, 0, TAU);
          ctx.stroke();
          ctx.shadowBlur = 0;
        }
      }
      break;
    }
    default:
      break;
  }
  ctx.shadowBlur = 0;
}

// ломаная искра с разбросом под размер детали
function zap(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, u: number) {
  ctx.strokeStyle = "#e6f6ff";
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < 4; i++) {
    const k = i / 4;
    ctx.lineTo(x1 + (x2 - x1) * k + (Math.random() - 0.5) * 1.8 * u, y1 + (y2 - y1) * k + (Math.random() - 0.5) * 1.8 * u);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
