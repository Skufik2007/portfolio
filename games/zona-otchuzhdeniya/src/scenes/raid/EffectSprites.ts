/** Процедурные текстуры эффектов (вспышки, искры, пыль, кровь, гильзы, дым, подпалины). */
import type Phaser from 'phaser';

type Ctx = CanvasRenderingContext2D;

function tex(scene: Phaser.Scene, key: string, w: number, h: number, draw: (ctx: Ctx, w: number, h: number) => void): void {
  if (scene.textures.exists(key)) return;
  const t = scene.textures.createCanvas(key, w, h);
  if (!t) return;
  draw(t.getContext(), w, h);
  t.refresh();
}

/** Детерминированный генератор (одинаковые текстуры при каждом запуске). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function radial(ctx: Ctx, cx: number, cy: number, r: number, stops: Array<[number, string]>): void {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  for (const [k, c] of stops) g.addColorStop(k, c);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

export const BLOOD_VARIANTS = 4;
export const CLOUD_VARIANTS = 3;

export function ensureEffectTextures(scene: Phaser.Scene): void {
  // Вспышка выстрела: вытянутая звезда (ствол — вправо)
  tex(scene, 'fx_flash', 64, 32, (ctx, w, h) => {
    const r = rng(1);
    ctx.translate(4, h / 2);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      const a = (r() - 0.5) * (i === 0 ? 0.1 : 1.1);
      const len = i === 0 ? w - 6 : 14 + r() * 26;
      const g = ctx.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
      g.addColorStop(0, 'rgba(255,250,220,1)');
      g.addColorStop(0.4, 'rgba(255,200,90,0.9)');
      g.addColorStop(1, 'rgba(255,120,30,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = i === 0 ? 5 : 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.stroke();
    }
    radial(ctx, 4, 0, 9, [
      [0, 'rgba(255,255,240,1)'],
      [1, 'rgba(255,190,80,0)'],
    ]);
  });
  // Мягкое свечение (свет от вспышек и взрывов)
  tex(scene, 'fx_glow', 128, 128, (ctx, w, h) => {
    radial(ctx, w / 2, h / 2, w / 2, [
      [0, 'rgba(255,255,255,1)'],
      [0.25, 'rgba(255,255,255,0.45)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
  });
  // Искра: яркий штрих
  tex(scene, 'fx_spark', 16, 4, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(255,160,40,0)');
    g.addColorStop(1, 'rgba(255,245,200,1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, h / 2 - 1, w, 2);
  });
  // Пылевой клуб
  tex(scene, 'fx_dust', 48, 48, (ctx, w, h) => {
    const r = rng(2);
    for (let i = 0; i < 7; i++) {
      const x = w / 2 + (r() - 0.5) * w * 0.35;
      const y = h / 2 + (r() - 0.5) * h * 0.35;
      radial(ctx, x, y, w * (0.2 + r() * 0.15), [
        [0, 'rgba(255,255,255,0.55)'],
        [1, 'rgba(255,255,255,0)'],
      ]);
    }
  });
  // Осколок/щепка
  tex(scene, 'fx_chip', 6, 3, (ctx, w, h) => {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  });
  // Гильза
  tex(scene, 'fx_casing', 12, 5, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#f3d68a');
    g.addColorStop(0.5, '#c79a3e');
    g.addColorStop(1, '#6e5220');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, 1.5);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(w - 2, 0, 1, h);
  });
  // Брызги крови (несколько вариантов, вытянуты вправо — по направлению пули)
  for (let v = 0; v < BLOOD_VARIANTS; v++) {
    tex(scene, `fx_blood_${v}`, 64, 48, (ctx, w, h) => {
      const r = rng(10 + v);
      const col = (a: number) => `rgba(${95 + r() * 30},${8 + r() * 10},${8 + r() * 8},${a})`;
      radial(ctx, w * 0.35, h / 2, 12 + r() * 4, [
        [0, col(0.95)],
        [0.8, col(0.85)],
        [1, col(0)],
      ]);
      for (let i = 0; i < 16; i++) {
        const a = (r() - 0.5) * 1.6;
        const d = 8 + r() * 24;
        const x = w * 0.35 + Math.cos(a) * d;
        const y = h / 2 + Math.sin(a) * d;
        ctx.fillStyle = col(0.85);
        ctx.beginPath();
        ctx.ellipse(x, y, 1 + r() * 3, 1 + r() * 2, a, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
  // Пулевое отверстие / выбоина
  tex(scene, 'fx_hole', 10, 10, (ctx, w, h) => {
    radial(ctx, w / 2, h / 2, w / 2, [
      [0, 'rgba(10,10,10,0.95)'],
      [0.45, 'rgba(30,30,30,0.7)'],
      [1, 'rgba(60,60,60,0)'],
    ]);
  });
  // Подпалина от взрыва
  tex(scene, 'fx_scorch', 96, 96, (ctx, w, h) => {
    const r = rng(20);
    radial(ctx, w / 2, h / 2, w / 2, [
      [0, 'rgba(12,10,8,0.9)'],
      [0.6, 'rgba(20,16,12,0.55)'],
      [1, 'rgba(20,16,12,0)'],
    ]);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 9; i++) {
      const a = r() * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(w / 2 + Math.cos(a) * 10, h / 2 + Math.sin(a) * 10);
      ctx.lineTo(w / 2 + Math.cos(a) * (22 + r() * 16), h / 2 + Math.sin(a) * (22 + r() * 16));
      ctx.stroke();
    }
  });
  // Кольцо ударной волны
  tex(scene, 'fx_ring', 64, 64, (ctx, w, h) => {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w / 2 - 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 7;
    ctx.stroke();
  });
  // Клубы дыма
  for (let v = 0; v < CLOUD_VARIANTS; v++) {
    tex(scene, `fx_cloud_${v}`, 96, 96, (ctx, w, h) => {
      const r = rng(30 + v);
      for (let i = 0; i < 12; i++) {
        const x = w / 2 + (r() - 0.5) * w * 0.45;
        const y = h / 2 + (r() - 0.5) * h * 0.45;
        const rad = w * (0.16 + r() * 0.16);
        const k = 200 + r() * 55;
        radial(ctx, x, y, rad, [
          [0, `rgba(${k},${k},${k},0.5)`],
          [1, `rgba(${k},${k},${k},0)`],
        ]);
      }
    });
  }
}
