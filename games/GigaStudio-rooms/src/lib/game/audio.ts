// Процедурный звук на WebAudio — без внешних файлов. Музыка (файлы) — в music.ts.
// Схема: эффекты и танк -> приглушение -> мир -> глушилка контузии -> смесь -> мягкий ограничитель -> громкость.
// Интерфейс (тревога, звон в ушах) идёт мимо глушилки.
import { Music } from "./music";
import type { HullKind } from "./types";

type Bus = "fx" | "tank" | "over" | "ui";
type Cat = "shot" | "boom" | "clang" | "hit";

// [сколько разом, минимальный зазор в секундах, разносить вместо пропуска]
const LIMITS: Record<Cat, [number, number, boolean]> = {
  shot: [8, 0.02, false],
  boom: [5, 0.035, true],
  clang: [4, 0.03, false],
  hit: [4, 0.03, false],
};

interface HullSound {
  speed: number;
  f0: number;
  f1: number;
  sub: number;
  lp: number;
  link: number; // длина звена гусеницы в пикселях: частота щелчков = скорость / link
  tb: number;
  srv: number;
  pitch: number;
}
const HULL_SOUND: Record<HullKind, HullSound> = {
  light: { speed: 205, f0: 34, f1: 90, sub: 0.25, lp: 950, link: 12, tb: 2700, srv: 105, pitch: 1.08 },
  medium: { speed: 175, f0: 28, f1: 74, sub: 0.35, lp: 800, link: 14, tb: 2100, srv: 88, pitch: 1 },
  heavy: { speed: 140, f0: 22, f1: 58, sub: 0.5, lp: 650, link: 17, tb: 1600, srv: 70, pitch: 0.9 },
};

interface GenSound {
  throb: number;
  jit: number;
  exh: number;
  turbo: number;
  whine: number;
  trk: number;
  srv: "grind" | "hydro" | "electric";
}
const GEN_SOUND: Record<1 | 2 | 3, GenSound> = {
  1: { throb: 0.6, jit: 0.22, exh: 1, turbo: 0, whine: 0, trk: 1, srv: "grind" },
  2: { throb: 0.34, jit: 0.06, exh: 0.75, turbo: 1, whine: 0, trk: 0.85, srv: "hydro" },
  3: { throb: 0.1, jit: 0, exh: 0.4, turbo: 0, whine: 1, trk: 0.7, srv: "electric" },
};
const ENGINE_LVL = 0.35; // двигатель на полном ходу примерно на 14 дБ тише пика выстрела
const RELOAD_SFX = new Set(["he", "shotgun", "rocket", "rail", "mlrs"]);

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
// NaN/Infinity в параметрах WebAudio бросает исключение: такие значения заменяем запасным
const fin = (v: number, d = 0) => (Number.isFinite(v) ? v : d);

function softClipCurve(): Float32Array<ArrayBuffer> {
  // вход x в [-1,1] означает сигнал 2x; выход делится на 2. До 0,8 звук не меняется
  const n = 4096;
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = (i / (n - 1)) * 4 - 2;
    const m = Math.abs(s);
    const y = m < 0.8 ? s : Math.sign(s) * (0.8 + 0.2 * Math.tanh((m - 0.8) / 0.2));
    a[i] = y / 2;
  }
  return a;
}

function pulseCurve(): Float32Array<ArrayBuffer> {
  // пила в короткие щелчки: звенья гусениц
  const n = 512;
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    a[i] = x < -0.5 ? Math.pow((-0.5 - x) / 0.5, 1.5) : 0;
  }
  return a;
}

interface Engine {
  H: HullSound;
  P: GenSound;
  hull: HullKind;
  gen: 1 | 2 | 3;
  r: number;
  kick: number;
  jv: number;
  jt: number;
  upd: number;
  src: AudioScheduledSourceNode[];
  out: GainNode;
  o1: OscillatorNode;
  o2: OscillatorNode;
  sub: OscillatorNode;
  lfo: OscillatorNode;
  lp: BiquadFilterNode;
  core: GainNode;
  exBp: BiquadFilterNode;
  ex: GainNode;
  tu?: OscillatorNode;
  tuG?: GainNode;
  w1?: OscillatorNode;
  w2?: OscillatorNode;
  wG?: GainNode;
  clk: OscillatorNode;
  tr: GainNode;
  rb: GainNode;
  sv: OscillatorNode;
  svBase: number;
  svK: number;
  srvG: GainNode;
}

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private mix: GainNode | null = null;
  private muffle: BiquadFilterNode | null = null;
  private duckG: GainNode | null = null;
  private buses: Partial<Record<Bus, GainNode>> = {};
  private noise: AudioBuffer | null = null;
  readonly music = new Music();
  muted = false;
  volume = 1; // громкость из настроек, 0..1
  private busVol: Record<"fx" | "tank" | "ui", number> = { fx: 1, tank: 0.35, ui: 1 };

  private voices: Partial<Record<Cat, number[]>> = {};
  private lastT: Partial<Record<Cat, number>> = {};
  private lastV: Partial<Record<Cat, { o: GainNode; base: number }>> = {};
  private vd = 0; // разнос текущего голоса во времени
  private pend: { pan: number; lp: number } | null = null; // место источника для ближайшего звука

  // танк игрока
  private hull: HullKind = "medium";
  private gen: 1 | 2 | 3 = 1;
  private eng: Engine | null = null;
  private alarmLv = 0;
  private alarmT = 0;

  // причины, по которым звук сейчас приостановлен: потеря фокуса, пауза платформы
  private holds = new Set<string>();

  init() {
    if (this.ctx) {
      if (this.ctx.state === "suspended" && this.holds.size === 0) void this.ctx.resume();
      return;
    }
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AC) return;
    const c = new AC();
    this.ctx = c;
    const G = (v: number) => {
      const n = c.createGain();
      n.gain.value = v;
      return n;
    };
    this.master = G(this.muted ? 0 : this.volume);
    this.master.connect(c.destination);
    const post = G(2);
    post.connect(this.master);
    const sh = c.createWaveShaper();
    sh.curve = softClipCurve();
    sh.oversample = "2x";
    sh.connect(post);
    const pre = G(0.5);
    pre.connect(sh);
    this.mix = G(0.5);
    this.mix.connect(pre);
    this.muffle = c.createBiquadFilter();
    this.muffle.type = "lowpass";
    this.muffle.frequency.value = 20000;
    this.muffle.Q.value = 0.7;
    this.muffle.connect(this.mix);
    const world = G(1);
    world.connect(this.muffle);
    this.duckG = G(1);
    this.duckG.connect(world);
    const fx = G(this.busVol.fx);
    fx.connect(this.duckG);
    const tank = G(this.busVol.tank);
    tank.connect(this.duckG);
    const over = G(this.busVol.fx);
    over.connect(world);
    const ui = G(this.busVol.ui);
    ui.connect(this.mix);
    this.buses = { fx, tank, over, ui };
    this.music.attach(c, this.mix); // мимо глушилки контузии
    const len = Math.floor(c.sampleRate * 2.5);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buf;
    if (this.holds.size > 0) void c.suspend();
  }

  // приостановка всего звука, не трогая громкость и mute игрока
  setHold(reason: string, on: boolean) {
    if (on) this.holds.add(reason);
    else this.holds.delete(reason);
    if (!this.ctx) return;
    if (this.holds.size > 0) {
      if (this.ctx.state === "running") void this.ctx.suspend();
    } else if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.applyGain();
  }

  setVolume(v: number) {
    this.volume = clamp(v, 0, 1);
    this.applyGain();
  }

  // громкость групп из настроек: эффекты боя, танк игрока, сигналы
  setBusVolumes(fx: number, tank: number, ui: number) {
    this.busVol = { fx: clamp(fx, 0, 1), tank: clamp(tank, 0, 1), ui: clamp(ui, 0, 1) };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const set = (b: Bus, v: number) => this.buses[b]?.gain.setTargetAtTime(v, t, 0.02);
    set("fx", this.busVol.fx);
    set("over", this.busVol.fx);
    set("tank", this.busVol.tank);
    set("ui", this.busVol.ui);
  }

  private applyGain() {
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  private ready(): boolean {
    return !!(this.ctx && this.mix && this.noise && !this.muted);
  }

  // место источника относительно игрока для ближайшего звука: стерео и глушение по расстоянию
  from(dx: number, dy: number) {
    const d = Math.hypot(dx, dy);
    const far = clamp((d - 300) / 900, 0, 1);
    this.pend = { pan: clamp(dx / 650, -1, 1) * 0.75, lp: 18000 * Math.pow(0.1, far) };
  }

  private voice(cat: Cat | null, vol: number, dur: number, prio = false, bus: Bus = "fx"): GainNode | null {
    vol = fin(vol);
    dur = fin(dur, 0.1);
    const sp = this.pend;
    this.pend = null;
    this.vd = 0;
    if (!this.ready()) return null;
    const c = this.ctx!;
    const t = c.currentTime;
    if (cat) {
      const [max, gap, stagger] = LIMITS[cat];
      const arr = (this.voices[cat] ?? []).filter((e) => e > t);
      this.voices[cat] = arr;
      if (!prio && arr.length >= max) {
        this.boostLast(cat);
        return null;
      }
      const last = this.lastT[cat] ?? -9;
      if (t - last < gap) {
        // взрывы одного кадра раскатываются с разносом 20…50 мс, а не складываются в фазе
        if (stagger) this.vd = last - t + gap * (0.6 + Math.random() * 0.8);
        else if (!prio) {
          this.boostLast(cat);
          return null;
        }
      }
      arr.push(t + this.vd + dur);
      this.lastT[cat] = t + this.vd;
    }
    const o = c.createGain();
    o.gain.value = vol;
    if (cat) this.lastV[cat] = { o, base: vol };
    let tail: AudioNode = o;
    if (sp && sp.lp < 16000) {
      const f = c.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = fin(sp.lp, 16000);
      f.Q.value = 0.5;
      tail.connect(f);
      tail = f;
    }
    if (sp && Math.abs(sp.pan) > 0.02 && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = clamp(fin(sp.pan), -1, 1);
      tail.connect(p);
      tail = p;
    }
    tail.connect(this.buses[bus]!);
    return o;
  }

  // лишний звук не играет, а делает громче последний такой же
  private boostLast(cat: Cat) {
    const lv = this.lastV[cat];
    if (lv) lv.o.gain.value = Math.min(lv.base * 1.6, lv.o.gain.value * 1.15);
  }

  private nb(o: GainNode, dur: number, vol: number, f0: number, f1: number, type: BiquadFilterType = "lowpass", q = 0.8, dl = 0) {
    const c = this.ctx!;
    const t = c.currentTime + this.vd + dl;
    const s = c.createBufferSource();
    s.buffer = this.noise!;
    s.playbackRate.value = 0.85 + Math.random() * 0.3;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(Math.max(vol, 0.0001), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(o);
    s.start(t, Math.random() * 0.4);
    s.stop(t + dur + 0.05);
  }

  private to(o: GainNode, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, dl = 0) {
    const c = this.ctx!;
    const t = c.currentTime + this.vd + dl;
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(Math.max(vol, 0.0001), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(o);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private duck(amount: number, dur: number) {
    if (!this.ctx || !this.duckG) return;
    const t = this.ctx.currentTime + this.vd;
    const g = this.duckG.gain;
    g.setTargetAtTime(1 - amount, t, 0.012);
    g.setTargetAtTime(1, t + dur * 0.35, dur * 0.4);
  }

  // own: выстрел игрока, получает слой своего поколения
  shoot(kind: string, vol = 1, own = false) {
    const o = this.voice("shot", vol, 0.8, own);
    if (!o) return;
    const p = own ? HULL_SOUND[this.hull].pitch : 1;
    switch (kind) {
      case "mg":
        this.nb(o, 0.07, 0.1, 2600 * p, 900 * p, "bandpass", 1.4);
        this.to(o, "square", 340 * p, 120 * p, 0.05, 0.05);
        break;
      case "he":
        this.nb(o, 0.28, 0.3, 1400, 180);
        this.to(o, "triangle", 110 * p, 40 * p, 0.22, 0.28);
        break;
      case "heavy":
        this.nb(o, 0.3, 0.34, 1000, 120);
        this.to(o, "triangle", 90 * p, 32 * p, 0.26, 0.3);
        break;
      case "light":
        this.nb(o, 0.1, 0.16, 2200, 500, "bandpass", 1.2);
        this.to(o, "square", 300 * p, 110 * p, 0.07, 0.1);
        break;
      case "shotgun":
        this.nb(o, 0.2, 0.32, 2200, 260);
        this.to(o, "triangle", 160 * p, 50 * p, 0.16, 0.22);
        break;
      case "rocket":
        this.nb(o, 0.4, 0.22, 1200, 220, "bandpass", 0.7);
        this.to(o, "sawtooth", 240 * p, 70 * p, 0.32, 0.1);
        break;
      case "mlrs":
        this.nb(o, 0.24, 0.2, 1500, 320, "bandpass", 0.8);
        this.to(o, "sawtooth", 210 * p, 65 * p, 0.22, 0.09);
        break;
      case "rail":
        this.railLayers(o, p);
        break;
      // огнемёт и лазер звучат каждые 0,2 с, поэтому тихо
      case "flame":
        this.nb(o, 0.22, 0.07, 900, 300, "bandpass", 0.6);
        break;
      case "laser":
        this.to(o, "sine", 1250, 1180, 0.2, 0.035);
        this.to(o, "square", 620, 600, 0.2, 0.012);
        break;
      default:
        this.nb(o, 0.16, 0.24, 2000 * p, 300 * p);
        this.to(o, "triangle", 150 * p, 55 * p, 0.13, 0.2);
    }
    if (own) this.genLayer(o, kind, this.gen, p);
  }

  // слой поколения: Mk.I литой с дребезгом, Mk.II плотный с раскатом, Mk.III хлёсткий с электрикой
  private genLayer(o: GainNode, kind: string, gen: 1 | 2 | 3, p: number) {
    if (kind === "flame") {
      if (gen === 1) this.nb(o, 0.12, 0.05, 400, 200, "lowpass", 1);
      if (gen === 3) this.nb(o, 0.18, 0.04, 2400, 1200, "bandpass", 2);
      return;
    }
    if (kind === "laser") {
      if (gen >= 2) this.to(o, "sine", 2500, 2470, 0.2, gen === 3 ? 0.014 : 0.008);
      if (gen === 3) this.to(o, "triangle", 310, 300, 0.2, 0.02);
      return;
    }
    if (kind === "mg") {
      if (gen === 1) {
        this.to(o, "square", 2300, 2100, 0.015, 0.018, 0.035);
        this.nb(o, 0.04, 0.05, 1200, 800, "bandpass", 3, 0.01);
      } else if (gen === 2) this.to(o, "sine", 150 * p, 70 * p, 0.06, 0.05);
      else {
        this.to(o, "sine", 160 * p, 60 * p, 0.07, 0.05);
        this.nb(o, 0.025, 0.04, 9000, 5000, "highpass", 0.8);
      }
      return;
    }
    if (kind === "rail") {
      if (gen === 1) this.nb(o, 0.25, 0.08, 400, 120, "lowpass", 1, 0.05);
      else if (gen === 2) this.to(o, "sine", 60 * p, 32 * p, 0.4, 0.1);
      else {
        this.to(o, "sine", 4200, 2600, 0.18, 0.03);
        this.to(o, "sine", 55 * p, 30 * p, 0.5, 0.12);
      }
      return;
    }
    if (kind === "rocket" || kind === "mlrs") {
      if (gen === 1) this.nb(o, 0.18, 0.08, 700, 300, "bandpass", 2, 0.03); // дребезг направляющих
      else this.nb(o, 0.45, gen === 3 ? 0.13 : 0.1, 350, 2600, "bandpass", 0.9, 0.04); // уходящий свист
      if (gen === 3) this.to(o, "sine", 70 * p, 34 * p, 0.25, 0.08);
      return;
    }
    // пушки: бронебойный, фугасный, дробовик
    if (gen === 1) {
      this.to(o, "triangle", 85 * p, 40 * p, 0.22, 0.07);
      this.nb(o, 0.12, 0.07, 1300, 900, "bandpass", 3, 0.02); // дребезг литой башни
      this.to(o, "triangle", 1750, 1550, 0.03, 0.05, 0.1); // звон гильзы
      this.nb(o, 0.03, 0.05, 6000, 3000, "highpass", 1, 0.1);
    } else if (gen === 2) {
      this.to(o, "sine", 64 * p, 30 * p, 0.32, 0.11);
      this.nb(o, 0.55, 0.08, 600, 70, "lowpass", 0.8, 0.03); // раскат
    } else {
      this.to(o, "sine", 56 * p, 27 * p, 0.36, 0.12);
      this.nb(o, 0.035, 0.1, 9000, 4500, "highpass", 0.9); // хлёсткий щелчок
      this.to(o, "sawtooth", 3200, 1500, 0.09, 0.022, 0.015); // электрический хвост
      this.nb(o, 0.6, 0.08, 520, 60, "lowpass", 0.8, 0.03);
    }
  }

  explosion(big = false, vol = 1) {
    const loud = big && vol > 0.75 && !this.pendFar();
    const o = this.voice("boom", vol, big ? 1.5 : 0.9, loud, loud ? "over" : "fx");
    if (!o) return;
    const v = big ? 1 : 0.75;
    this.nb(o, big ? 0.7 : 0.45, 0.5 * v, 900, 60);
    this.to(o, "sine", big ? 70 : 95, 26, big ? 0.55 : 0.38, 0.4 * v);
    this.nb(o, 0.12, 0.2 * v, 4000, 1200, "highpass", 0.6);
    this.nb(o, big ? 1.3 : 0.7, 0.15 * v, 320, 40, "lowpass", 0.7, 0.05); // раскат
    if (big) this.nb(o, 0.35, 0.06, 2600, 700, "bandpass", 1.2, 0.12); // осколки
    if (loud) this.duck(0.4, 0.5);
  }

  private pendFar(): boolean {
    return !!this.pend && this.pend.lp < 9000;
  }

  hit(vol = 1) {
    const o = this.voice("hit", vol, 0.1);
    if (!o) return;
    this.to(o, "square", 900, 500, 0.05, 0.09);
    this.nb(o, 0.05, 0.1, 3000, 1500, "bandpass", 2);
  }

  clang(vol = 1) {
    const o = this.voice("clang", vol, 0.1);
    if (!o) return;
    const k = 0.9 + Math.random() * 0.2;
    this.to(o, "triangle", 1300 * k, 700 * k, 0.07, 0.08);
    this.nb(o, 0.06, 0.08, 5000, 2500, "highpass", 1);
  }

  wood(vol = 1) {
    const o = this.voice("hit", vol, 0.1);
    if (!o) return;
    this.nb(o, 0.09, 0.16, 800, 200, "lowpass", 1);
    this.to(o, "triangle", 220, 90, 0.07, 0.1);
  }

  pickup() {
    const o = this.voice(null, 1, 0.2, true, "ui");
    if (!o) return;
    this.to(o, "sine", 620, 620, 0.08, 0.14);
    this.to(o, "sine", 930, 930, 0.14, 0.14);
  }

  horn() {
    const o = this.voice(null, 1, 0.6, true);
    if (!o) return;
    this.to(o, "sawtooth", 130, 130, 0.4, 0.12);
    this.to(o, "sawtooth", 98, 98, 0.55, 0.12);
  }

  // сирена перед выходом мини-босса Арены: вой вверх и вниз
  siren() {
    const o = this.voice(null, 1, 1.5, true);
    if (!o) return;
    for (const [dl, a, b] of [[0, 300, 620], [0.55, 620, 300]]) {
      this.to(o, "sawtooth", a, b, 0.62, 0.06, dl);
      this.to(o, "square", a / 2, b / 2, 0.62, 0.035, dl);
    }
  }

  // винт раскручивается: хлопки лопастей чаще и чаще
  rotor(dur: number, vol = 1) {
    const o = this.voice(null, vol, dur, true);
    if (!o) return;
    for (let t = 0; t < dur; ) {
      const k = Math.min(1, t / (dur * 0.6));
      this.nb(o, 0.09, 0.08 + k * 0.16, 520, 90, "lowpass", 1.1, t);
      t += 0.24 - k * 0.16;
    }
    this.to(o, "sawtooth", 60, 210, dur, 0.05);
  }

  // характерный «зап» рельсотрона: высокий свист и гул
  rail(vol = 1, own = false) {
    const o = this.voice("shot", vol, 0.6, own);
    if (!o) return;
    const p = own ? HULL_SOUND[this.hull].pitch : 1;
    this.railLayers(o, p);
    if (own) this.genLayer(o, "rail", this.gen, p);
  }

  private railLayers(o: GainNode, p: number) {
    this.to(o, "sawtooth", 1900, 70, 0.42, 0.2);
    this.nb(o, 0.3, 0.28, 6000, 700, "highpass", 0.7);
    this.to(o, "sine", 210 * p, 42 * p, 0.5, 0.16);
  }

  // зарядка рельсотрона: нарастающий вой катушек и гул
  railCharge(dur: number, vol = 1) {
    const o = this.voice(null, vol, dur, true);
    if (!o) return;
    this.to(o, "sawtooth", 160, 1500, dur, 0.07);
    this.to(o, "sine", 320, 2600, dur, 0.06);
    this.nb(o, dur, 0.05, 800, 7000, "bandpass", 3);
  }

  click() {
    const o = this.voice(null, 1, 0.1, true, "ui");
    if (!o) return;
    this.to(o, "square", 700, 500, 0.04, 0.06);
  }

  // рывок: короткий рёв двигателя и свист воздуха
  dash() {
    const o = this.voice(null, 1, 0.3, true);
    if (!o) return;
    this.nb(o, 0.22, 0.2, 700, 2600, "bandpass", 0.9);
    this.to(o, "sawtooth", 90, 180, 0.18, 0.08);
  }

  zap(vol = 1) {
    const o = this.voice("hit", vol, 0.1);
    if (!o) return;
    this.to(o, "square", 1700, 900, 0.05, 0.05);
    this.nb(o, 0.06, 0.08, 6000, 3000, "highpass", 1.2);
  }

  // синергия собрана: короткий восходящий аккорд
  synergy() {
    const o = this.voice(null, 1, 0.6, true, "ui");
    if (!o) return;
    this.to(o, "triangle", 523, 523, 0.18, 0.12);
    this.to(o, "triangle", 659, 659, 0.26, 0.1);
    this.to(o, "triangle", 784, 784, 0.4, 0.1);
    this.to(o, "sine", 1568, 1046, 0.5, 0.05);
  }

  freeze(vol = 1) {
    const o = this.voice(null, vol, 0.3, false);
    if (!o) return;
    this.to(o, "sine", 2400, 1200, 0.18, 0.1);
    this.nb(o, 0.25, 0.18, 7000, 2500, "highpass", 0.8);
  }

  // ---------- танк игрока ----------

  // корпус и поколение игрока: тон двигателя, гусениц, слой выстрелов
  setTank(hull: HullKind, gen: 1 | 2 | 3) {
    if (hull === this.hull && gen === this.gen) return;
    this.hull = hull;
    this.gen = gen;
    if (this.eng) this.engineStart();
  }

  // попадание по игроку: глухой удар по броне и звон металла; тяжёлое ещё и оглушает
  playerHit(frac: number) {
    const o = this.voice(null, 1, 0.6, true, "over");
    if (!o) return;
    const v = clamp(0.6 + frac * 2.5, 0.6, 1.2);
    this.to(o, "sine", 95, 42, 0.3, 0.42 * v);
    for (const f of [430, 1170, 1890]) {
      const k = 0.95 + Math.random() * 0.1;
      this.to(o, "sine", f * k, f * k * 0.97, 0.5, 0.045 * v);
    }
    this.nb(o, 0.1, 0.2 * v, 2400, 900, "bandpass", 1.5);
    this.nb(o, 0.4, 0.22 * v, 500, 60, "lowpass", 0.8);
    if (frac >= 0.12) this.contuse(frac);
  }

  private contuse(frac: number) {
    const t = this.ctx!.currentTime;
    const deep = clamp((frac - 0.12) / 0.2, 0, 1);
    const f = this.muffle!.frequency;
    f.setTargetAtTime(900 - 450 * deep, t + 0.03, 0.02);
    f.setTargetAtTime(20000, t + 0.3 + 0.5 * deep, 0.3 + 0.3 * deep);
    this.duck(0.3, 0.6);
    const o = this.voice(null, 1, 2.2, true, "ui");
    if (o) this.to(o, "sine", 3300, 3240, 1.1 + deep, 0.02 + 0.02 * deep, 0.05);
  }

  // орудие перезарядилось: лязг затвора, помпа, подача ракет; у Mk.III автомат заряжания
  reloadReady(kind: string) {
    if (!RELOAD_SFX.has(kind)) return;
    const o = this.voice(null, 1, 0.6, true);
    if (!o) return;
    const gen = this.gen;
    if (gen === 3) {
      this.to(o, "sawtooth", 300, 800, 0.14, 0.018);
      this.nb(o, 0.14, 0.03, 1500, 3000, "bandpass", 4);
      this.to(o, "triangle", 2100, 2000, 0.02, 0.06, 0.15);
      this.to(o, "sine", 1320, 1320, 0.06, 0.035, 0.2);
      return;
    }
    switch (kind) {
      case "shotgun":
        this.nb(o, 0.07, 0.13, 900, 1600, "bandpass", 1.5);
        this.nb(o, 0.06, 0.15, 1500, 700, "bandpass", 1.5, 0.13);
        this.to(o, "triangle", 620, 420, 0.04, 0.06, 0.13);
        break;
      case "rocket":
      case "mlrs": {
        const n = kind === "mlrs" ? 2 : 1;
        this.nb(o, 0.2 * n, 0.07, 500, 1400, "bandpass", 2);
        this.to(o, "triangle", 700, 500, 0.05, 0.1, 0.2 * n);
        this.nb(o, 0.04, 0.08, 3000, 1500, "bandpass", 2, 0.2 * n);
        break;
      }
      case "rail":
        this.to(o, "sine", 700, 1600, 0.14, 0.05);
        this.to(o, "sine", 1600, 1600, 0.08, 0.03, 0.14);
        break;
      default: {
        const dl = gen === 1 ? 0.1 : 0.075;
        this.to(o, "triangle", 1500, 1350, 0.03, 0.07);
        this.nb(o, 0.03, 0.06, 5000, 2500, "highpass", 1);
        this.to(o, "triangle", 300, 220, 0.07, gen === 1 ? 0.13 : 0.1, dl);
        this.nb(o, 0.06, 0.1, 900, 300, "lowpass", 1, dl);
      }
    }
  }

  // тревога низкой прочности: 0 нет, 1 ниже 30%, 2 ниже 15%
  setAlarm(level: number) {
    this.alarmLv = level;
  }

  private alarmBeep() {
    const o = this.voice(null, 1, 0.5, true, "ui");
    if (!o) return;
    this.to(o, "triangle", 990, 990, 0.075, 0.07);
    this.to(o, "square", 990, 990, 0.075, 0.012);
    this.to(o, "triangle", 785, 785, 0.095, 0.07, 0.11);
    this.to(o, "square", 785, 785, 0.095, 0.012, 0.11);
  }

  // раз в кадр: тревога и сброс места источника
  frame(dt: number) {
    this.pend = null;
    if (!this.alarmLv) {
      this.alarmT = 0;
      return;
    }
    this.alarmT -= dt;
    if (this.alarmT > 0) return;
    this.alarmT = this.alarmLv >= 2 ? 0.7 : 1.35;
    this.alarmBeep();
  }

  // s: скорость 0..1 от максимума, thr: газ нажат, turn: поворот корпуса, w: скорость башни 0..1
  tank(s: number, thr: number, turn: number, w: number, dt: number) {
    if (!this.ctx || !this.noise) return;
    if (!this.eng) this.engineStart();
    const E = this.eng;
    if (!E) return;
    s = fin(s);
    thr = fin(thr);
    turn = fin(turn);
    w = fin(w);
    dt = fin(dt);
    if (!Number.isFinite(E.r)) E.r = 0;
    if (!Number.isFinite(E.kick)) E.kick = 0;
    E.kick = Math.max(0, E.kick - dt * 0.6);
    const target = clamp(0.16 + 0.66 * s + 0.12 * thr + 0.08 * turn + E.kick, 0, 1);
    E.r += (target - E.r) * Math.min(1, dt * 2.5);
    E.upd -= dt;
    if (E.upd > 0) return;
    E.upd = 1 / 30;
    const t = this.ctx.currentTime;
    const r = E.r;
    const H = E.H;
    const P = E.P;
    const k = 0.06;
    if (P.jit) {
      E.jt -= 1 / 30;
      if (E.jt <= 0) {
        E.jt = 0.07 + Math.random() * 0.16;
        E.jv = (Math.random() - 0.5) * P.jit;
      }
    }
    const f = H.f0 + (H.f1 - H.f0) * r;
    E.o1.frequency.setTargetAtTime(f, t, k);
    E.o2.frequency.setTargetAtTime(f * 1.013, t, k);
    E.sub.frequency.setTargetAtTime(f / 2, t, k);
    E.lfo.frequency.setTargetAtTime(f * 0.5 * (1 + E.jv), t, 0.03);
    E.lp.frequency.setTargetAtTime(H.lp * (0.55 + 1.3 * r), t, k);
    E.core.gain.setTargetAtTime(0.1 + 0.1 * r, t, k);
    E.exBp.frequency.setTargetAtTime(220 + 700 * r, t, k);
    E.ex.gain.setTargetAtTime(P.exh * (0.15 + 0.35 * r), t, k);
    if (E.tu && E.tuG) {
      E.tu.frequency.setTargetAtTime(1300 + 2600 * r * r, t, 0.15);
      E.tuG.gain.setTargetAtTime((0.012 * Math.max(0, r - 0.35)) / 0.65, t, 0.15);
    }
    if (E.w1 && E.w2 && E.wG) {
      const wf = 2300 + 2600 * r;
      E.w1.frequency.setTargetAtTime(wf, t, 0.2);
      E.w2.frequency.setTargetAtTime(wf * 1.505, t, 0.2);
      E.wG.gain.setTargetAtTime(0.008 + 0.01 * r, t, 0.2);
    }
    E.clk.frequency.setTargetAtTime(Math.max(0.5, (s * H.speed) / H.link), t, 0.05);
    E.tr.gain.setTargetAtTime(P.trk * 0.9 * clamp(s * 1.6, 0, 1), t, 0.06);
    E.rb.gain.setTargetAtTime(0.6 * clamp(s, 0, 1), t, 0.08);
    E.srvG.gain.setTargetAtTime(E.svK * clamp(w, 0, 1), t, 0.04);
    E.sv.frequency.setTargetAtTime(E.svBase * (0.85 + 0.3 * clamp(w, 0, 1)), t, 0.05);
  }

  // петля двигателя, гусениц и привода башни
  private engineStart() {
    this.engineStop(true);
    if (!this.ctx || !this.noise || !this.buses.tank) return;
    const c = this.ctx;
    const t = c.currentTime;
    const G = (v: number) => {
      const n = c.createGain();
      n.gain.value = v;
      return n;
    };
    const bq = (type: BiquadFilterType, f: number, q: number) => {
      const b = c.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };
    const src: AudioScheduledSourceNode[] = [];
    const osc = (type: OscillatorType, f: number) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.start(t);
      src.push(o);
      return o;
    };
    const H = HULL_SOUND[this.hull];
    const P = GEN_SOUND[this.gen];
    const out = G(0);
    out.gain.setTargetAtTime(ENGINE_LVL, t, 0.12);
    out.connect(this.buses.tank);
    const nz = c.createBufferSource();
    nz.buffer = this.noise;
    nz.loop = true;
    nz.start(t);
    src.push(nz);
    // двигатель: две пилы и суббас, «пыхтение» цилиндров через модуляцию
    const o1 = osc("sawtooth", H.f0);
    const o2 = osc("sawtooth", H.f0 * 1.013);
    const sub = osc("sine", H.f0 / 2);
    const lp = bq("lowpass", H.lp, 0.9);
    o1.connect(lp);
    o2.connect(lp);
    const amp = G(1 - P.throb / 2);
    lp.connect(amp);
    const subG = G(H.sub);
    sub.connect(subG);
    subG.connect(amp);
    const core = G(0.08);
    amp.connect(core);
    core.connect(out);
    const lfo = osc("sine", H.f0 / 2);
    const depth = G(P.throb / 2);
    lfo.connect(depth);
    depth.connect(amp.gain);
    // выхлоп
    const exBp = bq("bandpass", 300, 0.9);
    nz.connect(exBp);
    const exAmp = G(1 - P.throb / 2);
    exBp.connect(exAmp);
    depth.connect(exAmp.gain);
    const ex = G(0);
    exAmp.connect(ex);
    ex.connect(out);
    const E: Engine = {
      H, P, hull: this.hull, gen: this.gen, r: 0.15, kick: 0.55, jv: 0, jt: 0, upd: 0, src, out,
      o1, o2, sub, lfo, lp, core, exBp, ex,
      clk: o1, tr: ex, rb: ex, sv: o1, svBase: 0, svK: 0, srvG: ex,
    };
    // турбонаддув Mk.II, турбина Mk.III
    if (P.turbo) {
      E.tu = osc("sine", 1400);
      E.tuG = G(0);
      E.tu.connect(E.tuG);
      E.tuG.connect(out);
    }
    if (P.whine) {
      E.w1 = osc("sine", 2400);
      E.w2 = osc("sine", 3600);
      E.wG = G(0);
      E.w1.connect(E.wG);
      const w2g = G(0.4);
      E.w2.connect(w2g);
      w2g.connect(E.wG);
      E.wG.connect(out);
      const hum = osc("sine", 100);
      const hg = G(0.025);
      hum.connect(hg);
      hg.connect(out);
    }
    // гусеницы: щелчки звеньев и низкий гул
    const trBp = bq("bandpass", H.tb, 1.6);
    nz.connect(trBp);
    const gate = G(0);
    trBp.connect(gate);
    E.clk = osc("sawtooth", 1);
    const shp = c.createWaveShaper();
    shp.curve = pulseCurve();
    E.clk.connect(shp);
    shp.connect(gate.gain);
    E.tr = G(0);
    gate.connect(E.tr);
    E.tr.connect(out);
    const rbLp = bq("lowpass", 150, 0.7);
    nz.connect(rbLp);
    E.rb = G(0);
    rbLp.connect(E.rb);
    E.rb.connect(out);
    // привод башни
    E.srvG = G(0);
    E.srvG.connect(out);
    if (P.srv === "electric") {
      E.sv = osc("sine", 1500);
      E.svBase = 1500;
      E.svK = 0.2;
      const svg = G(0.06);
      E.sv.connect(svg);
      svg.connect(E.srvG);
      const s2 = osc("sawtooth", 140);
      const b = bq("bandpass", 1400, 3);
      s2.connect(b);
      b.connect(E.srvG);
    } else {
      const grind = P.srv === "grind";
      E.svBase = H.srv * (grind ? 0.8 : 1.1);
      E.sv = osc("sawtooth", E.svBase);
      E.svK = grind ? 0.25 : 0.2;
      const b = bq("bandpass", grind ? 520 : 850, grind ? 3 : 5);
      E.sv.connect(b);
      b.connect(E.srvG);
      if (grind) {
        const b2 = bq("bandpass", 1900, 6);
        const ng = G(0.5);
        nz.connect(b2);
        b2.connect(ng);
        ng.connect(E.srvG);
      }
    }
    this.eng = E;
    // стартер
    const so = this.voice(null, 1, 0.8, true, "tank");
    if (so) {
      this.to(so, "sawtooth", 26, 48, 0.55, 0.05);
      this.nb(so, 0.5, 0.08, 300, 900, "bandpass", 1);
    }
  }

  // глушит двигатель и тревогу: пауза, меню, гибель
  engineStop(fast = false) {
    this.alarmLv = 0;
    const E = this.eng;
    if (!E || !this.ctx) return;
    this.eng = null;
    const t = this.ctx.currentTime;
    const d = fast ? 0.05 : 0.35;
    const g = E.out.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
    else g.cancelScheduledValues(t);
    g.setTargetAtTime(0, t, d / 3);
    for (const s of E.src) {
      try {
        s.stop(t + d + 0.15);
      } catch {
        // уже остановлен
      }
    }
    setTimeout(() => E.out.disconnect(), (d + 0.4) * 1000);
  }
}
