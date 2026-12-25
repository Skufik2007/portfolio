/**
 * Спрайты объектов мира в удвоенном разрешении (отображаются в масштабе 0,5):
 * контейнеры с лутом, двери, предметы на земле, рубильник, квестовый предмет.
 * Двери и ящики используют фото-текстуры материалов, всё остальное рисуется кодом.
 */
import type Phaser from 'phaser';

type Ctx = CanvasRenderingContext2D;

export const OBJ_RES = 2;
const S = 32 * OBJ_RES;

function tex(scene: Phaser.Scene, key: string, w: number, h: number, draw: (ctx: Ctx, w: number, h: number) => void): void {
  if (scene.textures.exists(key)) return;
  const t = scene.textures.createCanvas(key, w, h);
  if (!t) return;
  draw(t.getContext(), w, h);
  t.refresh();
}

function source(scene: Phaser.Scene, key: string): CanvasImageSource | null {
  return scene.textures.exists(key) ? (scene.textures.get(key).getSourceImage() as CanvasImageSource) : null;
}

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient | CanvasPattern, stroke = 'rgba(0,0,0,0.6)', lw = 2): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function vgrad(ctx: Ctx, y0: number, y1: number, top: string, bottom: string): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  return g;
}

/** Мягкая тень под объектом (запекается в спрайт). */
function shadow(ctx: Ctx, draw: () => void): void {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 5;
  draw();
  ctx.restore();
}

function stencil(ctx: Ctx, text: string, x: number, y: number, size: number, color = 'rgba(230,220,170,0.85)'): void {
  ctx.fillStyle = color;
  ctx.font = `bold ${size}px Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function drawContainer(ctx: Ctx, kind: string, planks: CanvasPattern | null): void {
  const c = S / 2;
  switch (kind) {
    case 'weapon_box':
      shadow(ctx, () => rr(ctx, 4, 16, S - 8, S - 32, 4, '#3f4a32'));
      rr(ctx, 4, 16, S - 8, S - 32, 4, vgrad(ctx, 16, S - 16, '#56643f', '#35402a'));
      for (const x of [16, S - 16]) rr(ctx, x - 5, 13, 10, 6, 2, '#8a8f80');
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(8, c - 1, S - 16, 2);
      stencil(ctx, 'ОРУЖИЕ', c, c + 8, 9);
      break;
    case 'ammo_box':
      shadow(ctx, () => rr(ctx, 12, 12, S - 24, S - 24, 4, '#4d5a33'));
      rr(ctx, 12, 12, S - 24, S - 24, 4, vgrad(ctx, 12, S - 12, '#627240', '#3c4728'));
      rr(ctx, c - 9, 16, 18, 5, 2, '#2a2f22');
      stencil(ctx, '7,62', c, c + 6, 10);
      break;
    case 'med_bag':
      shadow(ctx, () => rr(ctx, 8, 14, S - 16, S - 26, 8, '#b0322a'));
      rr(ctx, 8, 14, S - 16, S - 26, 8, vgrad(ctx, 14, S - 12, '#cf4538', '#8a241d'));
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(c - 4, 20, 8, S - 38);
      ctx.fillRect(c - 12, c - 2, 24, 8);
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(14, 16);
      ctx.quadraticCurveTo(c, 4, S - 14, 16);
      ctx.stroke();
      break;
    case 'tool_box':
      shadow(ctx, () => rr(ctx, 6, 20, S - 12, S - 30, 3, '#a03a22'));
      rr(ctx, 6, 20, S - 12, S - 30, 3, vgrad(ctx, 20, S - 10, '#c24a2e', '#7a2a18'));
      rr(ctx, c - 12, 12, 24, 8, 3, '#4a4a4a');
      for (const x of [14, S - 14]) rr(ctx, x - 3, 22, 6, 4, 1, '#b8b8b0', '');
      break;
    case 'safe':
      shadow(ctx, () => rr(ctx, 6, 6, S - 12, S - 12, 4, '#3a3d42'));
      rr(ctx, 6, 6, S - 12, S - 12, 4, vgrad(ctx, 6, S - 6, '#50555c', '#2c2f33'));
      rr(ctx, 12, 12, S - 24, S - 24, 3, 'rgba(0,0,0,0.15)', 'rgba(255,255,255,0.12)');
      ctx.fillStyle = '#9aa0a8';
      ctx.beginPath();
      ctx.arc(c, c, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2a2c30';
      ctx.fillRect(c - 1.5, c - 9, 3, 7);
      rr(ctx, S - 20, c - 8, 5, 16, 2, '#b0b4ba', '');
      break;
    case 'computer':
      shadow(ctx, () => rr(ctx, 4, 8, S - 8, S - 16, 3, '#5a4a36'));
      rr(ctx, 4, 8, S - 8, S - 16, 3, planks ?? '#5a4a36');
      rr(ctx, 12, 12, S - 24, 8, 2, '#1c1f22');
      rr(ctx, 16, 14, S - 32, 3, 1, '#3a7a8a', '');
      rr(ctx, 14, S - 30, S - 28, 12, 2, '#2a2d30');
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      for (let i = 0; i < 4; i++) ctx.fillRect(17, S - 28 + i * 3, S - 34, 1);
      break;
    case 'jacket':
      shadow(ctx, () => {
        ctx.fillStyle = '#5a5236';
        ctx.beginPath();
        ctx.moveTo(14, 12);
        ctx.lineTo(S - 14, 12);
        ctx.lineTo(S - 4, 30);
        ctx.lineTo(S - 12, 34);
        ctx.lineTo(S - 14, S - 8);
        ctx.lineTo(14, S - 8);
        ctx.lineTo(12, 34);
        ctx.lineTo(4, 30);
        ctx.closePath();
        ctx.fill();
      });
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(c - 1, 14, 2, S - 24);
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(18, 16, 10, 10);
      break;
    case 'stash': {
      const g = ctx.createRadialGradient(c - 6, c - 8, 4, c, c, S / 2 - 4);
      g.addColorStop(0, '#6a5234');
      g.addColorStop(1, '#3a2c1a');
      shadow(ctx, () => {
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(c, c, S / 2 - 6, S / 2 - 12, 0, 0, Math.PI * 2);
        ctx.fill();
      });
      rr(ctx, c - 14, c - 8, 28, 16, 4, '#3a4a2a', 'rgba(0,0,0,0.5)');
      break;
    }
    case 'fridge':
      shadow(ctx, () => rr(ctx, 10, 6, S - 20, S - 12, 4, '#c8ccc8'));
      rr(ctx, 10, 6, S - 20, S - 12, 4, vgrad(ctx, 6, S - 6, '#e2e6e2', '#a8aca8'));
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(12, c - 1, S - 24, 2);
      rr(ctx, S - 18, 14, 3, 10, 1, '#777', '');
      break;
    case 'cash_register':
      shadow(ctx, () => rr(ctx, 8, 16, S - 16, S - 28, 3, '#3a3a3a'));
      rr(ctx, 8, 16, S - 16, S - 28, 3, vgrad(ctx, 16, S - 12, '#555', '#2a2a2a'));
      rr(ctx, 14, 20, S - 28, 9, 2, '#3a5a3a', '');
      stencil(ctx, '0000', c, 25, 7, '#9fe09f');
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) ctx.fillRect(16 + j * 9, 34 + i * 6, 6, 4);
      break;
    default:
      shadow(ctx, () => rr(ctx, 6, 6, S - 12, S - 12, 3, '#6a5a3a'));
      rr(ctx, 6, 6, S - 12, S - 12, 3, planks ?? '#6a5a3a');
  }
}

export const CONTAINER_KINDS = ['weapon_box', 'ammo_box', 'med_bag', 'tool_box', 'safe', 'computer', 'jacket', 'stash', 'fridge', 'cash_register'];

/** Создать HD-текстуры объектов (один раз). */
export function ensureObjectSprites(scene: Phaser.Scene): void {
  const planksSrc = source(scene, 'mat_planks');
  const pat = (ctx: Ctx, src: CanvasImageSource | null, scale: number): CanvasPattern | null => {
    if (!src) return null;
    const p = ctx.createPattern(src, 'repeat');
    p?.setTransform(new DOMMatrix([scale, 0, 0, scale, 0, 0]));
    return p;
  };
  for (const k of CONTAINER_KINDS) tex(scene, `cont_hd_${k}`, S, S, (ctx) => drawContainer(ctx, k, pat(ctx, planksSrc, 0.3)));
  tex(scene, 'cont_hd_default', S, S, (ctx) => drawContainer(ctx, 'default', pat(ctx, planksSrc, 0.3)));

  // Двери: полотно 1 тайл × 0,25 тайла
  tex(scene, 'door_hd_wood', S, 16, (ctx, w, h) => {
    rr(ctx, 1, 2, w - 2, h - 4, 2, pat(ctx, planksSrc, 0.18) ?? '#6b4a2b', 'rgba(0,0,0,0.7)');
    ctx.fillStyle = 'rgba(120,80,40,0.25)';
    ctx.fillRect(1, 2, w - 2, h - 4);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(3, 3, w - 6, 2);
    ctx.fillStyle = '#c8a860';
    ctx.beginPath();
    ctx.arc(w - 9, h / 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
  });
  tex(scene, 'door_hd_metal', S, 16, (ctx, w, h) => {
    rr(ctx, 1, 2, w - 2, h - 4, 2, vgrad(ctx, 2, h - 2, '#6d767d', '#3e454a'), 'rgba(0,0,0,0.75)');
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    for (let x = 6; x < w - 4; x += 8) ctx.fillRect(x, 4, 2, 2);
    for (let x = 6; x < w - 4; x += 8) ctx.fillRect(x, h - 6, 2, 2);
    rr(ctx, w - 14, h / 2 - 2, 9, 4, 1, '#c0c4c8', '');
  });

  // Предметы на земле: свёрток/коробка и оружие
  tex(scene, 'loot_hd_item', 28, 28, (ctx, w, h) => {
    shadow(ctx, () => rr(ctx, 4, 6, w - 8, h - 12, 3, '#d8d8d8'));
    rr(ctx, 4, 6, w - 8, h - 12, 3, vgrad(ctx, 6, h - 6, '#f0f0f0', '#a8a8a8'), 'rgba(0,0,0,0.65)');
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(w / 2 - 1, 7, 2, h - 14);
  });
  tex(scene, 'loot_hd_weapon', 52, 20, (ctx, w, h) => {
    shadow(ctx, () => rr(ctx, 2, h / 2 - 3, w - 4, 6, 2, '#1c1c1c'));
    rr(ctx, 2, h / 2 - 4, 16, 8, 2, '#6e4a2a', 'rgba(0,0,0,0.7)', 1.5);
    rr(ctx, 16, h / 2 - 4, 20, 8, 2, '#3a3a3a', 'rgba(0,0,0,0.7)', 1.5);
    rr(ctx, 34, h / 2 - 2, w - 36, 4, 1, '#1a1a1a', 'rgba(0,0,0,0.7)', 1);
    rr(ctx, 24, h / 2 + 3, 5, 6, 1, '#262626', '');
  });
  tex(scene, 'switch_hd', 40, 40, (ctx, w, h) => {
    shadow(ctx, () => rr(ctx, 6, 4, w - 12, h - 8, 3, '#6a6f5a'));
    rr(ctx, 6, 4, w - 12, h - 8, 3, vgrad(ctx, 4, h - 4, '#80866c', '#4a4e3e'));
    rr(ctx, w / 2 - 4, 10, 8, 20, 2, '#b03a2a');
    ctx.fillStyle = '#e0c040';
    ctx.fillRect(9, h - 10, w - 18, 3);
  });
  tex(scene, 'quest_item_hd', 32, 32, (ctx, w, h) => {
    shadow(ctx, () => rr(ctx, 6, 5, w - 12, h - 10, 3, '#c0a060'));
    rr(ctx, 6, 5, w - 12, h - 10, 3, vgrad(ctx, 5, h - 5, '#e0c47e', '#9a7a3e'));
    ctx.fillStyle = '#5a4a2a';
    for (let i = 0; i < 3; i++) ctx.fillRect(10, 10 + i * 5, w - 20, 2);
  });

  // Блики на воде (накладываются анимированным тайловым спрайтом)
  tex(scene, 'water_caustic', 64, 64, (ctx, w, h) => {
    ctx.strokeStyle = 'rgba(200,235,240,0.55)';
    ctx.lineWidth = 1.2;
    let s = 7;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 6; i++) {
      const x = r() * w;
      const y = r() * h;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + 6, y - 4, x + 12, y + 4, x + 18, y);
      ctx.stroke();
      // повтор по краям — текстура бесшовная
      for (const [dx, dy] of [[-w, 0], [0, -h], [-w, -h]]) {
        ctx.beginPath();
        ctx.moveTo(x + dx, y + dy);
        ctx.bezierCurveTo(x + dx + 6, y + dy - 4, x + dx + 12, y + dy + 4, x + dx + 18, y + dy);
        ctx.stroke();
      }
    }
  });
}
