// Sample of the shooting animation for the hero pawn: weapon recoil, drawn muzzle flash, ejected casings and reload.
// The figure keeps the current procedural look; only the real pawn layers and weapon sprites are reused.
// Output is a standalone page for review; nothing is imported into Unity.
//   node Tools/anim-shoot-sample.mjs  ->  Tools/out/anim_shoot_sample.html
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, 'ArtSource', 'pawn');
const OUT = join(here, 'out');
const HERO = { cloth: '#3e5f7a', skin: '#e2b48c', hat: '#b8432e' };

const layer = (name, tint) => {
  let s = readFileSync(join(SRC, `${name}.svg`), 'utf8');
  if (tint) s = s.replaceAll('#ffffff', tint).replaceAll('"#fff"', `"${tint}"`);
  return `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;
};

const L = {};
for (const f of ['S', 'E', 'N']) {
  L['body' + f] = layer(`pawn_body_average_${f}`, HERO.cloth);
  L['buckle' + f] = f === 'N' ? '' : layer(`pawn_buckle_average_${f}`);
  L['head' + f] = layer(`pawn_head_human_${f}`, HERO.skin);
  L['hat' + f] = layer(`pawn_beanie_${f}`, HERO.hat);
}
const GUNS = ['pistol', 'revolver', 'smg', 'rifle', 'shotgun', 'bolt'];
for (const g of GUNS) L['gun_' + g] = layer(`pawn_weapon_${g}`);

// Per weapon (frame units, weapon sprite frame 64×20 with the grip at 32,10):
// muzzle and ejection port, shots per second, auto fire, kick back / muzzle lift, flash size and stretch,
// casing kind and when it leaves the gun, magazine and reload (single = shell by shell).
const WEAPONS = {
  pistol:   { name: 'Пистолет',   mz: [45.6, 7.6], port: [37, 6.6], rate: 4,   auto: false, back: 2.2, lift: 9,  flash: 0.8, stretch: 1.0, wide: 1.0, casing: 'brass', eject: 0,    mag: 12, reload: 1.3, single: false },
  revolver: { name: 'Револьвер',  mz: [50.2, 8.0], port: [37, 7.5], rate: 2.5, auto: false, back: 3.0, lift: 15, flash: 1.0, stretch: 1.1, wide: 1.1, casing: 'none',  eject: 0,    mag: 6,  reload: 2.2, single: false },
  smg:      { name: 'ПП',         mz: [52.2, 7.9], port: [36, 6.2], rate: 11,  auto: true,  back: 1.4, lift: 4,  flash: 0.85, stretch: 1.2, wide: 0.9, casing: 'brass', eject: 0,   mag: 30, reload: 1.8, single: false },
  rifle:    { name: 'Автомат',    mz: [61.2, 7.5], port: [34, 6.0], rate: 8,   auto: true,  back: 2.4, lift: 6,  flash: 1.25, stretch: 1.5, wide: 1.0, casing: 'brass', eject: 0,   mag: 30, reload: 2.2, single: false },
  shotgun:  { name: 'Дробовик',   mz: [58.2, 8.3], port: [30, 7.0], rate: 1.4, auto: false, back: 4.0, lift: 16, flash: 1.6, stretch: 1.0, wide: 1.6, casing: 'shell', eject: 0.28, mag: 6,  reload: 0.45, single: true },
  bolt:     { name: 'Винтовка',   mz: [60.2, 7.5], port: [36, 6.0], rate: 0.9, auto: false, back: 3.5, lift: 12, flash: 1.4, stretch: 1.8, wide: 0.9, casing: 'brass', eject: 0.45, mag: 5,  reload: 0.5, single: true },
};

const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Пример анимации стрельбы</title>
<style>
:root{--bg:#e6ecef;--card:#f7f9fa;--ink:#1b242c;--muted:#5b6872;--line:#cdd6dc;--snow:#eef2f4;--accent:#3e5f7a}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 "Segoe UI",Arial,sans-serif}
main{max-width:1100px;margin:0 auto;padding:20px 16px 40px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:0 0 10px}
p{margin:0 0 12px;color:var(--muted)}
.grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:14px}
@media (max-width:760px){.grid{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px}
.stage{background:var(--snow);border-radius:8px;background-image:radial-gradient(#d3dce1 1px,transparent 1px);background-size:14px 14px;cursor:crosshair;touch-action:none}
.stage svg{display:block;width:100%;height:auto}
.small{display:flex;justify-content:center;padding:26px 0}
.small svg{width:110px;height:auto}
.guns{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
button{font:inherit;padding:5px 12px;border-radius:6px;border:1px solid var(--line);background:#fff;cursor:pointer;color:var(--ink)}
button.on{background:var(--accent);border-color:var(--accent);color:#fff}
.bar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
.ammo{font-variant-numeric:tabular-nums;color:var(--muted)}
label{color:var(--muted);font-size:14px}
ul{margin:0;padding-left:18px;color:var(--muted);font-size:14px}li{margin-bottom:4px}
kbd{background:#fff;border:1px solid var(--line);border-radius:4px;padding:0 5px;font-size:13px}
</style></head><body><main>
<h1>Пример: анимация стрельбы</h1>
<p>Фигура как сейчас в игре. Новое: отдача оружия и корпуса, рисованная вспышка, гильзы и перезарядка. Наведите мышь на поле, чтобы целиться; щелчок или <kbd>Пробел</kbd> стреляет (у ПП и автомата огонь держится), <kbd>R</kbd> перезаряжает.</p>
<div class="guns" id="guns"></div>
<div class="bar"><button id="reload">Перезарядка (R)</button><span class="ammo" id="ammo"></span>
<label><input type="checkbox" id="slow"> замедлить в 4 раза</label></div>
<div class="grid">
 <div class="card"><h2>Крупно</h2><div class="stage" id="stage">
  <svg id="big" viewBox="-36 -6 136 84"><g id="scene">
   <ellipse cx="33" cy="61.6" rx="11" ry="3.4" fill="#000" fill-opacity="0.26"/>
   <g id="groundBack"></g>
   <g id="fig">
    <g id="gunBack"></g>
    <g id="bodyG"><image id="body" width="64" height="64"/><image id="buckle" width="64" height="64"/></g>
    <g id="headG"><image id="head" width="64" height="64"/><image id="hat" width="64" height="64"/></g>
    <g id="gunFront"></g>
   </g>
   <g id="groundFront"></g>
   <g id="air"></g>
  </g></svg></div></div>
 <div class="card"><h2>В масштабе игры</h2><div class="stage small"><svg viewBox="-36 -6 136 84"><use href="#scene"/></svg></div>
  <h2 style="margin-top:12px">Что происходит</h2><ul>
  <li>Отдача: оружие отъезжает назад вдоль ствола и задирается, корпус чуть откидывается. Сила своя у каждого оружия.</li>
  <li>Вспышка: 3 варианта формы, случайный поворот, видна 2 кадра. У дробовика шире, у винтовки длиннее.</li>
  <li>Гильзы вылетают вбок, прыгают по снегу и лежат 4 с. У дробовика и винтовки гильза выходит при передёргивании, у револьвера все 6 высыпаются при перезарядке.</li>
  <li>Перезарядка: оружие опускается, магазин падает на снег, в конце рывок вверх. Дробовик и винтовка заряжаются по патрону.</li></ul></div>
</div>
</main>
<script>
const L=${JSON.stringify(L)};
const W=${JSON.stringify(WEAPONS)};
const NS='http://www.w3.org/2000/svg';
const $=id=>document.getElementById(id);
const mk=(tag,attrs,parent)=>{const e=document.createElementNS(NS,tag);for(const k in attrs)e.setAttribute(k,attrs[k]);if(parent)parent.appendChild(e);return e;};
const HAND={S:[32,44],E:[36,42],N:[32,40]};
const GROUND=61.4;

let gun='rifle',w=W[gun],angle=-15,facing='E',ammo=w.mag,kick=0,kickV=0,cool=0,flashT=0,flashVar=0,flashRot=0;
let reloadT=-1,reloadDur=0,reloadStep=0,firing=false,slow=false,pendingEject=[];
const bits=[];

// weapon group: rotation to aim, upright flip, then recoil (kick back + muzzle lift) and reload pose
const gunG=mk('g',{});const gunInner=mk('g',{},gunG);
const gunImg=mk('image',{width:64,height:20,x:-32,y:-10},gunInner);
const flashG=mk('g',{},gunInner);

function buildGuns(){const box=$('guns');for(const k in W){const b=document.createElement('button');b.textContent=W[k].name;b.dataset.k=k;box.appendChild(b);
  b.onclick=()=>{gun=k;w=W[k];ammo=w.mag;reloadT=-1;pendingEject=[];paintGuns();};}paintGuns();}
function paintGuns(){for(const b of $('guns').children)b.classList.toggle('on',b.dataset.k===gun);gunImg.setAttribute('href',L['gun_'+gun]);showAmmo();}
function showAmmo(){$('ammo').textContent=reloadT>=0?'перезарядка…':'патроны: '+ammo+' / '+w.mag;}

function facingFor(a,cur){a=((a%360)+360)%360;const raw=a<45||a>=315?'E':a<135?'N':a<225?'W':'S';if(raw===cur)return cur;
  const c={E:0,N:90,W:180,S:270}[cur];const d=Math.abs(((a-c+540)%360)-180);return d<=53?cur:raw;}

function flashShape(){
  // drawn star: inner hot core + outer flame, points stretched along the barrel
  flashG.innerHTML='';
  if(flashT<=0)return;
  const n=[5,6,7][flashVar],s=w.flash*(flashT>0.03?1:0.7);
  const pts=[],core=[];
  for(let i=0;i<n*2;i++){const a=(i/(n*2))*Math.PI*2+flashRot;const r=(i%2?2.2:6.2)*s*(i%4===0?1:0.78);
    let x=Math.cos(a)*r,y=Math.sin(a)*r*w.wide*0.7;if(x>0)x*=w.stretch*1.25;pts.push((x+3*s).toFixed(2)+','+y.toFixed(2));
    const rc=r*0.5;let cx=Math.cos(a)*rc,cy=Math.sin(a)*rc*w.wide*0.7;if(cx>0)cx*=w.stretch;core.push((cx+2.6*s).toFixed(2)+','+cy.toFixed(2));}
  const g=mk('g',{transform:'translate('+(w.mz[0]-32)+' '+(w.mz[1]-10)+')'},flashG);
  mk('circle',{cx:3*s,cy:0,r:7*s,fill:'#ffcf6a','fill-opacity':0.25},g);
  mk('polygon',{points:pts.join(' '),fill:'#ffb53d',stroke:'#1b1d1f','stroke-width':0.7,'stroke-linejoin':'round'},g);
  mk('polygon',{points:core.join(' '),fill:'#fff3c4'},g);
}

function localToScene(x,y){
  const m=gunInner.getCTM(),root=$('big').getCTM().inverse();const p=new DOMPoint(x,y).matrixTransform(m).matrixTransform(root);return [p.x,p.y];}

function spawnBit(kind,from,dir){
  // pseudo-3D: x/y on the ground plane, z height above it
  const [x,y]=from,ground=GROUND+(Math.random()*8-3);
  const z=Math.max(0,ground-y),sp=18+Math.random()*10;
  const b={kind,x,y:ground,z,vx:dir[0]*sp,vy:(Math.random()-0.5)*6,vz:kind==='mag'?2:22+Math.random()*10,rot:Math.random()*360,vr:(Math.random()<0.5?-1:1)*(600+Math.random()*600),bounces:0,life:4,el:null};
  if(kind==='mag'){b.vx=dir[0]*4;b.vr*=0.2;b.life=6;}
  const g=mk('g',{});
  if(kind==='shell'){mk('rect',{x:-1.6,y:-0.75,width:3.2,height:1.5,rx:0.4,fill:'#c8372d',stroke:'#1b1d1f','stroke-width':0.35},g);mk('rect',{x:0.7,y:-0.75,width:0.9,height:1.5,fill:'#d9b25a'},g);}
  else if(kind==='mag'){mk('rect',{x:-1.3,y:-2.6,width:2.6,height:5.2,rx:0.5,fill:'#2f3337',stroke:'#1b1d1f','stroke-width':0.45},g);}
  else{mk('rect',{x:-1.1,y:-0.45,width:2.2,height:0.9,rx:0.3,fill:'#d9a53a',stroke:'#5e4a24','stroke-width':0.25},g);}
  b.el=g;$('air').appendChild(g);bits.push(b);
  if(bits.length>40){const old=bits.shift();old.el.remove();}
}

function ejectDir(){
  // casings fly to the gun's right side (screen-up for a gun pointing right) and a little back
  const a=angle*Math.PI/180,left=Math.cos(a)<0;const side=left?-1:1;
  return [-Math.cos(a)*0.4+(-Math.sin(a))*0.9*side*0.6,0];
}

function fire(){
  if(reloadT>=0||cool>0)return;
  if(ammo<=0){startReload();return;}
  ammo--;cool=1/w.rate;
  kickV+=75;flashT=0.05;flashVar=Math.floor(Math.random()*3);flashRot=(Math.random()-0.5)*0.5;
  if(w.casing!=='none')pendingEject.push({t:w.eject,kind:w.casing==='shell'?'shell':'brass'});
  showAmmo();
  if(ammo<=0&&!w.auto)setTimeout(()=>{if(ammo<=0)startReload();},250);
}

function startReload(){
  if(reloadT>=0||ammo>=w.mag)return;
  reloadDur=w.single?w.reload*(w.mag-ammo)+0.5:w.reload;reloadT=0;reloadStep=0;showAmmo();
}

function reloadPose(){
  // returns [lift degrees (+ = muzzle down), pull back, shake] for the current reload moment
  if(reloadT<0)return [0,0,0];
  const t=reloadT,d=reloadDur,ease=x=>x*x*(3-2*x);
  const down=Math.min(1,t/0.22),up=Math.max(0,(t-(d-0.22))/0.22);
  const k=ease(down)*(1-ease(Math.min(1,up)));
  const over=up>0&&up<1?Math.sin(up*Math.PI)*-8:0; // snap back up with a small overshoot
  const shake=w.single?Math.max(0,Math.sin(((t-0.3)/w.reload)*Math.PI*2))*3:Math.sin(t*30)*0.6;
  return [k*32+over,k*3,k*shake];
}

function reloadEvents(prev){
  const t=reloadT;
  if(w.single){
    const per=w.reload,start=0.3;
    while(reloadStep<w.mag-ammo&&t>=start+per*(reloadStep+1)&&prev<start+per*(reloadStep+1)){ammo++;showAmmo();}
  }else{
    const at=0.28;
    if(prev<at&&t>=at){const p=localToScene(0,2);
      if(gun==='revolver'){for(let i=0;i<w.mag-ammo;i++)spawnBit('brass',p,[(Math.random()-0.5)*0.4,0]);}
      else spawnBit('mag',p,[0,0]);}
  }
  if(t>=reloadDur){if(!w.single)ammo=w.mag;reloadT=-1;showAmmo();}
}

function update(dt){
  if(cool>0)cool-=dt;
  if(firing&&w.auto)fire();
  // recoil: a stiff spring, quick kick and settle
  kickV+=(-kick*900-kickV*48)*dt;kick=Math.min(1.4,kick+kickV*dt);if(Math.abs(kick)<1e-4&&Math.abs(kickV)<1e-3){kick=0;kickV=0;}
  if(flashT>0)flashT-=dt;
  for(const e of pendingEject){e.t-=dt;if(e.t<=0){spawnBit(e.kind,localToScene(w.port[0]-32,w.port[1]-10),ejectDir());}}
  pendingEject=pendingEject.filter(e=>e.t>0);
  if(reloadT>=0){const prev=reloadT;reloadT+=dt;reloadEvents(prev);}
  for(const b of bits){
    if(b.z>0||b.vz>0){b.vz-=150*dt;b.z+=b.vz*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;b.rot+=b.vr*dt;
      if(b.z<=0){b.z=0;if(b.bounces<2&&Math.abs(b.vz)>8){b.vz=-b.vz*0.35;b.vx*=0.5;b.vr*=0.4;b.bounces++;}else{b.vz=0;b.vx=0;b.vy=0;b.vr=0;}}}
    else b.life-=dt;
    b.el.setAttribute('transform','translate('+b.x.toFixed(2)+' '+(b.y-b.z).toFixed(2)+') rotate('+b.rot.toFixed(1)+')');
    b.el.setAttribute('opacity',Math.max(0,Math.min(1,b.life)).toFixed(2));
    const host=b.y<GROUND?$('groundBack'):b.z>0?$('air'):$('groundFront');if(b.el.parentNode!==host)host.appendChild(b.el);
  }
  for(let i=bits.length-1;i>=0;i--)if(bits[i].life<=0){bits[i].el.remove();bits.splice(i,1);}
}

function render(){
  facing=facingFor(angle,facing);
  const f=facing==='W'?'E':facing,flip=facing==='W';
  $('body').setAttribute('href',L['body'+f]);$('head').setAttribute('href',L['head'+f]);$('hat').setAttribute('href',L['hat'+f]);
  $('buckle').setAttribute('href',L['buckle'+f]||'');$('buckle').style.display=L['buckle'+f]?'':'none';
  const a=angle*Math.PI/180;
  // body recoil: pushed away from the aim, leaning back
  const push=kick*0.9,bx=-Math.cos(a)*push,by=Math.sin(a)*push*0.5;
  const lean=(flip?1:-1)*kick*2.2;
  const figT='translate('+bx.toFixed(2)+' '+by.toFixed(2)+') rotate('+lean.toFixed(2)+' 32 61)'+(flip?' translate(64 0) scale(-1 1)':'');
  $('bodyG').setAttribute('transform',figT);$('headG').setAttribute('transform',figT+' translate(0 '+(kick*0.4).toFixed(2)+')');
  let h=HAND[f].slice();if(flip)h[0]=64-h[0];
  const left=Math.cos(a)<0,[rl,rb,rs]=reloadPose();
  gunG.setAttribute('transform','translate('+(h[0]+bx).toFixed(2)+' '+(h[1]+by).toFixed(2)+') rotate('+(-angle).toFixed(2)+') scale(1 '+(left?-1:1)+')');
  gunInner.setAttribute('transform','translate('+(-kick*w.back-rb).toFixed(2)+' '+rs.toFixed(2)+') rotate('+(-kick*w.lift+rl).toFixed(2)+')');
  (facing==='N'?$('gunBack'):$('gunFront')).appendChild(gunG);
  flashShape();
}

let last=0;
function tick(t){const real=last?Math.min(0.05,(t-last)/1000):0;last=t;update(slow?real/4:real);render();requestAnimationFrame(tick);}

function aimAt(ev){const s=$('big'),p=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(s.getScreenCTM().inverse());
  const dx=p.x-32,dy=p.y-40;if(dx*dx+dy*dy>4)angle=Math.atan2(-dy,dx)*180/Math.PI;}
const st=$('stage');
st.addEventListener('pointermove',aimAt);
st.addEventListener('pointerdown',e=>{aimAt(e);render();fire();firing=w.auto;});
window.addEventListener('pointerup',()=>{firing=false;});
window.addEventListener('keydown',e=>{if(e.code==='Space'){if(!e.repeat){fire();firing=w.auto;}e.preventDefault();}if(e.code==='KeyR')startReload();});
window.addEventListener('keyup',e=>{if(e.code==='Space')firing=false;});
$('reload').onclick=startReload;
$('slow').onchange=e=>{slow=e.target.checked;};
buildGuns();requestAnimationFrame(tick);
</script></body></html>`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'anim_shoot_sample.html'), html);
console.log('anim_shoot_sample.html written');
