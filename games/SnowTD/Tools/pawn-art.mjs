// Generates layered "pawn" character art (RimWorld-like front/side/back billboards, original drawings).
// Every body part shares one 64×64 frame so layers stack on a common pivot. Tinted parts are drawn white with a
// dark outline: in Unity the SpriteRenderer colour tints clothes, skin and hair while outlines stay dark.
// Shadows are projected from the real silhouette (body + head) so they follow each body type's proportions.
//   node Tools/pawn-art.mjs  ->  Tools/ArtSource/pawn/*.svg (white, tintable)  +  Tools/out/pawn_preview.svg
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, 'ArtSource', 'pawn');
const PREVIEW = join(here, 'out');
const INK = '#1b1d1f';
const W = 2.3;       // outline width in frame units (≈ 4.6 px at 128 px)
const FEET = 61;     // ground line in the frame

// ---------- shapes ----------

const BODY = {
  thin: {
    S: 'M26.5 26 C24 29 24.5 35 24.5 41 C23.5 48 23.5 54 25.5 58.5 C27.5 61.6 36.5 61.6 38.5 58.5 C40.5 54 40.5 48 39.5 41 C39.5 35 40 29 37.5 26 Z',
    E: 'M27 26 C24.5 29 24.5 35 25 41 C24 48 24 54 26 58.5 C28 61.6 37 61.6 39 58 C41 53.5 40.8 47 40 40.5 C40 34.5 40 28.5 37 26 Z',
  },
  average: {
    S: 'M24.5 26 C21.5 28 21 33 22 38 C15.5 41.5 13.5 49 16.5 55 C19.5 61.4 44.5 61.4 47.5 55 C50.5 49 48.5 41.5 42 38 C43 33 42.5 28 39.5 26 Z',
    E: 'M25.5 26 C22.5 28.5 22 33.5 23 38 C17.5 42 16 49.5 19 55.5 C22 61.4 41 61.4 45 55.5 C48.5 50 47.5 42 42 37.5 C42.5 32 41.5 27.5 38.5 26 Z',
  },
  fat: {
    S: 'M25 26 C17 28 11 37 11 47 C11 57 19.5 61.6 32 61.6 C44.5 61.6 53 57 53 47 C53 37 47 28 39 26 Z',
    E: 'M25.5 26 C18.5 28.5 13.5 37 13.5 47 C13.5 57 21 61.6 33 61.6 C45 61.6 52 56.5 52 46.5 C52 36.5 46.5 28 38.5 26 Z',
  },
};
const bodyPath = (type, facing) => BODY[type][facing === 'N' ? 'S' : facing];
const BELT_Y = { thin: 50, average: 51, fat: 52 };

const HEAD = {
  S: 'M19 15 C19 6 26 3 32 3 C38 3 45 6 45 15 C45 23 39.5 29 32 29 C24.5 29 19 23 19 15 Z',
  E: 'M20 15 C20 6 27 3 33 3 C39.5 3 45 6 45 14 C45 16.4 46.9 18.3 45.9 20.3 C44.9 22 43.3 22.4 42.7 23.6 C41 27.6 37.5 29 33 29 C25 29 20 23 20 15 Z',
};
const headPath = facing => HEAD[facing === 'N' ? 'S' : facing];

const HAIR = {
  short: {
    S: 'M17.5 17 C15 8 22 1 31.5 1.5 C41 0.8 48.5 6.5 46.5 17 L45.5 20.5 C44.8 15.5 43 12.6 40.2 11 L38.6 13.4 L36.6 10.6 L33.2 12.8 L30.6 10.6 L27.2 12.8 L25 11 C21.8 12.4 19.6 15.6 18.6 20.5 Z',
    E: 'M18.5 17 C16 7 26.5 0.6 36 1.6 C44 2.2 48.2 7.2 46.2 13.6 C43.4 11.6 40.4 11 37.8 11.6 L35.8 13.8 L33.8 12 C31 13.8 29.6 16.8 29.2 21.2 C26 22.8 22.6 22.2 20.4 20 Z',
    N: 'M17.5 17 C15 5.5 49 5.5 46.5 17 C46.5 24.5 41 28 32 28 C23 28 17.5 24.5 17.5 17 Z',
  },
  long: {
    S: 'M17 18 C14 2.5 50 2.5 47 18 L48.5 34 C46.5 37.2 42.4 36.6 41.8 33 L41.4 17.2 C38 12.6 26 12.6 22.6 17.2 L22.2 33 C21.6 36.6 17.5 37.2 15.5 34 Z',
    E: 'M19 17 C16.5 2.5 47.5 2 46 14.5 C42 11.6 35.5 11.6 32 13.6 C29.6 18 29.6 25 30.8 34.4 C27.6 37.2 21.6 36.6 20.4 32.6 C19.2 27 19.6 21.5 19 17 Z',
    N: 'M17 18 C14 2.5 50 2.5 47 18 L48.5 35 C42 38.8 22 38.8 15.5 35 Z',
  },
  bun: {
    S: 'M18.5 16.5 C17 6 47 6 45.5 16.5 C44 12.8 40.8 11.2 37.6 11.2 C34.6 12.8 29.6 12.8 26.4 11.2 C23.2 11.2 20 12.8 18.5 16.5 Z M26.6 3.6 A5.4 5.4 0 1 1 37.4 3.6 A5.4 5.4 0 1 1 26.6 3.6 Z',
    E: 'M19.5 16.5 C18 5.5 46.5 4.5 45.8 14.6 C42.6 12 38.6 11.4 34.8 12.4 C31.6 13 29.8 15.8 29 19.6 C25.6 20.2 21 19 19.5 16.5 Z M17.6 8.2 A5.4 5.4 0 1 1 28.4 8.2 A5.4 5.4 0 1 1 17.6 8.2 Z',
    N: 'M17.5 17 C15 5.5 49 5.5 46.5 17 C46.5 24.5 41 28 32 28 C23 28 17.5 24.5 17.5 17 Z M26.6 3.6 A5.4 5.4 0 1 1 37.4 3.6 A5.4 5.4 0 1 1 26.6 3.6 Z',
  },
  curly: {
    S: 'M16 18 C12.5 13 15 6.5 19.5 5.5 C20.5 1.5 26 -0.5 29.5 2 C32 -0.5 37 -0.5 39 2.5 C43.5 1 48 4.5 47.5 9 C51 12 50 17 48 19.5 C47 16 45 13.5 42 12.5 C39 14.5 34.5 14.5 32 12.8 C29.5 14.5 25 14.5 22 12.5 C19 13.5 17 16 16 18 Z',
    E: 'M18 19 C14.5 14 16.5 7 21 6 C22.5 1.5 28.5 -0.5 32.5 2 C35.5 -0.5 41 0.5 42.5 3.5 C46.5 3.5 49 7.5 47 12 C43.5 10.5 39.5 11.5 36.5 12.2 C33 14 30.5 17 30 21.5 C26 23 21 22 18 19 Z',
    N: 'M16 18 C12.5 13 15 6.5 19.5 5.5 C20.5 1.5 26 -0.5 29.5 2 C32 -0.5 37 -0.5 39 2.5 C43.5 1 48 4.5 47.5 9 C51 12 50 17 48 19.5 C48 25 42 29 32 29 C22 29 16 25 16 18 Z',
  },
};

const BEARD = {
  full: {
    S: 'M19.5 18.5 C20.5 28.5 25.5 35.5 32 35.5 C38.5 35.5 43.5 28.5 44.5 18.5 C42.5 23.5 38.5 26.8 32 26.8 C25.5 26.8 21.5 23.5 19.5 18.5 Z M27.2 23.6 Q32 21 36.8 23.6 Q32 25.6 27.2 23.6 Z',
    E: 'M32.5 21.2 C33.5 28.5 38.5 33 43.6 27 C44.6 24.6 44.3 22.2 43.8 20.8 C40.8 22.8 36.8 22.6 32.5 21.2 Z',
  },
  mustache: {
    S: 'M26.4 23.4 Q32 20.4 37.6 23.4 Q35 25.2 32 24 Q29 25.2 26.4 23.4 Z',
    E: 'M38 22.6 Q41.5 21.2 44.4 22.4 Q42.4 24.2 39.6 23.8 Z',
  },
};

const BEANIE = {
  S: { cap: 'M18 16 C16.4 1.5 47.6 1.5 46 16 C37 12.6 27 12.6 18 16 Z', cuff: 'M17.4 15.4 C27 11.6 37 11.6 46.6 15.4 L46.6 19 C37 15.2 27 15.2 17.4 19 Z', pom: [32, 2] },
  E: { cap: 'M19 16 C17.4 1.5 48 1.5 46.4 16 C38 12.6 28 12.6 19 16 Z', cuff: 'M18.4 15.4 C28 11.6 38 11.6 47 15.4 L47 19 C38 15.2 28 15.2 18.4 19 Z', pom: [30, 2] },
};
const beaniePath = f => BEANIE[f === 'N' ? 'S' : f];

// ---------- helpers ----------

const svg = (w, h, inner, vb) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb}">${inner}</svg>`;
const frame = inner => svg(128, 128, inner, '0 0 64 64');
const outlined = (d, fill, width = W) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${width}" stroke-linejoin="round"/>`;
let uid = 0;

// ---------- part builders (fill = tint colour; white for tintable sprites) ----------

function body(type, facing, fill = '#ffffff') {
  const d = bodyPath(type, facing);
  const id = `c${uid++}`;
  const by = BELT_Y[type];
  const quilt = [];
  for (let k = -70; k < 70; k += 4.5) quilt.push(`M${k} 64 L${k + 38} 26`, `M${k + 38} 64 L${k} 26`);
  const d2 = [
    `<path d="${quilt.join(' ')}" stroke="#000" stroke-opacity="0.07" stroke-width="0.55" fill="none"/>`,
    // shading on the far side gives the billboard a rounded, slightly 3D read
    `<path d="M${facing === 'E' ? 6 : 40} 20 C${facing === 'E' ? 20 : 52} 34 ${facing === 'E' ? 22 : 54} 50 ${facing === 'E' ? 14 : 48} 64 L${facing === 'E' ? 0 : 64} 64 L${facing === 'E' ? 0 : 64} 20 Z" fill="#000" fill-opacity="0.1"/>`,
    `<path d="M8 ${by} H56 V${by + 4.2} H8 Z" fill="#000" fill-opacity="0.4"/>`,
    `<path d="M8 ${by - 0.7} H56" stroke="#fff" stroke-opacity="0.25" stroke-width="0.6"/>`,
    `<path d="M14 28.5 Q32 33 50 28.5 L50 26 L14 26 Z" fill="#000" fill-opacity="0.22"/>`,
  ];
  if (facing === 'S') {
    d2.push(`<path d="M32 30 V${by}" stroke="#000" stroke-opacity="0.25" stroke-width="0.9"/>`);
    d2.push(`<rect x="28.6" y="34" width="6.8" height="1.9" rx="0.7" fill="#000" fill-opacity="0.5"/>`);
    d2.push(`<rect x="28.6" y="40.5" width="6.8" height="1.9" rx="0.7" fill="#000" fill-opacity="0.5"/>`);
  } else if (facing === 'E') {
    d2.push(`<path d="M31 30 C29.6 38 30 45 31.6 ${by}" stroke="#000" stroke-opacity="0.2" stroke-width="0.9" fill="none"/>`);
  }
  return `<defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs><path d="${d}" fill="${fill}"/>` +
    `<g clip-path="url(#${id})">${d2.join('')}</g>` + outlined(d, 'none');
}

function buckle(type, facing) {
  if (facing === 'N') return '';
  const by = BELT_Y[type];
  const x = facing === 'S' ? 29.3 : ({ thin: 36.5, average: 41.5, fat: 47.5 })[type];
  return `<rect x="${x}" y="${by - 0.6}" width="5.4" height="5.4" rx="0.7" fill="#e3ab3c" stroke="${INK}" stroke-width="1.1"/>` +
    `<rect x="${x + 1.6}" y="${by + 1}" width="2.2" height="2.2" fill="#5e4a24"/>`;
}

function eyes(facing, zombie) {
  // Upper lid heavier than the lower one, like heavy-lidded painted eyes.
  const almond = (cx, cy) => `M${cx - 2.7} ${cy + 0.2} Q${cx} ${cy - 2.6} ${cx + 2.7} ${cy + 0.2} Q${cx} ${cy + 1.9} ${cx - 2.7} ${cy + 0.2} Z`;
  const spots = facing === 'S' ? [[26.4, 17.6], [37.6, 17.6]] : facing === 'E' ? [[40.2, 17.6]] : [];
  return spots.map(([x, y]) => zombie
    ? `<path d="${almond(x, y + 1.3)}" fill="#000" fill-opacity="0.22"/><path d="${almond(x, y)}" fill="#f2efe0" stroke="${INK}" stroke-width="0.8"/><circle cx="${x + (facing === 'E' ? 0.8 : 0)}" cy="${y}" r="0.75" fill="#9b1f1a"/>`
    : `<path d="${almond(x, y)}" fill="${INK}"/><path d="M${x - 2.9} ${y - 0.5} Q${x} ${y - 3.2} ${x + 2.9} ${y - 0.5}" stroke="${INK}" stroke-width="0.9" fill="none"/>`).join('');
}

function head(kind, facing, fill = '#ffffff') {
  const d = headPath(facing);
  const zombie = kind !== 'human';
  const id = `h${uid++}`;
  let extra = `<defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs>` +
    `<g clip-path="url(#${id})"><path d="M${facing === 'E' ? 14 : 38} 0 C${facing === 'E' ? 26 : 50} 10 ${facing === 'E' ? 26 : 50} 22 ${facing === 'E' ? 18 : 44} 32 L${facing === 'E' ? 10 : 54} 32 L${facing === 'E' ? 10 : 54} 0 Z" fill="#000" fill-opacity="0.08"/></g>`;
  if (zombie && facing !== 'N') {
    extra += facing === 'S'
      ? `<path d="M26.6 24.8 Q32 26.6 37.4 24.8" stroke="${INK}" stroke-width="0.9" fill="none"/><path d="M29 25.6 v1.2 M32 26 v1.3 M35 25.6 v1.2" stroke="${INK}" stroke-width="0.6"/>`
      : `<path d="M38.4 25 Q40.4 25.8 42 24.6" stroke="${INK}" stroke-width="0.9" fill="none"/>`;
    extra += `<path d="M${facing === 'S' ? 38.5 : 30} 9.5 l2.6 1.4 l-1.1 2.5 l2.2 1.5" stroke="#6b1814" stroke-width="0.9" fill="none"/>`;
    extra += `<circle cx="${facing === 'S' ? 23.5 : 27}" cy="22" r="2.2" fill="#6b1814" fill-opacity="0.45"/>`;
  }
  if (kind === 'screamer' && facing !== 'N') {
    extra += facing === 'S'
      ? `<ellipse cx="32" cy="25" rx="3.2" ry="3" fill="#2a0f0d" stroke="${INK}" stroke-width="0.9"/>`
      : `<ellipse cx="41.2" cy="24.8" rx="1.9" ry="2.7" fill="#2a0f0d" stroke="${INK}" stroke-width="0.9"/>`;
  }
  return `<path d="${d}" fill="${fill}"/>${extra}` + outlined(d, 'none') + eyes(facing, zombie);
}

function hair(style, facing, fill = '#ffffff') {
  const d = HAIR[style][facing];
  const strands = facing === 'N'
    ? '<path d="M24 9 Q26 18 23 26 M32 7 Q33 17 32 27 M40 9 Q38 18 41 26" stroke="#000" stroke-opacity="0.2" stroke-width="0.8" fill="none"/>'
    : `<path d="M${facing === 'E' ? 26 : 24} 6 Q${facing === 'E' ? 32 : 32} 4 ${facing === 'E' ? 40 : 40} 6" stroke="#fff" stroke-opacity="0.35" stroke-width="1" fill="none"/>`;
  return outlined(d, fill) + strands;
}

const beard = (style, facing, fill = '#ffffff') => facing === 'N' ? '' : outlined(BEARD[style][facing], fill, W * 0.85);

function beanie(facing, fill = '#ffffff') {
  const b = beaniePath(facing);
  const ribs = [];
  for (let x = 20; x <= 45; x += 2.6) ribs.push(`M${x} 16.6 V18.6`);
  return outlined(b.cap, fill) + `<path d="M24 6 Q32 3 40 6" stroke="#fff" stroke-opacity="0.35" stroke-width="1" fill="none"/>` +
    outlined(b.cuff, fill, W * 0.85) + `<path d="${b.cuff}" fill="#000" fill-opacity="0.13"/>` +
    `<path d="${ribs.join(' ')}" stroke="#000" stroke-opacity="0.22" stroke-width="0.6"/>` +
    `<circle cx="${b.pom[0]}" cy="${b.pom[1]}" r="3.3" fill="${fill}" stroke="${INK}" stroke-width="${W * 0.8}"/>`;
}

function blood(type, facing) {
  const d = bodyPath(type, facing);
  const id = `z${uid++}`;
  const spots = facing === 'N'
    ? '<circle cx="27" cy="45" r="3.6"/><circle cx="36.5" cy="34" r="2.3"/><path d="M38 48 l3 1 l-1 3.2 l-3 -1 Z"/>'
    : '<circle cx="35.5" cy="36" r="3.4"/><circle cx="38" cy="39.6" r="1.9"/><path d="M25.5 45 q3 -2.2 5.2 1 q-1 3.2 -4.2 2.6 Z"/><circle cx="29.5" cy="31.5" r="1.3"/>';
  const tears = 'M8 60 l4 -3.2 l3 3.2 l3 -3.2 l3 3.2 l3 -3.2 l3 3.2 l3 -3.2 l3 3.2 l3 -3.2 l3 3.2 l3 -3.2 l3 3.2 l3 -3.2 l3 3.2 l3 -3.2 L56 64 L8 64 Z';
  return `<defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs><g clip-path="url(#${id})">` +
    `<g fill="#7a1c17" fill-opacity="0.85">${spots}</g><path d="${tears}" fill="#2b2622" fill-opacity="0.55"/>` +
    `<path d="M10 34 L54 30" stroke="#000" stroke-opacity="0.09" stroke-width="6"/></g>`;
}

// Shadow: the body+head silhouette projected onto the ground by a sun high to the upper left.
// Points higher on the billboard land further down-right, so tall/wide pawns cast proportionally longer/wider shadows.
const SHADOW = { k1: 0.72, k2: 0.56 };
const shadowMatrix = `matrix(1 0 ${-SHADOW.k1} ${-SHADOW.k2} ${FEET * SHADOW.k1} ${FEET * (1 + SHADOW.k2)})`;
function shadowShape(type, facing, opacity = 0.3) {
  return `<g opacity="${opacity}"><g transform="${shadowMatrix}" fill="#000"><path d="${bodyPath(type, facing)}"/><rect x="26" y="20" width="12" height="10"/><path d="${headPath(facing)}"/></g></g>`;
}
// Shadow sprites use a 112×112 frame whose top-left 64×64 is the pawn frame (pivot = pawn centre at 32/112 from the top-left).
const shadowSprite = (type, facing) => svg(224, 224,
  `<defs><filter id="b" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="0.9"/></filter></defs>` +
  `<g filter="url(#b)">${shadowShape(type, facing, 1)}</g>`, "0 0 112 112");

// Held weapons, drawn pointing right with the grip at the frame centre (32, 10) so the sprite pivot is the hand.
const WEAPONS = {
  pistol:
    '<path d="M26 6.4 H44 Q45.4 6.4 45.4 7.8 V10.2 H34 L32.6 15.6 H27.6 L29 10.2 H26 Z" fill="#3b3f44" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<rect x="29.4" y="7.4" width="14.6" height="1.3" fill="#5d636a"/><path d="M31 10.4 Q32.4 13 34 10.4" stroke="#1b1d1f" stroke-width="0.9" fill="none"/>',
  revolver:
    '<path d="M27 7 H33 L34 5.8 H40 L41 7 H50 V9.2 H40.5 L39.6 11.6 H34 L32.4 16 H27.4 L29.4 10 H27 Z" fill="#4a4f55" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<rect x="34.4" y="6.6" width="5.4" height="4.6" rx="1.2" fill="#2f3337" stroke="#1b1d1f" stroke-width="0.8"/><path d="M27.6 10.4 L31.6 10.4 L30 16" fill="#7a5a3c"/>',
  smg:
    '<path d="M18 7.2 H24 V6 H46 V9.8 H38.4 L37.6 16.6 H34.2 L34.8 9.8 H32.6 L31.2 14.6 H27.4 L28.6 9.8 H24 L18 10.6 Z" fill="#33373b" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<rect x="46" y="6.8" width="6" height="2.2" fill="#24272a" stroke="#1b1d1f" stroke-width="0.7"/><rect x="26" y="6.8" width="12" height="1.3" fill="#575d63"/>',
  rifle:
    '<path d="M4 7.2 L16 5.8 H50 V9.6 H44 L42.4 12.4 L44 16.8 H40 L37.6 12 L38.6 9.6 H30.6 L29 14.8 H25.2 L26.6 9.6 H17 L4 12.4 Z" fill="#3b3f44" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<path d="M4 7.2 L16 5.8 L16.6 9.6 L4 12.4 Z" fill="#7a5a3c" stroke="#1b1d1f" stroke-width="1"/><path d="M32 5.8 H50 V8 H32 Z" fill="#7a5a3c" opacity="0.85"/>' +
    '<rect x="50" y="6.6" width="11" height="1.8" fill="#24272a" stroke="#1b1d1f" stroke-width="0.6"/><rect x="21" y="3.6" width="7" height="2.2" rx="0.6" fill="#24272a"/>',
  shotgun:
    '<path d="M4 7.6 L17 6.4 H58 V10.2 H17 L4 12.6 Z" fill="#3b3f44" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<path d="M4 7.6 L17 6.4 L17.6 10.2 L4 12.6 Z M24 10.2 L26.6 15.6 H30.4 L29 10.2 Z" fill="#7a5a3c" stroke="#1b1d1f" stroke-width="1"/>' +
    '<rect x="34" y="9.6" width="14" height="3.6" rx="1.2" fill="#7a5a3c" stroke="#1b1d1f" stroke-width="0.9"/><path d="M36 10.4 V12.4 M39 10.4 V12.4 M42 10.4 V12.4 M45 10.4 V12.4" stroke="#1b1d1f" stroke-width="0.5"/>',
  bolt:
    '<path d="M2 7.4 L18 6 H60 V9 H18 L2 12.6 Z" fill="#7a5a3c" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<rect x="20" y="5.2" width="30" height="3" fill="#3b3f44" stroke="#1b1d1f" stroke-width="0.9"/><rect x="24" y="1.6" width="13" height="2.8" rx="1.2" fill="#24272a" stroke="#1b1d1f" stroke-width="0.7"/>' +
    '<path d="M36.6 8 L39 11 L40.6 10.2" stroke="#1b1d1f" stroke-width="1.1" fill="none"/><path d="M26 9 L27.6 14.6 H31.2 L29.8 9 Z" fill="#7a5a3c" stroke="#1b1d1f" stroke-width="1"/>',
};
const weaponSprite = kind => svg(128, 40, WEAPONS[kind], '0 0 64 20');

// Work tools in the same frame and grip as the weapons. The working edge (axe blade, hammer face) faces down (+Y):
// a swing turns the tool clockwise onto the target, so that side lands first.
const TOOLS = {
  axe:
    '<rect x="20" y="8.7" width="30" height="2.6" rx="1.2" fill="#8a5a32" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/><rect x="21.5" y="10" width="27" height="0.8" fill="#b07a48"/><path d="M46.4 7.6 H52.6 V13 Q55.6 15 56.4 18.6 H42.6 Q43.4 15 46.4 13 Z" fill="#8f979e" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/><path d="M43.6 17.4 H55.4" stroke="#dfe4e8" stroke-width="1.1"/>',
  hammer:
    '<rect x="22" y="8.8" width="28" height="2.4" rx="1.1" fill="#8a5a32" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/><rect x="23.5" y="9.3" width="25" height="0.7" fill="#b07a48"/><rect x="47" y="3.6" width="6" height="11" rx="1" fill="#6f777e" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/><rect x="47.6" y="4.2" width="4.8" height="1.6" fill="#b9c0c6"/>',
  crowbar:
    '<path d="M15.6 8.4 Q17 10 18.6 10 H50 Q55 10 55 14.2 Q55 16.4 52.6 16.2" fill="none" stroke="#1b1d1f" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M15.6 8.4 Q17 10 18.6 10 H50 Q55 10 55 14.2 Q55 16.4 52.6 16.2" fill="none" stroke="#b0352b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 9.6 H48" stroke="#d8665a" stroke-width="0.5"/>',
  wrench:
    '<rect x="22" y="8.7" width="25" height="2.6" rx="1.3" fill="#8f979e" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/><rect x="24" y="9.2" width="21" height="0.7" fill="#c6ccd1"/><path d="M53.8 6.2 Q50.6 4.4 47.4 6.2 Q45.2 7.8 45.2 10 Q45.2 12.2 47.4 13.8 Q50.6 15.6 53.8 13.8 V11.5 H50.8 V8.5 H53.8 Z" fill="#8f979e" stroke="#1b1d1f" stroke-width="1.2" stroke-linejoin="round"/>',
};
const toolSprite = kind => svg(128, 40, TOOLS[kind], '0 0 64 20');

// ---------- export tintable sprites ----------

mkdirSync(OUT, { recursive: true });
mkdirSync(PREVIEW, { recursive: true });
const files = {};
const FACINGS = ['S', 'E', 'N'];
for (const t of Object.keys(BODY)) for (const f of FACINGS) {
  files[`pawn_body_${t}_${f}`] = frame(body(t, f));
  if (f !== 'N') files[`pawn_buckle_${t}_${f}`] = frame(buckle(t, f));
  files[`pawn_blood_${t}_${f}`] = frame(blood(t, f));
  if (f !== 'N') files[`pawn_shadow_${t}_${f}`] = shadowSprite(t, f);
}
for (const k of ['human', 'zombie', 'screamer']) for (const f of FACINGS) files[`pawn_head_${k}_${f}`] = frame(head(k, f));
for (const s of Object.keys(HAIR)) for (const f of FACINGS) files[`pawn_hair_${s}_${f}`] = frame(hair(s, f));
for (const b of Object.keys(BEARD)) for (const f of ['S', 'E']) files[`pawn_beard_${b}_${f}`] = frame(beard(b, f));
for (const f of FACINGS) files[`pawn_beanie_${f}`] = frame(beanie(f));
for (const k of Object.keys(WEAPONS)) files[`pawn_weapon_${k}`] = weaponSprite(k);
for (const k of Object.keys(TOOLS)) files[`pawn_tool_${k}`] = toolSprite(k);
for (const [name, content] of Object.entries(files)) writeFileSync(join(OUT, `${name}.svg`), content);

// ---------- coloured preview sheet (what the tints will look like in game) ----------

const SKIN = { pale: '#f3dcc4', warm: '#e2b48c', tan: '#c98e5c', dark: '#8a5a3a', zombie: '#a9b59a', zombieDark: '#8f9c80' };
const pawns = [
  { name: 'Герой', body: 'average', skin: SKIN.warm, cloth: '#3e5f7a', hat: '#b8432e', gun: 'rifle' },
  { name: 'Медик', body: 'thin', skin: SKIN.pale, cloth: '#e4e0d6', hair: ['long', '#5a3d2b'], gun: 'pistol' },
  { name: 'Строитель', body: 'fat', skin: SKIN.tan, cloth: '#d9822b', beard: ['full', '#2b2622'], hat: '#e3b33b', gun: 'shotgun' },
  { name: 'Охотница', body: 'average', skin: SKIN.dark, cloth: '#5a6b3a', hair: ['bun', '#1d1a18'], gun: 'bolt' },
  { name: 'Старик', body: 'thin', skin: SKIN.pale, cloth: '#7a2c26', hair: ['curly', '#c9c9c9'], beard: ['full', '#d6d6d6'], gun: 'revolver' },
  { name: 'Ходок', body: 'average', head: 'zombie', skin: SKIN.zombie, cloth: '#5f5a4e', hair: ['short', '#3b3a30'], blood: true },
  { name: 'Бегун', body: 'thin', head: 'zombie', skin: SKIN.zombie, cloth: '#7a3f33', hair: ['long', '#2d2c24'], blood: true },
  { name: 'Толстяк', body: 'fat', head: 'zombie', skin: SKIN.zombieDark, cloth: '#6d6a49', hair: ['curly', '#4a463c'], blood: true },
  { name: 'Крикун', body: 'thin', head: 'screamer', skin: '#b8bfae', cloth: '#4d4f5c', hair: ['long', '#8c8c8c'], blood: true },
];

function heldGun(p, facing, angle = 0) {
  if (!p.gun) return '';
  // Hand position relative to the pawn frame: across the belly when facing the camera, at the side otherwise.
  const hand = facing === 'S' ? [32, 44] : facing === 'E' ? [36, 42] : [32, 40];
  return `<g transform="translate(${hand[0] - 32} ${hand[1] - 10}) rotate(${angle} 32 10)">${WEAPONS[p.gun]}</g>`;
}

function pawn(p, facing, withShadow = true) {
  const parts = [body(p.body, facing, p.cloth), buckle(p.body, facing)];
  if (p.blood) parts.push(blood(p.body, facing));
  parts.push(head(p.head ?? 'human', facing, p.skin));
  if (p.beard) parts.push(beard(p.beard[0], facing, p.beard[1]));
  if (p.hair && !p.hat) parts.push(hair(p.hair[0], facing, p.hair[1]));
  if (p.hat) parts.push(beanie(facing, p.hat));
  const gun = heldGun(p, facing, facing === 'S' ? 12 : 0);
  return (withShadow ? shadowShape(p.body, facing === "N" ? "S" : facing, 0.2) : "") + (facing === 'N' ? gun + parts.join('') : parts.join('') + gun);
}

const cell = 160, pad = 24, scale = 1.8;
let sheet = '';
pawns.forEach((p, i) => {
  const x = pad + i * cell;
  sheet += `<g transform="translate(${x} 20) scale(${scale})">${pawn(p, 'S')}</g>`;
  sheet += `<text x="${x + 64}" y="196" font-family="PT Sans Narrow, Arial" font-size="18" fill="#1b242c" text-anchor="middle">${p.name}</text>`;
});
const hero = pawns[0];
const labels = { S: 'лицом', E: 'вправо', N: 'спиной', W: 'влево (зеркало)' };
['S', 'E', 'N', 'W'].forEach((f, i) => {
  const x = pad + i * cell;
  const inner = f === "W" ? `${shadowShape(hero.body, "E", 0.2)}<g transform="translate(64 0) scale(-1 1)">${pawn(hero, "E", false)}</g>` : pawn(hero, f);
  sheet += `<g transform="translate(${x} 222) scale(${scale})">${inner}</g>`;
  sheet += `<text x="${x + 64}" y="398" font-family="PT Sans Narrow, Arial" font-size="16" fill="#4b5a66" text-anchor="middle">${labels[f]}</text>`;
});
['S', 'E', 'N'].forEach((f, i) => {
  const x = pad + (5 + i) * cell;
  sheet += `<g transform="translate(${x} 222) scale(${scale})">${pawn(pawns[7], f)}</g>`;
});
const width = pad * 2 + pawns.length * cell;
writeFileSync(join(PREVIEW, 'pawn_preview.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="420" viewBox="0 0 ${width} 420"><rect width="${width}" height="420" fill="#d6dde2"/>${sheet}</svg>`);
console.log(`${Object.keys(files).length} sprites -> ${OUT}; preview ${width}x420`);
