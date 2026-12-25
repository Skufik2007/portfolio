// Sample of a frame-by-frame walk cycle for the hero pawn, to compare with the current procedural bob.
// Reuses the real pawn layers (Tools/ArtSource/pawn), tints them like the SpriteRenderer colour does, adds drawn boots
// and lays out 8 key frames per facing. Output is a standalone page for review; nothing is imported into Unity.
//   node Tools/anim-sample.mjs  ->  Tools/out/anim_walk_sample.html
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, 'ArtSource', 'pawn');
const OUT = join(here, 'out');
const INK = '#1b1d1f';

const HERO = { cloth: '#3e5f7a', skin: '#e2b48c', hat: '#b8432e' };

// White parts multiply by the tint, so swapping white for the tint equals SpriteRenderer.color.
const layer = (name, tint) => {
  let s = readFileSync(join(SRC, `${name}.svg`), 'utf8');
  if (tint) s = s.replaceAll('#ffffff', tint).replaceAll('"#fff"', `"${tint}"`);
  return `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;
};
const img = (href, x = 0, y = 0, w = 64, h = 64) => `<image href="${href}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;

const L = {};
for (const f of ['S', 'E']) {
  L['body' + f] = layer(`pawn_body_average_${f}`, HERO.cloth);
  L['buckle' + f] = layer(`pawn_buckle_average_${f}`);
  L['head' + f] = layer(`pawn_head_human_${f}`, HERO.skin);
  L['hat' + f] = layer(`pawn_beanie_${f}`, HERO.hat);
}
L.rifle = layer('pawn_weapon_rifle');

// ---------- boots (the only new art: they peek out under the coat) ----------

const BOOT = '#3a2b22', SOLE = '#211915';
function bootFront(cx, bottom, s, far) {
  const w = 7.4 * s, h = 5.2 * s, x = cx - w / 2, y = bottom - h;
  return `<g opacity="${far ? 0.9 : 1}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${2.4 * s}" fill="${far ? '#2c211b' : BOOT}" stroke="${INK}" stroke-width="1.6"/>` +
    `<path d="M${x + 1.2} ${bottom - 1.3} H${x + w - 1.2}" stroke="${SOLE}" stroke-width="1.1"/>` +
    `<path d="M${x + 1.6} ${y + 1.4} Q${cx} ${y + 0.6} ${x + w - 1.6} ${y + 1.4}" stroke="#fff" stroke-opacity="0.18" stroke-width="0.8" fill="none"/></g>`;
}
function bootSide(x, bottom, lift, far) {
  // Toe points right; x is the heel. Lifted feet tip the toe down a little.
  const y = bottom - lift;
  const tip = lift > 0.4 ? 8 : 0;
  return `<g transform="rotate(${tip} ${x + 4} ${y})"><path d="M${x} ${y - 5.4} H${x + 4.6} Q${x + 5.2} ${y - 3} ${x + 8.6} ${y - 2.6} Q${x + 10} ${y - 2.2} ${x + 10} ${y - 0.8} V${y} H${x} Z" ` +
    `fill="${far ? '#2c211b' : BOOT}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>` +
    `<path d="M${x + 0.8} ${y - 0.9} H${x + 9.2}" stroke="${SOLE}" stroke-width="1"/></g>`;
}

// ---------- key frames ----------
// 8 frames per cycle: contact, down, passing, up for each foot. Units are the 64-unit pawn frame (1 unit = 2 px).

const BODY_Y = [0, 1.0, 0, -1.3, 0, 1.0, 0, -1.3];
const HEAD_LAG = [-0.5, 0.2, 0.9, 0.3, -0.5, 0.2, 0.9, 0.3]; // head settles a frame after the body
const SQUASH = [1, 0.965, 1, 1.015, 1, 0.965, 1, 1.015];
const TILT_S = [-2, -1.5, 0, 1, 2, 1.5, 0, -1];
// Front view, left foot: forward = lower and larger, back = higher and smaller.
const FOOT_S = [
  { b: 65.6, s: 1.1, up: 0 }, { b: 65.2, s: 1.05, up: 0 }, { b: 64.2, s: 1, up: 0 }, { b: 63.2, s: 0.92, up: 0 },
  { b: 62.4, s: 0.86, up: 0 }, { b: 61.6, s: 0.88, up: 1 }, { b: 63.2, s: 0.97, up: 1 }, { b: 64.8, s: 1.06, up: 1 },
];
// Side view, near foot heel offset from the body centre; lift while swinging forward.
const FOOT_E = [
  { dx: 4.5, lift: 0 }, { dx: 2.5, lift: 0 }, { dx: 0, lift: 0 }, { dx: -2.6, lift: 0 },
  { dx: -5, lift: 0.3 }, { dx: -3, lift: 2.2 }, { dx: 0.5, lift: 2.6 }, { dx: 3.4, lift: 1.2 },
];

function figure(f, by, headY, sq, tilt, weaponAngle) {
  const pivot = '32 61';
  const bodyT = `translate(0 ${by}) rotate(${tilt} ${pivot}) translate(32 61) scale(${2 - sq} ${sq}) translate(-32 -61)`;
  const headT = `translate(0 ${by + headY}) rotate(${tilt} ${pivot})`;
  const hand = f === 'S' ? [32, 44] : [36, 42];
  const gun = `<g transform="${bodyT}"><g transform="translate(${hand[0] - 32} ${hand[1] - 10}) rotate(${weaponAngle} 32 10)">${img(L.rifle, 0, 0, 64, 20)}</g></g>`;
  return `<g transform="${bodyT}">${img(L['body' + f])}${img(L['buckle' + f])}</g>` +
    `<g transform="${headT}">${img(L['head' + f])}${img(L['hat' + f])}</g>` + gun;
}

function shadow(by, cy = 63.4) {
  const k = 1 + by * 0.04;
  return `<ellipse cx="33" cy="${cy}" rx="${11 * k}" ry="${3.4 * k}" fill="#000" fill-opacity="0.26"/>`;
}

function frameS(i) {
  const l = FOOT_S[i], r = FOOT_S[(i + 4) % 8];
  // The raised foot is the one further away from the camera, so it is drawn first.
  const feet = [[25.6, l], [38.4, r]].sort((a, b) => a[1].b - b[1].b)
    .map(([x, ft]) => bootFront(x, ft.b, ft.s, ft.b < 63.5)).join('');
  return shadow(BODY_Y[i]) + feet + figure('S', BODY_Y[i], HEAD_LAG[i], SQUASH[i], TILT_S[i], 12 + TILT_S[i]);
}

function frameE(i) {
  const near = FOOT_E[i], far = FOOT_E[(i + 4) % 8];
  const lean = 2.5;
  return shadow(BODY_Y[i]) + bootSide(27 + far.dx, 63.6, far.lift, true) + bootSide(28 + near.dx, 65, near.lift, false) +
    figure('E', BODY_Y[i], HEAD_LAG[i], SQUASH[i], lean, -lean * 0.5);
}

// The current in-game look (PawnRenderer): rigid figure, |sin| bob and sway, no feet.
function procedural(f) {
  return shadow(0, 61.6) + `<g id="proc${f}">${figure(f, 0, 0, 1, 0, f === 'S' ? 12 : 0)}</g>`;
}

const svg = (inner, size) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -2 64 68" width="${size}" height="${Math.round(size * 68 / 64)}">${inner}</svg>`;
const uri = s => `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;

const frames = { S: [], E: [] };
for (let i = 0; i < 8; i++) {
  frames.S.push(uri(svg(frameS(i), 256)));
  frames.E.push(uri(svg(frameE(i), 256)));
}
const procS = svg(procedural('S'), 256), procE = svg(procedural('E'), 256);
const NAMES = ['контакт Л', 'присед', 'проход', 'подъём', 'контакт П', 'присед', 'проход', 'подъём'];

const strip = f => frames[f].map((u, i) =>
  `<figure><img src="${u}" width="96" alt=""><figcaption>${i + 1}. ${NAMES[i]}</figcaption></figure>`).join('');

const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Пример покадровой ходьбы</title>
<style>
:root{--bg:#e6ecef;--card:#f7f9fa;--ink:#1b242c;--muted:#5b6872;--line:#cdd6dc;--snow:#eef2f4}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 "Segoe UI",Arial,sans-serif}
main{max-width:1100px;margin:0 auto;padding:20px 16px 40px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:0 0 10px}
p{margin:0 0 14px;color:var(--muted)}
.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:14px;margin-bottom:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px}
.stage{display:flex;gap:10px;justify-content:center;align-items:flex-end;background:var(--snow);border-radius:8px;padding:10px 0;
 background-image:radial-gradient(#d3dce1 1px,transparent 1px);background-size:14px 14px}
.stage .cell{text-align:center;font-size:12px;color:var(--muted)}
.tag{display:inline-block;font-size:12px;padding:1px 7px;border-radius:9px;background:#dfe7ec;color:var(--muted);margin-left:6px}
.game{gap:28px;padding:22px 0}
.strip{display:flex;flex-wrap:wrap;gap:6px}
figure{margin:0;background:var(--snow);border-radius:6px;padding:4px;text-align:center}
figcaption{font-size:11px;color:var(--muted)}
.controls{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-bottom:14px}
button{font:inherit;padding:5px 14px;border-radius:6px;border:1px solid var(--line);background:#fff;cursor:pointer}
img{image-rendering:auto;display:block}
</style></head><body><main>
<h1>Пример: покадровая ходьба героя</h1>
<p>8 кадров на шаг, вид спереди и сбоку (запад будет зеркалом). Голова, шапка, куртка и ружьё взяты из игры без изменений. Новое только одно: ботинки, которые видны из-под куртки. По кадрам меняются высота и сплющивание тела, наклон и запаздывание головы.</p>
<div class="controls"><button id="play">Пауза</button>
<label>Скорость <input id="fps" type="range" min="4" max="16" value="10"> <span id="fpsv">10</span> кадров/с</label></div>
<div class="row">
 <div class="card"><h2>Покадрово <span class="tag">новое</span></h2><div class="stage">
  <div class="cell"><img id="aS" width="200" alt="">спереди</div><div class="cell"><img id="aE" width="200" alt="">сбоку</div></div></div>
 <div class="card"><h2>Сейчас в игре <span class="tag">покачивание кодом</span></h2><div class="stage">
  <div class="cell"><div id="pS" style="width:200px">${procS.replace('width="256"', 'width="200"').replace(/height="\d+"/, '')}</div>спереди</div>
  <div class="cell"><div id="pE" style="width:200px">${procE.replace('width="256"', 'width="200"').replace(/height="\d+"/, '')}</div>сбоку</div></div></div>
</div>
<div class="card" style="margin-bottom:14px"><h2>В масштабе игры <span class="tag">примерно как на экране</span></h2>
 <div class="stage game"><div class="cell"><img id="gS" width="48" alt="">кадры</div><div class="cell"><img id="gE" width="48" alt="">кадры</div>
 <div class="cell"><div id="qS" style="width:48px">${procS.replace('width="256"', 'width="48"').replace(/height="\d+"/, '').replace('id="procS"', 'id="procS2"')}</div>сейчас</div>
 <div class="cell"><div id="qE" style="width:48px">${procE.replace('width="256"', 'width="48"').replace(/height="\d+"/, '').replace('id="procE"', 'id="procE2"')}</div>сейчас</div></div></div>
<div class="card" style="margin-bottom:14px"><h2>Все кадры: спереди</h2><div class="strip">${strip('S')}</div></div>
<div class="card"><h2>Все кадры: сбоку</h2><div class="strip">${strip('E')}</div></div>
</main>
<script>
const F=${JSON.stringify(frames)};
let i=0,fps=10,playing=true,last=0,acc=0,phase=0;
const el=id=>document.getElementById(id);
function show(){el('aS').src=F.S[i];el('aE').src=F.E[i];el('gS').src=F.S[i];el('gE').src=F.E[i];}
function proc(dt){
  // Same formula as PawnRenderer: bobFrequency 9, bobHeight 0.035 world units (~1.5 frame units), sway 3 degrees.
  if(playing) phase+=dt*9*1.6;
  const bob=Math.abs(Math.sin(phase))*1.5, sway=Math.sin(phase)*3;
  for(const id of ['procS','procE','procS2','procE2']){const g=el(id);if(g)g.setAttribute('transform','translate(0 '+(-bob)+') rotate('+sway+' 32 61)');}
}
function tick(t){const dt=last?(t-last)/1000:0;last=t;
  if(playing){acc+=dt;const step=1/fps;while(acc>=step){acc-=step;i=(i+1)%8;show();}}
  proc(dt);requestAnimationFrame(tick);}
el('play').onclick=()=>{playing=!playing;el('play').textContent=playing?'Пауза':'Играть';};
el('fps').oninput=e=>{fps=+e.target.value;el('fpsv').textContent=fps;};
show();requestAnimationFrame(tick);
</script></body></html>`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'anim_walk_sample.html'), html);
console.log('anim_walk_sample.html written');
