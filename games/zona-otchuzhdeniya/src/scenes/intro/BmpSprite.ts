/**
 * БМП-1, вид сверху, в стилистике игры (процедурно, удвоенное разрешение). Нос — вправо (+x).
 * Размер в мире ~6,7 × 2,9 м (1 м = 32 px): гусеницы по бортам, клиновидный нос с рёбрами,
 * решётка двигателя справа впереди, люк механика, башня с короткой пушкой «Гром» и направляющей
 * ПТУР, четыре люка десанта на крыше и две двери десанта в корме.
 */
import type Phaser from 'phaser';

type Ctx = CanvasRenderingContext2D;

export const BMP_KEY = 'intro_bmp';
export const BMP_DOOR_KEY = 'intro_bmp_door';
/** Длина и ширина корпуса в мире (px). */
export const BMP_LEN = 214;
export const BMP_WID = 94;
const R = 2;

function poly(ctx: Ctx, fill: string, pts: Array<[number, number]>, stroke = 'rgba(0,0,0,0.55)'): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function rect(ctx: Ctx, x: number, y: number, w: number, h: number, fill: string, r = 2): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

export function ensureBmpTextures(scene: Phaser.Scene): void {
  if (!scene.textures.exists(BMP_KEY)) {
    const W = (BMP_LEN + 20) * R;
    const H = (BMP_WID + 12) * R;
    const t = scene.textures.createCanvas(BMP_KEY, W, H);
    if (t) {
      const ctx = t.getContext();
      ctx.translate(W / 2, H / 2);
      ctx.scale(R, R);
      drawBmp(ctx);
      t.refresh();
    }
  }
  if (!scene.textures.exists(BMP_DOOR_KEY)) {
    const t = scene.textures.createCanvas(BMP_DOOR_KEY, 8 * R, 30 * R);
    if (t) {
      const ctx = t.getContext();
      ctx.scale(R, R);
      rect(ctx, 0.5, 0.5, 7, 29, '#46512f');
      ctx.fillStyle = '#2b3220';
      ctx.fillRect(2, 6, 4, 6);
      t.refresh();
    }
  }
}

function drawBmp(ctx: Ctx): void {
  const L = BMP_LEN / 2;
  const Wd = BMP_WID / 2;
  // тень
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.roundRect(-L + 4, -Wd + 5, BMP_LEN, BMP_WID, 10);
  ctx.fill();
  // гусеницы
  for (const s of [-1, 1]) {
    const y0 = s < 0 ? -Wd : Wd - 13;
    rect(ctx, -L + 2, y0, BMP_LEN - 10, 13, '#1f201c', 4);
    ctx.strokeStyle = '#3a3b35';
    ctx.lineWidth = 1.2;
    for (let x = -L + 6; x < L - 10; x += 6) {
      ctx.beginPath();
      ctx.moveTo(x, y0 + 1.5);
      ctx.lineTo(x, y0 + 11.5);
      ctx.stroke();
    }
  }
  // корпус: прямая корма, клиновидный нос
  const hull: Array<[number, number]> = [
    [-L, -Wd + 9],
    [L - 46, -Wd + 9],
    [L - 6, -18],
    [L, 0],
    [L - 6, 18],
    [L - 46, Wd - 9],
    [-L, Wd - 9],
  ];
  const g = ctx.createLinearGradient(0, -Wd, 0, Wd);
  g.addColorStop(0, '#5d6a3f');
  g.addColorStop(0.5, '#4d5934');
  g.addColorStop(1, '#3d4729');
  ctx.save();
  poly(ctx, '#4d5934', hull);
  ctx.fillStyle = g;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  hull.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // рёбра на носу (волноотражательный щиток)
  ctx.strokeStyle = 'rgba(20,24,12,0.6)';
  ctx.lineWidth = 1.2;
  for (let k = 0; k < 5; k++) {
    const x = L - 44 + k * 8;
    const half = Wd - 9 - (k * (Wd - 27)) / 5;
    ctx.beginPath();
    ctx.moveTo(x, -half);
    ctx.lineTo(x, half);
    ctx.stroke();
  }
  // решётка двигателя (справа впереди) и люк механика-водителя (слева впереди)
  rect(ctx, L - 82, 6, 30, 22, '#3a432a');
  ctx.strokeStyle = '#232818';
  for (let x = L - 79; x < L - 54; x += 4) {
    ctx.beginPath();
    ctx.moveTo(x, 8);
    ctx.lineTo(x, 26);
    ctx.stroke();
  }
  ctx.fillStyle = '#3f4a2c';
  ctx.beginPath();
  ctx.arc(L - 64, -18, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // люки десанта на крыше
  for (const x of [-L + 26, -L + 52]) for (const s of [-1, 1]) rect(ctx, x, s < 0 ? -26 : 6, 22, 20, '#46512f', 3);
  // кормовые двери (видны торцом)
  rect(ctx, -L - 3, -24, 6, 20, '#3e4729', 1);
  rect(ctx, -L - 3, 4, 6, 20, '#3e4729', 1);
  // башня с пушкой «Гром» и направляющей ПТУР
  const tx = -2;
  rect(ctx, tx + 18, -4, 66, 8, '#2c3221', 2); // ствол
  rect(ctx, tx + 78, -6, 10, 12, '#262b1c', 2); // дульный тормоз
  rect(ctx, tx + 14, -15, 34, 5, '#363e27', 1); // направляющая ПТУР
  const tg = ctx.createRadialGradient(tx - 5, -6, 3, tx, 0, 24);
  tg.addColorStop(0, '#6a7746');
  tg.addColorStop(1, '#414b2c');
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.arc(tx, 0, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // люк наводчика и прибор наблюдения
  ctx.fillStyle = '#4a5532';
  ctx.beginPath();
  ctx.arc(tx - 6, 6, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  rect(ctx, tx + 6, -10, 7, 5, '#1b1f14', 1);
  // бортовой номер
  ctx.fillStyle = 'rgba(220,220,200,0.55)';
  ctx.font = 'bold 9px Arial';
  ctx.fillText('214', -L + 6, -Wd + 21);
}
