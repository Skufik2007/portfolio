// Враги Промзоны: «Резак» (пила и резак), «Кран-магнит» (телескоп и плита), «Бетономешалка» (бронекорпус, барабан в решётке, сопло).
// Вид сверху, вариант B каждого.
import type { Tank } from "./types";

const TAU = Math.PI * 2;
const OL = "#14160f";
let X: CanvasRenderingContext2D;

function rr(x: number, y: number, w: number, h: number, r: number) {
  X.beginPath();
  X.roundRect(x, y, w, h, r);
}

function fs(fill: string | 0, stroke?: string, lw = 1.5) {
  if (fill) {
    X.fillStyle = fill;
    X.fill();
  }
  if (stroke) {
    X.strokeStyle = stroke;
    X.lineWidth = lw;
    X.stroke();
  }
}

function tracks(w: number, h: number, phase: number) {
  for (const s of [-1, 1]) {
    rr(-w / 2, s * (h / 2) - 6, w, 12, 3);
    fs("#1d1e14", OL);
    X.fillStyle = "rgba(255,255,255,.12)";
    const o = ((phase % 8) + 8) % 8;
    for (let k = o - w / 2; k < w / 2; k += 8) X.fillRect(k, s * (h / 2) - 6, 2, 12);
  }
}

function flash(t: Tank) {
  if (t.hitFlash <= 0) return;
  X.beginPath();
  X.arc(0, 0, t.radius + 2, 0, TAU);
  X.fillStyle = `rgba(255,255,255,${Math.min(0.6, t.hitFlash * 5)})`;
  X.fill();
}

function shadow(t: Tank, dx: number, dy: number, rx: number, ry: number) {
  X.save();
  X.translate(t.x + dx, t.y + dy);
  X.rotate(t.hull);
  X.fillStyle = "rgba(0,0,0,0.28)";
  X.beginPath();
  X.ellipse(0, 0, rx, ry, 0, 0, TAU);
  X.fill();
  X.restore();
}

// «Резак»: клиновидный корпус, дисковая пила на штанге, сбоку резак
export function drawWelder(ctx: CanvasRenderingContext2D, t: Tank, time: number) {
  X = ctx;
  shadow(t, 4, 6, 26, 18);
  X.save();
  X.translate(t.x, t.y);
  X.rotate(t.hull);
  X.scale(1.05, 1.05);
  tracks(48, 34, t.treadPhase);
  X.beginPath();
  X.moveTo(-20, -14);
  X.lineTo(14, -14);
  X.lineTo(24, 0);
  X.lineTo(14, 14);
  X.lineTo(-20, 14);
  X.closePath();
  fs("#6b6a3e", OL, 2);
  X.fillStyle = "#c9a227";
  X.beginPath();
  X.moveTo(14, -14);
  X.lineTo(24, 0);
  X.lineTo(14, 14);
  X.lineTo(18, 0);
  X.fill();
  rr(-14, -7, 12, 14, 3);
  fs("#8a8a52", OL);
  // уязвимая корма: бак с горючим
  rr(-22, -9, 6, 18, 2);
  fs("#8a3a1a", OL, 1);
  // пила: раскручивается сильнее перед рывком
  const fast = t.zs === "aim" || t.zs === "go";
  X.strokeStyle = "#2a2b1c";
  X.lineWidth = 4;
  X.beginPath();
  X.moveTo(20, 0);
  X.lineTo(30, 0);
  X.stroke();
  X.save();
  X.translate(32, 0);
  X.rotate(time * (fast ? 30 : 14));
  X.beginPath();
  X.arc(0, 0, 13, 0, TAU);
  fs(fast ? "#d8c0a0" : "#9a9c9e", OL);
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12;
    X.beginPath();
    X.moveTo(Math.cos(a) * 13, Math.sin(a) * 13);
    X.lineTo(Math.cos(a + 0.25) * 16, Math.sin(a + 0.25) * 16);
    X.lineTo(Math.cos(a + 0.4) * 13, Math.sin(a + 0.4) * 13);
    fs("#c8cacc");
  }
  X.beginPath();
  X.arc(0, 0, 3, 0, TAU);
  fs("#3a3b2c");
  X.restore();
  if (t.zs === "aim") {
    X.beginPath();
    X.arc(32, 0, 18, 0, TAU);
    fs(0, `rgba(255,90,40,${0.5 + 0.4 * Math.sin(time * 30)})`, 2);
  }
  // резак
  const f = 0.6 + 0.4 * Math.sin(time * 35 + t.x);
  X.fillStyle = `rgba(255,150,60,${f})`;
  X.beginPath();
  X.moveTo(14, 9);
  X.lineTo(28 + 5 * f, 15);
  X.lineTo(14, 13);
  X.fill();
  flash(t);
  X.restore();
}

// «Кран-магнит»: широкий корпус, телескопическая стрела, плита-магнит
export function drawCrane(ctx: CanvasRenderingContext2D, t: Tank, time: number) {
  X = ctx;
  shadow(t, 5, 7, 42, 28);
  X.save();
  X.translate(t.x, t.y);
  X.rotate(t.hull);
  tracks(76, 46, t.treadPhase);
  rr(-36, -23, 64, 46, 5);
  fs("#5d6340", OL, 2);
  rr(10, -23, 18, 46, 3);
  fs("#4b5034", OL);
  X.fillStyle = "#c9a227";
  X.fillRect(-36, -23, 64, 4);
  X.fillRect(-36, 19, 64, 4);
  // танкетка на палубе: видно, что скоро полетит; перед броском мигает
  const ready = t.zthrow ?? 9;
  if (ready < 2.5) {
    X.save();
    X.translate(-18, 0);
    X.fillStyle = "#1d1e14";
    X.fillRect(-9, -9, 18, 4);
    X.fillRect(-9, 5, 18, 4);
    rr(-8, -6, 16, 12, 2);
    fs(ready < 0.6 && Math.sin(time * 30) > 0 ? "#ffd27a" : "#b3973f", OL);
    X.beginPath();
    X.arc(-1, 0, 3.5, 0, TAU);
    fs("#a08634", OL, 1);
    X.restore();
  }
  X.restore();
  // стрела: выдвигается при наведении, полностью при притяжении
  const ext = t.zs === "pull" ? 70 : t.zs === "aim" ? 20 + 50 * (1 - Math.max(0, t.zt ?? 0) / 0.8) : 20;
  X.save();
  X.translate(t.x, t.y);
  X.rotate(t.turret);
  rr(-12, -9, 26, 18, 3);
  fs("#4b5034", OL);
  X.fillStyle = "#3f4430";
  X.fillRect(-8, -7, 40, 14);
  X.strokeStyle = OL;
  X.lineWidth = 1.5;
  X.strokeRect(-8, -7, 40, 14);
  X.fillStyle = "#6d7244";
  X.fillRect(30, -5, ext, 10);
  X.strokeRect(30, -5, ext, 10);
  rr(30 + ext, -16, 12, 32, 2);
  fs("#3d4148", OL, 2);
  const on = t.zs === "pull" || t.zs === "aim";
  for (let k = -12; k < 14; k += 6) {
    X.fillStyle = on && Math.sin(time * 12 + k) > 0 ? "#6fc6ff" : "#2e6a8a";
    X.fillRect(38 + ext, k, 3, 4);
  }
  // поле магнита
  if (t.zs === "pull") {
    X.strokeStyle = "rgba(120,200,255,.5)";
    X.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const k = (time * 1.6 + i / 4) % 1;
      X.beginPath();
      X.arc(42 + ext + 380 * (1 - k), 0, 10 + 30 * (1 - k), -0.6, 0.6);
      X.stroke();
    }
  } else if (t.zs === "aim") {
    X.setLineDash([12, 8]);
    X.strokeStyle = "rgba(120,200,255,.45)";
    X.lineWidth = 1.5;
    X.beginPath();
    X.moveTo(42 + ext, 0);
    X.lineTo(440, 0);
    X.stroke();
    X.setLineDash([]);
  }
  X.restore();
  X.save();
  X.translate(t.x, t.y);
  flash(t);
  X.restore();
}

// барабан сверху: капсула, по ней бегут косые полосы спирали
function drum(cx: number, len: number, rad: number, phase: number) {
  X.save();
  X.translate(cx, 0);
  rr(-len / 2, -rad, len, rad * 2, rad);
  fs("#8c8a80", OL, 2);
  X.save();
  rr(-len / 2, -rad, len, rad * 2, rad);
  X.clip();
  X.strokeStyle = "#5a5a52";
  X.lineWidth = 5;
  const step = 14;
  const o = ((phase % step) + step) % step;
  for (let k = -len / 2 - rad * 2 + o; k < len / 2 + rad; k += step) {
    X.beginPath();
    X.moveTo(k, -rad);
    X.lineTo(k + rad * 1.2, rad);
    X.stroke();
  }
  const g = X.createLinearGradient(0, -rad, 0, rad);
  g.addColorStop(0, "rgba(255,255,255,.28)");
  g.addColorStop(0.45, "rgba(255,255,255,0)");
  g.addColorStop(1, "rgba(0,0,0,.35)");
  X.fillStyle = g;
  X.fillRect(-len / 2, -rad, len, rad * 2);
  X.restore();
  X.restore();
}

// «Бетономешалка»: клиновидный бронекорпус, барабан в решётчатом кожухе, на носу башенка с соплом
export function drawMixer(ctx: CanvasRenderingContext2D, t: Tank, time: number) {
  X = ctx;
  shadow(t, 5, 7, 42, 26);
  X.save();
  X.translate(t.x, t.y);
  X.rotate(t.hull);
  tracks(78, 46, t.treadPhase);
  X.beginPath();
  X.moveTo(-38, -21);
  X.lineTo(26, -21);
  X.lineTo(40, -8);
  X.lineTo(40, 8);
  X.lineTo(26, 21);
  X.lineTo(-38, 21);
  X.closePath();
  fs("#4c5b45", OL, 2);
  X.fillStyle = "#c9a227";
  for (let k = -36; k < 24; k += 12) {
    X.beginPath();
    X.moveTo(k, 21);
    X.lineTo(k + 6, 21);
    X.lineTo(k + 10, 17);
    X.lineTo(k + 4, 17);
    X.fill();
  }
  // барабан крутится всегда, перед выстрелом быстрее
  const fast = t.reload < 0.5;
  drum(-8, 50, 14, time * (fast ? 90 : 40));
  X.strokeStyle = "#2a2f22";
  X.lineWidth = 3;
  for (let k = -28; k <= 12; k += 10) {
    X.beginPath();
    X.moveTo(k, -15);
    X.lineTo(k, 15);
    X.stroke();
  }
  rr(-34, -15, 52, 30, 6);
  fs(0, "#2a2f22", 2.5);
  // башенка с соплом смотрит на игрока
  X.save();
  X.translate(28, 0);
  X.rotate(t.turret - t.hull);
  X.translate(-Math.min(4, t.recoil), 0);
  X.beginPath();
  X.arc(0, 0, 9, 0, TAU);
  fs("#42513c", OL, 2);
  rr(4, -4, 22, 8, 2);
  fs("#6b6a5e", OL);
  rr(24, -6, 6, 12, 2);
  fs("#3a3b33", OL);
  X.fillStyle = "#9b9a92";
  X.beginPath();
  X.arc(29, 0, fast ? 3.4 : 2.6, 0, TAU);
  X.fill();
  X.restore();
  flash(t);
  X.restore();
}

// лужа мокрого бетона: к застыванию светлеет и мигает контуром будущей стенки
export function drawConcretePool(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, k: number, time: number) {
  X = ctx;
  X.save();
  X.translate(x, y);
  X.fillStyle = `rgba(${Math.round(110 + 60 * k)}, ${Math.round(108 + 58 * k)}, ${Math.round(100 + 52 * k)}, 0.85)`;
  X.beginPath();
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * TAU;
    const q = r * (0.88 + 0.12 * Math.sin(a * 3 + x * 0.1));
    if (i === 0) X.moveTo(Math.cos(a) * q, Math.sin(a) * q);
    else X.lineTo(Math.cos(a) * q, Math.sin(a) * q);
  }
  X.closePath();
  X.fill();
  X.strokeStyle = "rgba(60,58,52,.8)";
  X.lineWidth = 1.5;
  X.stroke();
  // блики мокрой поверхности
  X.fillStyle = `rgba(255,255,255,${0.22 * (1 - k)})`;
  X.beginPath();
  X.ellipse(-r * 0.3, -r * 0.3, r * 0.28, r * 0.12, -0.5, 0, TAU);
  X.fill();
  if (k > 0.7) {
    const s = r * 1.6;
    X.strokeStyle = `rgba(230,225,210,${0.35 + 0.35 * Math.sin(time * 18)})`;
    X.lineWidth = 2;
    X.setLineDash([6, 5]);
    X.strokeRect(-s / 2, -s / 2, s, s);
    X.setLineDash([]);
  }
  X.restore();
}

// застывший бетон: серый блок с трещинами, под конец крошится
export function drawCast(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, left: number, dmg: number, shade: number) {
  X = ctx;
  rr(x, y, w, h, 6);
  fs("#a19e92", "#4f4d46", 2);
  rr(x + 4, y + 4, w - 8, h - 8, 4);
  fs("#b3b0a3");
  X.fillStyle = "rgba(70,68,60,.35)";
  for (let i = 0; i < 5; i++) {
    const px = x + 8 + ((shade * 97 + i * 37) % (w - 16));
    const py = y + 8 + ((shade * 53 + i * 23) % (h - 16));
    X.beginPath();
    X.arc(px, py, 1.6, 0, TAU);
    X.fill();
  }
  // трещины: от урона и к концу срока
  const crack = Math.max(dmg, 1 - Math.min(1, left / 2));
  if (crack > 0.05) {
    X.strokeStyle = `rgba(50,48,42,${0.4 + 0.5 * crack})`;
    X.lineWidth = 1.5;
    X.beginPath();
    const cx = x + w / 2;
    const cy = y + h / 2;
    for (let i = 0; i < 4; i++) {
      const a = shade * TAU + i * 1.7;
      X.moveTo(cx, cy);
      X.lineTo(cx + Math.cos(a) * w * 0.5 * crack, cy + Math.sin(a) * h * 0.5 * crack);
    }
    X.stroke();
  }
}

