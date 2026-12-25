// Генератор обложки 800×470 в стиле иконки: перестрелка у сигнальной полосы.
const fs = require('fs');
const path = require('path');

const OLIVE = { helm: ['#8aa866', '#4b6535'], torso: ['#6f8c50', '#3e562c'], arm: '#5a7a46', pack: '#76603c', packIn: '#5d4a2c', hand: '#2f2f25', wood: ['#b9783a', '#7a4a20'], hl: '#b9d394', lens: '#7dff8a', lensHl: '#e8ffe9', line: '#11180c' };
const BLACK = { helm: ['#4a4f54', '#141618'], torso: ['#3b3f43', '#121315'], arm: '#2a2d31', pack: '#222427', packIn: '#2f3236', hand: '#16171a', wood: ['#3a3d40', '#1b1d1f'], hl: '#9aa3ab', lens: '#ff3a30', lensHl: '#ffe2dc', line: '#050607' };

let uid = 0;
const defs = [];
function soldier(x, y, deg, s, pal, glowLens) {
  const id = `s${uid++}`;
  defs.push(`<linearGradient id="${id}h" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${pal.helm[0]}"/><stop offset="1" stop-color="${pal.helm[1]}"/></linearGradient>`);
  defs.push(`<linearGradient id="${id}t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${pal.torso[0]}"/><stop offset="1" stop-color="${pal.torso[1]}"/></linearGradient>`);
  defs.push(`<linearGradient id="${id}w" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${pal.wood[0]}"/><stop offset="1" stop-color="${pal.wood[1]}"/></linearGradient>`);
  const L = pal.line;
  const lens = glowLens
    ? `<circle cx="-19" cy="-80" r="12" fill="${pal.lens}" opacity="0.35" stroke="none"/><circle cx="11" cy="-80" r="12" fill="${pal.lens}" opacity="0.35" stroke="none"/>`
    : '';
  return `<g transform="translate(${x} ${y}) rotate(${deg}) scale(${s})" filter="url(#shadow)" stroke="${L}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">
    <rect x="-50" y="18" width="100" height="74" rx="16" fill="${pal.pack}"/>
    <rect x="-36" y="30" width="72" height="44" rx="8" fill="${pal.packIn}" stroke-width="5"/>
    <ellipse cx="0" cy="6" rx="86" ry="48" fill="url(#${id}t)"/>
    <path d="M -58 -16 L 30 -104" fill="none" stroke="${L}" stroke-width="32"/>
    <path d="M -58 -16 L 30 -104" fill="none" stroke="${pal.arm}" stroke-width="19"/>
    <rect x="30" y="-6" width="24" height="56" rx="6" fill="url(#${id}w)"/>
    <rect x="28" y="-86" width="28" height="84" rx="5" fill="#2c2e2a"/>
    <rect x="34" y="-80" width="16" height="30" rx="3" fill="#43463f" stroke-width="4"/>
    <rect x="30" y="-138" width="24" height="56" rx="6" fill="url(#${id}w)"/>
    <rect x="36" y="-196" width="12" height="62" rx="3" fill="#2c2e2a"/>
    <rect x="31" y="-214" width="22" height="22" rx="4" fill="#1d1f1b"/>
    <path d="M 66 -4 L 44 -40" fill="none" stroke="${L}" stroke-width="32"/>
    <path d="M 66 -4 L 44 -40" fill="none" stroke="${pal.arm}" stroke-width="19"/>
    <circle cx="40" cy="-108" r="15" fill="${pal.hand}"/>
    <circle cx="42" cy="-42" r="15" fill="${pal.hand}"/>
    <circle cx="-4" cy="-4" r="52" fill="url(#${id}h)"/>
    <ellipse cx="-22" cy="-24" rx="18" ry="11" fill="${pal.hl}" opacity="0.45" stroke="none"/>
    <rect x="-12" y="-62" width="16" height="16" rx="3" fill="#2a2c27" stroke-width="5"/>
    <rect x="-36" y="-92" width="64" height="34" rx="10" fill="#232521" stroke-width="6"/>
    ${lens}
    <circle cx="-19" cy="-80" r="12" fill="#1a1c18" stroke-width="5"/>
    <circle cx="11" cy="-80" r="12" fill="#1a1c18" stroke-width="5"/>
    <circle cx="-19" cy="-80" r="7" fill="${pal.lens}" stroke="none"/>
    <circle cx="11" cy="-80" r="7" fill="${pal.lens}" stroke="none"/>
    <circle cx="-21" cy="-83" r="2.5" fill="${pal.lensHl}" stroke="none"/>
    <circle cx="9" cy="-83" r="2.5" fill="${pal.lensHl}" stroke="none"/>
  </g>`;
}

/** Мировая точка дула (локально (42,-214)) для солдата в (x,y), поворот deg, масштаб s. */
function muzzle(x, y, deg, s, extra = 0) {
  const a = (deg * Math.PI) / 180;
  const lx = 42 * s;
  const ly = (-214 - extra) * s;
  return { x: x + lx * Math.cos(a) - ly * Math.sin(a), y: y + lx * Math.sin(a) + ly * Math.cos(a), dir: a };
}
/** Угол поворота, чтобы ствол смотрел из (x,y) на цель. */
const aim = (x, y, tx, ty) => (Math.atan2(tx - x, -(ty - y)) * 180) / Math.PI;

function flash(p, size) {
  const a = (p.dir * 180) / Math.PI;
  return `<g transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${a.toFixed(1)})">
    <circle r="${size * 0.9}" fill="#fff3b0" opacity="0.35" filter="url(#blur6)"/>
    <path d="M 0 0 L ${-size * 0.35} ${-size * 0.6} L 0 ${-size * 1.5} L ${size * 0.35} ${-size * 0.6} Z" fill="#ffd34d"/>
    <path d="M 0 0 L ${-size * 0.18} ${-size * 0.45} L 0 ${-size * 1.05} L ${size * 0.18} ${-size * 0.45} Z" fill="#fff8d6"/>
    <path d="M 0 ${-size * 0.3} L ${-size * 0.9} ${-size * 0.75} L ${-size * 0.2} ${-size * 0.45} Z M 0 ${-size * 0.3} L ${size * 0.9} ${-size * 0.75} L ${size * 0.2} ${-size * 0.45} Z" fill="#ffb02e"/>
  </g>`;
}
function tracer(x1, y1, x2, y2, w) {
  return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="url(#trc)" stroke-width="${w}" stroke-linecap="round"/>`;
}
function sparks(x, y, n, r, seed) {
  let out = '';
  for (let i = 0; i < n; i++) {
    const a = seed + i * 2.399;
    const len = r * (0.5 + ((i * 37) % 10) / 20);
    out += `<line x1="${x}" y1="${y}" x2="${(x + Math.cos(a) * len).toFixed(1)}" y2="${(y + Math.sin(a) * len).toFixed(1)}" stroke="#ffd34d" stroke-width="2.5" stroke-linecap="round"/>`;
  }
  return out + `<circle cx="${x}" cy="${y}" r="${r * 0.35}" fill="#fff3b0" opacity="0.9"/>`;
}
function casing(x, y, deg) {
  return `<rect x="${x}" y="${y}" width="9" height="4" rx="1.5" fill="#d9a646" stroke="#5a3d10" stroke-width="1.2" transform="rotate(${deg} ${x} ${y})"/>`;
}

// --- постановка
const merc = { x: 225, y: 330, s: 0.52 };
const ben = { x: 648, y: 236, s: 0.55 };
const mate = { x: 728, y: 392, s: 0.46 };
merc.deg = aim(merc.x, merc.y, ben.x - 10, ben.y - 30);
ben.deg = aim(ben.x, ben.y, merc.x + 20, merc.y - 10);
mate.deg = aim(mate.x, mate.y, merc.x + 30, merc.y + 10);
const mM = muzzle(merc.x, merc.y, merc.deg, merc.s);
const mB = muzzle(ben.x, ben.y, ben.deg, ben.s);
const mT = muzzle(mate.x, mate.y, mate.deg, mate.s);

const body = `
  <rect width="800" height="470" fill="url(#bg)"/>
  <!-- земля: пятна грунта и травы -->
  <g opacity="0.55">
    <ellipse cx="160" cy="400" rx="190" ry="70" fill="#3a3121"/>
    <ellipse cx="520" cy="120" rx="230" ry="60" fill="#33402a"/>
    <ellipse cx="660" cy="420" rx="200" ry="60" fill="#3a3121"/>
    <ellipse cx="380" cy="300" rx="260" ry="46" fill="#2c3a22"/>
  </g>
  <!-- сигнальная полоса -->
  <g transform="rotate(-14 400 235)">
    <rect x="-120" y="250" width="1040" height="74" fill="url(#hazard)" opacity="0.9"/>
    <rect x="-120" y="245" width="1040" height="6" fill="#0c0c0c" opacity="0.85"/>
    <rect x="-120" y="323" width="1040" height="6" fill="#0c0c0c" opacity="0.85"/>
  </g>
  <!-- зелёный дым выхода справа сверху -->
  <g filter="url(#blur18)" fill="#5dff76">
    <circle cx="700" cy="70" r="70" opacity="0.45"/>
    <circle cx="760" cy="130" r="55" opacity="0.35"/>
    <circle cx="640" cy="20" r="55" opacity="0.35"/>
  </g>
  <circle cx="710" cy="80" r="190" fill="url(#glow)"/>
  <!-- укрытия -->
  <g filter="url(#shadow)" stroke="#0b0d0b" stroke-width="4" stroke-linejoin="round">
    <rect x="262" y="270" width="46" height="92" rx="6" fill="#7d8078"/>
    <rect x="268" y="276" width="34" height="80" rx="4" fill="#8e9189" stroke="none"/>
    <rect x="512" y="170" width="54" height="54" rx="4" fill="#8a5a2a"/>
    <path d="M 512 170 L 566 224 M 566 170 L 512 224" stroke="#5a3a18" stroke-width="5"/>
    <rect x="520" y="226" width="44" height="44" rx="4" fill="#7a4e24"/>
    <path d="M 520 226 L 564 270 M 564 226 L 520 270" stroke="#5a3a18" stroke-width="5"/>
  </g>
  <!-- трассеры -->
  ${tracer(mM.x, mM.y, 470, 236, 4)}
  ${tracer(mB.x, mB.y, 318, 296, 4)}
  ${tracer(mT.x, mT.y, 330, 348, 3)}
  ${tracer(560, 214, 420, 258, 2.5)}
  <!-- попадания в укрытия -->
  ${sparks(308, 296, 7, 18, 0.4)}
  ${sparks(512, 196, 6, 16, 2.1)}
  <circle cx="300" cy="318" r="4" fill="#2a2b28"/><circle cx="296" cy="286" r="3" fill="#2a2b28"/>
  <!-- гильзы -->
  ${casing(250, 372, 30)}${casing(268, 382, -20)}${casing(626, 300, 60)}${casing(640, 290, 10)}${casing(735, 420, -35)}
  <!-- бойцы -->
  ${soldier(mate.x, mate.y, mate.deg, mate.s, BLACK, true)}
  ${soldier(ben.x, ben.y, ben.deg, ben.s, BLACK, true)}
  ${soldier(merc.x, merc.y, merc.deg, merc.s, OLIVE, false)}
  <!-- вспышки выстрелов -->
  ${flash(mM, 30)}
  ${flash(mB, 32)}
  ${flash(mT, 24)}
  <rect width="800" height="470" fill="url(#vig)"/>
  <!-- название -->
  <rect width="800" height="150" fill="url(#topshade)"/>
  <g font-family="'Segoe UI', Arial, sans-serif" font-weight="900">
    <text x="34" y="83" font-size="58" fill="#000" opacity="0.8" filter="url(#blur6)">МЁРТВАЯ ПОЛОСА</text>
    <text x="32" y="80" font-size="58" fill="#efe6c8" stroke="#0b0d0b" stroke-width="2" paint-order="stroke">МЁРТВАЯ ПОЛОСА</text>
  </g>
  <rect x="34" y="96" width="130" height="5" fill="#5fd16a" filter="url(#glowf)"/>
  <text x="34" y="128" font-family="'Segoe UI', Arial, sans-serif" font-weight="600" font-size="18" fill="#d6dccb" stroke="#000" stroke-width="3" paint-order="stroke">Рейды · добыча · выживание</text>
`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="470" viewBox="0 0 800 470">
<defs>
  <radialGradient id="bg" cx="45%" cy="55%" r="75%"><stop offset="0" stop-color="#2e4225"/><stop offset="0.6" stop-color="#18230f"/><stop offset="1" stop-color="#080b06"/></radialGradient>
  <radialGradient id="glow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#7dff8a" stop-opacity="0.4"/><stop offset="1" stop-color="#4cff6a" stop-opacity="0"/></radialGradient>
  <pattern id="hazard" width="50" height="50" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="50" height="50" fill="#f2c230"/><rect width="23" height="50" fill="#141414"/></pattern>
  <linearGradient id="trc" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff3b0" stop-opacity="0.95"/><stop offset="1" stop-color="#ffb02e" stop-opacity="0.15"/></linearGradient>
  <radialGradient id="vig" cx="50%" cy="50%" r="75%"><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.65"/></radialGradient>
  <linearGradient id="topshade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050705" stop-opacity="0.75"/><stop offset="1" stop-color="#050705" stop-opacity="0"/></linearGradient>
  <filter id="shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="6" dy="9" stdDeviation="6" flood-color="#000" flood-opacity="0.6"/></filter>
  <filter id="blur6" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>
  <filter id="blur18" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18"/></filter>
  <filter id="glowf" x="-50%" y="-200%" width="200%" height="500%"><feDropShadow dx="0" dy="0" stdDeviation="5" flood-color="#5fd16a" flood-opacity="0.9"/></filter>
  ${defs.join('\n  ')}
</defs>
${body}
</svg>`;
fs.writeFileSync(path.join(__dirname, 'cover.svg'), svg);
console.log('ok', { merc: merc.deg.toFixed(1), ben: ben.deg.toFixed(1), mM, mB });
