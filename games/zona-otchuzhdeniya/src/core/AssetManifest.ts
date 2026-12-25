/**
 * Единый манифест визуальных ассетов. Каждый ключ либо загружается из файла (url),
 * либо рисуется процедурно (draw). Чтобы заменить графику на нормальные спрайты,
 * достаточно указать url для нужного ключа — код игры ссылается только на ключи.
 */
import zoneNorthUrl from '../../maps/zone_north.tmj?url';
import rangeUrl from '../../maps/range.tmj?url';
import bunkerUrl from '../../maps/bunker.tmj?url';
// Фото-текстуры материалов (Poly Haven, CC0; подготовка — tools/textures/build-textures.ps1)
import texGrass from '../assets/textures/aerial_grass_rock.jpg?url';
import texForest from '../assets/textures/forest_leaves_02.jpg?url';
import texDirt from '../assets/textures/dirt.jpg?url';
import texGravel from '../assets/textures/bicolour_gravel.jpg?url';
import texSand from '../assets/textures/aerial_sand.jpg?url';
import texAsphalt from '../assets/textures/asphalt_02.jpg?url';
import texConcrete from '../assets/textures/concrete_floor_worn_001.jpg?url';
import texPlanks from '../assets/textures/dark_wooden_planks.jpg?url';
import texMetalPlate from '../assets/textures/metal_plate.jpg?url';
import texPavement from '../assets/textures/concrete_pavement.jpg?url';
import texConcreteWall from '../assets/textures/dirty_concrete.jpg?url';
import texBrick from '../assets/textures/brick_wall_001.jpg?url';
import texCorrugated from '../assets/textures/corrugated_iron_02.jpg?url';
import texRust from '../assets/textures/rusty_corrugated_iron.jpg?url';
import texRocks from '../assets/textures/aerial_rocks_02.jpg?url';

/** Текстуры материалов мира: ключ в src/data/visual/world.json → файл. В Phaser — `mat_<ключ>`. */
export const MATERIAL_TEXTURES: Record<string, string> = {
  grass: texGrass,
  forest: texForest,
  dirt: texDirt,
  gravel: texGravel,
  sand: texSand,
  asphalt: texAsphalt,
  concrete: texConcrete,
  planks: texPlanks,
  metalplate: texMetalPlate,
  pavement: texPavement,
  concrete_wall: texConcreteWall,
  brick: texBrick,
  corrugated: texCorrugated,
  rust: texRust,
  rocks: texRocks,
};

export interface TextureAsset {
  key: string;
  w: number;
  h: number;
  url?: string;
  draw?: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

export const MAPS: Record<string, { key: string; url: string; name: string }> = {
  zone_north: { key: 'map_zone_north', url: zoneNorthUrl, name: 'Промзона «Северная»' },
  range: { key: 'map_range', url: rangeUrl, name: 'Тир' },
  bunker: { key: 'map_bunker', url: bunkerUrl, name: 'Бункер «Объект-12»' },
};


function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
}

/** Силуэт бойца сверху: плечи, рюкзак, голова. Серый — тонируется под фракцию. */
function drawCharacter(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const cy = h / 2;
  // рюкзак сзади (слева, т.к. «вперёд» — вправо)
  ctx.fillStyle = '#9a9a9a';
  ctx.beginPath();
  ctx.roundRect(cx - 12, cy - 7, 8, 14, 3);
  ctx.fill();
  // плечи
  ctx.fillStyle = '#d8d8d8';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 7, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // руки вперёд
  ctx.fillStyle = '#c4c4c4';
  ctx.beginPath();
  ctx.ellipse(cx + 7, cy + 5, 6, 3, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx + 6, cy - 3, 5, 2.6, -0.3, 0, Math.PI * 2);
  ctx.fill();
}

function drawHead(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  circle(ctx, w / 2, h / 2, 5.5, '#c8a888');
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawHelmet(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  circle(ctx, w / 2, h / 2, 6.8, '#e0e0e0');
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawGun(len: number, thick: number, mag: boolean): TextureAsset['draw'] {
  return (ctx, w, h) => {
    const y = h / 2;
    rect(ctx, 0, y - thick / 2, len, thick, '#1c1c1c');
    rect(ctx, 0, y - thick / 2, len * 0.35, thick, '#2e2a24');
    if (mag) rect(ctx, len * 0.45, y + thick / 2 - 1, 3, 4, '#222');
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, y - thick / 2, len, 1);
    void w;
  };
}

function drawContainer(kind: string): TextureAsset['draw'] {
  return (ctx, w, h) => {
    ctx.save();
    switch (kind) {
      case 'weapon_box':
        rect(ctx, 2, 7, w - 4, h - 14, '#3f4a32');
        rect(ctx, 2, 7, w - 4, 3, '#56643f');
        rect(ctx, w / 2 - 2, 12, 4, 6, '#9a9a60');
        break;
      case 'ammo_box':
        rect(ctx, 5, 6, w - 10, h - 12, '#4d5a33');
        ctx.fillStyle = '#d0c070';
        ctx.font = 'bold 8px monospace';
        ctx.fillText('ПАТР', 7, h / 2 + 3);
        break;
      case 'med_bag':
        rect(ctx, 4, 6, w - 8, h - 12, '#b0322a');
        rect(ctx, w / 2 - 1.5, 9, 3, h - 18, '#f0f0f0');
        rect(ctx, 9, h / 2 - 1.5, w - 18, 3, '#f0f0f0');
        break;
      case 'tool_box':
        rect(ctx, 3, 9, w - 6, h - 15, '#a03a22');
        rect(ctx, w / 2 - 5, 5, 10, 4, '#555');
        break;
      case 'safe':
        rect(ctx, 3, 3, w - 6, h - 6, '#3a3d42');
        circle(ctx, w / 2, h / 2, 5, '#8a8f98');
        rect(ctx, w / 2 - 1, h / 2 - 5, 2, 4, '#222');
        break;
      case 'computer':
        rect(ctx, 4, 5, w - 8, h - 14, '#1f2a33');
        rect(ctx, 6, 7, w - 12, h - 18, '#3a6a7a');
        rect(ctx, 8, h - 8, w - 16, 4, '#555');
        break;
      case 'jacket':
        ctx.fillStyle = '#5a5236';
        ctx.beginPath();
        ctx.moveTo(6, 6);
        ctx.lineTo(w - 6, 6);
        ctx.lineTo(w - 3, h - 4);
        ctx.lineTo(3, h - 4);
        ctx.closePath();
        ctx.fill();
        rect(ctx, w / 2 - 1, 6, 2, h - 10, '#3a3422');
        break;
      case 'stash':
        ctx.fillStyle = '#4a3a24';
        ctx.beginPath();
        ctx.ellipse(w / 2, h / 2, w / 2 - 3, h / 2 - 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2a2014';
        ctx.lineWidth = 2;
        ctx.stroke();
        break;
      case 'fridge':
        rect(ctx, 5, 3, w - 10, h - 6, '#c8ccc8');
        rect(ctx, 5, h / 2 - 1, w - 10, 2, '#8a8e8a');
        rect(ctx, w - 9, 7, 2, 6, '#666');
        break;
      case 'cash_register':
        rect(ctx, 4, 8, w - 8, h - 12, '#3a3a3a');
        rect(ctx, 7, 11, w - 14, 5, '#6a8a6a');
        break;
      default:
        rect(ctx, 4, 4, w - 8, h - 8, '#6a5a3a');
    }
    ctx.restore();
  };
}

export const TEXTURES: TextureAsset[] = [
  { key: 'char_body', w: 36, h: 36, draw: drawCharacter },
  { key: 'char_head', w: 16, h: 16, draw: drawHead },
  { key: 'char_helmet', w: 16, h: 16, draw: drawHelmet },
  { key: 'gun_pistol', w: 14, h: 6, draw: drawGun(12, 3, false) },
  { key: 'gun_smg', w: 20, h: 8, draw: drawGun(18, 4, true) },
  { key: 'gun_assault', w: 28, h: 8, draw: drawGun(26, 4, true) },
  { key: 'gun_carbine', w: 28, h: 8, draw: drawGun(26, 4, true) },
  { key: 'gun_shotgun', w: 30, h: 8, draw: drawGun(28, 4, false) },
  { key: 'gun_sniper', w: 34, h: 8, draw: drawGun(32, 3, false) },
  {
    key: 'gun_melee',
    w: 14,
    h: 6,
    draw: (ctx, _w, h) => {
      rect(ctx, 0, h / 2 - 1.5, 5, 3, '#3a2a1a');
      rect(ctx, 5, h / 2 - 1, 8, 2, '#b0b4b8');
    },
  },
  {
    key: 'door_wood',
    w: 32,
    h: 8,
    draw: (ctx, w, h) => {
      rect(ctx, 0, 1, w, h - 2, '#6b4a2b');
      rect(ctx, 0, 1, w, 1, '#8a6a42');
      circle(ctx, w - 5, h / 2, 1.5, '#c0a060');
    },
  },
  {
    key: 'door_metal',
    w: 32,
    h: 8,
    draw: (ctx, w, h) => {
      rect(ctx, 0, 1, w, h - 2, '#4d555b');
      rect(ctx, 0, 1, w, 1, '#6a747b');
      circle(ctx, w - 5, h / 2, 1.5, '#b0b0b0');
    },
  },
  ...['weapon_box', 'ammo_box', 'med_bag', 'tool_box', 'safe', 'computer', 'jacket', 'stash', 'fridge', 'cash_register'].map((k) => ({
    key: `cont_${k}`,
    w: 32,
    h: 32,
    draw: drawContainer(k),
  })),
  {
    key: 'loot_item',
    w: 14,
    h: 14,
    draw: (ctx, w, h) => {
      rect(ctx, 2, 3, w - 4, h - 6, '#8a7a4a');
      ctx.strokeStyle = '#2a2414';
      ctx.lineWidth = 1;
      ctx.strokeRect(2.5, 3.5, w - 5, h - 7);
    },
  },
  {
    key: 'loot_weapon',
    w: 26,
    h: 10,
    draw: (ctx, w, h) => {
      rect(ctx, 1, h / 2 - 2, w - 2, 4, '#1c1c1c');
      rect(ctx, 1, h / 2 - 2, 9, 4, '#3a3024');
    },
  },
  {
    key: 'switch',
    w: 20,
    h: 20,
    draw: (ctx, w, h) => {
      rect(ctx, 3, 2, w - 6, h - 4, '#6a6f5a');
      rect(ctx, w / 2 - 2, 5, 4, 10, '#b03a2a');
    },
  },
  {
    key: 'quest_item',
    w: 16,
    h: 16,
    draw: (ctx, w, h) => {
      rect(ctx, 3, 2, w - 6, h - 4, '#c0a060');
      rect(ctx, 5, 5, w - 10, 2, '#5a4a2a');
      rect(ctx, 5, 9, w - 10, 2, '#5a4a2a');
    },
  },
  { key: 'px', w: 4, h: 4, draw: (ctx, w, h) => rect(ctx, 0, 0, w, h, '#ffffff') },
  {
    key: 'soft_dot',
    w: 32,
    h: 32,
    draw: (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
  },
  {
    key: 'blood',
    w: 24,
    h: 24,
    draw: (ctx) => {
      for (let i = 0; i < 7; i++) circle(ctx, 12 + (Math.random() - 0.5) * 12, 12 + (Math.random() - 0.5) * 12, 2 + Math.random() * 4, 'rgba(110,10,10,0.8)');
    },
  },
  { key: 'casing', w: 4, h: 2, draw: (ctx, w, h) => rect(ctx, 0, 0, w, h, '#c9a24a') },
  {
    key: 'muzzle',
    w: 20,
    h: 12,
    draw: (ctx, w, h) => {
      const g = ctx.createRadialGradient(4, h / 2, 0, 4, h / 2, w);
      g.addColorStop(0, 'rgba(255,250,210,1)');
      g.addColorStop(0.3, 'rgba(255,190,80,0.9)');
      g.addColorStop(1, 'rgba(255,120,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, 0);
      ctx.lineTo(w * 0.8, h / 2);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    },
  },
  {
    key: 'smoke',
    w: 64,
    h: 64,
    draw: (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(200,200,200,0.9)');
      g.addColorStop(0.6, 'rgba(180,180,180,0.6)');
      g.addColorStop(1, 'rgba(160,160,160,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
  },
  {
    key: 'grenade',
    w: 10,
    h: 10,
    draw: (ctx, w, h) => {
      circle(ctx, w / 2, h / 2, 4, '#3a4a2a');
      rect(ctx, w / 2 - 1, 0, 2, 3, '#888');
    },
  },
  {
    key: 'spark',
    w: 8,
    h: 8,
    draw: (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,240,180,1)');
      g.addColorStop(1, 'rgba(255,160,40,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
  },
];
