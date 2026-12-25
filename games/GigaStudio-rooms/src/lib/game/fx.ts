// Эффекты выстрелов, попаданий, взрывов, огнемёта и лазера (превью: tank-preview/fx-widget.html).
// Мягкие спрайты кешируются по цвету; три прохода отрисовки: по земле, дым и обломки, свет (additive).

import { dabs, unseen } from "./scenekit";

type Kind = "glow" | "smoke" | "fb" | "flm" | "spk" | "emb" | "chk" | "cas" | "ring" | "fl" | "patch" | "arc" | "shard" | "line" | "hex" | "plus" | "twinkle" | "label" | "bub" | "bolt" | "ray";

interface P {
  k: Kind; 
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  s: number;
  gs: number;
  drag: number;
  a: number;
  c: string;
  delay: number;
  wind: boolean;
  ground: boolean;
  turb: boolean;
  // обломки и гильзы с высотой
  z: number;
  vz: number;
  rot: number;
  vr: number;
  burn: boolean;
  tt: number;
  shell: boolean;
  // вспышка
  type: "cannon" | "fan" | "mg" | "star";
  ang: number;
  sc: number;
  j1: number;
  j2: number;
  w: number;
  ph: number;
  cyan: boolean;
  x2: number;
  y2: number;
  text: string;
  pal: string[] | null; // своя палитра языка пламени (струя со стихией), иначе FLAME
}

interface Decal {
  x: number;
  y: number;
  r: number;
  type: "scorch" | "crater" | "soot" | "burn";
  v: number; // какой из готовых рисунков пятна
  age: number;
}

interface Fly {
  x: number;
  y: number;
  z: number;
  vz: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  landed: boolean;
  tt: number;
  life: number;
  r: number;
}

interface Wreck {
  x: number;
  y: number;
  t: number;
  fa: number;
  sa: number;
}

const TAU = Math.PI * 2;
const R = Math.random;
const rr = (a: number, b: number) => a + R() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const FIRE = ["#ffffff", "#fff3b8", "#ffd25e", "#ffa23a", "#ff7424", "#e0481a", "#9a3014"];
const SPK = ["#ffffff", "#fff2a8", "#ffcc4a", "#ff9a30", "#e05a1c"];
const FLAME = ["#fff6d8", "#ffe08a", "#ffc04a", "#ff9a30", "#ff6a1e", "#d8441a"];
// струя огнемёта со стихией: крио — ледяной выброс, кислота — едкое зелёное пламя
const FLAME_CRYO = ["#ffffff", "#eefaff", "#c8ecff", "#93d2ff", "#5ea9ec", "#3a74c4"];
const FLAME_ACID = ["#f6ffd8", "#e2ff8e", "#bdf25c", "#8fd63a", "#62b02a", "#3f7d1e"];
export type FlameTint = "fire" | "cryo" | "acid";
const TINT: Record<FlameTint, { pal: string[] | null; light: string; core: string; smoke: string; smokeA: number; shadow: string }> = {
  fire: { pal: null, light: "#ff7a1e", core: "#ff9a30", smoke: "#4d4a45", smokeA: 0.32, shadow: "#3f3c38" },
  cryo: { pal: FLAME_CRYO, light: "#7cc4ff", core: "#bfe6ff", smoke: "#e4f3ff", smokeA: 0.22, shadow: "#9fb8cc" },
  acid: { pal: FLAME_ACID, light: "#8fe03a", core: "#c8ff6a", smoke: "#4f5a34", smokeA: 0.3, shadow: "#3a4128" },
};
const LZ: [string, string][] = [["#ff2442", "#ff6a7a"], ["#ff3d2e", "#ff8a6a"], ["#ff6a1e", "#ffb05a"], ["#ffa040", "#ffd28a"], ["#ffd8a8", "#fff6e8"]];
const ramp = (arr: string[], u: number) => arr[clamp(Math.floor(u * arr.length), 0, arr.length - 1)];
const MAX_P = 1400;
const MAX_SMOKE = 80; // дым: большие полупрозрачные пятна, дороже всего остального в бою
const POOL_MAX = 2000; // предел пула мёртвых частиц
const TRAIL_STEP = 9; // шаг следа стихий по пути снаряда, px (раньше ~60 порций в секунду)

// кеш разбора hex: вызывается в горячем коде отрисовки на каждую частицу
const RGB_CACHE = new Map<string, [number, number, number]>();
function hexRgb(h: string): [number, number, number] {
  let v = RGB_CACHE.get(h);
  if (!v) {
    v = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    RGB_CACHE.set(h, v);
  }
  return v;
}
function rgba(h: string, a: number) {
  const [r, g, b] = hexRgb(h);
  return `rgba(${r},${g},${b},${a})`;
}

// настройки трассеров: длина хвоста, толщина, цвет (у enemy подставляется), радиус свечения, радиус головки
const TRACER_CFG: Record<"ap" | "he" | "mg" | "mgDim" | "pel" | "enemy", [number, number, string, number, number]> = {
  ap: [46, 3, "#ffb347", 12, 2.2],
  he: [40, 5, "#ff8a2a", 16, 3],
  mg: [58, 2, "#ffcf6a", 9, 1.6],
  mgDim: [18, 1.4, "#e0c080", 5, 1.1],
  pel: [16, 1.6, "#ffd27a", 6, 1.2],
  enemy: [34, 3, "#ffffff", 11, 2],
};

const dab = dabs(128, (x, c) => {
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, rgba(c, 1));
  gr.addColorStop(0.35, rgba(c, 0.72));
  gr.addColorStop(0.7, rgba(c, 0.22));
  gr.addColorStop(1, rgba(c, 0));
  x.fillStyle = gr;
  x.fillRect(0, 0, 128, 128);
});

// пятна на земле: рисуются один раз, дальше кладутся готовой картинкой
const MARKS = 5;
const MARK_R = 80; // радиус пятна на картинке
const MARK_C = 124; // её середина
const MARK = new Map<string, HTMLCanvasElement>();
function mark(type: Decal["type"], v: number): HTMLCanvasElement {
  const key = type + (type === "burn" ? 0 : v);
  let s = MARK.get(key);
  if (s) return s;
  s = document.createElement("canvas");
  s.width = s.height = MARK_C * 2;
  const g = s.getContext("2d")!;
  g.translate(MARK_C, MARK_C);
  const r = MARK_R;
  if (type === "burn") {
    g.fillStyle = "rgba(12,9,6,0.5)";
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
  } else {
    g.fillStyle = type === "crater" ? "rgba(18,14,9,0.5)" : "rgba(14,11,8,0.32)";
    g.beginPath();
    for (let i = 0; i < 14; i++) {
      const q = (i / 14) * TAU;
      const l = r * rr(0.72, 1.12);
      g.lineTo(Math.cos(q) * l, Math.sin(q) * l);
    }
    g.closePath();
    g.fill();
    if (type === "scorch") {
      for (let i = 0; i < 9; i++) {
        const q = rr(0, TAU);
        const l = r * rr(1.1, 1.45);
        const w = rr(0.07, 0.13);
        g.beginPath();
        g.moveTo(Math.cos(q - w) * r * 0.6, Math.sin(q - w) * r * 0.6);
        g.lineTo(Math.cos(q) * l, Math.sin(q) * l);
        g.lineTo(Math.cos(q + w) * r * 0.6, Math.sin(q + w) * r * 0.6);
        g.fill();
      }
      g.fillStyle = "rgba(5,4,3,0.35)";
      g.beginPath();
      g.arc(0, 0, r * 0.5, 0, TAU);
      g.fill();
    } else if (type === "crater") {
      g.strokeStyle = "rgba(140,118,84,0.25)";
      g.lineWidth = r * 0.25;
      g.beginPath();
      g.arc(0, 0, r * 1.08, 0, TAU);
      g.stroke();
    }
  }
  MARK.set(key, s);
  return s;
}

const BASE: P = {
  k: "glow", x: 0, y: 0, vx: 0, vy: 0, life: 1, max: 1, s: 1, gs: 0, drag: 0, a: 1, c: "#ffffff", delay: 0,
  wind: false, ground: false, turb: false, z: 0, vz: 0, rot: 0, vr: 0, burn: false, tt: 0, shell: false,
  type: "star", ang: 0, sc: 1, j1: 1, j2: 1, w: 1, ph: 0, cyan: false, x2: 0, y2: 0, text: "", pal: null,
};

export class Fx {
  private P: P[] = [];
  private pool: P[] = []; // свободные объекты частиц, чтобы не создавать ~35 полей на каждую
  private dummy: P = { ...BASE }; // заглушка, когда достигнут предел частиц
  private D: Decal[] = [];
  private flies: Fly[] = [];
  private wrecks: Wreck[] = [];
  private time = 0;
  private added = 0; // счётчик рождённых частиц: по нему находим только что добавленные
  // непрерывный лазер игрока: ломаная [x, y, ...] от дула (с рикошетом два отрезка);
  // движок перестраивает её каждый кадр, тик стрельбы задаёт фокус и искры
  // cols — цвета усилений в башне: окрашивают ореол и спирали луча
  laser: { pts: number[]; k: number; t: number; cols: string[] } | null = null;

  private free(p: P) {
    if (this.pool.length < POOL_MAX) this.pool.push(p);
  }

  reset() {
    for (const p of this.P) this.free(p);
    this.P = [];
    this.D = [];
    this.flies = [];
    this.wrecks = [];
    this.laser = null;
  }

  private add(o: Partial<P> & { k: Kind; x: number; y: number; life: number }): P {
    // на пределе новые частицы пропускаем (старые доживают свой срок), без O(n) shift
    if (this.P.length > MAX_P) return Object.assign(this.dummy, BASE, o);
    const p: P = this.pool.pop() ?? ({} as P);
    Object.assign(p, BASE, o);
    p.max = o.max ?? o.life;
    this.P.push(p);
    this.added++;
    return p;
  }

  scarred = false; // арена сама печатает на пол след большого взрыва
  private decal(x: number, y: number, r: number, type: Decal["type"]) {
    if (this.scarred && type === "scorch" && r >= 18) return;
    // рядом уже есть такая же: освежаем её, а не копим чёрное пятно
    // у подпалины лазера порог мал (~2 px), чтобы удержание луча на стене не забивало слоты
    const lim = type === "burn" ? 2 : 0;
    const near = this.D.find((d) => d.type === type && Math.hypot(d.x - x, d.y - y) < (lim || Math.max(d.r, r) * 0.7));
    if (near) {
      near.age = 0;
      if (r > near.r) near.r = r;
      return;
    }
    this.D.push({ x, y, r, type, v: Math.floor(R() * MARKS), age: 0 });
    if (this.D.length > 220) this.D.shift();
  }

  private sparks(x: number, y: number, a: number, spread: number, n: number, v0: number, v1: number, l0: number, l1: number, cyan = false) {
    for (let i = 0; i < n; i++) {
      const q = a + rr(-spread, spread);
      const v = rr(v0, v1);
      this.add({ k: "spk", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 5, life: rr(l0, l1), w: rr(1.1, 2), cyan });
    }
  }

  private smokes = 0; // сколько клубов было в прошлом кадре и добавлено в этом
  private smoke(x: number, y: number, vx: number, vy: number, s: number, gs: number, c: string, a: number, life: number, drag = 1.5, delay = 0) {
    if (this.smokes >= MAX_SMOKE) return;
    this.smokes++;
    this.add({ k: "smoke", x, y, vx, vy, s, gs, c, a, life, drag, delay, wind: true });
  }

  // вспышка выстрела: форма по орудию, свет на земле, дым из дульного тормоза; scale как у старой вспышки
  muzzle(x: number, y: number, a: number, scale: number, kind?: string) {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const sc = clamp(scale, 0.3, 3);
    if (kind === "mg" || (!kind && sc <= 0.65)) {
      this.add({ k: "fl", type: "mg", x, y, ang: a + rr(-0.4, 0.4), sc: sc * rr(1.4, 1.9), life: 0.045 });
      this.add({ k: "glow", x, y, s: 30 * sc * 1.6, c: "#ffc36a", a: 0.35, life: 0.06, ground: true });
      if (R() < 0.5) this.smoke(x, y, ca * rr(40, 90), sa * rr(40, 90), 3, 18, "#bdb9ad", 0.22, rr(0.5, 0.8), 3);
      this.sparks(x, y, a, 0.25, 1, 250, 420, 0.1, 0.16);
      return;
    }
    if (kind === "rocket" || kind === "mlrs") {
      this.add({ k: "fl", type: "star", x, y, ang: a, sc: 0.8 * sc, life: 0.06 });
      this.add({ k: "glow", x, y, s: 60 * sc, c: "#ffb35c", a: 0.4, life: 0.18, ground: true });
      for (let i = 0; i < 6; i++) {
        const q = a + Math.PI + rr(-0.55, 0.55);
        const v = rr(70, 200);
        this.smoke(x - ca * 30, y - sa * 30, Math.cos(q) * v, Math.sin(q) * v, rr(6, 9), rr(34, 48), "#a9a69c", 0.36, rr(1.1, 1.7), 2.6);
      }
      return;
    }
    if (kind === "rail") {
      // рельсотрон: короткая яркая бело-голубая вспышка и россыпь синих искр вперёд
      this.add({ k: "glow", x, y, s: 34 * sc, c: "#ffffff", a: 0.9, life: 0.06 });
      this.add({ k: "glow", x, y, s: 80 * sc, c: "#8fe3ff", a: 0.5, life: 0.16, ground: true });
      this.add({ k: "fl", type: "star", x, y, ang: a, sc: 0.9 * sc, life: 0.06 });
      this.add({ k: "ring", x, y, s: 26 * sc, life: 0.18, c: "#bff3ff", w: 3 });
      this.sparks(x, y, a, 0.35, 7, 260, 520, 0.12, 0.26, true);
      return;
    }
    const fan = kind === "shotgun";
    const big = sc >= 1.15;
    this.add({ k: "fl", type: fan ? "fan" : "cannon", x, y, ang: a, sc, j1: rr(0.85, 1.15), j2: rr(0.8, 1.2), life: 0.075 });
    this.add({ k: "glow", x, y, s: 70 * sc, c: "#ffb347", a: 0.42, life: 0.15, ground: true });
    this.add({ k: "glow", x: x + ca * 10 * sc, y: y + sa * 10 * sc, s: 26 * sc, c: "#ffffff", a: 0.8, life: 0.05 });
    const n = Math.round((fan ? 6 : 4) * Math.min(1.6, sc));
    for (let i = 0; i < n; i++) {
      const q = a + rr(-0.22, 0.22) * (fan ? 2 : 1);
      const v = rr(60, 180) * Math.sqrt(sc);
      this.smoke(x + ca * 6, y + sa * 6, Math.cos(q) * v, Math.sin(q) * v, rr(5, 8) * sc, rr(26, 40) * sc, "#bebaae", 0.32, rr(0.8, 1.3), 3.4);
    }
    if (!fan)
      for (const sd of [-1, 1]) {
        const q = a + sd * rr(1.2, 1.5);
        const v = rr(70, 140) * Math.sqrt(sc);
        this.smoke(x - ca * 2, y - sa * 2, Math.cos(q) * v, Math.sin(q) * v, rr(4, 6) * sc, rr(20, 30) * sc, "#c4c0b4", 0.28, rr(0.6, 1), 3.6);
      }
    this.sparks(x, y, a, fan ? 0.5 : 0.3, fan ? 9 : big ? 7 : 5, 260, 480, 0.1, 0.2);
  }

  // гильза вылетает вбок из башни и звякает по земле
  casing(x: number, y: number, a: number, sc: number, shell: boolean) {
    const px = -Math.sin(a);
    const py = Math.cos(a);
    const v = rr(70, 110);
    this.add({ k: "cas", x: x + px * 9, y: y + py * 9, vx: px * v - Math.cos(a) * rr(10, 40), vy: py * v - Math.sin(a) * rr(10, 40), z: 8, vz: rr(70, 110), rot: rr(0, TAU), vr: rr(14, 24) * (R() < 0.5 ? -1 : 1), s: sc, shell, life: 3.2 });
  }

  // попадание по броне: сноп искр к стрелку, капли металла, осколки, дымок; k — сила (1 бронебойный)
  armorHit(x: number, y: number, ain: number, k: number) {
    const back = ain + Math.PI;
    this.add({ k: "glow", x, y, s: 30 * k + 10, c: "#ffffff", a: 0.9, life: 0.05 });
    this.add({ k: "glow", x, y, s: 60 * k + 20, c: "#ffcf6a", a: 0.45, life: 0.14 });
    this.add({ k: "fl", type: "star", x, y, ang: rr(0, TAU), sc: 0.7 * k + 0.3, life: 0.06 });
    this.sparks(x, y, back, 1.25, Math.round(16 * k) + 3, 180, 520, 0.18, 0.42);
    for (let i = 0; i < Math.round(6 * k) + 1; i++) {
      const q = back + rr(-1.4, 1.4);
      const v = rr(60, 170);
      this.add({ k: "emb", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 3, s: rr(1.2, 2.2), life: rr(0.5, 0.9), ph: rr(0, 9) });
    }
    for (let i = 0; i < Math.round(4 * k); i++) {
      const q = back + rr(-1.6, 1.6);
      const v = rr(50, 140);
      this.add({ k: "chk", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, z: 4, vz: rr(50, 120), s: rr(1.6, 2.8), c: "#55575a", rot: rr(0, TAU), vr: rr(-16, 16), life: 1.6 });
    }
    if (k > 0.5) this.smoke(x, y, Math.cos(back) * 30, Math.sin(back) * 30, 5, 20, "#6f6d66", 0.3, 1.1, 2);
  }

  // промах в землю: комья, пыль, маленькая воронка
  dirt(x: number, y: number, ain: number, k: number) {
    this.add({ k: "glow", x, y, s: 16 * k + 6, c: "#ffd9a0", a: 0.5, life: 0.05 });
    const cols = ["#5c4a31", "#6e5b3c", "#4a3c28"];
    for (let i = 0; i < Math.round(9 * k) + 1; i++) {
      const q = ain + Math.PI + rr(-1.5, 1.5);
      const v = rr(30, 140) * k + 20;
      this.add({ k: "chk", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, z: 2, vz: rr(80, 200) * k + 30, s: rr(1.8, 3.6) * (k * 0.5 + 0.5), c: cols[i % 3], rot: rr(0, TAU), vr: rr(-14, 14), life: 1.6 });
    }
    for (let i = 0; i < Math.round(1.5 * k) + 1; i++) {
      const q = rr(0, TAU);
      const v = rr(10, 60);
      this.smoke(x, y, Math.cos(q) * v, Math.sin(q) * v, rr(5, 9) * (k * 0.5 + 0.5), rr(18, 30) * k + 6, "#8a7a5a", 0.35, rr(0.5, 0.8), 2.4);
    }
    if (k > 0.6) this.decal(x, y, 8, "crater");
  }

  private pop(x: number, y: number, r: number) {
    this.add({ k: "glow", x, y, s: r * 1.4, c: "#ffffff", a: 0.8, life: 0.06 });
    for (let i = 0; i < 6; i++) {
      const q = rr(0, TAU);
      const v = rr(20, 90);
      this.add({ k: "fb", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 4, s: r * rr(0.3, 0.45), gs: r * rr(0.7, 1.1), life: rr(0.35, 0.6) });
    }
    this.sparks(x, y, 0, Math.PI, 8, 200, 420, 0.2, 0.4);
  }

  // взрыв: вспышка, огненный шар, ударная волна, угольки, обломки с тенями, дым, подпалина; r — радиус взрыва в игре
  boom(x: number, y: number, r: number, big: boolean, light = false) {
    const R0 = clamp(r * 0.75, 18, 170);
    const f = R0 / 60;
    const m = light ? 0.5 : 1;
    this.add({ k: "glow", x, y, s: R0 * 1.6, c: "#ffffff", a: 0.95, life: 0.07 });
    this.add({ k: "glow", x, y, s: R0 * 3.2, c: "#ff9a30", a: 0.42, life: 0.5, ground: true });
    this.add({ k: "ring", x, y, s: R0 * 1.7, life: 0.32, c: "#ffe8b8", w: 7 });
    for (let i = 0; i < Math.round((big ? 10 : 7) * m); i++) {
      const q = rr(0, TAU);
      const d = R0 * rr(0, 0.35);
      const v = rr(30, 120) * f;
      this.add({ k: "fb", x: x + Math.cos(q) * d, y: y + Math.sin(q) * d, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 4, s: R0 * rr(0.28, 0.45), gs: R0 * rr(0.6, 1.1), life: rr(0.45, 0.8) * (big ? 1.25 : 1) });
    }
    this.sparks(x, y, 0, Math.PI, Math.round((big ? 14 : 9) * m), 220, 540, 0.25, 0.55);
    for (let i = 0; i < Math.round((big ? 7 : 4) * m); i++) {
      const q = rr(0, TAU);
      const v = rr(40, 140);
      this.add({ k: "emb", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 1.2, s: rr(1, 2), life: rr(0.9, 1.8), ph: rr(0, 9) });
    }
    const cols = ["#3a3b36", "#4a3c2a", "#2f302c"];
    for (let i = 0; i < Math.round((big ? 7 : 4) * m); i++) {
      const q = rr(0, TAU);
      const v = rr(60, 200) * f;
      const burn = big && i < 2;
      this.add({ k: "chk", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, z: 3, vz: rr(90, 240) * (burn ? 1.3 : 1), s: rr(2.5, 5), c: cols[i % 3], rot: rr(0, TAU), vr: rr(-14, 14), life: burn ? 2.4 : 1.8, burn });
    }
    for (let i = 0; i < Math.round((big ? 4 : 3) * m); i++) {
      const q = rr(0, TAU);
      const v = rr(10, 50) * f;
      this.smoke(x + Math.cos(q) * R0 * 0.2, y + Math.sin(q) * R0 * 0.2, Math.cos(q) * v, Math.sin(q) * v, R0 * rr(0.32, 0.48), R0 * rr(0.4, 0.65), "#5b5852", 0.4, rr(0.7, 1.1), 1.2, rr(0.05, 0.18));
    }
    this.decal(x, y, R0 * 0.6, "scorch");
    if (big && !light)
      for (const dl of [0.14, 0.3]) {
        const q = rr(0, TAU);
        this.add({ k: "glow", x: x + Math.cos(q) * R0 * 0.5, y: y + Math.sin(q) * R0 * 0.5, s: R0 * 0.45, c: "#ffffff", a: 0, life: 0.01, delay: dl, tt: -1 });
      }
  }

  // гибель танка: башню срывает, она кувыркается и падает рядом; остов горит
  tankDeath(x: number, y: number, turret: number, r: number) {
    const q = rr(0, TAU);
    this.flies.push({ x, y, z: 6, vz: 340, vx: Math.cos(q) * rr(50, 80), vy: Math.sin(q) * rr(40, 70), rot: turret, vr: rr(7, 12) * (R() < 0.5 ? -1 : 1), landed: false, tt: 0, life: 7, r: r * 0.5 });
    this.wrecks.push({ x, y, t: 6, fa: 0, sa: 0 });
    if (this.flies.length > 6) this.flies.shift();
    if (this.wrecks.length > 5) this.wrecks.shift();
  }

  // дымный след ракеты с искрами из сопла
  rocketTrail(x: number, y: number, vx: number, vy: number, dt: number) {
    const sp = Math.hypot(vx, vy) || 1;
    const bx = x - (vx / sp) * 10;
    const by = y - (vy / sp) * 10;
    if (R() < 24 * dt) this.smoke(bx + rr(-2, 2), by + rr(-2, 2), rr(-10, 10), rr(-10, 10), 3, rr(16, 24), "#a8a59c", 0.3, rr(0.5, 0.8), 1.5);
    if (R() < 18 * dt) this.add({ k: "emb", x: bx, y: by, vx: rr(-30, 30), vy: rr(-30, 30), drag: 2, s: 1, life: 0.4, ph: rr(0, 9) });
  }

  // огнемёт: dt тика, струя от сопла; hit — расстояние до цели в конусе (или 0)
  // tint — стихия струи: та же струя, но своя палитра, свет, пар/дым и след на земле
  flame(sx: number, sy: number, a: number, half: number, range: number, press: number, hit: number, dt: number, tint: FlameTint = "fire") {
    const T = TINT[tint];
    const n = Math.max(1, Math.round(150 * dt));
    const drag = 1.6;
    for (let i = 0; i < n; i++) {
      const pa = a + rr(-1, 1) * half * 0.75;
      const life0 = 0.36 * rr(0.85, 1.05);
      const sp = ((range * drag) / (1 - Math.exp(-drag * life0))) * rr(0.9, 1.05);
      let life = life0;
      if (hit > 0) life = Math.min(life0, Math.max(0.06, -Math.log(Math.max(0.02, 1 - ((hit - 10) * drag) / sp)) / drag));
      this.add({ k: "flm", x: sx + Math.cos(pa) * 4, y: sy + Math.sin(pa) * 4, vx: Math.cos(pa) * sp, vy: Math.sin(pa) * sp, drag, s: rr(4, 6), gs: rr(60, 90) * (0.8 + 0.4 * press), life, turb: true, pal: T.pal, c: T.shadow });
    }
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const end = hit > 0 ? hit : range * 0.92;
    const ex = sx + ca * end;
    const ey = sy + sa * end;
    this.add({ k: "glow", x: sx + ca * end * 0.5, y: sy + sa * end * 0.5, s: 80 + 50 * press, c: T.light, a: 0.2, life: 0.12, ground: true });
    this.add({ k: "glow", x: sx, y: sy, s: 18, c: T.core, a: 0.5, life: 0.08 });
    if (R() < 14 * dt * 1.4) this.smoke(ex + rr(-14, 14), ey + rr(-14, 14), ca * rr(10, 40), sa * rr(10, 40), rr(7, 10), rr(24, 34), T.smoke, T.smokeA, rr(1.4, 2), 1);
    if (R() < 8 * dt * 1.4) {
      const o = { x: ex + rr(-10, 10), y: ey + rr(-10, 10), vx: ca * rr(20, 80) + rr(-30, 30), vy: sa * rr(20, 80) + rr(-30, 30), drag: 1.2, ph: rr(0, 9) };
      // угольки огня; у крио — блестящая изморозь, у кислоты — едкие пузыри
      if (tint === "cryo") this.add({ ...o, k: "twinkle", s: rr(1, 2), c: "#ffffff", life: rr(0.5, 0.9) });
      else if (tint === "acid") this.add({ ...o, k: "bub", s: rr(2, 3.5), c: "#c8ff6a", life: rr(0.4, 0.7) });
      else this.add({ ...o, k: "emb", s: rr(0.8, 1.6), life: rr(0.6, 1.2) });
    }
    if (hit > 0) {
      for (let i = 0; i < Math.max(1, Math.round(30 * dt)); i++) {
        const sd = R() < 0.5 ? -1 : 1;
        const q = a + sd * rr(1.1, 1.7);
        const v = rr(60, 150);
        this.add({ k: "flm", x: ex, y: ey, vx: Math.cos(q) * v + ca * 40, vy: Math.sin(q) * v + sa * 40, drag: 3, s: rr(3, 5), gs: 45, life: rr(0.25, 0.4), turb: true, pal: T.pal, c: T.shadow });
      }
    } else if (tint !== "cryo" && R() < 7 * dt) {
      // догорающие пятна и копоть; крио земли не жжёт
      const d = range * rr(0.75, 1);
      const off = rr(-1, 1) * range * half * 0.6;
      const x = sx + ca * d - sa * off;
      const y = sy + sa * d + ca * off;
      if (tint === "fire") this.add({ k: "patch", x, y, s: rr(6, 10), life: rr(1.4, 2.2), ph: rr(0, 9) });
      else this.add({ k: "glow", x, y, s: rr(10, 16), c: "#8fe03a", a: 0.45, life: rr(1, 1.6), ground: true });
      this.decal(x, y, rr(6, 9), "soot");
    }
  }

  // горящий танк: язычки и дым поверх корпуса (для «горения» от огнемёта)
  burnOn(x: number, y: number, dt: number) {
    if (R() < 14 * dt) this.add({ k: "flm", x: x + rr(-16, 16), y: y + rr(-10, 10), vx: rr(-12, 12), vy: rr(-30, -5), drag: 1.5, s: 3, gs: 30, life: rr(0.3, 0.5), turb: true });
    if (R() < 4 * dt) this.smoke(x + rr(-10, 10), y + rr(-8, 8), rr(-8, 8), rr(-20, -5), 5, 22, "#4d4a45", 0.35, rr(1.2, 1.8), 0.8);
  }

  // лазер: тик стрельбы; k — фокус 0..1; target — попал в танк, wall — в стену
  laserTick(pts: number[], k: number, target: boolean, wall: boolean, time: number, dt: number, mods: string[] = [], cols: string[] = []) {
    this.laser = { pts, k, t: time, cols: cols.slice(0, 3) };
    const n = pts.length;
    if (mods.length) this.laserMods(pts, mods, dt);
    const x1 = pts[n - 4];
    const y1 = pts[n - 3];
    const x2 = pts[n - 2];
    const y2 = pts[n - 1];
    // точки отражения: подпалина и пара искр
    for (let i = 2; i < n - 2; i += 2) {
      this.decal(pts[i] + rr(-1.5, 1.5), pts[i + 1] + rr(-1.5, 1.5), rr(2.2, 3.4), "burn");
      for (let j = 0; j < 2; j++) {
        const q = rr(0, TAU);
        const v = rr(120, 300);
        this.add({ k: "spk", x: pts[i], y: pts[i + 1], vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 5, life: rr(0.12, 0.25), w: rr(1, 1.6) });
      }
    }
    const back = Math.atan2(y1 - y2, x1 - x2);
    if (target || wall) {
      for (let i = 0; i < Math.round((target ? 30 + 70 * k : 45) * dt); i++) {
        const q = back + rr(-1.2, 1.2);
        const v = rr(150, 420);
        this.add({ k: "spk", x: x2, y: y2, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 5, life: rr(0.15, 0.35), w: rr(1, 1.8) });
      }
      if (R() < (8 + 10 * k) * dt * 1.5) {
        const q = back + rr(-1.4, 1.4);
        const v = rr(40, 120);
        this.add({ k: "emb", x: x2, y: y2, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 3, s: rr(1, 1.8), life: rr(0.5, 0.9), ph: rr(0, 9) });
      }
      if (R() < 5 * dt * 1.5) this.smoke(x2, y2, rr(-10, 10), rr(-20, 0), 3, 18, "#6f6d66", 0.3, rr(0.9, 1.3), 1);
      if (target && k >= 1 && R() < 4 * dt * 1.5) this.add({ k: "ring", x: x2, y: y2, s: 24, life: 0.2, c: "#fff2d8", w: 2.5 });
      if (target) this.add({ k: "glow", x: x2, y: y2, s: 10 + 16 * k, c: "#ff5a1e", a: 0.35 + 0.3 * k, life: 0.4 });
    }
    if (!target) {
      for (let i = 0; i < Math.max(1, Math.round(40 * dt)); i++) this.decal(x2 + rr(-1.5, 1.5), y2 + rr(-1.5, 1.5), rr(2.2, 3.4), "burn");
      this.add({ k: "glow", x: x2, y: y2, s: 9, c: "#ff7a1e", a: 0.7, life: 1.2, ground: true });
    }
  }

  // стихии усилений вдоль луча лазера: в случайных точках ломаной, частота по длине тика
  private laserMods(pts: number[], mods: string[], dt: number) {
    let total = 0;
    for (let i = 0; i + 3 < pts.length; i += 2) total += Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]);
    if (total < 1) return;
    const at = (): [number, number, number] => {
      let s = rr(20, total);
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const dx = pts[i + 2] - pts[i];
        const dy = pts[i + 3] - pts[i + 1];
        const L = Math.hypot(dx, dy);
        if (s <= L || i + 4 >= pts.length) {
          const u = Math.min(1, s / (L || 1));
          return [pts[i] + dx * u, pts[i + 1] + dy * u, Math.atan2(dy, dx)];
        }
        s -= L;
      }
      return [pts[0], pts[1], 0];
    };
    const n = Math.max(1, Math.round((total / 520) * 30 * dt));
    for (const id of mods) {
      for (let j = 0; j < n; j++) {
        const [x, y, a] = at();
        const side = a + (R() < 0.5 ? 1 : -1) * Math.PI / 2;
        switch (id) {
          case "electro": {
            const d = rr(14, 26);
            const q = side + rr(-0.6, 0.6);
            this.add({ k: "arc", x, y, x2: x + Math.cos(q) * d, y2: y + Math.sin(q) * d, c: "#9fe4ff", life: rr(0.08, 0.14) });
            break;
          }
          case "cryo":
            this.add({ k: "twinkle", x: x + rr(-4, 4), y: y + rr(-4, 4), vx: Math.cos(side) * rr(8, 24), vy: Math.sin(side) * rr(8, 24), drag: 1.5, s: rr(1, 2), c: "#e6f8ff", life: rr(0.4, 0.7), ph: rr(0, 9) });
            break;
          case "acid":
            this.add({ k: "chk", x, y, vx: Math.cos(side) * rr(20, 60), vy: Math.sin(side) * rr(20, 60), z: 4, vz: rr(10, 50), s: rr(1, 1.6), c: "#9be15d", rot: 0, vr: 0, life: 0.6 });
            break;
          case "fire":
            this.add({ k: "emb", x, y, vx: Math.cos(side) * rr(20, 60), vy: Math.sin(side) * rr(20, 60) - 30, drag: 1.5, s: rr(1, 1.8), life: rr(0.4, 0.7), ph: rr(0, 9) });
            break;
          case "kinetic":
            this.add({ k: "line", x, y, vx: Math.cos(a) * 900, vy: Math.sin(a) * 900, drag: 0, life: 0.06, c: "#ffc0d8" });
            break;
          case "knock":
            if (R() < 0.3) this.add({ k: "ring", x, y, s: 14, w: 2, c: "#d8c4ff", life: 0.2 });
            break;
          default:
            this.add({ k: "spk", x, y, vx: Math.cos(side) * rr(60, 160), vy: Math.sin(side) * rr(60, 160), drag: 5, life: rr(0.1, 0.2), w: 1.2 });
        }
      }
    }
  }

  // молния: дрожащая ломаная, на конце вспышка и голубые искры (hit — молния ударила в цель)
  bolt(x1: number, y1: number, x2: number, y2: number, c: string, w: number, life: number, hit = true) {
    this.add({ k: "bolt", x: x1, y: y1, x2, y2, c, w, life });
    this.add({ k: "glow", x: x1, y: y1, s: 10 + w * 3, c, a: 0.6, life: life * 0.8 });
    if (!hit) return;
    this.add({ k: "glow", x: x2, y: y2, s: 18 + w * 5, c, a: 0.8, life: life + 0.05 });
    this.add({ k: "glow", x: x2, y: y2, s: 6 + w * 2, c: "#ffffff", a: 0.9, life: 0.06 });
    const back = Math.atan2(y1 - y2, x1 - x2);
    for (let i = 0; i < 4; i++) {
      const q = back + rr(-1.6, 1.6);
      const v = rr(120, 300);
      this.add({ k: "spk", x: x2, y: y2, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 5, life: rr(0.12, 0.25), w: rr(1, 1.5), cyan: true });
    }
  }

  // пустой разряд: короткие молнии во все стороны без цели
  crackle(x: number, y: number, r: number) {
    for (let i = 0; i < 3; i++) {
      const q = rr(0, TAU);
      const len = r * rr(0.6, 1.2);
      this.add({ k: "bolt", x, y, x2: x + Math.cos(q) * len, y2: y + Math.sin(q) * len, c: "#8fd3ff", w: 1.5, life: rr(0.1, 0.16) });
    }
    this.add({ k: "glow", x, y, s: r + 10, c: "#7fd0ff", a: 0.6, life: 0.14 });
    for (let i = 0; i < 4; i++) {
      const q = rr(0, TAU);
      const v = rr(80, 200);
      this.add({ k: "spk", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 5, life: rr(0.1, 0.2), w: 1.2, cyan: true });
    }
  }

  // мгновенный вражеский лазер («Заслон»): красный луч гаснет за life, на конце ожог или искры по броне
  ray(sx: number, sy: number, ex: number, ey: number, hit: boolean, life = 0.18) {
    this.add({ k: "ray", x: sx, y: sy, x2: ex, y2: ey, c: "#ff4a5a", life });
    this.add({ k: "glow", x: sx, y: sy, s: 26, c: "#ff4a5a", a: 0.9, life: 0.12 });
    this.add({ k: "glow", x: sx, y: sy, s: 9, c: "#ffffff", a: 1, life: 0.06 });
    const a = Math.atan2(ey - sy, ex - sx);
    if (hit) {
      this.armorHit(ex, ey, a, 0.45);
      return;
    }
    this.add({ k: "glow", x: ex, y: ey, s: 30, c: "#ff4a5a", a: 0.7, life: 0.2 });
    this.add({ k: "glow", x: ex, y: ey, s: 9, c: "#ff7a1e", a: 0.7, life: 1, ground: true });
    this.decal(ex, ey, 3.2, "burn");
    this.sparks(ex, ey, a + Math.PI, 1.2, 6, 150, 380, 0.12, 0.3);
  }

  // резонанс «Призмы»: радужные кольца одно за другим, белая вспышка и лучи во все стороны
  prism(x: number, y: number, r: number) {
    const cols = ["#ff7a8a", "#ffd25e", "#8ee6a1", "#7fd0ff", "#c39bff"];
    this.add({ k: "glow", x, y, s: r * 0.9, c: "#ffffff", a: 0.95, life: 0.1 });
    cols.forEach((c, i) => {
      this.add({ k: "ring", x, y, s: r * (0.7 + i * 0.12), w: 4, c, life: 0.4, delay: i * 0.04 });
      this.add({ k: "glow", x, y, s: r * 0.6, c, a: 0.35, life: 0.25, delay: i * 0.04 });
    });
    for (let i = 0; i < 10; i++) {
      const q = (i / 10) * TAU + rr(-0.15, 0.15);
      this.add({ k: "line", x: x + Math.cos(q) * 12, y: y + Math.sin(q) * 12, vx: Math.cos(q) * 520, vy: Math.sin(q) * 520, drag: 4, life: 0.22, c: cols[i % 5], w: 2.5 });
    }
    for (let i = 0; i < 8; i++) this.add({ k: "twinkle", x: x + rr(-r, r) * 0.6, y: y + rr(-r, r) * 0.6, vx: 0, vy: rr(-20, -5), s: rr(1.5, 3), c: cols[i % 5], life: rr(0.5, 0.9), delay: rr(0, 0.2), ph: rr(0, 9) });
  }

  // ударная волна способностей и щитов: светлое кольцо с тенью, мягкое свечение в центре, тонкое белое эхо; r — радиус в игре
  shock(x: number, y: number, r: number, c = "#ffc878", life = 0.35) {
    this.add({ k: "glow", x, y, s: r * 0.9, c, a: 0.3, life: life * 0.6 });
    this.add({ k: "glow", x, y, s: Math.min(40, r * 0.4), c: "#ffffff", a: 0.6, life: 0.06 });
    this.add({ k: "ring", x, y, s: r, w: clamp(r * 0.09, 3, 9), c, life });
    this.add({ k: "ring", x, y, s: r * 0.7, w: 2, c: "#ffffff", life: life * 0.7, delay: 0.03 });
  }

  // сноп цветных искр во все стороны: белые у вылета, дальше цвета эффекта; n — сколько искр
  burst(x: number, y: number, n: number, c: string) {
    if (n >= 4) this.add({ k: "glow", x, y, s: 10 + n * 1.6, c, a: 0.55, life: 0.1 });
    for (let i = 0; i < n; i++) {
      const q = rr(0, TAU);
      const v = rr(90, 300);
      this.add({ k: "spk", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 5, life: rr(0.15, 0.38), w: rr(1.1, 2), c });
    }
  }

  // обломки: щепки и куски с тенями разлетаются и падают, клуб пыли
  debris(x: number, y: number, k = 1) {
    const cols = ["#7c5a33", "#5f4526", "#55575a"];
    for (let i = 0; i < Math.round(7 * k) + 1; i++) {
      const q = rr(0, TAU);
      const v = rr(50, 170) * k;
      this.add({ k: "chk", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, z: 4, vz: rr(80, 190), s: rr(1.8, 3.4), c: cols[i % 3], rot: rr(0, TAU), vr: rr(-16, 16), life: 1.6 });
    }
    this.smoke(x, y, rr(-20, 20), rr(-20, 20), 6, 22 * k + 6, "#7a6e5c", 0.3, rr(0.7, 1.1), 2.4);
  }

  // клубы дыма (выхлоп, рывок); sp — разлёт, s — размер
  puff(x: number, y: number, n: number, s = 6, c = "#6b7066") {
    for (let i = 0; i < Math.ceil(n * 0.45); i++) {
      const q = rr(0, TAU);
      const v = rr(8, 26);
      this.smoke(x + rr(-5, 5), y + rr(-5, 5), Math.cos(q) * v, Math.sin(q) * v - 10, s * rr(0.8, 1.2), s * 2.4 + 8, c, 0.32, rr(0.5, 0.9), 1.8);
    }
  }

  // ледяной луч «Щит + Крио»: голубой след к стрелку, иней на конце
  frostRay(sx: number, sy: number, ex: number, ey: number) {
    this.add({ k: "ray", x: sx, y: sy, x2: ex, y2: ey, c: "#a8e4ff", life: 0.2 });
    this.add({ k: "glow", x: ex, y: ey, s: 26, c: "#bfeaff", a: 0.8, life: 0.2 });
    this.add({ k: "ring", x: ex, y: ey, s: 22, w: 3, c: "#e6f6ff", life: 0.3 });
    this.sparks(ex, ey, Math.atan2(sy - ey, sx - ex), Math.PI, 6, 80, 220, 0.15, 0.3, true);
  }

  // ледяной взрыв: синеватая вспышка, кольцо инея, разлёт осколков и искры холода; r — радиус в игре
  ice(x: number, y: number, r: number) {
    this.add({ k: "glow", x, y, s: r * 1.1, c: "#bfeaff", a: 0.9, life: 0.12 });
    this.add({ k: "glow", x, y, s: r * 0.5, c: "#ffffff", a: 1, life: 0.06 });
    this.add({ k: "glow", x, y, s: r * 0.9, c: "#8fd3ff", a: 0.35, life: 1.4, ground: true });
    this.add({ k: "ring", x, y, s: r, w: 7, c: "#bfeaff", life: 0.45 });
    this.add({ k: "ring", x, y, s: r * 0.65, w: 3, c: "#ffffff", life: 0.3, delay: 0.05 });
    for (let i = 0; i < 14; i++) {
      const q = (i / 14) * TAU + rr(-0.2, 0.2);
      const v = rr(90, 200);
      this.add({ k: "shard", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 2.4, ang: q, s: rr(6, 12), life: rr(0.5, 0.85), c: i % 3 ? "#dff6ff" : "#9fd8ff" });
    }
    for (let i = 0; i < 8; i++) {
      const q = rr(0, TAU);
      const v = rr(150, 330);
      this.add({ k: "spk", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 4, life: rr(0.2, 0.35), w: 1.4, cyan: true });
    }
    for (let i = 0; i < 10; i++) this.add({ k: "twinkle", x: x + rr(-r, r) * 0.5, y: y + rr(-r, r) * 0.5, vx: rr(-10, 10), vy: rr(-18, 4), drag: 1, s: rr(1, 2.2), c: "#ffffff", life: rr(0.7, 1.3), ph: rr(0, 9) });
    for (let i = 0; i < 4; i++) this.smoke(x + rr(-10, 10), y + rr(-10, 10), rr(-30, 30), rr(-30, 10), 6, 26, "#d8eef8", 0.22, rr(0.8, 1.2), 2);
  }

  // попадание по ящику: щепки разлетаются от удара, облачко пыли; k — сила 0..1
  crateHit(x: number, y: number, ain: number, k: number) {
    const back = ain + Math.PI;
    const cols = ["#b08a52", "#8a6a3a", "#c9a36a", "#6e5230"];
    this.add({ k: "glow", x, y, s: 12 * k + 6, c: "#ffe2b0", a: 0.5, life: 0.05 });
    for (let i = 0; i < Math.round(7 * k) + 2; i++) {
      const q = back + rr(-1.3, 1.3);
      const v = rr(60, 190) * (0.5 + 0.5 * k);
      this.add({ k: "chk", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, z: 3, vz: rr(60, 160) * k + 30, s: rr(0.8, 1.6), c: cols[i % 4], rot: rr(0, TAU), vr: rr(-20, 20), life: 1.2 });
    }
    if (k > 0.3) this.smoke(x, y, Math.cos(back) * 25, Math.sin(back) * 25, 4, 18, "#9a8a6a", 0.3, rr(0.6, 0.9), 2.4);
  }

  // ящик разбит: доски и щепки во все стороны, клуб пыли; s — размер ящика
  crateBreak(x: number, y: number, s: number) {
    const cols = ["#b08a52", "#8a6a3a", "#c9a36a", "#6e5230"];
    this.add({ k: "glow", x, y, s: s * 0.8, c: "#ffe2b0", a: 0.45, life: 0.07 });
    for (let i = 0; i < 6; i++) {
      const q = rr(0, TAU);
      const v = rr(50, 150);
      this.add({ k: "chk", x: x + rr(-s, s) * 0.3, y: y + rr(-s, s) * 0.3, vx: Math.cos(q) * v, vy: Math.sin(q) * v, z: 6, vz: rr(120, 240), s: rr(2.6, 4), c: cols[i % 4], rot: rr(0, TAU), vr: rr(-12, 12), life: 2.2 });
    }
    for (let i = 0; i < 14; i++) {
      const q = rr(0, TAU);
      const v = rr(70, 220);
      this.add({ k: "chk", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, z: 4, vz: rr(80, 200), s: rr(0.8, 1.6), c: cols[i % 4], rot: rr(0, TAU), vr: rr(-20, 20), life: 1.6 });
    }
    for (let i = 0; i < 6; i++) {
      const q = rr(0, TAU);
      const v = rr(15, 60);
      this.smoke(x, y, Math.cos(q) * v, Math.sin(q) * v, rr(6, 10), rr(20, 34), "#9a8a6a", 0.35, rr(0.9, 1.4), 2.2);
    }
  }

  // всплеск воды: белые брызги во все стороны и пенное кольцо; k — сила 0..1
  splash(x: number, y: number, k: number) {
    for (let i = 0; i < Math.round(10 * k) + 3; i++) {
      const q = rr(0, TAU);
      const v = rr(40, 160) * (0.5 + 0.5 * k);
      this.add({ k: "chk", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, z: 2, vz: rr(60, 180) * k + 40, s: rr(1, 2), c: i % 3 ? "#e6f4fa" : "#9fc8dc", rot: 0, vr: 0, life: 0.8 });
    }
    this.add({ k: "ring", x, y, s: 26 + 40 * k, w: 3, c: "#cfe8f2", life: 0.5 });
    this.smoke(x, y, rr(-10, 10), rr(-14, 0), 5, 22, "#dfeef4", 0.25, rr(0.5, 0.8), 2);
  }

  // стихия усиления: всплеск в точке (молния, лёд, кислота и т. д.)
  private element(e: string, x: number, y: number) {
    const radial = (n: number, f: (c: number, s: number, q: number) => void) => {
      for (let i = 0; i < n; i++) {
        const q = (i / n) * TAU + rr(-0.2, 0.2);
        f(Math.cos(q), Math.sin(q), q);
      }
    };
    switch (e) {
      case "electro":
        for (let i = 0; i < 4; i++) {
          const q = rr(0, TAU);
          const d = rr(40, 75);
          this.add({ k: "arc", x, y, x2: x + Math.cos(q) * d, y2: y + Math.sin(q) * d, c: "#9fe4ff", life: rr(0.22, 0.34) });
        }
        radial(10, (c, s) => this.add({ k: "spk", x, y, vx: c * rr(150, 320), vy: s * rr(150, 320), drag: 4, life: rr(0.2, 0.35), w: 1.4, cyan: true }));
        this.add({ k: "glow", x, y, s: 40, c: "#7fd0ff", a: 0.7, life: 0.15 });
        break;
      case "cryo":
        radial(10, (c, s, q) => this.add({ k: "shard", x, y, vx: c * rr(60, 130), vy: s * rr(60, 130), drag: 2.2, ang: q, s: rr(6, 11), life: rr(0.6, 0.9), c: "#dff6ff" }));
        this.add({ k: "ring", x, y, s: 52, w: 7, c: "#bfeaff", life: 0.45 });
        for (let i = 0; i < 10; i++) this.add({ k: "twinkle", x: x + rr(-30, 30), y: y + rr(-30, 30), vx: rr(-12, 12), vy: rr(-20, 5), drag: 1, s: rr(1, 2), c: "#ffffff", life: rr(0.8, 1.4), ph: rr(0, 9) });
        break;
      case "acid":
        radial(12, (c, s) => this.add({ k: "chk", x, y, vx: c * rr(60, 150), vy: s * rr(60, 150), z: 2, vz: rr(60, 130), s: rr(1.6, 2.6), c: "#9be15d", rot: 0, vr: 0, life: 1.1 }));
        for (let i = 0; i < 6; i++) this.add({ k: "bub", x: x + rr(-22, 22), y: y + rr(-22, 22), s: rr(3, 7), c: "#b6f25f", life: rr(0.4, 0.8), delay: rr(0, 0.3) });
        break;
      case "blast":
        this.add({ k: "glow", x, y, s: 50, c: "#ffffff", a: 0.9, life: 0.07 });
        for (let i = 0; i < 6; i++) {
          const q = rr(0, TAU);
          const v = rr(20, 80);
          this.add({ k: "fb", x, y, vx: Math.cos(q) * v, vy: Math.sin(q) * v, drag: 4, s: rr(10, 15), gs: 30, life: rr(0.4, 0.6) });
        }
        this.add({ k: "ring", x, y, s: 60, w: 5, c: "#ffd09a", life: 0.3 });
        break;
      case "knock":
        this.add({ k: "ring", x, y, s: 70, w: 9, c: "#c39bff", life: 0.35 });
        this.add({ k: "ring", x, y, s: 48, w: 5, c: "#e6d6ff", life: 0.25, delay: 0.06 });
        radial(10, (c, s) => this.add({ k: "line", x: x + c * 26, y: y + s * 26, vx: c * 260, vy: s * 260, drag: 4, life: 0.22, c: "#d8c4ff" }));
        break;
      case "fire":
        for (let i = 0; i < 12; i++) this.add({ k: "flm", x: x + rr(-18, 18), y: y + rr(-10, 10), vx: rr(-20, 20), vy: rr(-80, -30), drag: 1.5, s: rr(4, 7), gs: 26, life: rr(0.4, 0.7), turb: true });
        for (let i = 0; i < 6; i++) this.add({ k: "emb", x, y, vx: rr(-60, 60), vy: rr(-90, -20), drag: 1.2, s: rr(1, 1.8), life: rr(0.6, 1), ph: rr(0, 9) });
        break;
      case "ricochet":
        for (let j = 0; j < 3; j++) {
          let q = rr(0, TAU);
          let px = x;
          let py = y;
          for (let i = 0; i < 3; i++) {
            const d = rr(30, 55);
            const nx = px + Math.cos(q) * d;
            const ny = py + Math.sin(q) * d;
            this.add({ k: "arc", x: px, y: py, x2: nx, y2: ny, c: "#7fe0d0", life: 0.35, w: 0, delay: i * 0.05 });
            px = nx;
            py = ny;
            q += rr(1.6, 2.6) * (R() < 0.5 ? -1 : 1);
          }
        }
        break;
      case "pierce": {
        const q = rr(0, TAU);
        this.add({ k: "line", x: x + Math.cos(q) * 110, y: y + Math.sin(q) * 110, vx: Math.cos(q) * 4400, vy: Math.sin(q) * 4400, drag: 0, life: 0.25, c: "#ffffff", w: 3 });
        for (let i = -1; i <= 1; i++) this.add({ k: "ring", x: x + Math.cos(q) * i * 30, y: y + Math.sin(q) * i * 30, s: 14, w: 2, c: "#e8e8f0", life: 0.25, delay: 0.04 * (i + 1) });
        break;
      }
      case "cluster":
        radial(14, (c, s) => this.add({ k: "spk", x, y, vx: c * rr(180, 360), vy: s * rr(180, 360), drag: 4, life: rr(0.25, 0.45), w: 2.4 }));
        break;
      case "kinetic":
        radial(9, (c, s) => this.add({ k: "line", x: x - c * 30, y: y - s * 30, vx: c * 420, vy: s * 420, drag: 4, life: 0.18, c: "#ff8fb8" }));
        this.add({ k: "ring", x, y, s: 56, w: 4, c: "#ffc0d8", life: 0.3 });
        break;
      case "shield":
        this.add({ k: "hex", x, y, s: 46, c: "#a8d8ff", life: 0.6 });
        break;
      case "repair":
        for (let i = 0; i < 7; i++) this.add({ k: "plus", x: x + rr(-26, 26), y: y + rr(-14, 14), vx: 0, vy: rr(-45, -25), s: rr(4, 6), c: "#8ee6a1", life: rr(0.8, 1.2), delay: rr(0, 0.3) });
        this.add({ k: "glow", x, y, s: 50, c: "#6ee6a1", a: 0.35, life: 0.6 });
        break;
      case "tesla":
        for (let i = 0; i < 6; i++) {
          const a1 = (i / 6) * TAU;
          const a2 = a1 + TAU / 6;
          this.add({ k: "arc", x: x + Math.cos(a1) * 34, y: y + Math.sin(a1) * 34, x2: x + Math.cos(a2) * 34, y2: y + Math.sin(a2) * 34, c: "#bfe6ff", life: 0.35 });
        }
        this.add({ k: "glow", x, y, s: 30, c: "#8fd3ff", a: 0.8, life: 0.3 });
        break;
      case "ram":
        for (let i = 0; i < 8; i++) {
          const q = rr(0, TAU);
          const v = rr(60, 150);
          this.smoke(x, y, Math.cos(q) * v, Math.sin(q) * v, 6, 30, "#8a7a5a", 0.4, rr(0.7, 1.1), 2.2);
        }
        this.add({ k: "ring", x, y, s: 40, w: 6, c: "#ffe0b0", life: 0.25 });
        break;
      case "stealth":
        for (let i = 0; i < 14; i++) this.add({ k: "twinkle", x: x + rr(-34, 34), y: y + rr(-24, 24), s: rr(2, 4), c: "#c9b8ff", life: rr(0.5, 1), delay: rr(0, 0.3), ph: rr(0, 9) });
        break;
      case "aps":
        this.add({ k: "glow", x, y, s: 30, c: "#bfefff", a: 0.9, life: 0.12 });
        radial(8, (c, s) => this.add({ k: "spk", x, y, vx: c * 220, vy: s * 220, drag: 4, life: 0.25, w: 1.4, cyan: true }));
        break;
      case "deflector":
        this.add({ k: "ring", x, y, s: 42, w: 5, c: "#b8c8ff", life: 0.45 });
        radial(6, (c, s) => this.add({ k: "line", x, y, vx: c * 300, vy: s * 300, drag: 4, life: 0.2, c: "#dfe6ff" }));
        break;
      case "emp":
        this.add({ k: "ring", x, y, s: 110, w: 4, c: "#8fd3ff", life: 0.6 });
        for (let i = 0; i < 10; i++) this.add({ k: "line", x: x + rr(-60, 60), y: y + rr(-40, 40), vx: rr(150, 300), vy: 0, drag: 0, life: rr(0.1, 0.25), c: "#8fd3ff", delay: rr(0, 0.3) });
        break;
      case "emergency":
        this.add({ k: "ring", x, y, s: 56, w: 6, c: "#ffe08a", life: 0.5 });
        for (let i = 0; i < 10; i++) this.add({ k: "twinkle", x: x + rr(-30, 30), y: y + rr(-20, 20), vx: 0, vy: -30, s: rr(2, 3.5), c: "#ffe08a", life: rr(0.6, 1), ph: rr(0, 9) });
        break;
      case "capacitor":
        radial(4, (c, s) => this.add({ k: "glow", x: x + c * 30, y: y + s * 30, vx: -c * 50, vy: -s * 50, s: 8, c: "#d8b0ff", a: 0.9, life: 0.55 }));
        this.add({ k: "glow", x, y, s: 46, c: "#c8a8ff", a: 0.8, life: 0.2, delay: 0.5 });
        break;
      case "oil":
        radial(10, (c, s) => this.add({ k: "chk", x, y, vx: c * rr(50, 120), vy: s * rr(50, 120), z: 2, vz: rr(40, 100), s: rr(1.8, 3), c: "#1c1a16", rot: 0, vr: 0, life: 1.2 }));
        this.decal(x, y, 22, "soot");
        break;
    }
  }

  // срабатывание синергии: две стихии, кольцо её цвета и плашка с названием (label — показать название)
  synergy(x: number, y: number, parts: [string, string], color: string, name: string, label: boolean) {
    this.element(parts[0], x, y);
    this.add({ k: "glow", x: x + rr(-6, 6), y: y + rr(-6, 6), s: 0, c: "#ffffff", a: 0, life: 0.01, delay: 0.09, text: parts[1], tt: -2 });
    this.add({ k: "ring", x, y, s: 64, w: 3, c: color, life: 0.4, delay: 0.12 });
    if (label) {
      this.P = this.P.filter((p) => {
        const ok = p.k !== "label" || Math.hypot(p.x - x, p.y - y) > 80;
        if (!ok) this.free(p);
        return ok;
      });
      this.add({ k: "label", x, y: y - 58, text: name, c: color, life: 1.4 });
    }
  }

  // след снаряда с усилениями: порции стихий через равные отрезки пути от (x0, y0) до (x1, y1),
  // независимо от частоты кадров; acc — путь до следующей порции, возвращается новый
  modTrail(x0: number, y0: number, x1: number, y1: number, vx: number, vy: number, ids: string[], acc: number): number {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const sp = Math.hypot(vx, vy) || 1;
    let s = acc;
    for (; s <= d; s += TRAIL_STEP) {
      const t = s / (d || 1);
      // порция из начала отрезка родилась раньше: доводим её частицы на прожитое время
      const c0 = this.added;
      this.modPuff(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, vx, vy, ids);
      const age = (d - s) / sp;
      for (let i = Math.max(0, this.P.length - (this.added - c0)); i < this.P.length; i++) {
        const p = this.P[i];
        p.x += p.vx * age;
        p.y += p.vy * age;
      }
    }
    return s - d;
  }

  private modPuff(x: number, y: number, vx: number, vy: number, ids: string[]) {
    const a = Math.atan2(vy, vx);
    for (const e of ids) {
      switch (e) {
        case "electro":
          if (R() < 0.4) this.add({ k: "arc", x, y, x2: x + rr(-18, 18), y2: y + rr(-18, 18), c: "#bfeaff", life: 0.1 });
          this.add({ k: "spk", x, y, vx: rr(-80, 80), vy: rr(-80, 80), drag: 4, life: 0.15, w: 1.2, cyan: true });
          break;
        case "cryo":
          this.add({ k: "twinkle", x: x + rr(-3, 3), y: y + rr(-3, 3), vx: rr(-15, 15), vy: rr(-15, 15), drag: 1, s: rr(1, 2), c: "#ffffff", life: rr(0.4, 0.7), ph: rr(0, 9) });
          this.smoke(x, y, 0, 0, 5, 12, "#cfefff", 0.2, 0.5, 0);
          break;
        case "acid":
          if (R() < 0.35) this.add({ k: "chk", x, y, vx: vx * 0.1 + rr(-20, 20), vy: vy * 0.1 + rr(-20, 20), z: 4, vz: rr(0, 40), s: rr(1.2, 2), c: "#9be15d", rot: 0, vr: 0, life: 0.8 });
          this.smoke(x, y, 0, 0, 4, 10, "#9be15d", 0.18, 0.4, 0);
          break;
        case "fire":
          this.add({ k: "flm", x: x - Math.cos(a) * 6, y: y - Math.sin(a) * 6, vx: rr(-20, 20), vy: rr(-30, 0), drag: 1.5, s: rr(4, 6), gs: 20, life: rr(0.25, 0.4), turb: true });
          break;
        case "blast":
          this.smoke(x, y, 0, 0, 3, 16, "#8a8780", 0.28, 0.6, 0);
          break;
        case "knock":
          if (R() < 0.25) this.add({ k: "ring", x, y, s: 14, w: 2, c: "#c39bff", life: 0.25 });
          break;
        case "ricochet":
          this.add({ k: "glow", x, y, s: 7, c: "#7fe0d0", a: 0.8, life: 0.25 });
          break;
        case "pierce":
          this.add({ k: "line", x, y, vx: vx * 0.06, vy: vy * 0.06, drag: 0, life: 0.2, c: "#ffffff" });
          break;
        case "cluster":
          if (R() < 0.6) this.add({ k: "spk", x, y, vx: rr(-120, 120), vy: rr(-120, 120), drag: 4, life: 0.18, w: 1.4 });
          break;
        case "kinetic":
          this.add({ k: "line", x: x - Math.sin(a) * rr(-6, 6), y: y + Math.cos(a) * rr(-6, 6), vx: vx * 0.08, vy: vy * 0.08, drag: 0, life: 0.15, c: "#ff8fb8" });
          break;
      }
    }
  }

  update(dt: number) {
    this.time += dt;
    const keep: P[] = [];
    for (const p of this.P) {
      if (p.delay > 0) {
        p.delay -= dt;
        // отложенные вторичные хлопки большого взрыва
        if (p.delay <= 0 && p.tt === -1) {
          this.pop(p.x, p.y, p.s);
          this.free(p);
          continue;
        }
        if (p.delay <= 0 && p.tt === -2) {
          this.element(p.text, p.x, p.y);
          this.free(p);
          continue;
        }
        keep.push(p);
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        this.free(p);
        continue;
      }
      if (p.drag) {
        const d = Math.exp(-p.drag * dt);
        p.vx *= d;
        p.vy *= d;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.wind) p.x += 12 * dt;
      if (p.gs) p.s = Math.max(0.5, p.s + p.gs * dt);
      if (p.vr) p.rot += p.vr * dt;
      if (p.turb) {
        p.vx += (R() - 0.5) * 900 * dt;
        p.vy += (R() - 0.5) * 900 * dt;
      }
      if (p.k === "patch") {
        p.tt -= dt;
        if (p.tt <= 0) {
          p.tt = rr(0.25, 0.45);
          this.smoke(p.x + rr(-4, 4), p.y + rr(-4, 4), rr(-6, 6), rr(-12, 0), 4, 18, "#4d4a45", 0.28, rr(1, 1.5), 1);
        }
      }
      if (p.k === "chk" || p.k === "cas") {
        p.vz -= 560 * dt;
        p.z += p.vz * dt;
        if (p.z <= 0) {
          p.z = 0;
          if (p.vz < -40) {
            p.vz *= -0.3;
            p.vx *= 0.5;
            p.vy *= 0.5;
            p.vr *= 0.6;
          } else {
            p.vz = 0;
            const f = Math.exp(-10 * dt);
            p.vx *= f;
            p.vy *= f;
            p.vr *= f;
          }
        }
        if (p.burn && p.life > 0.6) {
          p.tt -= dt;
          if (p.tt <= 0) {
            p.tt = 0.12;
            this.smoke(p.x, p.y - p.z, rr(-8, 8), rr(-8, 8), 3, 18, "#55524c", 0.35, rr(0.4, 0.6), 1);
          }
        }
      }
      keep.push(p);
    }
    this.P = keep;
    for (const d of this.D) d.age += dt;
    this.D = this.D.filter((d) => d.age < 25);
    for (const f of this.flies) {
      f.life -= dt;
      if (f.landed) continue;
      f.vz -= 560 * dt;
      f.z += f.vz * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.rot += f.vr * dt;
      f.tt -= dt;
      if (f.tt <= 0) {
        f.tt = 0.1;
        this.smoke(f.x, f.y - f.z * 0.9, rr(-10, 10), rr(-10, 10), 4, 22, "#4d4a45", 0.4, rr(0.4, 0.7), 1);
      }
      if (f.z <= 0) {
        f.z = 0;
        f.landed = true;
        for (let i = 0; i < 2; i++) {
          const q = rr(0, TAU);
          const v = rr(30, 80);
          this.smoke(f.x, f.y, Math.cos(q) * v, Math.sin(q) * v, 6, 24, "#8a7a5a", 0.35, rr(0.5, 0.8), 2.4);
        }
        this.sparks(f.x, f.y, 0, Math.PI, 6, 120, 300, 0.15, 0.3);
      }
    }
    this.flies = this.flies.filter((f) => f.life > 0);
    this.smokes = 0;
    for (const p of this.P) if (p.k === "smoke") this.smokes++;
    for (const w of this.wrecks) {
      w.t -= dt;
      w.fa += dt * 9 * Math.min(1, w.t / 2);
      while (w.fa > 1) {
        w.fa -= 1;
        this.add({ k: "fb", x: w.x + rr(-14, 14), y: w.y + rr(-8, 8), vx: rr(-15, 15), vy: rr(-25, 5), drag: 2, s: rr(4, 7), gs: 10, life: rr(0.35, 0.6) });
      }
      w.sa += dt * 1.6 * Math.min(1, w.t / 2);
      while (w.sa > 1) {
        w.sa -= 1;
        this.smoke(w.x + rr(-10, 10), w.y + rr(-6, 6), rr(-10, 10), rr(-30, -10), rr(8, 12), rr(16, 24), "#55524c", 0.4, rr(1.1, 1.6), 0.5);
        if (R() < 0.8) this.add({ k: "emb", x: w.x + rr(-12, 12), y: w.y + rr(-6, 6), vx: rr(-20, 20), vy: rr(-50, -15), drag: 0.8, s: rr(0.8, 1.6), life: rr(0.8, 1.4), ph: rr(0, 9) });
      }
    }
    this.wrecks = this.wrecks.filter((w) => w.t > 0);
  }

  private blob(g: CanvasRenderingContext2D, c: string, x: number, y: number, r: number, a: number) {
    if (a <= 0.003 || r <= 0.2) return;
    if (r > 260) r = 260; // огромные аддитивные пятна дорого заливать
    if (unseen(g, x, y, r)) return;
    g.globalAlpha = Math.min(1, a);
    dab(g, c, x, y, r);
  }

  // по земле: подпалины, воронки, копоть, свет на земле, тени обломков и сорванных башен
  drawGround(g: CanvasRenderingContext2D) {
    g.save();
    for (const d of this.D) {
      g.globalAlpha = d.age < 20 ? 1 : Math.max(0, 1 - (d.age - 20) / 5);
      const k = (d.r / MARK_R) * MARK_C;
      g.drawImage(mark(d.type, d.v), d.x - k, d.y - k, k * 2, k * 2);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = "lighter";
    for (const p of this.P) {
      if (p.k !== "glow" || !p.ground || p.delay > 0) continue;
      const k = p.life / p.max;
      this.blob(g, p.c, p.x, p.y, p.s * (0.6 + 0.4 * k), p.a * Math.pow(k, 1.4));
    }
    g.globalCompositeOperation = "source-over";
    // тени обломков одной силы: прямоугольники подряд уходят одной пачкой, общий контур был дороже
    g.fillStyle = "#000";
    g.globalAlpha = 0.28;
    for (const p of this.P) {
      if ((p.k !== "chk" && p.k !== "cas") || p.delay > 0 || p.life < 0.25) continue;
      const w = (p.k === "cas" ? 3 : p.s) * 1.1;
      const h = p.k === "cas" ? 1.6 : p.s * 0.8;
      g.fillRect(p.x + p.z * 0.25 - w, p.y + p.z * 0.35 - h, w * 2, h * 2);
    }
    for (const f of this.flies) {
      g.globalAlpha = 0.3 * Math.min(1, f.life);
      g.beginPath();
      g.ellipse(f.x + f.z * 0.3, f.y + f.z * 0.45, f.r * 1.2, f.r, 0, 0, TAU);
      g.fill();
    }
    g.restore();
  }

  // над танками: дым, тёмная фаза огня, ударные волны (тень), обломки, гильзы, сорванные башни
  drawLow(g: CanvasRenderingContext2D) {
    g.save();
    for (const f of this.flies) {
      const sc = 1 + f.z / 260;
      g.globalAlpha = Math.min(1, f.life);
      g.save();
      g.translate(f.x, f.y - f.z * 0.9);
      g.scale(sc, sc);
      g.rotate(f.rot);
      g.fillStyle = "#25231f";
      g.fillRect(f.r * 0.5, -f.r * 0.27, f.r * 2.4, f.r * 0.54);
      g.beginPath();
      g.arc(0, 0, f.r, 0, TAU);
      g.fillStyle = "#2e2c28";
      g.fill();
      g.strokeStyle = "#121110";
      g.lineWidth = 1.5;
      g.stroke();
      g.restore();
    }
    for (const p of this.P) {
      if (p.delay > 0) continue;
      const k = p.life / p.max;
      const u = 1 - k;
      if (p.k === "ring") {
        const r = p.s * (1 - Math.pow(1 - u, 3));
        g.globalAlpha = 1;
        g.strokeStyle = `rgba(0,0,0,${0.22 * (1 - u)})`;
        g.lineWidth = 10 * (1 - u) + 2;
        g.beginPath();
        g.arc(p.x, p.y, r * 0.94, 0, TAU);
        g.stroke();
      } else if (p.k === "smoke") this.blob(g, p.c, p.x, p.y, p.s, p.a * Math.min(1, u * 8) * Math.pow(k, 0.7));
      else if (p.k === "flm") {
        if (u > 0.6) this.blob(g, p.pal ? p.c : "#3f3c38", p.x, p.y, p.s * 1.05, ((u - 0.6) / 0.4) * 0.45);
      } else if (p.k === "fb") {
        if (u > 0.35) this.blob(g, "#45423d", p.x, p.y, p.s * 1.08, Math.min(1, (u - 0.35) / 0.35) * 0.62 * Math.pow(k, 0.35));
      }
    }
    for (const p of this.P) {
      if (p.delay > 0) continue;
      const k = p.life / p.max;
      if (p.k === "shard") {
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.ang);
        g.globalAlpha = Math.min(1, k * 1.5);
        g.fillStyle = p.c;
        g.beginPath();
        g.moveTo(p.s, 0);
        g.lineTo(0, -p.s * 0.3);
        g.lineTo(-p.s * 0.6, 0);
        g.lineTo(0, p.s * 0.3);
        g.closePath();
        g.fill();
        g.strokeStyle = "#7fc8ee";
        g.lineWidth = 0.8;
        g.stroke();
        g.restore();
      } else if (p.k === "label") {
        const u = 1 - k;
        const pop = u < 0.12 ? 0.7 + (u / 0.12) * 0.45 : u < 0.2 ? 1.15 - ((u - 0.12) / 0.08) * 0.15 : 1;
        g.save();
        g.globalAlpha = Math.min(1, k * 2.5);
        g.translate(p.x, p.y - u * 10);
        g.scale(pop, pop);
        g.font = '700 13px "Geist", system-ui, sans-serif';
        g.textAlign = "center";
        const tw = g.measureText(p.text).width + 16;
        g.fillStyle = "rgba(10,12,8,0.72)";
        g.beginPath();
        g.roundRect(-tw / 2, -13, tw, 20, 7);
        g.fill();
        g.strokeStyle = p.c;
        g.lineWidth = 1.5;
        g.stroke();
        g.fillStyle = p.c;
        g.fillText(p.text, 0, 2);
        g.restore();
      }
    }
    for (const p of this.P) {
      if ((p.k !== "chk" && p.k !== "cas") || p.delay > 0) continue;
      g.save();
      g.translate(p.x, p.y - p.z * 0.9);
      g.rotate(p.rot);
      g.globalAlpha = Math.min(1, p.life / 0.5);
      if (p.k === "chk") {
        g.fillStyle = "#14130f";
        g.fillRect(-p.s - 0.4, -p.s * 0.7 - 0.4, p.s * 2 + 0.8, p.s * 1.4 + 0.8);
        g.fillStyle = p.c;
        g.fillRect(-p.s + 0.4, -p.s * 0.7 + 0.4, p.s * 2 - 0.8, p.s * 1.4 - 0.8);
      } else {
        const s = p.s;
        g.fillStyle = p.shell ? "#b8352a" : "#d9ad4f";
        g.fillRect(-3.2 * s, -1.3 * s, 6.4 * s, 2.6 * s);
        g.fillStyle = p.shell ? "#d9ad4f" : "#8a6a28";
        g.fillRect(2 * s, -1.3 * s, 1.2 * s, 2.6 * s);
        if (p.z > 0.5) {
          g.fillStyle = "rgba(255,250,220,0.9)";
          g.fillRect(-1.5 * s, -1.1 * s, 2 * s, 0.8 * s);
        }
      }
      g.restore();
    }
    g.restore();
  }

  private petal(g: CanvasRenderingContext2D, L: number, w: number) {
    g.beginPath();
    g.moveTo(0, -w * 0.3);
    g.quadraticCurveTo(L * 0.42, -w, L, 0);
    g.quadraticCurveTo(L * 0.42, w, 0, w * 0.3);
    g.closePath();
    g.fill();
  }

  private flash(g: CanvasRenderingContext2D, p: P) {
    const k = p.life / p.max;
    const m = (0.55 + 0.45 * k) * p.sc;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.ang);
    const layers: [string, number, number][] = [["#ff8a2a", 1, 0.85], ["#ffd25e", 0.72, 0.95], ["#ffffff", 0.42, 1]];
    for (const [c, s, al] of layers) {
      g.fillStyle = c;
      g.globalAlpha = al * Math.sqrt(k);
      const q = m * s;
      if (p.type === "cannon") {
        this.petal(g, 38 * q * p.j1, 14 * q);
        for (const sd of [-1, 1]) {
          g.save();
          g.translate(5 * m, 0);
          g.rotate(sd * 1.2);
          this.petal(g, 17 * q * p.j2, 8 * q);
          g.restore();
        }
      } else if (p.type === "fan") {
        for (let i = -2; i <= 2; i++) {
          g.save();
          g.rotate(i * 0.2);
          this.petal(g, (30 - Math.abs(i) * 4) * q, 9 * q);
          g.restore();
        }
      } else if (p.type === "mg") {
        this.petal(g, 18 * q, 6 * q);
        for (const r of [1.57, -1.57]) {
          g.save();
          g.rotate(r);
          this.petal(g, 7 * q, 3.5 * q);
          g.restore();
        }
      } else {
        for (let i = 0; i < 4; i++) {
          g.save();
          g.rotate(i * 1.5708);
          this.petal(g, (i % 2 ? 10 : 16) * q, 5 * q);
          g.restore();
        }
      }
    }
    g.restore();
  }

  // луч лазера игрока: пульсирует, вьются спирали энергии, бегут импульсы; цвет по фокусу
  private drawLaser(g: CanvasRenderingContext2D, now: number) {
    const L = this.laser;
    if (!L) return;
    const age = now - L.t;
    if (age > 0.25) return;
    const f = age < 0.12 ? 1 : Math.max(0, 1 - (age - 0.12) / 0.13);
    const t = this.time;
    const k = L.k;
    const [c1, c2] = LZ[Math.round(k * 4)];
    const P = L.pts;
    const n = P.length;
    const pulse = (1 + 0.12 * Math.sin(t * 42)) * (1 - 0.3 * k) * f;
    g.lineCap = "round";
    g.lineJoin = "round";
    const mc = L.cols;
    const layers: [string, number, number][] = [[c1, 7 + 3 * k, 0.24 + 0.1 * k], [c2, 3 + 1.5 * k, 0.65], ["#ffffff", 1.2 + 0.8 * k, 0.95]];
    // с усилениями снаружи ореол цвета усиления (по очереди, если их несколько)
    if (mc.length) layers.unshift([mc[Math.floor(t * 6) % mc.length], 12 + 3 * k, 0.3]);
    for (const [c, w, al] of layers) {
      g.strokeStyle = c;
      g.globalAlpha = al * f;
      g.lineWidth = Math.max(0.5, w * (c === "#ffffff" ? f : pulse));
      g.beginPath();
      g.moveTo(P[0], P[1]);
      for (let i = 2; i < n; i += 2) g.lineTo(P[i], P[i + 1]);
      g.stroke();
    }
    if (f >= 1) {
      // спирали и импульсы идут по всей ломаной: s0 — длина от дула до начала отрезка
      let s0 = 0;
      for (let i = 0; i + 3 < n; i += 2) {
        const x1 = P[i];
        const y1 = P[i + 1];
        const dx = P[i + 2] - x1;
        const dy = P[i + 3] - y1;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        // спирали: без усилений две цвета луча, с усилениями по одной на каждое усиление
        const spir = mc.length ? mc : [c2, c2];
        g.lineWidth = mc.length ? 1.4 : 1;
        g.globalAlpha = mc.length ? 0.9 : 0.4;
        for (let j = 0; j < spir.length; j++) {
          const ph = (j / spir.length) * TAU;
          g.strokeStyle = spir[j];
          g.beginPath();
          for (let s = 0; s <= len; s += 6) {
            const S = s0 + s;
            const o = (1.5 + 1.5 * (1 - k)) * Math.sin(S * 0.11 - t * 30 + ph) * Math.min(1, S / 30);
            const x = x1 + ux * s - uy * o;
            const y = y1 + uy * s + ux * o;
            if (s) g.lineTo(x, y);
            else g.moveTo(x, y);
          }
          g.stroke();
        }
        g.strokeStyle = "#ffffff";
        g.lineWidth = 1;
        g.globalAlpha = 0.7;
        const last = i + 4 >= n;
        for (let S = (t * 700) % 34; S < s0 + len - (last ? 10 : 0); S += 34) {
          const s = S - s0;
          if (s < 0) continue;
          const e = Math.min(len, s + 10);
          g.beginPath();
          g.moveTo(x1 + ux * s, y1 + uy * s);
          g.lineTo(x1 + ux * e, y1 + uy * e);
          g.stroke();
        }
        if (i > 0) this.blob(g, c2, x1, y1, 7 + 4 * k, 0.7);
        s0 += len;
      }
      this.blob(g, mc[0] ?? c2, P[0], P[1], 9 + 5 * k, 0.9);
      this.blob(g, "#ffffff", P[0], P[1], 4 + 2 * k, 1);
      this.blob(g, "#ffffff", P[n - 2], P[n - 1], 6 + 5 * k, 0.95);
      this.blob(g, c1, P[n - 2], P[n - 1], 16 + 12 * k, 0.55);
    }
    g.lineCap = "butt";
    g.lineJoin = "miter";
  }

  // свет: огонь, вспышки, искры, угольки, ударные волны, лазер, запальник огнемёта
  drawHigh(g: CanvasRenderingContext2D, now: number, pilot: { x: number; y: number } | null) {
    g.save();
    g.globalCompositeOperation = "lighter";
    const t = this.time;
    for (const p of this.P) {
      if (p.delay > 0) continue;
      const k = p.life / p.max;
      const u = 1 - k;
      switch (p.k) {
        case "fb":
          if (u < 0.6) this.blob(g, ramp(FIRE, u / 0.6), p.x, p.y, p.s * (1 - u * 0.25), (1 - u / 0.6) * 0.95 + 0.05);
          break;
        case "glow":
          if (!p.ground) this.blob(g, p.c, p.x, p.y, p.s * (0.6 + 0.4 * k), p.a * Math.pow(k, 1.4));
          break;
        case "fl":
          this.flash(g, p);
          break;
        case "spk": {
          const sp = Math.hypot(p.vx, p.vy) || 1;
          const len = clamp(sp * 0.035, 2, 20);
          g.globalAlpha = Math.min(1, k * 1.6);
          g.strokeStyle = p.c ? (u < 0.3 ? "#ffffff" : p.c) : p.cyan ? (u < 0.5 ? "#e6fbff" : "#7fd8ff") : ramp(SPK, u);
          g.lineWidth = p.w * (0.4 + 0.6 * k);
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.lineTo(p.x - (p.vx / sp) * len, p.y - (p.vy / sp) * len);
          g.stroke();
          break;
        }
        case "emb": {
          const fl = 0.6 + 0.4 * Math.sin(t * 40 + p.ph);
          this.blob(g, k > 0.6 ? "#ffd25e" : k > 0.3 ? "#ff8a2a" : "#c4401a", p.x, p.y, p.s * 3, k * fl * 0.9);
          break;
        }
        case "ring": {
          const r = p.s * (1 - Math.pow(1 - u, 3));
          g.globalAlpha = 1;
          g.strokeStyle = rgba(p.c, (1 - u) * 0.85);
          g.lineWidth = p.w * (1 - u) + 1;
          g.beginPath();
          g.arc(p.x, p.y, r, 0, TAU);
          g.stroke();
          break;
        }
        case "flm":
          if (u < 0.85 && !unseen(g, p.x, p.y, p.s * 3.2)) {
            const sp = Math.hypot(p.vx, p.vy);
            const st = 1 + Math.min(2.2, sp / 380);
            g.save();
            g.translate(p.x, p.y);
            g.rotate(Math.atan2(p.vy, p.vx));
            g.scale(st, 1);
            g.globalAlpha = Math.min(1, (1 - u / 0.85) * 0.8 + 0.15);
            dab(g, ramp(p.pal ?? FLAME, u / 0.85), 0, 0, p.s);
            g.restore();
          }
          break;
        case "patch": {
          const fl = Math.sin(t * 13 + p.ph);
          const f2 = Math.sin(t * 17 + p.ph * 2);
          const kk = Math.min(1, k * 1.6);
          this.blob(g, "#ff8a2a", p.x + fl * 2, p.y - 2, p.s * (1 + 0.2 * fl), 0.55 * kk);
          this.blob(g, "#ffd25e", p.x - f2 * 2, p.y - 4, p.s * 0.55, 0.6 * kk);
          this.blob(g, "#ff5a1e", p.x + 3, p.y + 1, p.s * 0.7, 0.4 * kk);
          break;
        }
        case "arc": {
          g.strokeStyle = p.c;
          g.lineCap = "round";
          const jag = (amp: number) => {
            const dx = p.x2 - p.x;
            const dy = p.y2 - p.y;
            const L = Math.hypot(dx, dy) || 1;
            g.beginPath();
            g.moveTo(p.x, p.y);
            for (let i = 1; i < 7; i++) {
              const o = (R() - 0.5) * amp;
              g.lineTo(p.x + (dx * i) / 7 - (dy / L) * o, p.y + (dy * i) / 7 + (dx / L) * o);
            }
            g.lineTo(p.x2, p.y2);
            g.stroke();
          };
          g.globalAlpha = k;
          g.lineWidth = 2.2;
          jag(p.w ? 16 : 3);
          g.lineWidth = 6;
          g.globalAlpha = k * 0.25;
          jag(p.w ? 10 : 2);
          break;
        }
        case "bolt": {
          // ломаная каждый кадр дрожит заново; число изломов по длине
          const dx = p.x2 - p.x;
          const dy = p.y2 - p.y;
          const L = Math.hypot(dx, dy) || 1;
          const n = Math.max(3, Math.min(14, Math.round(L / 16)));
          const amp = Math.min(14, L * 0.3);
          const ox: number[] = [];
          for (let i = 1; i < n; i++) ox.push((R() - 0.5) * amp);
          g.strokeStyle = p.c;
          g.lineCap = "round";
          g.lineJoin = "round";
          const path = () => {
            g.beginPath();
            g.moveTo(p.x, p.y);
            for (let i = 1; i < n; i++) g.lineTo(p.x + (dx * i) / n - (dy / L) * ox[i - 1], p.y + (dy * i) / n + (dx / L) * ox[i - 1]);
            g.lineTo(p.x2, p.y2);
            g.stroke();
          };
          g.globalAlpha = k * 0.28;
          g.lineWidth = p.w * 4;
          path();
          g.globalAlpha = k;
          g.lineWidth = p.w;
          path();
          g.strokeStyle = "#ffffff";
          g.globalAlpha = k * 0.85;
          g.lineWidth = Math.max(0.8, p.w * 0.4);
          path();
          g.lineJoin = "miter";
          break;
        }
        case "ray": {
          const f = Math.pow(k, 0.7);
          g.lineCap = "round";
          const rl: [string, number, number][] = [["#ff2442", 13, 0.28], [p.c, 4.5, 0.75], ["#ffffff", 1.6, 0.95]];
          for (const [c, w, al] of rl) {
            g.strokeStyle = c;
            g.globalAlpha = al * f;
            g.lineWidth = w * (0.4 + 0.6 * f);
            g.beginPath();
            g.moveTo(p.x, p.y);
            g.lineTo(p.x2, p.y2);
            g.stroke();
          }
          break;
        }
        case "line":
          g.strokeStyle = p.c;
          g.globalAlpha = k;
          g.lineWidth = p.w > 1 ? p.w : 2;
          g.lineCap = "round";
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.lineTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05);
          g.stroke();
          break;
        case "twinkle": {
          const f = 0.5 + 0.5 * Math.sin(t * 18 + p.ph);
          g.strokeStyle = p.c;
          g.globalAlpha = k * f;
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(p.x - p.s * 2, p.y);
          g.lineTo(p.x + p.s * 2, p.y);
          g.moveTo(p.x, p.y - p.s * 2);
          g.lineTo(p.x, p.y + p.s * 2);
          g.stroke();
          this.blob(g, p.c, p.x, p.y, p.s * 2, k * f);
          break;
        }
        case "bub":
          g.strokeStyle = p.c;
          g.globalAlpha = k;
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(p.x, p.y, p.s * (0.5 + u), 0, TAU);
          g.stroke();
          break;
        case "hex":
          g.strokeStyle = p.c;
          g.lineWidth = 2;
          for (let i = 0; i < 6; i++) {
            const q = (i / 6) * TAU;
            const cx = p.x + Math.cos(q) * p.s * 0.7;
            const cy = p.y + Math.sin(q) * p.s * 0.7;
            g.globalAlpha = k * (0.5 + 0.5 * Math.sin(t * 20 + i));
            g.beginPath();
            for (let j = 0; j <= 6; j++) {
              const b = (j / 6) * TAU + Math.PI / 6;
              g.lineTo(cx + Math.cos(b) * 10, cy + Math.sin(b) * 10);
            }
            g.stroke();
          }
          this.blob(g, p.c, p.x, p.y, p.s, k * 0.4);
          break;
        case "plus":
          g.fillStyle = p.c;
          g.globalAlpha = k;
          g.fillRect(p.x - p.s, p.y - p.s * 0.3, p.s * 2, p.s * 0.6);
          g.fillRect(p.x - p.s * 0.3, p.y - p.s, p.s * 0.6, p.s * 2);
          break;
        case "chk":
          if (p.burn && p.life > 0.6) this.blob(g, "#ff9a30", p.x, p.y - p.z * 0.9, 7, 0.7 * (0.6 + 0.4 * Math.sin(t * 30 + p.rot)));
          break;
      }
    }
    for (const f of this.flies) if (!f.landed) this.blob(g, "#ff9a30", f.x, f.y - f.z * 0.9, f.r * 0.9, 0.5);
    this.drawLaser(g, now);
    if (pilot) {
      const fl = 0.8 + 0.2 * Math.sin(t * 50);
      this.blob(g, "#4aa0ff", pilot.x, pilot.y, 7 * fl, 0.85);
      this.blob(g, "#c8e6ff", pilot.x, pilot.y, 3, 0.9);
    }
    g.restore();
  }

  // ракета в полёте: корпус с красной головкой и мерцающее пламя двигателя
  static rocket(g: CanvasRenderingContext2D, x: number, y: number, vx: number, vy: number, time: number, big: boolean) {
    const a = Math.atan2(vy, vx);
    const fl = 0.75 + 0.25 * Math.sin(time * 70 + x);
    const k = big ? 1 : 0.85;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(k, k);
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.55;
    dab(g, "#ff9a30", -10, 0, 16);
    g.globalAlpha = 0.9;
    for (const [c, L, w] of [["#ff9a30", 18, 6], ["#fff2b0", 10, 3.5]] as [string, number, number][]) {
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(-8, -w * 0.3);
      g.quadraticCurveTo(-8 - L * fl * 0.42, -w, -8 - L * fl, 0);
      g.quadraticCurveTo(-8 - L * fl * 0.42, w, -8, w * 0.3);
      g.closePath();
      g.fill();
    }
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
    g.fillStyle = "#cfc8b4";
    g.beginPath();
    g.roundRect(-9, -2.6, 16, 5.2, 2.6);
    g.fill();
    g.fillStyle = "#b8392a";
    g.fillRect(5, -2.6, 3, 5.2);
    g.fillStyle = "#6b6f62";
    g.fillRect(-9, -4.2, 4, 1.6);
    g.fillRect(-9, 2.6, 4, 1.6);
    g.restore();
  }

  // трассер снаряда: свечение, тающий хвост, яркая головка; tracer — у пулемёта светится каждая третья пуля
  static tracer(g: CanvasRenderingContext2D, x: number, y: number, vx: number, vy: number, kind: "ap" | "he" | "mg" | "mgDim" | "pel" | "enemy", color: string) {
    const sp = Math.hypot(vx, vy) || 1;
    const ca = vx / sp;
    const sa = vy / sp;
    const cfg = TRACER_CFG[kind];
    const len = cfg[0];
    const w = cfg[1];
    const c = kind === "enemy" ? color : cfg[2];
    const gl = cfg[3];
    const hr = cfg[4];
    const tx = x - ca * len;
    const ty = y - sa * len;
    g.save();
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.55;
    dab(g, c, x, y, gl);
    const gr = g.createLinearGradient(tx, ty, x, y);
    gr.addColorStop(0, rgba(c, 0));
    gr.addColorStop(1, rgba(c, 0.95));
    g.globalAlpha = 1;
    g.lineCap = "round";
    g.strokeStyle = gr;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(tx, ty);
    g.lineTo(x, y);
    g.stroke();
    g.strokeStyle = "rgba(255,255,240,0.9)";
    g.lineWidth = w * 0.45;
    g.beginPath();
    g.moveTo(x - ca * len * 0.35, y - sa * len * 0.35);
    g.lineTo(x, y);
    g.stroke();
    g.fillStyle = "#fffbe8";
    g.beginPath();
    g.arc(x, y, hr, 0, TAU);
    g.fill();
    g.restore();
  }
}
