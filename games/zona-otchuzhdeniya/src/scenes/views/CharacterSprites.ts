/**
 * Процедурные спрайты бойца (вид сверху) в удвоенном разрешении: ноги, торс, жилет, рюкзак,
 * рука, кисть, голова, шлем, наушники, ПНВ, тень. Все детали серые — цвет задаётся тонированием
 * (фракция, цвет снаряжения). Оружие сверху рисуется по экземпляру — с установленными модулями.
 */
import Phaser from 'phaser';
import { items } from '../../config/GameData';
import type { ItemDef, ItemInstance } from '../../systems/inventory/Item';
import { weaponParts, type WeaponParts } from '../../ui/inventory/ItemIcons';

/** Во сколько раз текстуры детальнее, чем отображаются. */
export const SPRITE_RES = 2;

type Ctx = CanvasRenderingContext2D;

function tex(scene: Phaser.Scene, key: string, w: number, h: number, draw: (ctx: Ctx, w: number, h: number) => void): void {
  if (scene.textures.exists(key)) return;
  const t = scene.textures.createCanvas(key, w, h);
  if (!t) return;
  draw(t.getContext(), w, h);
  t.refresh();
}

function shadedEllipse(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, light = 235, dark = 120, edge = 'rgba(0,0,0,0.55)'): void {
  const g = ctx.createRadialGradient(cx - rx * 0.25, cy - ry * 0.3, Math.min(rx, ry) * 0.1, cx, cy, Math.max(rx, ry));
  g.addColorStop(0, `rgb(${light},${light},${light})`);
  g.addColorStop(1, `rgb(${dark},${dark},${dark})`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 2;
  ctx.stroke();
}

/** Создаёт все текстуры деталей бойца (один раз на игру). */
/** Радиус дуги щита в текстуре (px мира); на персонаже масштабируется под радиус из конфига. */
export const SHIELD_TEX_RADIUS = 23;

export function ensureCharacterTextures(scene: Phaser.Scene): void {
  const R = SPRITE_RES;
  // Щит босса: стальная дуга перед корпусом (центр текстуры — центр персонажа, «вперёд» — вправо)
  tex(scene, 'ch_shield', 56 * R, 56 * R, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const r = SHIELD_TEX_RADIUS * R;
    const th = 4.2 * R;
    const a0 = -Math.PI / 2;
    const a1 = Math.PI / 2;
    ctx.lineCap = 'round';
    // тень под кромкой
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = th + 2 * R;
    ctx.beginPath();
    ctx.arc(cx + R, cy + R, r, a0, a1);
    ctx.stroke();
    // пластина
    const g = ctx.createLinearGradient(cx, cy - r, cx + r, cy + r);
    g.addColorStop(0, '#6c7268');
    g.addColorStop(0.5, '#454b45');
    g.addColorStop(1, '#2c302c');
    ctx.strokeStyle = g;
    ctx.lineWidth = th;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1);
    ctx.stroke();
    // светлая кромка
    ctx.strokeStyle = 'rgba(210,215,200,0.55)';
    ctx.lineWidth = 1 * R;
    ctx.beginPath();
    ctx.arc(cx, cy, r + th / 2 - 0.5 * R, a0 + 0.08, a1 - 0.08);
    ctx.stroke();
    // заклёпки
    ctx.fillStyle = '#9aa096';
    for (let i = -3; i <= 3; i++) {
      const a = (i / 3.4) * (Math.PI / 2);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.9 * R, 0, Math.PI * 2);
      ctx.fill();
    }
    // смотровая щель спереди
    ctx.fillStyle = '#101210';
    ctx.fillRect(cx + r - th / 2, cy - 3 * R, th, 6 * R);
    ctx.fillStyle = 'rgba(160,200,220,0.35)';
    ctx.fillRect(cx + r - th / 2 + 0.5 * R, cy - 2.5 * R, th - R, 5 * R);
  });
  tex(scene, 'ch_shadow', 40 * R, 40 * R, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.5)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.3)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  // Нога сверху: штанина + ботинок впереди (вперёд — вправо)
  tex(scene, 'ch_leg', 16 * R, 8 * R, (ctx, w, h) => {
    shadedEllipse(ctx, w * 0.42, h / 2, w * 0.36, h * 0.4, 220, 130);
    ctx.fillStyle = '#1e1c1a';
    ctx.beginPath();
    ctx.ellipse(w * 0.8, h / 2, w * 0.17, h * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
  });
  // Торс: плечи, шея, складки куртки
  tex(scene, 'ch_torso', 22 * R, 30 * R, (ctx, w, h) => {
    shadedEllipse(ctx, w / 2, h / 2, w * 0.44, h * 0.46, 240, 110);
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = R;
    ctx.beginPath();
    ctx.moveTo(w * 0.2, h * 0.3);
    ctx.quadraticCurveTo(w * 0.5, h * 0.42, w * 0.3, h * 0.7);
    ctx.stroke();
  });
  // Бронежилет/разгрузка: плиты + подсумки
  tex(scene, 'ch_vest', 18 * R, 24 * R, (ctx, w, h) => {
    ctx.fillStyle = 'rgb(200,200,200)';
    ctx.beginPath();
    ctx.roundRect(w * 0.1, h * 0.06, w * 0.8, h * 0.88, 4 * R);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1.5 * R;
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let i = 0; i < 3; i++) ctx.fillRect(w * 0.62, h * (0.18 + i * 0.24), w * 0.26, h * 0.18);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(w * 0.14, h * 0.1, w * 0.72, 2 * R);
  });
  tex(scene, 'ch_pack', 12 * R, 20 * R, (ctx, w, h) => {
    ctx.fillStyle = 'rgb(210,210,210)';
    ctx.beginPath();
    ctx.roundRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9, 3 * R);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1.5 * R;
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(w * 0.15, h * 0.15, w * 0.35, h * 0.7);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(w * 0.6, h * 0.1, w * 0.2, h * 0.8);
  });
  // Рука: рукав (капсула), длина 12 px при масштабе 1
  tex(scene, 'ch_arm', 12 * R, 6 * R, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgb(235,235,235)');
    g.addColorStop(1, 'rgb(125,125,125)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(0, h * 0.08, w, h * 0.84, h * 0.42);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = R;
    ctx.stroke();
  });
  tex(scene, 'ch_hand', 6 * R, 6 * R, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w * 0.4, h * 0.4, 1, w / 2, h / 2, w / 2);
    g.addColorStop(0, '#6a6458');
    g.addColorStop(1, '#2e2b26');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.45, 0, Math.PI * 2);
    ctx.fill();
  });
  // Голова: кожа + волосы (сверху видна в основном макушка)
  for (let v = 0; v < 4; v++) {
    tex(scene, `ch_head_${v}`, 12 * R, 12 * R, (ctx, w, h) => {
      const skin = ['#c9a283', '#b58a68', '#d2b294', '#a8795a'][v];
      const hair = ['#2b2118', '#5a4028', '#1a1a1a', '#6b5a44'][v];
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = hair;
      ctx.beginPath();
      ctx.arc(w * 0.44, h / 2, w * 0.36, Math.PI * 0.35, Math.PI * 1.65);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = R;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w * 0.42, 0, Math.PI * 2);
      ctx.stroke();
    });
  }
  tex(scene, 'ch_helmet', 14 * R, 14 * R, (ctx, w, h) => {
    shadedEllipse(ctx, w / 2, h / 2, w * 0.45, h * 0.45, 245, 120);
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = R;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.3, -Math.PI * 0.6, Math.PI * 0.6);
    ctx.stroke();
  });
  tex(scene, 'ch_headset', 8 * R, 16 * R, (ctx, w, h) => {
    ctx.fillStyle = '#2a2d28';
    for (const y of [h * 0.14, h * 0.86]) {
      ctx.beginPath();
      ctx.ellipse(w / 2, y, w * 0.42, h * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  // ПНВ (вид сверху, вперёд — вправо): крепление на шлеме и два окуляра с линзами на концах
  tex(scene, 'ch_nvg', 6 * R, 8 * R, (ctx, w, h) => {
    const tube = (y: number) => {
      const g = ctx.createLinearGradient(0, y, 0, y + h * 0.3);
      g.addColorStop(0, '#4a4f48');
      g.addColorStop(1, '#202420');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(w * 0.18, y, w * 0.7, h * 0.3, h * 0.12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // линза — тёмное стекло с бликом
      ctx.fillStyle = '#16301c';
      ctx.fillRect(w * 0.82, y + h * 0.05, w * 0.14, h * 0.2);
      ctx.fillStyle = 'rgba(140,220,150,0.55)';
      ctx.fillRect(w * 0.86, y + h * 0.07, w * 0.05, h * 0.07);
    };
    // крепление (перемычка между окулярами)
    ctx.fillStyle = '#2a2e28';
    ctx.fillRect(0, h * 0.36, w * 0.4, h * 0.28);
    tube(h * 0.06);
    tube(h * 0.64);
  });
}

// ------------------------------------------------------------------ оружие сверху

/** Длина оружия в пикселях мира по классу (при масштабе 1). */
const WEAPON_LEN: Record<string, number> = { pistol: 11, smg: 19, assault: 25, carbine: 25, shotgun: 27, sniper: 30, launcher: 30 };

function weaponColor(def: ItemDef): string {
  // чуть светлее цвета предмета: сверху оружие освещено
  const c = (def.color ?? '#3a3a3a').replace('#', '');
  const k = (i: number) => Math.min(255, Math.round(parseInt(c.slice(i, i + 2), 16) * 1.35 + 12));
  return `rgb(${k(0)},${k(2)},${k(4)})`;
}

/** Рисует оружие сверху: приклад сзади, ствол вперёд (вправо). Толщина мала, модули видны. */
function drawWeaponTop(ctx: Ctx, def: ItemDef, p: WeaponParts, L: number, H: number): void {
  const R = SPRITE_RES;
  const cy = H / 2;
  const cls = def.weapon?.class ?? 'assault';
  const body = weaponColor(def);
  const supp = !!(p.muzzle && items().has(p.muzzle) && items().get(p.muzzle).mod?.suppressor);
  // пропорции вдоль длины (0 — торец приклада)
  const len = L - (supp ? L * 0.16 : 0);
  const X = (k: number) => k * len;
  // Деталь: заливка, тёмный контур и светлая кромка — чтобы оружие читалось на любом фоне
  const bar = (x0: number, x1: number, th: number, fill: string, outline = true) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x0, cy - th / 2, Math.max(1, x1 - x0), th, Math.min(th / 2, 2 * R));
    ctx.fill();
    if (!outline) return;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.lineWidth = R * 0.8;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x0 + R, cy - th / 2 + R * 0.6, Math.max(1, x1 - x0 - 2 * R), R * 0.8);
  };
  if (cls === 'pistol') {
    bar(X(0.05), X(0.95), 5 * R, body);
    if (supp) bar(len - R, L, 4.4 * R, '#1a1a1a');
    if (p.tactical) bar(X(0.55), X(0.85), 2.4 * R, '#101010', false);
    return;
  }
  if (cls === 'launcher') {
    // труба на плече: пусковое устройство с прицелом, заряд торчит вперёд (если заряжен — рисует боеголовку)
    bar(X(0), X(0.78), 6.4 * R, body);
    bar(X(0.3), X(0.46), 8.6 * R, '#2c3024');
    bar(X(0.78), X(1), 7.6 * R, '#5a6446');
    return;
  }
  // приклад: если его нет — видна только затыльная часть коробки
  if (p.stock !== null) {
    const wood = (p.stock ?? '').includes('wood') || p.stock === undefined;
    bar(X(0), X(0.26), 5 * R, wood ? '#7a5230' : '#2c2e2c');
  } else bar(X(0.2), X(0.26), 3.4 * R, '#242424');
  // ствольная коробка
  bar(X(0.24), X(0.6), 5.6 * R, body);
  // магазин торчит вбок (сверху виден краем)
  if (p.mag) {
    ctx.fillStyle = '#262626';
    ctx.fillRect(X(0.4), cy + 1.6 * R, X(0.07), 2.6 * R);
  }
  // цевьё
  if (p.handguard !== null) {
    const hg = p.handguard ?? '';
    const fill = hg.includes('wood') || p.handguard === undefined ? (p.handguard === undefined ? body : '#6e4a2a') : '#262826';
    bar(X(0.56), X(0.78), 5 * R, fill);
  }
  // ствол
  bar(X(0.6), len, 2.4 * R, '#1a1a1a');
  // дульное устройство / глушитель
  if (supp) bar(len - X(0.04), L, 4.2 * R, '#1a1a1a');
  else if (p.muzzle) bar(X(0.93), len, 3.2 * R, '#222');
  // прицел поверх коробки
  if (p.scope) {
    const long = p.scope.includes('po4') || p.scope.includes('8x');
    if (long) {
      bar(X(0.28), X(p.scope.includes('8x') ? 0.66 : 0.58), 3.6 * R, '#151515');
      ctx.fillStyle = '#3a6a8a';
      ctx.fillRect(X(p.scope.includes('8x') ? 0.64 : 0.56), cy - R, R, 2 * R);
    } else bar(X(0.36), X(0.46), 3.2 * R, '#151515');
  }
  // тактический блок сбоку цевья
  if (p.tactical) {
    ctx.fillStyle = '#101010';
    ctx.fillRect(X(0.68), cy - 3.6 * R, X(0.08), 1.8 * R);
  }
}

export interface WeaponTop {
  key: string;
  /** Длина при масштабе 1. */
  len: number;
  cls: string;
}

/** Текстура оружия сверху для экземпляра (кэшируется по набору модулей). */
export function weaponTopTexture(scene: Phaser.Scene, item: ItemInstance): WeaponTop | null {
  const def = items().get(item.id);
  if (!def.weapon) return null;
  const p = weaponParts(def, item);
  const cls = def.weapon.class;
  const base = WEAPON_LEN[cls] ?? 24;
  const supp = !!(p.muzzle && items().has(p.muzzle) && items().get(p.muzzle).mod?.suppressor);
  const len = base * (supp ? 1.18 : 1);
  const key = `wtop_${def.id}_${p.stock}_${p.handguard}_${p.muzzle}_${p.scope}_${p.tactical}_${p.mag ? 1 : 0}`;
  const R = SPRITE_RES;
  const L = Math.ceil(len * R);
  const H = 10 * R;
  tex(scene, key, L, H, (ctx) => drawWeaponTop(ctx, def, p, L, H));
  return { key, len, cls };
}

/** Нож в руке (ключ текстуры). */
export function ensureKnifeTexture(scene: Phaser.Scene): string {
  const R = SPRITE_RES;
  tex(scene, 'wtop_knife', 12 * R, 4 * R, (ctx, w, h) => {
    ctx.fillStyle = '#2a2016';
    ctx.fillRect(0, h * 0.25, w * 0.4, h * 0.5);
    ctx.fillStyle = '#b8bcc0';
    ctx.beginPath();
    ctx.moveTo(w * 0.4, h * 0.2);
    ctx.lineTo(w, h / 2);
    ctx.lineTo(w * 0.4, h * 0.8);
    ctx.fill();
  });
  return 'wtop_knife';
}
