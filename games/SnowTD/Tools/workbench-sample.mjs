// Sample of the stage 11 workbench window: research tree (4 branches, blueprints) and crafting with a queue.
// Work runs only while someone stands at the bench (nobody / hero holding F / mechanic ×1.5).
// Output is a standalone page for review; nothing is imported into Unity.
//   node Tools/workbench-sample.mjs  ->  Tools/out/workbench_sample.html
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out');

// Research nodes: branch column, row, parent, cost, seconds of work, blueprint needed, what it opens.
const NODES = [
  { id: 'metal', b: 0, r: 0, name: 'Металлическая стена', cost: { comp: 5, scrap: 30 }, t: 60, opens: 'Постройка: металлическая стена (900 прочности)' },
  { id: 'wire', b: 0, r: 1, p: 'metal', name: 'Колючая проволока', cost: { scrap: 20 }, t: 45, opens: 'Постройка: колючая проволока (замедляет зомби)' },
  { id: 'bear', b: 0, r: 2, p: 'wire', name: 'Капкан', cost: { scrap: 25, comp: 2 }, t: 60, opens: 'Постройка: капкан' },
  { id: 'gen', b: 0, r: 3, p: 'metal', name: 'Генератор', cost: { comp: 10, scrap: 30, fuel: 10 }, t: 120, opens: 'Постройка: генератор (питание в радиусе 9)' },
  { id: 'spot', b: 0, r: 4, p: 'gen', name: 'Прожектор', cost: { comp: 8 }, t: 90, opens: 'Турель: прожектор (слепит и замедляет)' },
  { id: 'heat', b: 0, r: 5, p: 'gen', name: 'Обогреватель', cost: { comp: 6, fuel: 10 }, t: 90, opens: 'Постройка: обогреватель' },
  { id: 'tshot', b: 1, r: 0, name: 'Дробовая турель', cost: { comp: 8, scrap: 40 }, t: 120, opens: 'Турель: дробовая' },
  { id: 'tsnip', b: 1, r: 1, p: 'tshot', bp: true, name: 'Снайперская турель', cost: { comp: 15, scrap: 30 }, t: 180, opens: 'Турель: снайперская' },
  { id: 'tflame', b: 1, r: 2, p: 'tshot', bp: true, name: 'Огнемёт', cost: { comp: 12, fuel: 20 }, t: 180, opens: 'Турель: огнемёт' },
  { id: 'tmort', b: 1, r: 3, p: 'tsnip', bp: true, name: 'Миномёт', cost: { comp: 20, powder: 10 }, t: 240, opens: 'Турель: миномёт' },
  { id: 'tat', b: 1, r: 4, p: 'tmort', bp: true, name: 'Противотанковая', cost: { comp: 25, scrap: 40 }, t: 240, opens: 'Турель: ПТ (против громил и танков)' },
  { id: 'molot', b: 2, r: 0, name: 'Коктейль', cost: { fuel: 5 }, t: 45, opens: 'Рецепт: коктейль Молотова' },
  { id: 'gren', b: 2, r: 1, p: 'molot', name: 'Граната', cost: { powder: 5, comp: 3 }, t: 90, opens: 'Рецепт: граната' },
  { id: 'press', b: 2, r: 2, name: 'Пресс для патронов', cost: { comp: 6 }, t: 90, opens: 'Патроны крафтятся вдвое быстрее' },
  { id: 'med', b: 2, r: 3, name: 'Аптечный набор', cost: { comp: 3 }, t: 60, opens: 'Рецепт: медикаменты' },
  { id: 'store', b: 3, r: 0, name: 'Большой склад', cost: { wood: 60, scrap: 20 }, t: 90, opens: 'Склад 3×3, караван берёт +20%' },
  { id: 'bench2', b: 3, r: 1, p: 'store', name: 'Верстак 2', cost: { comp: 10, scrap: 30 }, t: 150, opens: 'Исследования и крафт ×1,5' },
];
const BRANCHES = ['Укрепления', 'Турели', 'Снаряжение', 'Лагерь'];
const RECIPES = [
  { id: 'ammo', name: 'Патроны', in: { powder: 1, scrap: 1 }, out: ['ammo', 20], t: 10 },
  { id: 'comp', name: 'Компоненты', in: { scrap: 4 }, out: ['comp', 1], t: 15 },
  { id: 'medkit', name: 'Медикаменты', need: 'med', in: { fuel: 1, comp: 1 }, out: ['medicine', 2], t: 20 },
  { id: 'molotov', name: 'Коктейль', need: 'molot', in: { fuel: 1, scrap: 1 }, out: ['molotov', 1], t: 12 },
  { id: 'grenade', name: 'Граната', need: 'gren', in: { powder: 2, scrap: 1, comp: 1 }, out: ['grenade', 1], t: 25 },
];
const RES = { wood: 'Дерево', scrap: 'Лом', fuel: 'Топливо', comp: 'Компон.', powder: 'Порох', ammo: 'Патроны', medicine: 'Медикаменты', molotov: 'Коктейли', grenade: 'Гранаты' };
const START = { wood: 140, scrap: 120, fuel: 30, comp: 18, powder: 12, ammo: 160, medicine: 4, molotov: 0, grenade: 0 };

const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Окно верстака</title>
<style>
:root{--bg:#cdd6dc;--panel:rgba(26,32,40,.96);--card:#222a34;--card2:#2c3846;--ink:#e8eef2;--muted:#8c9ba8;--soft:#aab9c4;--accent:#ffb24d;--blue:#3e5f7a;--green:#5fa86b;--red:#c8453b;--line:#3a4654}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);background-image:radial-gradient(#bfc9d0 1px,transparent 1px);background-size:16px 16px;color:var(--ink);font:14px/1.4 "Segoe UI",Arial,sans-serif}
main{max-width:1180px;margin:0 auto;padding:16px}
.note{color:#33414d;margin:0 0 10px;font-size:14px}
.sim{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:10px;color:#33414d}
.sim button{background:#fff;color:#1b242c;border:1px solid #9fb0bc}
.sim button.on{background:var(--blue);color:#fff;border-color:var(--blue)}
.win{background:var(--panel);border-radius:8px;box-shadow:0 10px 40px rgba(0,0,0,.35);padding:14px 16px;min-height:560px}
.head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.title{font-size:20px;font-weight:700}
.worker{font-size:13px;color:var(--soft)}.worker b{color:var(--ink)}.worker.idle{color:var(--accent)}
.res{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
.res span{background:var(--card);border-radius:4px;padding:2px 8px;font-size:13px;color:var(--soft)}.res b{color:var(--ink);font-variant-numeric:tabular-nums}
.res span.flash{background:#4a3b22}
button{font:inherit;font-size:13px;border:0;border-radius:4px;padding:5px 10px;background:var(--card2);color:var(--ink);cursor:pointer}
button:hover{background:var(--blue)}button:disabled{opacity:.45;cursor:default;background:var(--card2)}
.tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);margin-bottom:12px}
.tabs button{border-radius:4px 4px 0 0;background:transparent;color:var(--soft);padding:6px 14px;font-size:14px}
.tabs button.on{background:var(--card);color:var(--ink);font-weight:600}
.cur{background:var(--card);border-radius:6px;padding:8px 10px;margin-bottom:12px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.cur .lbl{min-width:220px}.cur .lbl small{display:block;color:var(--muted)}
.bar{flex:1;min-width:160px;height:8px;background:#151b22;border-radius:4px;overflow:hidden}.bar i{display:block;height:100%;background:var(--accent);width:0}
.bar.paused i{background:#6c7a86}
.cols{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:14px}
@media (max-width:900px){.cols{grid-template-columns:1fr}}
.tree{position:relative;overflow-x:auto}
.treein{position:relative;min-width:600px}
.branchhead{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:6px}
.branchhead div{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.05em}
.grid{position:relative;display:grid;grid-template-columns:repeat(4,1fr);grid-auto-rows:56px;row-gap:10px;column-gap:10px}
svg.links{position:absolute;inset:0;pointer-events:none;overflow:visible}
.node{position:relative;z-index:1;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:6px 8px;cursor:pointer;display:flex;flex-direction:column;justify-content:center}
.node .n{font-size:13px;font-weight:600}.node .s{font-size:11px;color:var(--muted)}
.node.done{border-color:#3f6e48;background:#24352a}.node.done .s{color:#8fcf99}
.node.avail{border-color:#5d7286}.node.locked{opacity:.5}
.node.nobp .s{color:#d98a7f}
.node.active{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent) inset}
.node.sel{outline:2px solid #7fb0d8;outline-offset:1px}
.detail{background:var(--card);border-radius:6px;padding:12px}
.detail h3{margin:0 0 4px;font-size:16px}.detail p{margin:0 0 8px;color:var(--soft);font-size:13px}
.cost{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0 10px}.cost span{background:#151b22;border-radius:4px;padding:1px 7px;font-size:12px}.cost span.short{color:#ff8a7a}
.req{font-size:12px;margin-bottom:8px}.req.bad{color:#ff8a7a}.req.ok{color:#8fcf99}
.detail button.go{background:var(--accent);color:#1b1d1f;font-weight:700;width:100%}.detail button.go:disabled{background:var(--card2);color:var(--muted)}
.recipes{display:flex;flex-direction:column;gap:6px}
.rec{background:var(--card);border-radius:6px;padding:8px 10px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center}
.rec .n{font-weight:600}.rec .io{font-size:12px;color:var(--soft)}.rec .io b{color:var(--ink)}
.rec.locked{opacity:.5}.rec .lock{font-size:12px;color:#d98a7f}
.rec .btns{display:flex;gap:4px}
.queue{background:var(--card);border-radius:6px;padding:10px}
.queue h3{margin:0 0 8px;font-size:15px}
.qi{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:4px 0;border-bottom:1px solid var(--line);font-size:13px}
.qi:last-child{border-bottom:0}.qi .bar{max-width:90px;height:6px}
.qi button{padding:2px 7px;font-size:12px}
.empty{color:var(--muted);font-size:13px}
.legend{display:flex;flex-wrap:wrap;gap:12px;margin-top:10px;font-size:12px;color:var(--muted)}
.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:#24352a;color:#cfeccf;padding:8px 14px;border-radius:6px;opacity:0;transition:opacity .3s;font-size:14px}
.toast.show{opacity:1}
</style></head><body><main>
<p class="note">Пример окна верстака (этап 11). Работа идёт, только пока у верстака кто-то стоит. Ниже переключатели примера: кто работает и ускорение времени. Чертежи появятся в 11б и 11в; здесь их можно «найти» кнопкой.</p>
<div class="sim">У верстака:
 <button data-w="0">никого</button><button data-w="1" class="on">герой (F)</button><button data-w="1.5">механик ×1,5</button>
 <span style="width:12px"></span>Время: <button data-s="1" class="on">×1</button><button data-s="10">×10</button><button data-s="40">×40</button>
 <span style="width:12px"></span><button id="findbp">Найти чертёж</button><span id="bpinfo"></span></div>
<div class="win">
 <div class="head"><div class="title">Верстак</div><div class="worker" id="worker"></div></div>
 <div class="res" id="res"></div>
 <div class="tabs"><button data-tab="tree" class="on">Исследования</button><button data-tab="craft">Крафт</button></div>
 <div id="tab-tree">
  <div class="cur" id="cur"></div>
  <div class="cols"><div class="tree"><div class="treein"><div class="branchhead" id="bh"></div><div class="grid" id="grid"><svg class="links" id="links"></svg></div></div>
   <div class="legend"><span><i style="background:#3f6e48"></i>исследовано</span><span><i style="background:#5d7286"></i>можно начать</span><span><i style="background:#3a4654"></i>сначала предыдущее</span><span><i style="background:#d98a7f"></i>нужен чертёж</span></div></div>
   <div class="detail" id="detail"></div></div>
 </div>
 <div id="tab-craft" hidden>
  <div class="cols"><div class="recipes" id="recipes"></div><div class="queue"><h3>Очередь</h3><div id="queue"></div><div class="cur" style="margin:10px 0 0;padding:6px 8px" id="qstate"></div></div></div>
 </div>
</div>
<div class="toast" id="toast"></div>
</main>
<script>
const NODES=${JSON.stringify(NODES)},BR=${JSON.stringify(BRANCHES)},REC=${JSON.stringify(RECIPES)},RES=${JSON.stringify(RES)};
const res=${JSON.stringify(START)};
const $=id=>document.getElementById(id);
const done=new Set(),bps=new Set();let sel='metal',active=null,progress=0,worker=1,speed=1,queue=[],tab='tree';
const byId=Object.fromEntries(NODES.map(n=>[n.id,n]));
const fmtT=s=>{s=Math.max(0,Math.ceil(s));return s>=60?Math.floor(s/60)+' мин '+String(s%60).padStart(2,'0')+' с':s+' с';};
const costTxt=c=>Object.entries(c).map(([k,v])=>RES[k]+' '+v).join(', ');
const afford=c=>Object.entries(c).every(([k,v])=>res[k]>=v);
const pay=(c,sign)=>{for(const[k,v]of Object.entries(c)){res[k]-=v*sign;flash(k);}};
function state(n){if(done.has(n.id))return'done';if(n.p&&!done.has(n.p))return'locked';if(n.bp&&!bps.has(n.id))return'nobp';return'avail';}
function toast(t){const e=$('toast');e.textContent=t;e.classList.add('show');clearTimeout(toast.h);toast.h=setTimeout(()=>e.classList.remove('show'),2200);}
const flashing={};function flash(k){flashing[k]=0.6;}
function drawRes(){$('res').innerHTML=Object.keys(RES).map(k=>'<span'+(flashing[k]>0?' class="flash"':'')+'>'+RES[k]+' <b>'+res[k]+'</b></span>').join('');}
function drawWorker(){const w=$('worker');w.className='worker'+(worker?'':' idle');
  w.innerHTML=worker===0?'У верстака никого: работа стоит. Пошлите союзника (приказ «Мастерская») или встаньте сами (F).':worker>1?'Работает: <b>Сергей Котов</b>, механик, ×1,5':'Работает: <b>герой</b> (F удерж.)';}
function drawTree(){
  $('bh').innerHTML=BR.map(b=>'<div>'+b+'</div>').join('');
  const g=$('grid');g.querySelectorAll('.node').forEach(e=>e.remove());
  for(const n of NODES){const st=state(n),e=document.createElement('div');
    e.className='node '+st+(active===n.id?' active':'')+(sel===n.id?' sel':'');e.style.gridColumn=n.b+1;e.style.gridRow=n.r+1;e.dataset.id=n.id;
    const sub=st==='done'?'✓ исследовано':active===n.id?'идёт: '+Math.floor(progress/n.t*100)+'%':st==='nobp'?'нужен чертёж':st==='locked'?'после: '+byId[n.p].name:fmtT(n.t)+' · '+costTxt(n.cost);
    e.innerHTML='<div class="n">'+(n.bp?'📜 ':'')+n.name+'</div><div class="s">'+sub+'</div>';e.onclick=()=>{sel=n.id;render();};g.appendChild(e);}
  requestAnimationFrame(drawLinks);}
function drawLinks(){const g=$('grid'),svg=$('links'),r0=g.getBoundingClientRect();let h='';
  for(const n of NODES){if(!n.p)continue;const a=g.querySelector('[data-id="'+n.p+'"]').getBoundingClientRect(),b=g.querySelector('[data-id="'+n.id+'"]').getBoundingClientRect();
    const x1=a.left-r0.left+14,y1=a.bottom-r0.top,x2=b.left-r0.left+14,y2=b.top-r0.top+b.height/2,ok=done.has(n.p);
    h+='<path d="M'+x1+' '+y1+' V'+y2+' H'+(b.left-r0.left)+'" fill="none" stroke="'+(ok?'#5fa86b':'#4a5866')+'" stroke-width="2"/>';
    if(x2!==x1)0;}
  svg.innerHTML=h;}
function drawDetail(){const n=byId[sel],st=state(n),d=$('detail');
  let req='';if(n.p)req+='<div class="req '+(done.has(n.p)?'ok':'bad')+'">'+(done.has(n.p)?'✓ ':'✗ ')+'Сначала: '+byId[n.p].name+'</div>';
  if(n.bp)req+='<div class="req '+(bps.has(n.id)?'ok':'bad')+'">'+(bps.has(n.id)?'✓ Чертёж найден':'✗ Нужен чертёж: тайники, запертые склады, награды за спасённых')+'</div>';
  const cost='<div class="cost">'+Object.entries(n.cost).map(([k,v])=>'<span'+(res[k]<v?' class="short"':'')+'>'+RES[k]+' '+v+'</span>').join('')+'<span>⏱ '+fmtT(n.t)+' работы</span></div>';
  let btn;if(st==='done')btn='<button class="go" disabled>Исследовано</button>';
  else if(active===n.id)btn='<button class="go" id="cancel">Отменить (вернуть ресурсы)</button>';
  else if(active)btn='<button class="go" disabled>Верстак занят: '+byId[active].name+'</button>';
  else if(st!=='avail')btn='<button class="go" disabled>Недоступно</button>';
  else btn='<button class="go" id="start"'+(afford(n.cost)?'':' disabled')+'>'+(afford(n.cost)?'Исследовать':'Не хватает ресурсов')+'</button>';
  d.innerHTML='<h3>'+n.name+'</h3><p>'+n.opens+'</p>'+req+cost+btn+'<p style="margin-top:10px;font-size:12px">Ресурсы списываются при старте. Открытое остаётся на весь путь до Северска.</p>';
  const s=$('start');if(s)s.onclick=()=>{pay(n.cost,1);active=n.id;progress=0;render();};
  const c=$('cancel');if(c)c.onclick=()=>{pay(n.cost,-1);active=null;progress=0;render();};}
function drawCur(){const c=$('cur');
  if(!active){c.innerHTML='<div class="lbl">Исследование не выбрано<small>Выберите узел дерева справа и нажмите «Исследовать»</small></div>';return;}
  const n=byId[active],left=(n.t-progress)/Math.max(worker,1e-9);
  c.innerHTML='<div class="lbl">'+n.name+'<small>'+(worker?'осталось '+fmtT(left):'пауза: у верстака никого')+'</small></div><div class="bar'+(worker?'':' paused')+'"><i style="width:'+(progress/n.t*100).toFixed(1)+'%"></i></div>';}
function recipeTime(r){return r.id==='ammo'&&done.has('press')?r.t/2:r.t;}
function drawCraft(){
  $('recipes').innerHTML=REC.map(r=>{const lock=r.need&&!done.has(r.need);
    const io=Object.entries(r.in).map(([k,v])=>RES[k]+' <b>'+v+'</b>').join(' + ')+' → '+RES[r.out[0]]+' <b>'+r.out[1]+'</b> · '+recipeTime(r)+' с';
    return '<div class="rec'+(lock?' locked':'')+'"><div><div class="n">'+r.name+'</div><div class="io">'+io+'</div>'+(lock?'<div class="lock">Нужно исследование: '+byId[r.need].name+'</div>':'')+'</div>'+
      '<div class="btns"><button data-add="'+r.id+'" data-n="1"'+(lock||!afford(r.in)?' disabled':'')+'>+1</button><button data-add="'+r.id+'" data-n="5"'+(lock?' disabled':'')+'>+5</button></div></div>';}).join('');
  $('recipes').querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>{const r=REC.find(x=>x.id===b.dataset.add);let n=+b.dataset.n,added=0;
    while(n-->0&&afford(r.in)){pay(r.in,1);queue.push({r,p:0});added++;}if(!added)toast('Не хватает ресурсов');render();});
  $('queue').innerHTML=queue.length?queue.map((q,i)=>'<div class="qi"><span>'+q.r.name+' → '+q.r.out[1]+'</span>'+(i===0?'<div class="bar'+(worker?'':' paused')+'"><i style="width:'+(q.p/recipeTime(q.r)*100).toFixed(1)+'%"></i></div>':'<span class="empty">ждёт</span>')+'<button data-x="'+i+'">✕</button></div>').join(''):'<div class="empty">Пусто. Ресурсы списываются при добавлении, отмена возвращает их.</div>';
  $('queue').querySelectorAll('[data-x]').forEach(b=>b.onclick=()=>{const q=queue.splice(+b.dataset.x,1)[0];pay(q.r.in,-1);render();});
  $('qstate').innerHTML=active?'<span class="empty">Пока идёт исследование «'+byId[active].name+'», крафт ждёт: верстак делает одно дело.</span>':worker?'<span class="empty">Крафт идёт по очереди.</span>':'<span class="empty">Пауза: у верстака никого.</span>';}
function render(){drawRes();drawWorker();if(tab==='tree'){drawTree();drawDetail();drawCur();}else drawCraft();}
let last=0,acc=0;
function tick(t){const dt=last?Math.min(0.1,(t-last)/1000)*speed:0;last=t;acc+=dt;
  for(const k in flashing)flashing[k]-=dt/speed;
  if(worker){if(active){progress+=dt*worker;const n=byId[active];if(progress>=n.t){done.add(active);toast('Исследовано: '+n.name+'. '+n.opens);active=null;progress=0;render();}}
    else if(queue.length){const q=queue[0];q.p+=dt*worker;if(q.p>=recipeTime(q.r)){res[q.r.out[0]]+=q.r.out[1];flash(q.r.out[0]);queue.shift();toast('Готово: '+q.r.name+' +'+q.r.out[1]);render();}}}
  if(acc>0.25){acc=0;if(tab==='tree'){drawCur();const a=active&&document.querySelector('.node.active .s');if(a)a.textContent='идёт: '+Math.floor(progress/byId[active].t*100)+'%';}else drawCraft();drawRes();}
  requestAnimationFrame(tick);}
document.querySelectorAll('[data-w]').forEach(b=>b.onclick=()=>{worker=+b.dataset.w;document.querySelectorAll('[data-w]').forEach(x=>x.classList.toggle('on',x===b));render();});
document.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{speed=+b.dataset.s;document.querySelectorAll('[data-s]').forEach(x=>x.classList.toggle('on',x===b));});
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('on',x===b));
  $('tab-tree').hidden=tab!=='tree';$('tab-craft').hidden=tab!=='craft';render();});
$('findbp').onclick=()=>{const left=NODES.filter(n=>n.bp&&!bps.has(n.id));if(!left.length){toast('Все чертежи уже найдены');return;}
  const n=left[0];bps.add(n.id);toast('Найден чертёж: '+n.name);$('bpinfo').textContent='чертежей: '+bps.size+' из 4';render();};
window.addEventListener('resize',()=>{if(tab==='tree')drawLinks();});
render();requestAnimationFrame(tick);
</script></body></html>`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'workbench_sample.html'), html);
console.log('workbench_sample.html written');
