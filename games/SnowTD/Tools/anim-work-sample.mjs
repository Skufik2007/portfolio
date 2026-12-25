// Sample for the rest of stage 10: zombie strikes, hit reactions and falls, work with tools in hand.
// Real pawn layers, Zombieland sprites and map props are reused; the new tool sprites live in ArtSource/pawn.
// Output is a standalone page for review; nothing is imported into Unity.
//   node Tools/anim-work-sample.mjs  ->  Tools/out/anim_work_sample.html
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, 'ArtSource', 'pawn');
const SPR = join(here, '..', 'Assets', '_Project', 'Art', 'Sprites');
const OUT = join(here, 'out');

const svg = (name, tint) => {
  let s = readFileSync(join(SRC, `${name}.svg`), 'utf8');
  if (tint) s = s.replaceAll('#ffffff', tint).replaceAll('"#fff"', `"${tint}"`);
  return `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;
};
// PNG as data URI plus its size in cells (pixels / pixels-per-unit from the import settings).
const png = (rel, ppu) => {
  const b = readFileSync(join(SPR, rel));
  return { src: `data:image/png;base64,${b.toString('base64')}`, w: b.readUInt32BE(16) / ppu, h: b.readUInt32BE(20) / ppu };
};

const LOOKS = { hero: { cloth: '#3e5f7a', skin: '#e2b48c', hat: '#b8432e' }, ally: { cloth: '#5d6e3f', skin: '#c99a74', hat: '#3b4a5c' } };
const L = {};
for (const [k, c] of Object.entries(LOOKS)) {
  L[k] = { body: svg('pawn_body_average_E', c.cloth), buckle: svg('pawn_buckle_average_E'), head: svg('pawn_head_human_E', c.skin), hat: svg('pawn_beanie_E', c.hat) };
}
// Held gear is inlined as SVG markup (inner content of the 64×20 frame): nested SVG images inside the animated figure did not paint.
const inner = name => readFileSync(join(SRC, `${name}.svg`), 'utf8').replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const GEAR = {};
for (const g of ['rifle', 'shotgun', 'bolt']) GEAR[g] = inner(`pawn_weapon_${g}`);
for (const t of ['axe', 'hammer', 'crowbar', 'wrench']) GEAR[t] = inner(`pawn_tool_${t}`);

const ZL = 'Zombieland/zl_';
const Z = {
  male: { body: png(`${ZL}body_male_E.png`, 85), head: png(`${ZL}head_male_average_normal_E.png`, 85), bottom: 107 },
  fat: { body: png(`${ZL}body_fat_E.png`, 85), head: png(`${ZL}head_male_average_wide_E.png`, 85), bottom: 112 },
  hulk: { body: png(`${ZL}body_hulk_E.png`, 85), head: png(`${ZL}head_male_narrow_pointy_E.png`, 85), bottom: 126 },
};
const P = {
  tree: { ...png('Trees/tree_pine_a.png', 160), pivotY: 0.0135 },
  stump: png('stump.png', 64),
  car: png('car_wreck.png', 64),
  barrel: png('fuel_barrel.png', 64),
  box: png('loot_box.png', 64),
};

const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Пример анимаций этапа 10</title>
<style>
:root{--bg:#e6ecef;--card:#f7f9fa;--ink:#1b242c;--muted:#5b6872;--line:#cdd6dc;--snow:#eef2f4;--accent:#3e5f7a}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 "Segoe UI",Arial,sans-serif}
main{max-width:1180px;margin:0 auto;padding:20px 16px 40px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:0 0 10px}
p{margin:0 0 12px;color:var(--muted)}
.tabs,.opts{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
.tabs button{font-weight:600}
.grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:14px}
@media (max-width:820px){.grid{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px}
.stage{background:var(--snow);border-radius:8px;background-image:radial-gradient(#d3dce1 1px,transparent 1px);background-size:14px 14px;touch-action:none}
.stage svg{display:block;width:100%;height:auto}
.small{display:flex;justify-content:center;padding:16px 0}
button{font:inherit;padding:5px 12px;border-radius:6px;border:1px solid var(--line);background:#fff;cursor:pointer;color:var(--ink)}
button.on{background:var(--accent);border-color:var(--accent);color:#fff}
.bar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:10px}
.status{font-variant-numeric:tabular-nums;color:var(--muted)}
label{color:var(--muted);font-size:14px}
ul{margin:0;padding-left:18px;color:var(--muted);font-size:14px}li{margin-bottom:4px}
</style></head><body><main>
<h1>Пример: удары, попадания и работа</h1>
<p>Фигуры и спрайты из игры. Всё движение процедурное, как у стрельбы. Масштаб правой панели примерно как в игре.</p>
<div class="tabs" id="tabs"></div>
<div class="opts" id="opts"></div>
<div class="bar"><span class="status" id="status"></span><label><input type="checkbox" id="slow"> замедлить в 4 раза</label></div>
<div class="grid">
 <div class="card"><div class="stage" id="stage"><svg id="big"><defs id="defs"></defs><g id="scene"><g id="ground"></g><g id="world"></g><g id="air"></g></g></svg></div></div>
 <div class="card"><h2>В масштабе игры</h2><div class="stage small"><svg id="mini"><use href="#scene"/></svg></div>
  <h2 style="margin-top:12px">Что происходит</h2><ul id="notes"></ul></div>
</div>
</main>
<script>
const L=${JSON.stringify(L)};
const GEAR=${JSON.stringify(GEAR)};
const Z=${JSON.stringify(Z)};
const P=${JSON.stringify(P)};
const NS='http://www.w3.org/2000/svg';
const $=id=>document.getElementById(id);
const mk=(tag,attrs,parent)=>{const e=document.createElementNS(NS,tag);for(const k in attrs)e.setAttribute(k,attrs[k]);if(parent)parent.appendChild(e);return e;};
const clamp01=x=>Math.max(0,Math.min(1,x));
const sm=x=>{x=clamp01(x);return x*x*(3-2*x);};
const eOut=x=>{x=clamp01(x);return 1-(1-x)*(1-x);};
const eIn=x=>{x=clamp01(x);return x*x;};
const rnd=(a,b)=>a+Math.random()*(b-a);
const f2=v=>v.toFixed(3);

// Pawn geometry in cells, from PawnRenderer: hero frame 64 px = 1.24 cells, feet 0.57 below the figure origin.
const HERO_FRAME=1.24,FEET=0.57,HAND=[0.0775,-0.376];
const ZL_PPU=85,ZL_FRAME=128/85,ZL_HEAD_RISE=0.34,ZL_HEAD_SIDE=0.09;

let tab='strike',slow=false,ents=[],bits=[],tabState=null,tintId=0;

// ---------- pawns ----------
function makePawn(o){
  const p={kind:o.kind,x:o.x,y:o.y,flip:!!o.flip,alpha:1,push:{x:0,y:0,vx:0,vy:0},off:{x:0,y:0},lean:0,head:{x:0,y:0},
    flash:0,fall:null,walk:0,moving:0,gear:null,gearAngle:0,gearOff:{x:0,y:0},sortBias:0,heavy:o.heavy||0};
  p.root=mk('g',{});p.shadow=mk('ellipse',{cx:0,cy:-0.03,rx:o.shadow||0.27,ry:0.085,fill:'#000','fill-opacity':0.24},p.root);
  p.pose=mk('g',{},p.root);p.fig=mk('g',{},p.pose);p.body=mk('g',{},p.fig);p.headG=mk('g',{},p.fig);
  if(o.kind==='zombie'){
    const z=Z[o.body],cy=-(z.bottom-64)/ZL_PPU,h=ZL_FRAME/2;
    const id='tint'+(tintId++),f=mk('filter',{id,'color-interpolation-filters':'sRGB'},$('defs'));
    const c=o.skin;mk('feColorMatrix',{type:'matrix',values:c[0]+' 0 0 0 0 0 '+c[1]+' 0 0 0 0 0 '+c[2]+' 0 0 0 0 0 1 0'},f);
    mk('image',{href:z.body.src,x:-h,y:cy-h,width:ZL_FRAME,height:ZL_FRAME,filter:'url(#'+id+')'},p.body);
    mk('image',{href:z.head.src,x:ZL_HEAD_SIDE-h,y:cy-ZL_HEAD_RISE-h,width:ZL_FRAME,height:ZL_FRAME,filter:'url(#'+id+')'},p.headG);
  }else{
    const l=L[o.look],x=-HERO_FRAME/2,y=-FEET-HERO_FRAME/2,s=HERO_FRAME;
    mk('image',{href:l.body,x,y,width:s,height:s},p.body);mk('image',{href:l.buckle,x,y,width:s,height:s},p.body);
    mk('image',{href:l.head,x,y,width:s,height:s},p.headG);mk('image',{href:l.hat,x,y,width:s,height:s},p.headG);
  }
  p.gearG=mk('g',{},p.fig);p.gearImg=mk('g',{transform:'scale('+(HERO_FRAME/64)+') translate(-32 -10)'},p.gearG);
  setGear(p,o.gear||null);
  ents.push(p);$('world').appendChild(p.root);return p;
}
function setGear(p,g){p.gear=g;if(g)p.gearImg.innerHTML=GEAR[g];p.gearG.style.display=g?'':'none';}
function center(p){return [p.x+(p.fall?p.fall.sx*sm(p.fall.slide):0),p.y-0.45];}

// knock: a stiff spring on the whole figure, used for every non-lethal hit
function knock(p,dir,amount){p.push.vx+=dir[0]*amount*40;p.push.vy+=dir[1]*amount*40;p.flash=0.08;}
function fall(p,dir,heavy){
  const sign=Math.abs(dir[0])>0.2?Math.sign(dir[0]):(Math.random()<0.5?-1:1);
  const slide=heavy===2?0.8:heavy?0.55:0.25;
  p.fall={t:0,up:-1,sign,sx:dir[0]*slide,sy:dir[1]*slide,slide:0};p.flash=0.08;
}
function getUp(p){if(p.fall&&p.fall.t>0.6&&p.fall.up<0)p.fall.up=0;}

function stepPawn(p,dt){
  const s=p.push;s.vx+=(-s.x*600-s.vx*29)*dt;s.vy+=(-s.y*600-s.vy*29)*dt;s.x+=s.vx*dt;s.y+=s.vy*dt;
  if(p.flash>0)p.flash-=dt;
  if(p.moving)p.walk+=dt*p.moving*9;
  const F=p.fall;
  if(F){F.t+=dt;F.slide=eOut(F.t/0.48);
    if(F.up>=0){F.up+=dt;if(F.up>=0.5){p.x+=F.sx;p.y+=F.sy;p.fall=null;}}}
}
function fallAngle(F){
  const D=0.36;let a;
  if(F.t<D)a=90*Math.pow(F.t/D,2);else if(F.t<D+0.2)a=90-7*Math.sin(Math.PI*(F.t-D)/0.2);else a=90;
  if(F.up>=0)a=90*(1-sm(F.up/0.5));
  return a*F.sign;
}
function renderPawn(p){
  p.root.setAttribute('transform','translate('+f2(p.x)+' '+f2(p.y)+')');p.root.setAttribute('opacity',f2(p.alpha));
  const F=p.fall;
  const bob=p.moving?Math.abs(Math.sin(p.walk))*0.03*p.moving:0,sway=p.moving?Math.sin(p.walk)*3*p.moving:0;
  if(F){const a=fallAngle(F),k=F.up>=0?1:sm(F.slide);
    p.pose.setAttribute('transform','translate('+f2(F.sx*k+p.push.x)+' '+f2(F.sy*k+p.push.y)+') rotate('+a.toFixed(2)+' 0 -0.12)');
    p.shadow.setAttribute('fill-opacity',f2(0.24*(1-Math.abs(a)/90)));p.sortBias=-0.6*Math.abs(a)/90;}
  else{p.pose.setAttribute('transform','translate('+f2(p.push.x+p.off.x)+' '+f2(p.push.y+p.off.y-bob)+') rotate('+(p.lean+sway).toFixed(2)+' 0 -0.05)');
    p.shadow.setAttribute('fill-opacity',0.24);p.sortBias=0;}
  p.fig.setAttribute('transform',p.flip?'scale(-1 1)':'');
  p.headG.setAttribute('transform','translate('+f2(p.flip?-p.head.x:p.head.x)+' '+f2(p.head.y)+')');
  p.fig.style.filter=p.flash>0?'brightness(1.9)':'';
  if(p.gear){const h=HAND;p.gearG.setAttribute('transform','translate('+f2(h[0]+p.gearOff.x)+' '+f2(h[1]+p.gearOff.y)+') rotate('+p.gearAngle.toFixed(2)+')');}
}

// ---------- props ----------
function makeProp(o){
  const q={kind:'prop',x:o.x,y:o.y,alpha:1,shake:0,shakeAmp:0,sway:0,swayV:0,rot:0,sortBias:o.sortBias||0,pivot:o.pivot||[0,0]};
  q.root=mk('g',{});q.inner=mk('g',{},q.root);
  if(o.img){const i=o.img;q.img=mk('image',{href:i.src,x:-i.w/2,y:o.pivotTop!==undefined?o.pivotTop:-i.h/2,width:i.w,height:i.h},q.inner);}
  ents.push(q);$('world').appendChild(q.root);return q;
}
function stepProp(q,dt){
  if(q.shake>0)q.shake-=dt;
  q.swayV+=(-q.sway*60-q.swayV*2.4)*dt;q.sway+=q.swayV*dt;
}
function renderProp(q){
  let jx=0,jy=0;if(q.shake>0){const k=q.shake/0.15*q.shakeAmp;jx=rnd(-k,k);jy=rnd(-k,k)*0.5;}
  q.root.setAttribute('transform','translate('+f2(q.x+jx)+' '+f2(q.y+jy)+')');q.root.setAttribute('opacity',f2(clamp01(q.alpha)));
  q.inner.setAttribute('transform','rotate('+(q.rot+q.sway).toFixed(2)+' '+q.pivot[0]+' '+q.pivot[1]+')');
}
function hitShake(q,amp){q.shake=0.15;q.shakeAmp=amp;}

// Walls drawn in the house style: light top, dark south face, shared outline. One cell wide, n cells tall.
function wallProp(x,y0,n,kind){
  const q=makeProp({x,y:y0+n});q.wallKind=kind;
  const top={wood:'#b48655',metal:'#8f979e'}[kind==='door'?'wood':kind],face={wood:'#6e4b2c',metal:'#565d64'}[kind==='door'?'wood':kind];
  const g=q.inner;
  mk('rect',{x:-0.5,y:-n,width:1,height:n,fill:top,stroke:'#1b1d1f','stroke-width':0.04},g);
  mk('rect',{x:-0.5,y:-0.26,width:1,height:0.26,fill:face,stroke:'#1b1d1f','stroke-width':0.04},g);
  for(let i=1;i<n*3;i++){if(kind==='metal'){mk('circle',{cx:-0.32,cy:-n+i/3,r:0.03,fill:'#5f666d'},g);mk('circle',{cx:0.32,cy:-n+i/3,r:0.03,fill:'#5f666d'},g);}
    else mk('line',{x1:-0.5,x2:0.5,y1:-n+i/3,y2:-n+i/3,stroke:'#8d6640','stroke-width':0.025},g);}
  if(kind==='door'){mk('rect',{x:-0.5,y:-n/2-0.55,width:1,height:1.1,fill:'#4a3220',stroke:'#1b1d1f','stroke-width':0.04},g);
    mk('rect',{x:-0.42,y:-n/2-0.48,width:0.84,height:0.96,fill:'#7a5434'},g);mk('circle',{cx:-0.3,cy:-n/2,r:0.05,fill:'#d9b25a'},g);}
  return q;
}

// ---------- particles: x/y on the ground plane, z height ----------
function bit(kind,x,y,z,vx,vy,vz,o){
  const b=Object.assign({kind,x,y,z,vx,vy,vz,g:3,life:1.5,age:0,rot:rnd(0,360),vr:rnd(-700,700),bounce:1,el:null,stain:null},o||{});
  const g=mk('g',{});
  switch(kind){
    case 'chip':mk('rect',{x:-0.045,y:-0.018,width:0.09,height:0.036,rx:0.01,fill:b.color||'#b0804c',stroke:'#3d2a18','stroke-width':0.01},g);break;
    case 'flake':mk('rect',{x:-0.03,y:-0.02,width:0.06,height:0.04,fill:'#7c848b',stroke:'#2d3236','stroke-width':0.01},g);break;
    case 'spark':b.line=mk('line',{stroke:'#ffd36b','stroke-width':0.025,'stroke-linecap':'round'},g);b.g=0.6;b.life=rnd(0.12,0.26);b.bounce=0;break;
    case 'snow':mk('circle',{r:b.r||0.03,fill:'#fff',stroke:'#c9d3d9','stroke-width':0.008},g);b.g=0.9;b.life=1.2;b.vr=0;b.bounce=0;break;
    case 'dust':b.circ=mk('circle',{r:0.05,fill:b.color||'#d6d0c6'},g);b.life=0.55;b.g=0;break;
    case 'blood':mk('circle',{r:rnd(0.018,0.03),fill:'#7c1414'},g);b.bounce=0;b.stain='#8a1b1b';break;
    case 'drip':mk('ellipse',{rx:0.02,ry:0.03,fill:'#2b2620'},g);b.bounce=0;b.vr=0;b.rot=0;b.stain='#3a332a';break;
    case 'item':{const c=b.item;if(c==='can'){mk('rect',{x:-0.05,y:-0.07,width:0.1,height:0.14,rx:0.02,fill:'#9aa3ab',stroke:'#1b1d1f','stroke-width':0.015},g);mk('rect',{x:-0.05,y:-0.02,width:0.1,height:0.05,fill:'#c8372d'},g);}
      else if(c==='cloth')mk('rect',{x:-0.07,y:-0.05,width:0.14,height:0.1,rx:0.02,fill:'#f2efe8',stroke:'#1b1d1f','stroke-width':0.015},g);
      else mk('rect',{x:-0.06,y:-0.08,width:0.12,height:0.16,fill:'#efe6c8',stroke:'#1b1d1f','stroke-width':0.015},g);
      b.life=1.6;b.vr=rnd(-300,300);break;}
  }
  b.el=g;$('air').appendChild(g);bits.push(b);
  if(bits.length>220){const o=bits.shift();o.el.remove();}
  return b;
}
function stain(x,y,color){const e=mk('ellipse',{cx:f2(x),cy:f2(y),rx:rnd(0.03,0.06),ry:rnd(0.02,0.035),fill:color,'fill-opacity':0.85},$('ground'));
  setTimeout(()=>e.remove(),7000);}
function stepBits(dt){
  for(const b of bits){b.age+=dt;
    if(b.kind==='dust'){b.x+=b.vx*dt;b.y+=b.vy*dt;continue;}
    if(b.kind==='snow'){b.vx*=1-dt*1.5;}
    if(b.z>0||b.vz>0){b.vz-=b.g*dt;b.z+=b.vz*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;b.rot+=b.vr*dt;
      if(b.z<=0){b.z=0;
        if(b.stain){stain(b.x,b.y,b.stain);b.life=0;}
        else if(b.bounce>0&&Math.abs(b.vz)>0.35){b.vz=-b.vz*0.3;b.vx*=0.45;b.vy*=0.45;b.vr*=0.4;b.bounce--;}
        else{b.vz=0;b.vx=0;b.vy=0;b.vr=0;}}}
    else b.life-=dt;
    if(b.kind==='spark')b.life-=dt;
  }
  for(let i=bits.length-1;i>=0;i--)if(bits[i].life<=0||(bits[i].kind==='dust'&&bits[i].age>bits[i].life)){bits[i].el.remove();bits.splice(i,1);}
}
function renderBits(){
  for(const b of bits){
    if(b.kind==='spark'){const sx=b.x,sy=b.y-b.z;b.line.setAttribute('x1',f2(sx));b.line.setAttribute('y1',f2(sy));
      b.line.setAttribute('x2',f2(sx-b.vx*0.035));b.line.setAttribute('y2',f2(sy-(b.vy-b.vz)*0.035));b.el.setAttribute('opacity',f2(clamp01(b.life*6)));continue;}
    if(b.kind==='dust'){const k=b.age/b.life;b.circ.setAttribute('r',f2(0.05+(b.size||0.22)*eOut(k)));
      b.el.setAttribute('transform','translate('+f2(b.x)+' '+f2(b.y-b.z)+')');b.el.setAttribute('opacity',f2((b.op||0.55)*(1-k)));continue;}
    b.el.setAttribute('transform','translate('+f2(b.x)+' '+f2(b.y-b.z)+') rotate('+b.rot.toFixed(0)+')');
    b.el.setAttribute('opacity',f2(clamp01(b.life)));
    const host=b.z>0?$('air'):$('ground');if(b.el.parentNode!==host)host.appendChild(b.el);
  }
}
// burst helpers: dir is where the debris flies (unit vector on the ground plane)
function chips(x,y,z,dir,n,color){for(let i=0;i<n;i++){const a=Math.atan2(dir[1],dir[0])+rnd(-0.9,0.9),s=rnd(0.4,1.0);bit('chip',x,y,z,Math.cos(a)*s,Math.sin(a)*s*0.6+rnd(-0.15,0.15),rnd(0.6,1.2),{color});}}
function sparks(x,y,z,dir,n){for(let i=0;i<n;i++){const a=Math.atan2(dir[1],dir[0])+rnd(-1.1,1.1),s=rnd(1.6,3.2);bit('spark',x,y,z,Math.cos(a)*s,Math.sin(a)*s*0.6,rnd(0.3,1.6));}}
function flakes(x,y,z,dir,n){for(let i=0;i<n;i++)bit('flake',x,y,z,dir[0]*rnd(0.3,0.7)+rnd(-0.2,0.2),rnd(-0.2,0.2),rnd(0.5,1));}
function dust(x,y,z,o){bit('dust',x,y,z,rnd(-0.1,0.1),rnd(-0.05,0.05),0,o);}
function blood(x,y,z,dir,n){for(let i=0;i<n;i++)bit('blood',x,y,z,dir[0]*rnd(0.4,1.1)+rnd(-0.2,0.2),dir[1]*rnd(0.4,1.1)+rnd(-0.2,0.2),rnd(0.2,0.7));}

function clearScene(){for(const e of ents)e.root.remove();ents=[];for(const b of bits)b.el.remove();bits=[];$('ground').innerHTML='';$('defs').innerHTML='';}
function sortWorld(){const w=$('world');const order=ents.slice().sort((a,b)=>(a.y+a.sortBias)-(b.y+b.sortBias));
  for(let i=0;i<order.length;i++)if(w.children[i]!==order[i].root)w.appendChild(order[i].root);}

// ---------- tab 1: zombie strikes ----------
const ZTYPES={male:{name:'Обычный',skin:[0.62,0.7,0.55],windup:0.2,lunge:0.08,back:0.05,reach:0.15,ret:0.25,interval:1.1,shadow:0.27},
  fat:{name:'Толстый',skin:[0.7,0.66,0.55],windup:0.24,lunge:0.09,back:0.06,reach:0.17,ret:0.3,interval:1.3,shadow:0.36},
  hulk:{name:'Громила',skin:[0.55,0.62,0.6],windup:0.3,lunge:0.11,back:0.08,reach:0.26,ret:0.35,interval:1.7,shadow:0.4}};
const TARGETS={hero:'Человек',wood:'Деревянная стена',metal:'Металлическая стена',door:'Дверь'};
function strikeSetup(){
  clearScene();const s=tabState;s.hits=0;s.mode='walk';s.c=0;
  if(s.target==='hero'){s.t=makePawn({kind:'hero',look:'hero',x:0.9,y:0.15,flip:true,gear:'rifle'});s.t.gearAngle=0;s.stop=0.9-0.72-(s.ztype==='hulk'?0.16:s.ztype==='fat'?0.06:0);s.contact=[0.78,0.15,0.55];}
  else{s.t=wallProp(1.0,-1.6,3,s.target);s.stop=0.5-0.5-(s.ztype==='hulk'?0.12:0)-(s.ztype==='fat'?0.06:0);s.contact=[0.5,0.15,0.35];}
  const zt=ZTYPES[s.ztype];s.z=makePawn({kind:'zombie',body:s.ztype,skin:zt.skin,x:-2.9,y:0.15,shadow:zt.shadow});
}
function strikeStep(dt){
  const s=tabState,z=s.z,zt=ZTYPES[s.ztype];
  if(s.mode==='walk'){z.moving=1;z.x+=dt*0.75;if(z.x>=s.stop){z.x=s.stop;z.moving=0;s.mode='fight';s.c=0;}return;}
  const prev=s.c;s.c+=dt;if(s.c>=zt.interval)s.c-=zt.interval;
  const W=zt.windup,Ln=zt.lunge,R=zt.ret,c=s.c;let off=0,lean=0,head=0;
  if(c<W){const k=eOut(c/W);off=-zt.back*k;lean=-4*k;head=-0.02*k;}
  else if(c<W+Ln){const k=eIn((c-W)/Ln);off=-zt.back+(zt.reach+zt.back)*k;lean=-4+11*k;head=-0.02+0.07*k;}
  else if(c<W+Ln+R){const k=eOut((c-W-Ln)/R);off=zt.reach*(1-k);lean=7*(1-k);head=0.05*(1-k);}
  z.off.x=off;z.lean=lean;z.head.x=head;
  const hitAt=W+Ln;if(prev<hitAt&&s.c>=hitAt)strikeHit();
}
function strikeHit(){
  const s=tabState,[cx,cy,cz]=s.contact,heavy=s.ztype==='hulk';s.hits++;
  if(s.target==='hero'){knock(s.t,[1,0],heavy?0.12:0.07);blood(cx,cy,cz,[1,0.1],heavy?7:4);}
  else if(s.target==='metal'){hitShake(s.t,heavy?0.03:0.018);sparks(cx,cy,cz,[-1,0],heavy?10:7);flakes(cx,cy,cz,[-1,0],2);}
  else{hitShake(s.t,heavy?0.045:0.028);chips(cx,cy,cz,[-1,0],heavy?7:4,s.target==='door'?'#7a5434':'#b0804c');dust(cx,cy,cz,{size:0.18,op:0.4});}
  showStatus();
}

// ---------- tab 2: hits and falls ----------
const GUNS={rifle:{name:'Автомат',gun:'rifle',dmg:1,heavy:0,pellets:1},shotgun:{name:'Дробовик',gun:'shotgun',dmg:1,heavy:1,pellets:6},
  sniper:{name:'Снайперка',gun:'bolt',dmg:4,heavy:1,pellets:1},grenade:{name:'Граната',gun:'rifle',dmg:4,heavy:2,pellets:0}};
const SPOTS=[[0.1,-0.6,'male'],[1.2,0.55,'fat'],[2.6,-0.5,'male'],[3.1,1.15,'hulk']];
function hitsSetup(){
  clearScene();const s=tabState;s.zs=[];s.tracers=[];
  s.shooter=makePawn({kind:'hero',look:'hero',x:-3.2,y:0.35,gear:GUNS[s.gun].gun});s.aim=0;
  s.ally=makePawn({kind:'hero',look:'ally',x:-1.3,y:1.3,gear:'rifle'});
  SPOTS.forEach((sp,i)=>spawnZombie(i));
}
function spawnZombie(i){const s=tabState,[x,y,b]=SPOTS[i],zt=ZTYPES[b];
  const z=makePawn({kind:'zombie',body:b,skin:zt.skin,x,y,flip:true,shadow:zt.shadow});z.hp=b==='hulk'?8:4;z.spot=i;z.alpha=0;z.fadeIn=0.4;s.zs[i]=z;}
function muzzle(){const s=tabState,a=s.aim;return [s.shooter.x+HAND[0]+Math.cos(a)*0.6,s.shooter.y+HAND[1]+Math.sin(a)*0.6];}
function shoot(px,py){
  const s=tabState,g=GUNS[s.gun],sh=s.shooter;
  s.aim=Math.atan2(py-(sh.y+HAND[1]),px-(sh.x+HAND[0]));
  if(s.gun==='grenade'){throwGrenade(px,py);return;}
  sh.push.vx-=Math.cos(s.aim)*1.2;sh.flash=0;
  const [mx,my]=muzzle();
  for(let k=0;k<g.pellets;k++){
    const a=s.aim+(g.pellets>1?rnd(-0.1,0.1):0),dx=Math.cos(a),dy=Math.sin(a);
    let best=null,bt=1e9;
    for(const z of s.zs){if(!z||z.dead)continue;const [cx,cy]=center(z),t=(cx-mx)*dx+(cy-my)*dy;if(t<0)continue;
      const ex=mx+dx*t-cx,ey=my+dy*t-cy;if(ex*ex+ey*ey<0.3*0.3&&t<bt){bt=t;best=z;}}
    const len=best?bt:9;s.tracers.push({x1:mx,y1:my,x2:mx+dx*len,y2:my+dy*len,t:0.05});
    if(best)damage(best,g.dmg,[dx,dy],g.heavy);
  }
}
function damage(z,dmg,dir,heavy){
  const [cx,cy]=center(z);blood(cx,cy+0.4,0.45,dir,heavy?6:3);
  z.hp-=dmg;
  if(z.hp<=0&&!z.dead){z.dead=true;z.corpse=5;fall(z,dir,heavy);blood(cx,cy+0.4,0.4,dir,6);}
  else if(!z.dead)knock(z,dir,heavy?0.12:0.06);
}
function throwGrenade(px,py){const s=tabState,sh=s.shooter,g=mk('circle',{r:0.07,fill:'#3c4a35',stroke:'#1b1d1f','stroke-width':0.02},$('air'));
  s.nade={x0:sh.x+0.1,y0:sh.y-0.4,x1:px,y1:py,t:0,el:g};}
function explode(x,y){const s=tabState;
  const r=mk('circle',{cx:x,cy:y,r:0.2,fill:'#ffb53d','fill-opacity':0.85,stroke:'#1b1d1f','stroke-width':0.03},$('air'));s.boom={el:r,t:0};
  for(let i=0;i<8;i++)dust(x+rnd(-0.4,0.4),y+rnd(-0.3,0.3),0,{size:0.5,op:0.5,color:'#9a958d'});
  for(const z of s.zs){if(!z||z.dead)continue;const [cx,cy]=[z.x,z.y],d=Math.hypot(cx-x,cy-y);if(d>1.9)continue;
    const dir=d>0.01?[(cx-x)/d,(cy-y)/d]:[1,0];damage(z,d<1.2?99:2,dir,2);}
}
function hitsStep(dt){
  const s=tabState;
  for(const tr of s.tracers)tr.t-=dt;s.tracers=s.tracers.filter(t=>t.t>0);
  for(const z of s.zs){if(!z)continue;
    if(z.fadeIn>0){z.fadeIn-=dt;z.alpha=1-clamp01(z.fadeIn/0.4);}
    if(z.dead){z.corpse-=dt;if(z.corpse<1)z.alpha=clamp01(z.corpse);
      if(z.corpse<=-0.5){z.root.remove();ents.splice(ents.indexOf(z),1);spawnZombie(z.spot);}}}
  if(s.nade){const n=s.nade;n.t+=dt/0.55;const k=clamp01(n.t),x=n.x0+(n.x1-n.x0)*k,y=n.y0+(n.y1-n.y0)*k-Math.sin(k*Math.PI)*0.9;
    n.el.setAttribute('cx',f2(x));n.el.setAttribute('cy',f2(y));if(n.t>=1){n.el.remove();s.nade=null;explode(n.x1,n.y1);}}
  if(s.boom){const b=s.boom;b.t+=dt;b.el.setAttribute('r',f2(0.2+1.4*eOut(b.t/0.3)));b.el.setAttribute('fill-opacity',f2(0.85*(1-b.t/0.3)));
    b.el.setAttribute('stroke-opacity',f2(1-b.t/0.3));if(b.t>=0.3){b.el.remove();s.boom=null;}}
  const sh=s.shooter;sh.gearAngle=s.aim*180/Math.PI;
}
function hitsRender(){const s=tabState;let g=$('tracers');if(!g)g=mk('g',{id:'tracers'},$('air'));g.innerHTML='';
  for(const t of s.tracers)mk('line',{x1:f2(t.x1),y1:f2(t.y1),x2:f2(t.x2),y2:f2(t.y2),stroke:'#ffe9a8','stroke-width':0.035,'stroke-opacity':0.9,'stroke-linecap':'round'},g);}

// ---------- tab 3: work ----------
// Swing keys: [time, tool angle (deg, + = clockwise = down onto the target)], with the impact moment.
const JOBS={
  tree:{name:'Рубка (топор)',tool:'axe',period:0.75,impact:0.43,hp:6,keys:[[0,-20],[0.36,-115,eOut],[0.43,8,eIn],[0.5,8],[0.75,-20,sm]]},
  scrap:{name:'Разбор (монтировка)',tool:'crowbar',period:1.0,impact:0.38,hp:7,pry:[0.38,0.68],keys:[[0,-15],[0.3,-55,eOut],[0.38,12,eIn],[0.68,-4,sm],[1,-15,sm]]},
  fuel:{name:'Топливо (ключ)',tool:'wrench',period:0.9,impact:0.55,hp:6,keys:[[0,-35],[0.55,25,sm],[0.62,25],[0.9,-35,sm]]},
  box:{name:'Обыск (руками)',tool:null,period:0.9,impact:0.5,hp:5},
  build:{name:'Стройка и ремонт (молоток)',tool:'hammer',period:0.5,impact:0.27,hp:8,keys:[[0,-20],[0.22,-85,eOut],[0.27,5,eIn],[0.31,5],[0.5,-20,sm]]},
};
function keyAngle(keys,t){for(let i=1;i<keys.length;i++){const [t1,a1,e]=keys[i],[t0,a0]=keys[i-1];if(t<=t1){const k=t1>t0?(e||(x=>x))((t-t0)/(t1-t0)):1;return a0+(a1-a0)*k;}}return keys[keys.length-1][1];}
function workSetup(){
  clearScene();const s=tabState,j=JOBS[s.job];s.hp=j.hp;s.c=0;s.kick=0;s.done=-1;s.planks=null;
  s.w=makePawn({kind:'hero',look:'hero',x:-0.72,y:0.22,gear:j.tool});
  if(s.job==='tree'){const t=P.tree;s.stump=makeProp({img:P.stump,x:0.08,y:0.05,pivotTop:-0.62,sortBias:-0.01});s.stump.alpha=0;
    s.t=makeProp({img:t,x:0.08,y:0.05,pivotTop:-t.h*(1-t.pivotY)});s.contact=[-0.02,0.12,0.25];s.fallT=-1;}
  else if(s.job==='scrap'){s.t=makeProp({img:P.car,x:0.78,y:0.0});s.t.pivot=[0,0];s.contact=[-0.15,0.12,0.25];}
  else if(s.job==='fuel'){s.t=makeProp({img:P.barrel,x:0.42,y:-0.05});s.t.pivot=[0,0.4];s.contact=[0.02,0.1,0.3];}
  else if(s.job==='box'){s.t=makeProp({img:P.box,x:0.45,y:0.02});s.contact=[0.2,0.05,0.35];}
  else{s.t=makeProp({x:0.5,y:0.45});s.planks=mk('g',{},s.t.inner);s.contact=[0.02,0.2,0.4];drawFrame();}
  if(j.tool)s.w.gearAngle=j.keys[0][1];
}
function drawFrame(){const s=tabState,g=s.planks,j=JOBS.build,k=1-s.hp/j.hp;g.innerHTML='';
  // build site: posts first, then boards fill the wall from the bottom up
  mk('rect',{x:-0.5,y:-2,width:1,height:2,fill:'none',stroke:'#8d6640','stroke-width':0.03,'stroke-dasharray':'0.08 0.06'},g);
  for(const x of [-0.42,0.34])mk('rect',{x,y:-2,width:0.08,height:2,fill:'#9c7146',stroke:'#1b1d1f','stroke-width':0.025},g);
  const rows=Math.round(k*6);for(let i=0;i<rows;i++)mk('rect',{x:-0.5,y:-0.33*(i+1),width:1,height:0.33,fill:i===0?'#6e4b2c':'#b48655',stroke:'#1b1d1f','stroke-width':0.025},g);}
function workStep(dt){
  const s=tabState,j=JOBS[s.job],w=s.w;
  s.kick=Math.max(0,s.kick-dt*6);
  if(s.done>=0){s.done+=dt;w.lean*=0.9;w.off.x*=0.9;w.head.y*=0.9;if(j.tool)w.gearAngle+=(j.keys[0][1]-w.gearAngle)*Math.min(1,dt*8);treeFall(dt);
    if(s.done>(s.job==='tree'?3.8:2.2)){if(s.t.alpha>0&&s.job!=='tree')s.t.alpha-=dt*3;}
    if(s.done>(s.job==='tree'?4.2:2.6)){workSetup();s.t.alpha=0;s.fadeIn=0.5;}return;}
  if(s.fadeIn>0){s.fadeIn-=dt;s.t.alpha=1-clamp01(s.fadeIn/0.5);}
  const prev=s.c;s.c+=dt;if(s.c>=j.period)s.c-=j.period;const c=s.c;
  if(j.tool){const a=keyAngle(j.keys,c),rest=j.keys[0][1];w.gearAngle=a;w.lean=0.03*(a-rest)+4*s.kick;w.off.x=0.04*s.kick;w.head.y=0;}
  else{const ph=c/j.period*Math.PI*2;w.lean=6+3*Math.sin(ph);w.off.x=0.05+0.02*Math.sin(ph);w.head.y=0.02+0.015*Math.sin(ph*2);}
  if(j.pry&&c>=j.pry[0]&&c<j.pry[1]&&Math.random()<dt*20)hitShake(s.t,0.012);
  if(prev<j.impact&&c>=j.impact)workHit();
}
function workHit(){
  const s=tabState,[cx,cy,cz]=s.contact,t=s.t;s.kick=1;s.hp--;
  switch(s.job){
    case 'tree':t.swayV+=s.hp>0?28:12;chips(cx,cy,cz,[-1,0],5,'#c99a62');dust(cx,cy,cz,{size:0.15,op:0.35,color:'#fff'});
      for(let i=0;i<8;i++)bit('snow',t.x+rnd(-0.55,0.55),t.y+rnd(-0.05,0.08),rnd(1.3,3.2),rnd(-0.15,0.15),0,0,{r:rnd(0.02,0.04)});
      if(s.hp<=0){s.done=0;s.fallT=0;s.stump.alpha=1;}break;
    case 'scrap':hitShake(t,0.025);sparks(cx,cy,cz,[-1,0],8);flakes(cx,cy,cz,[-1,0],2);if(s.hp<=0)s.done=0;break;
    case 'fuel':t.swayV+=10;bit('drip',cx+0.05,cy,0.18,rnd(-0.1,0.05),rnd(-0.05,0.05),0.1);if(s.hp<=0)s.done=0;break;
    case 'box':hitShake(t,0.012);bit('item',t.x+rnd(-0.1,0.1),t.y-0.05,0.35,rnd(-0.7,-0.35),rnd(-0.1,0.15),rnd(1.1,1.5),{item:['can','cloth','paper'][Math.floor(Math.random()*3)]});if(s.hp<=0)s.done=0;break;
    case 'build':hitShake(t,0.015);dust(cx,cy,cz,{size:0.16,op:0.4});chips(cx,cy,cz,[-1,0],2,'#c99a62');drawFrame();if(s.hp<=0)s.done=0;break;
  }
  showStatus();
}
function treeFall(dt){
  const s=tabState;if(s.job!=='tree'||s.fallT<0)return;const t=s.t,prev=s.fallT;s.fallT+=dt;const D=0.9,f=s.fallT;
  // falls away from the worker, accelerating; a small bounce on landing, then fades and leaves the stump
  t.sway*=0.8;
  if(f<D)t.rot=90*Math.pow(f/D,2.2);else if(f<D+0.25)t.rot=90-4*Math.sin(Math.PI*(f-D)/0.25);else t.rot=90;
  if(prev<D&&f>=D){for(let i=0;i<9;i++){const d=0.4+i*0.38;dust(t.x+d,t.y+rnd(-0.15,0.1),0,{size:0.35,op:0.6,color:'#fff'});}
    for(let i=0;i<10;i++)bit('snow',t.x+rnd(0.5,3.4),t.y+rnd(-0.1,0.1),rnd(0.05,0.3),rnd(-0.3,0.3),rnd(-0.2,0.2),rnd(0.3,0.8));}
  if(f>2)t.alpha=1-clamp01((f-2)/0.8);
}

// ---------- page ----------
const TABS={strike:{name:'Удар зомби',view:[-3.6,-2.0,6.4,3.6],setup:strikeSetup,step:strikeStep,
    notes:['Замах 0,2 с: зомби откидывается назад, затем выпад к цели. Урон приходит на пике выпада, по тому же таймеру, что сейчас.','У толстого и громилы замах дольше, а выпад длиннее.','Цель вздрагивает: человек получает толчок, вспышку и кровь, деревянная стена и дверь сыплют щепки, металл искрит.','Кнопка «Заново» запускает подход заново.']},
  hits:{name:'Попадания и смерть',view:[-4.2,-2.2,8.2,3.9],setup:hitsSetup,step:hitsStep,render:hitsRender,
    notes:['Щелчок по полю стреляет из выбранного оружия, граната летит в точку щелчка.','Попадание: толчок по направлению пули, белая вспышка тела 0,08 с, кровь на снегу.','Смерть: падение за 0,35 с от стрелка, тело проезжает 0,25 клетки, от дробовика и снайперки 0,55, от взрыва 0,8, в конце небольшой отскок.','Трупы лежат 5 с (в игре 10) и гаснут. Союзник падает так же и поднимается тем же движением наоборот.']},
  work:{name:'Работа',view:[-2.2,-4.3,6.6,5.0],setup:workSetup,step:workStep,
    notes:['Оружие убирается, в руках инструмент: топор, монтировка, ключ или молоток. Ящики обыскивают руками.','Цикл: замах, удар, возврат. На ударе корпус подаётся вперёд.','Дерево качается и сыплет снег с веток, последний удар роняет его от рабочего, остаётся пень.','Лом искрит и дрожит, бочка покачивается и капает, из ящика вылетают находки, стройка растёт по доскам.']}};
function opts(){
  const box=$('opts');box.innerHTML='';const s=tabState;
  const group=(items,key,fn)=>{for(const k in items){const b=document.createElement('button');b.textContent=items[k].name||items[k];b.classList.toggle('on',s[key]===k);
    b.onclick=()=>{s[key]=k;fn();opts();};box.appendChild(b);}};
  const sep=()=>{const d=document.createElement('span');d.style.width='14px';box.appendChild(d);};
  const btn=(text,fn)=>{const b=document.createElement('button');b.textContent=text;b.onclick=fn;box.appendChild(b);};
  if(tab==='strike'){group(TARGETS,'target',strikeSetup);sep();group(ZTYPES,'ztype',strikeSetup);sep();btn('Заново',strikeSetup);}
  if(tab==='hits'){group(GUNS,'gun',()=>setGear(tabState.shooter,GUNS[tabState.gun].gun));sep();
    btn('Ранить союзника',()=>{const a=tabState.ally;if(!a.fall){blood(a.x,a.y,0.45,[-1,0],5);fall(a,[-1,0.15],0);}});btn('Реанимировать',()=>getUp(tabState.ally));}
  if(tab==='work')group(JOBS,'job',workSetup);
}
function showStatus(){const s=tabState;let t='';
  if(tab==='strike')t='Ударов: '+(s.hits||0);
  if(tab==='hits')t='Щелчок по полю: выстрел';
  if(tab==='work')t=s.done>=0?'Готово, источник сейчас вернётся':'Осталось ударов: '+s.hp;
  $('status').textContent=t;}
function setTab(k){tab=k;
  tabState=Object.assign({target:'wood',ztype:'male',gun:'rifle',job:'tree'},tabState&&{target:tabState.target,ztype:tabState.ztype,gun:tabState.gun,job:tabState.job});
  for(const b of $('tabs').children)b.classList.toggle('on',b.dataset.k===k);
  const v=TABS[k].view;for(const id of ['big','mini'])$(id).setAttribute('viewBox',v.join(' '));$('mini').style.width=(v[2]*42)+'px';
  $('notes').innerHTML='';for(const n of TABS[k].notes){const li=document.createElement('li');li.textContent=n;$('notes').appendChild(li);}
  TABS[k].setup();opts();showStatus();}
for(const k in TABS){const b=document.createElement('button');b.textContent=TABS[k].name;b.dataset.k=k;b.onclick=()=>setTab(k);$('tabs').appendChild(b);}

let last=0;
function tick(t){const real=last?Math.min(0.05,(t-last)/1000):0;last=t;const dt=slow?real/4:real;
  TABS[tab].step(dt);for(const e of ents)(e.kind==='prop'?stepProp:stepPawn)(e,dt);stepBits(dt);
  for(const e of ents)(e.kind==='prop'?renderProp:renderPawn)(e);renderBits();if(TABS[tab].render)TABS[tab].render();
  sortWorld();requestAnimationFrame(tick);}
$('stage').addEventListener('pointerdown',e=>{if(tab!=='hits')return;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform($('big').getScreenCTM().inverse());shoot(p.x,p.y);});
$('stage').addEventListener('pointermove',e=>{if(tab!=='hits')return;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform($('big').getScreenCTM().inverse());
  const sh=tabState.shooter;tabState.aim=Math.atan2(p.y-(sh.y+HAND[1]),p.x-(sh.x+HAND[0]));});
$('slow').onchange=e=>{slow=e.target.checked;};
setTab('strike');requestAnimationFrame(tick);
</script></body></html>`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'anim_work_sample.html'), html);
console.log('anim_work_sample.html written');
