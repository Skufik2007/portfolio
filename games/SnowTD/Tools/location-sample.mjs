// Sample of the reworked first location «Лесной хутор»: more houses and ruins in several clusters, and where the
// campfire-HQ may be lit. Hover the map to try a fire: the build zone (levels 1-4) and the night arena are drawn
// around it, red means the spot is refused and the reason is shown.
// Output is a standalone page for review; nothing is imported into Unity.
//   node Tools/location-sample.mjs  ->  Tools/out/location_sample.html
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out');

const page = String.raw`<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><title>Лесной хутор: раскладка</title>
<style>
  body{margin:0;background:#1b2028;color:#dde3ea;font:14px system-ui,sans-serif;display:flex;gap:18px;padding:16px}
  canvas{background:#e9eef2;border:1px solid #3a4452;cursor:crosshair;image-rendering:pixelated}
  #side{width:380px}
  h1{font-size:18px;margin:0 0 8px}
  h2{font-size:14px;margin:16px 0 6px;color:#9fb3c8}
  .row{display:flex;gap:8px;align-items:center;margin:4px 0}
  .sw{width:14px;height:14px;border:1px solid #0006;flex:none}
  #status{padding:8px;border-radius:4px;margin-top:8px;background:#26303c;min-height:38px}
  .ok{color:#8fe08f}.bad{color:#ff8a80}
  label{cursor:pointer} ul{margin:4px 0;padding-left:18px} li{margin:2px 0}
  button{background:#2f3a48;color:#dde3ea;border:1px solid #4a5868;border-radius:4px;padding:4px 10px;cursor:pointer}
  button.on{background:#4a6a8a}
</style></head><body>
<canvas id="map" width="800" height="800"></canvas>
<div id="side">
  <h1>«Лесной хутор»: здания и костёр</h1>
  <div class="row"><button id="bNew" class="on">Стало</button><button id="bOld">Было</button></div>
  <div id="counts"></div>
  <h2>Костёр-штаб (наведите мышь)</h2>
  <div class="row">Уровень костра:
    <label><input type="radio" name="lv" value="1" checked>1</label>
    <label><input type="radio" name="lv" value="2">2</label>
    <label><input type="radio" name="lv" value="3">3</label>
    <label><input type="radio" name="lv" value="4">4</label></div>
  <div class="row"><label><input type="checkbox" id="forb" checked> показывать запретные места</label></div>
  <div id="status">Наведите мышь на карту</div>
  <h2>Обозначения</h2>
  <div class="row"><span class="sw" style="background:#8a8f96"></span>целый дом, шифер (бревно)</div>
  <div class="row"><span class="sw" style="background:#a85a48"></span>целый дом, жесть (кирпич)</div>
  <div class="row"><span class="sw" style="background:#c9b89a;border:2px dashed #555"></span>руина без крыши</div>
  <div class="row"><span class="sw" style="background:#5a3d6e"></span>запертый склад</div>
  <div class="row"><span class="sw" style="background:#f2c94c"></span>зона стройки (жёлтый контур)</div>
  <div class="row"><span class="sw" style="background:#7ab8ff"></span>ночная арена (синий контур)</div>
  <div class="row"><span class="sw" style="background:#ff5a5a88"></span>костёр ставить нельзя</div>
  <h2>Правила для костра</h2>
  <ul>
    <li>не ближе 24 клеток к краю карты</li>
    <li>не на льду озера</li>
    <li>не внутри дома с крышей (в руине можно)</li>
    <li>как сейчас: не на стене, предмете, людях</li>
  </ul>
</div>
<script>
const S = 160, H = S / 2, PX = 5;
const cv = document.getElementById('map'), g = cv.getContext('2d');
const toPx = (x, y) => [(x + H) * PX, (H - y) * PX];

function rng(seed){ return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
function vnoise(x, y){ const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, s = t => t * t * (3 - 2 * t);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * s(fx) + (c - a) * s(fy) + (a - b - c + d) * s(fx) * s(fy); }

const RoadY = x => Math.round(-6 + 4 * Math.sin(x * 0.045));
const SouthRoadX = y => Math.round(2 * Math.sin(y * 0.08));
const LAKE = { x: 42, y: 38, rx: 16, ry: 10 };
const inLake = (x, y) => ((x + .5 - LAKE.x) / LAKE.rx) ** 2 + ((y + .5 - LAKE.y) / LAKE.ry) ** 2 <= 1;

// ---------- layouts ----------
function house(x, y, w, h, o){ return Object.assign({ x, y, w, h, brick: false, ruin: false, door: null, label: '' }, o); }

function oldLayout(){
  const r = rng(4242), out = [];
  const camp = { x: .5, y: -58.5 };
  for (const north of [true, false])
    for (let x = -30 + (north ? 2 : 6); x < 22;){
      const w = 6 + Math.floor(r() * 4), h = 5 + Math.floor(r() * 3), road = RoadY(x + (w >> 1));
      const y0 = north ? road + 4 : road - 4 - h;
      if (!north && x <= 5 && x + w >= -4){ x = 6; continue; }
      out.push(house(x, y0, w, h, { brick: r() < .45 })); x += w + 2 + Math.floor(r() * 4);
    }
  for (let k = 0; k < 3;){ const hh = out[Math.floor(r() * out.length)]; if (!hh.ruin){ hh.ruin = true; k++; } }
  return { camp, houses: out, tracks: [] };
}

function newLayout(){
  const r = rng(4242), out = [], tracks = [];
  const camp = { x: .5, y: -51.5 };
  const lane = { x: -14, y0: 0, y1: 22 };              // side lane north from the main street
  const free = (x, w) => !(x <= 6 && x + w >= -5) || false;
  // Main street: both sides from x -50 to 46, the junction with the camp road and the lane kept open.
  for (const north of [true, false])
    for (let x = -50 + (north ? 0 : 3); x < 40;){
      const w = 6 + Math.floor(r() * 4), h = 5 + Math.floor(r() * 3), road = RoadY(x + (w >> 1));
      const y0 = north ? road + 4 : road - 4 - h;
      if (!north && x <= 6 && x + w >= -5){ x = 7; continue; }
      if (north && x <= lane.x + 3 && x + w >= lane.x - 2){ x = lane.x + 4; continue; }
      out.push(house(x, y0, w, h, { brick: r() < .45, street: true, doorSide: north ? 'S' : 'N' }));
      x += w + 2 + Math.floor(r() * 4);
    }
  // Side lane: three houses each side, doors to the lane.
  for (const west of [true, false])
    for (let y = RoadY(lane.x) + 13, n = 0; n < 3; n++){
      const w = 6 + Math.floor(r() * 3), h = 5 + Math.floor(r() * 2);
      const x0 = west ? lane.x - 3 - w : lane.x + 3;
      out.push(house(x0, y, w, h, { brick: r() < .35, doorSide: west ? 'E' : 'W' }));
      y += h + 2 + Math.floor(r() * 2);
    }
  tracks.push([[lane.x, RoadY(lane.x)], [lane.x, 42]]);
  // Ruins on the street and lane: five picked at random (never the store).
  const street = out.slice();
  for (let k = 0; k < 5;){ const hh = street[Math.floor(r() * street.length)]; if (!hh.ruin){ hh.ruin = true; k++; } }

  // Kolkhoz farm, north-west: two long ruined barns and a whole watchman's house.
  out.push(house(-66, 30, 18, 7, { ruin: true, brick: true, label: 'Коровник' }));
  out.push(house(-64, 42, 13, 6, { ruin: true, label: 'Коровник' }));
  out.push(house(-44, 34, 6, 5, { label: 'Сторожка' , doorSide: 'W'}));
  out.push(house(-46, 44, 5, 4, { ruin: true, label: 'Сарай' }));
  tracks.push([[-38, RoadY(-38)], [-38, 30], [-48, 37]]);
  // Sawmill, west road end: a big ruined shed and the office hut.
  out.push(house(-74, -1, 13, 8, { ruin: true, label: 'Лесопилка' }));
  out.push(house(-72, -21, 6, 5, { brick: true, label: 'Контора', doorSide: 'N' }));
  out.push(house(-62, -20, 5, 4, { ruin: true, label: 'Склад досок' }));
  // Fishing huts and a bathhouse on the lake's southern shore.
  out.push(house(26, 19, 5, 4, { label: 'Рыбацкий', doorSide: 'N' }));
  out.push(house(34, 18, 5, 4, { ruin: true, label: 'Рыбацкий' }));
  out.push(house(48, 20, 5, 5, { label: 'Баня', doorSide: 'N' }));
  out.push(house(57, 22, 5, 4, { ruin: true, label: 'Рыбацкий' }));
  tracks.push([[40, RoadY(40)], [40, 17], [30, 17], [58, 19]]);
  // Forester's lodge, deep in the south-eastern woods.
  out.push(house(48, -46, 7, 5, { label: 'Лесник', doorSide: 'W' }));
  out.push(house(58, -45, 5, 4, { ruin: true, label: 'Дровник' }));
  tracks.push([[46, RoadY(46)], [46, -30], [44, -44]]);
  // Burnt houses along the camp road.
  out.push(house(6, -34, 6, 5, { ruin: true, label: 'Пепелище' }));
  out.push(house(-13, -40, 6, 5, { ruin: true, brick: true, label: 'Пепелище' }));

  // Locked store: the street brick house farthest from the camp.
  let store = null;
  for (const hh of out) if (hh.street && !hh.ruin && hh.brick && (!store || dist(hh, camp) > dist(store, camp))) store = hh;
  if (store){ store.locked = true; store.label = 'Склад'; }
  return { camp, houses: out, tracks, lane };
}
const ctr = hh => ({ x: hh.x + hh.w / 2, y: hh.y + hh.h / 2 });
const dist = (hh, p) => Math.hypot(ctr(hh).x - p.x, ctr(hh).y - p.y);

// ---------- campfire rules ----------
const EDGE = 24, ARENA_MAX = 32, ZONE = [9, 17, 25, 33];
function edgeDist(cx, cy){ return Math.min(cx + H, H - 1 - cx, cy + H, H - 1 - cy); }
function fireRule(cx, cy, L){
  if (cx < -H || cy < -H || cx >= H || cy >= H) return 'за краем карты';
  if (edgeDist(cx, cy) < EDGE) return 'слишком близко к краю: ночью не хватит места для обороны';
  if (inLake(cx, cy)) return 'на льду костёр не разжечь';
  for (const hh of L.houses){
    const inRect = cx >= hh.x && cx < hh.x + hh.w && cy >= hh.y && cy < hh.y + hh.h;
    if (!inRect) continue;
    const wall = cx === hh.x || cy === hh.y || cx === hh.x + hh.w - 1 || cy === hh.y + hh.h - 1;
    if (wall) return 'здесь стена';
    if (!hh.ruin) return 'в доме с крышей костёр не разводят';
  }
  return null;
}

// ---------- drawing ----------
let layout = newLayout(), mode = 'new', hover = null;
const layouts = { new: layout, old: oldLayout() };
const groundCache = {};
function ground(L){
  const key = L === layouts.new ? 'new' : 'old';
  if (groundCache[key]) return groundCache[key];
  const c = document.createElement('canvas'); c.width = c.height = S * PX; const q = c.getContext('2d');
  const road = new Set();
  for (let x = -H; x < H; x++) for (let y = -H; y < H; y++){
    const onRoad = Math.abs(y - RoadY(x)) <= 1 || (y < RoadY(x) && y > L.camp.y - 6 && Math.abs(x - SouthRoadX(y)) <= 1);
    let col = vnoise(x * .08 + 10, y * .08 + 10) > .62 ? '#dfe7ee' : '#eef3f6';
    if (inLake(x, y)) col = '#bcd9ea';
    if (onRoad){ col = '#c9c2b4'; road.add(x + ',' + y); }
    if (Math.hypot(x + .5 - L.camp.x, y + .5 - L.camp.y) < 6) col = '#d2ccbf';
    q.fillStyle = col; const [px, py] = toPx(x, y + 1); q.fillRect(px, py, PX, PX);
  }
  q.strokeStyle = '#cfc6b6'; q.lineWidth = PX * 1.2; q.lineJoin = 'round';
  for (const t of L.tracks){ q.beginPath(); t.forEach(([x, y], i) => { const [px, py] = toPx(x + .5, y + .5); i ? q.lineTo(px, py) : q.moveTo(px, py); }); q.stroke(); }
  // trees: dense / light woods from noise, clear around houses, roads, tracks and the camp
  const near = (x, y) => L.houses.some(hh => x >= hh.x - 2 && x < hh.x + hh.w + 2 && y >= hh.y - 2 && y < hh.y + hh.h + 2);
  for (let x = -H; x < H; x++) for (let y = -H; y < H; y++){
    if (inLake(x, y) || Math.abs(y - RoadY(x)) <= 3 || near(x, y)) continue;
    if (y < RoadY(x) && y > L.camp.y - 6 && Math.abs(x - SouthRoadX(y)) <= 3) continue;
    if (Math.abs(x - L.camp.x) < 12 && Math.abs(y - L.camp.y) < 10) continue;
    const f = vnoise(x * .05 + 300, y * .05 + 300), e = Math.abs(x) >= H - 3 || Math.abs(y) >= H - 3;
    const p = e ? .7 : f > .62 ? .5 : f > .48 ? .16 : .03, roll = hash(x * 7 + 1, y * 13 + 5);
    if (roll >= p) continue;
    const [px, py] = toPx(x + .5, y + .5);
    q.fillStyle = hash(x, y * 3) < .5 ? '#3f6b4c' : '#355d43'; q.beginPath(); q.arc(px, py, PX * .75, 0, 7); q.fill();
  }
  return groundCache[key] = c;
}

function drawHouse(hh){
  const [px, py] = toPx(hh.x, hh.y + hh.h), w = hh.w * PX, h = hh.h * PX;
  if (hh.ruin){
    g.fillStyle = '#d8ccb4'; g.fillRect(px, py, w, h);
    g.strokeStyle = hh.brick ? '#8c4f3f' : '#6b5a45'; g.lineWidth = 2; g.setLineDash([6, 4]); g.strokeRect(px + 1, py + 1, w - 2, h - 2); g.setLineDash([]);
  } else {
    g.fillStyle = hh.locked ? '#5a3d6e' : hh.brick ? '#a85a48' : '#8a8f96'; g.fillRect(px, py, w, h);
    g.strokeStyle = '#0005'; g.lineWidth = 1; g.strokeRect(px + .5, py + .5, w - 1, h - 1);
    g.beginPath(); g.moveTo(px, py + h / 2); g.lineTo(px + w, py + h / 2); g.stroke();
    if (hh.doorSide){ g.fillStyle = '#f2e0b0'; const d = PX;
      const dx = hh.doorSide === 'W' ? px - 2 : hh.doorSide === 'E' ? px + w - 2 : px + w / 2 - d / 2;
      const dy = hh.doorSide === 'S' ? py + h - 2 : hh.doorSide === 'N' ? py - 2 : py + h / 2 - d / 2;
      g.fillRect(dx, dy, hh.doorSide === 'W' || hh.doorSide === 'E' ? 4 : d, hh.doorSide === 'N' || hh.doorSide === 'S' ? 4 : d); }
  }
  if (hh.label){ g.fillStyle = '#1b2028'; g.font = '10px system-ui'; g.fillText(hh.label, px, py - 3); }
}

function rect(cx, cy, r, color, lw, fill){
  const [px, py] = toPx(cx - r, cy + 1 + r), s = (2 * r + 1) * PX;
  if (fill){ g.fillStyle = fill; g.fillRect(px, py, s, s); }
  g.strokeStyle = color; g.lineWidth = lw; g.strokeRect(px, py, s, s);
}

function draw(){
  const L = layouts[mode];
  g.drawImage(ground(L), 0, 0);
  if (document.getElementById('forb').checked && mode === 'new'){
    g.fillStyle = '#ff5a5a40';
    for (let x = -H; x < H; x++) for (let y = -H; y < H; y++)
      if (fireRule(x, y, L)){ const [px, py] = toPx(x, y + 1); g.fillRect(px, py, PX, PX); }
  }
  for (const hh of L.houses) drawHouse(hh);
  const [ax, ay] = toPx(L.camp.x, L.camp.y); g.fillStyle = '#1b2028'; g.font = 'bold 11px system-ui'; g.fillText('прибытие', ax - 24, ay + 16);
  g.fillStyle = '#c0392b'; g.beginPath(); g.arc(ax, ay, 4, 0, 7); g.fill();
  const [lx, ly] = toPx(77.5, RoadY(77) + .5); g.fillStyle = '#1b2028'; g.fillText('на Северск →', lx - 76, ly - 8);

  const st = document.getElementById('status');
  if (!hover){ st.textContent = 'Наведите мышь на карту'; return; }
  const lv = +document.querySelector('input[name=lv]:checked').value, zr = (ZONE[lv - 1] - 1) / 2;
  const why = mode === 'new' ? fireRule(hover.x, hover.y, L) : null;
  if (mode === 'new'){
    const ar = Math.min(ARENA_MAX, edgeDist(hover.x, hover.y));
    if (!why) rect(hover.x, hover.y, ar, '#3d8ee8', 2, '#7ab8ff18');
    rect(hover.x, hover.y, zr, why ? '#e53935' : '#e0a800', 2, why ? '#e5393522' : '#f2c94c22');
    st.innerHTML = why ? '<span class="bad">Нельзя: ' + why + '</span>'
      : '<span class="ok">Можно.</span> Зона ' + ZONE[lv - 1] + '×' + ZONE[lv - 1] + ', костёр ровно в центре. Арена ночи ' + (2 * ar + 1) + '×' + (2 * ar + 1) + (ar < ARENA_MAX ? ' (у края она меньше, но тоже вокруг костра)' : '');
  } else {
    const sz = [8, 16, 24, 32][lv - 1], x0 = hover.x - sz / 2, y0 = hover.y - sz / 2;
    const [px, py] = toPx(x0, y0 + sz); g.strokeStyle = '#e0a800'; g.lineWidth = 2; g.strokeRect(px, py, sz * PX, sz * PX);
    st.innerHTML = 'Было: зона ' + sz + '×' + sz + ', слева и снизу от костра ' + sz / 2 + ' клетки, справа и сверху ' + (sz / 2 - 1) + '. Ставить можно где угодно.';
  }
  const [fx, fy] = toPx(hover.x + .5, hover.y + .5);
  g.fillStyle = why ? '#e53935' : '#ff8c1a'; g.beginPath(); g.arc(fx, fy, PX * .8, 0, 7); g.fill();
}

function counts(){
  const L = layouts[mode], whole = L.houses.filter(h => !h.ruin).length, ruins = L.houses.length - whole;
  document.getElementById('counts').innerHTML = '<p>Зданий: <b>' + L.houses.length + '</b> (целых ' + whole + ', руин ' + ruins + ')' +
    (mode === 'old' ? ' — приблизительно, как сейчас в игре' : '') + '</p>';
}

cv.addEventListener('mousemove', e => { const b = cv.getBoundingClientRect();
  hover = { x: Math.floor((e.clientX - b.left) / PX - H), y: Math.floor(H - (e.clientY - b.top) / PX) }; draw(); });
cv.addEventListener('mouseleave', () => { hover = null; draw(); });
document.querySelectorAll('input').forEach(i => i.addEventListener('change', draw));
for (const [id, m] of [['bNew', 'new'], ['bOld', 'old']])
  document.getElementById(id).addEventListener('click', () => { mode = m;
    document.getElementById('bNew').classList.toggle('on', m === 'new'); document.getElementById('bOld').classList.toggle('on', m === 'old'); counts(); draw(); });
counts(); draw();
</script></body></html>`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'location_sample.html'), page);
console.log('written', join(OUT, 'location_sample.html'));
