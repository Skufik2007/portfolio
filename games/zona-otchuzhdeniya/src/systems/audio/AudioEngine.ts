/**
 * Звуковой движок на Web Audio. При инициализации все звуки синтезируются процедурно, затем
 * в фоне подгружаются записи из библиотеки CC0 (SoundLibrary: выстрелы, шаги, попадания, двери…)
 * и заменяют синтез; если файл не декодировался — остаётся синтез. Пространственность —
 * стереопанорама + громкость по расстоянию, приглушение фильтром, если звук пришёл через стену.
 */
import { SOUND_LIBRARY, soundUrl } from './SoundLibrary';

type Synth = (sr: number) => Float32Array;

function env(t: number, attack: number, decay: number): number {
  if (t < attack) return t / attack;
  return Math.exp(-(t - attack) / decay);
}

function noiseFill(len: number): Float32Array {
  const a = new Float32Array(len);
  for (let i = 0; i < len; i++) a[i] = Math.random() * 2 - 1;
  return a;
}

/** Простой однополюсный НЧ-фильтр по месту. */
function lowpass(a: Float32Array, k: number): Float32Array {
  let y = 0;
  for (let i = 0; i < a.length; i++) {
    y += k * (a[i] - y);
    a[i] = y;
  }
  return a;
}

function highpass(a: Float32Array, k: number): Float32Array {
  let y = 0;
  let prev = 0;
  for (let i = 0; i < a.length; i++) {
    y = k * (y + a[i] - prev);
    prev = a[i];
    a[i] = y;
  }
  return a;
}

function normalize(a: Float32Array, peak = 0.9): Float32Array {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]));
  if (m > 0) for (let i = 0; i < a.length; i++) a[i] = (a[i] / m) * peak;
  return a;
}

function gunshot(dur: number, thumpHz: number, crack: number, tail: number, lp: number): Synth {
  return (sr) => {
    const n = Math.floor(sr * dur);
    const noise = lowpass(noiseFill(n), lp);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const body = noise[i] * env(t, 0.001, tail);
      const thump = Math.sin(2 * Math.PI * thumpHz * t * (1 - t * 0.8)) * env(t, 0.002, 0.06) * 0.9;
      const cr = (Math.random() * 2 - 1) * env(t, 0.0005, 0.006) * crack;
      out[i] = body + thump + cr;
    }
    return normalize(out);
  };
}

function step(tone: number, dur: number, lp: number, ring = 0): Synth {
  return (sr) => {
    const n = Math.floor(sr * dur);
    const noise = lowpass(noiseFill(n), lp);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      out[i] = noise[i] * env(t, 0.004, dur * 0.25) + Math.sin(2 * Math.PI * tone * t) * env(t, 0.002, 0.03) * 0.4 + Math.sin(2 * Math.PI * (tone * 4.3) * t) * env(t, 0.001, 0.08) * ring;
    }
    return normalize(out, 0.7);
  };
}

function crunchy(dur: number, clicks: number): Synth {
  return (sr) => {
    const n = Math.floor(sr * dur);
    const out = new Float32Array(n);
    for (let c = 0; c < clicks; c++) {
      const start = Math.floor(Math.random() * n * 0.7);
      const len = Math.floor(sr * 0.012);
      for (let i = 0; i < len && start + i < n; i++) out[start + i] += (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.3));
    }
    return normalize(highpass(out, 0.9), 0.6);
  };
}

function click(freq: number, dur = 0.05, second = 0): Synth {
  return (sr) => {
    const n = Math.floor(sr * (dur + second + 0.05));
    const out = new Float32Array(n);
    const hit = (offset: number, f: number) => {
      const s = Math.floor(offset * sr);
      for (let i = 0; i < sr * 0.04 && s + i < n; i++) {
        const t = i / sr;
        out[s + i] += (Math.sin(2 * Math.PI * f * t) * 0.6 + (Math.random() * 2 - 1) * 0.5) * Math.exp(-t / 0.008);
      }
    };
    hit(0, freq);
    if (second) hit(second, freq * 0.8);
    return normalize(out, 0.6);
  };
}

function sweep(f0: number, f1: number, dur: number, noiseAmt = 0.2, decay = 0.3): Synth {
  return (sr) => {
    const n = Math.floor(sr * dur);
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const f = f0 + (f1 - f0) * (t / dur);
      ph += (2 * Math.PI * f) / sr;
      out[i] = (Math.sin(ph) + (Math.random() * 2 - 1) * noiseAmt) * env(t, 0.01, decay);
    }
    return normalize(out, 0.6);
  };
}

/** Мягкий тон с плавным нарастанием и затуханием (звон в ушах). */
function softTone(freq: number, dur: number, attack: number, release: number): Synth {
  return (sr) => {
    const n = Math.floor(sr * dur);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const a = Math.min(1, t / attack) * Math.min(1, (dur - t) / release);
      // лёгкое биение, чтобы тон не был «стерильным» писком
      out[i] = Math.sin(2 * Math.PI * freq * t) * (0.85 + 0.15 * Math.sin(2 * Math.PI * 3 * t)) * a;
    }
    return normalize(out, 0.5);
  };
}

function rustle(dur: number, lp: number, mod: number): Synth {
  return (sr) => {
    const n = Math.floor(sr * dur);
    const noise = lowpass(noiseFill(n), lp);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const m = 0.5 + 0.5 * Math.sin(2 * Math.PI * mod * t + Math.sin(t * 13) * 2);
      noise[i] *= m * Math.sin(Math.PI * (t / dur));
    }
    return normalize(noise, 0.5);
  };
}

function explosion(dur: number): Synth {
  return (sr) => {
    const n = Math.floor(sr * dur);
    const noise = lowpass(noiseFill(n), 0.08);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      out[i] = noise[i] * env(t, 0.003, 0.5) * 1.5 + Math.sin(2 * Math.PI * 45 * t) * env(t, 0.005, 0.35);
    }
    return normalize(out, 0.95);
  };
}

/** Выстрел гранатомёта: хлопок вышибного заряда + шипящий рёв уходящей ракеты. */
function rocketLaunch(dur: number): Synth {
  return (sr) => {
    const n = Math.floor(sr * dur);
    const hiss = highpass(noiseFill(n), 0.7);
    const boom = lowpass(noiseFill(n), 0.06);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      out[i] = boom[i] * env(t, 0.002, 0.18) * 1.6 + Math.sin(2 * Math.PI * 55 * t) * env(t, 0.003, 0.12) + hiss[i] * env(t, 0.05, dur * 0.45) * 0.55;
    }
    return normalize(out, 0.95);
  };
}

function voice(base: number, syllables: number): Synth {
  return (sr) => {
    const dur = 0.18 * syllables;
    const n = Math.floor(sr * dur);
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const syl = Math.floor(t / 0.18);
      const f = base * (1 + 0.15 * Math.sin(syl * 2.3) + 0.05 * Math.sin(t * 30));
      ph += (2 * Math.PI * f) / sr;
      const saw = ((ph / (2 * Math.PI)) % 1) * 2 - 1;
      const local = (t % 0.18) / 0.18;
      out[i] = saw * Math.sin(Math.PI * local) * 0.8;
    }
    return normalize(lowpass(out, 0.15), 0.5);
  };
}

function loopPad(freqs: number[], dur: number): Synth {
  return (sr) => {
    const n = Math.floor(sr * dur);
    const out = new Float32Array(n);
    for (const f of freqs) {
      const cycles = Math.round(f * dur);
      const ff = cycles / dur;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        out[i] += Math.sin(2 * Math.PI * ff * t) * (0.6 + 0.4 * Math.sin((2 * Math.PI * t) / dur)) / freqs.length;
      }
    }
    return normalize(out, 0.35);
  };
}

function windLoop(dur: number, lp: number): Synth {
  return (sr) => {
    const n = Math.floor(sr * dur);
    const a = lowpass(lowpass(noiseFill(n), lp), lp);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      a[i] *= 0.6 + 0.4 * Math.sin((2 * Math.PI * t * 2) / dur);
    }
    // сглаживание стыка
    const fade = Math.floor(sr * 0.2);
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      a[i] = a[i] * k + a[n - fade + i] * (1 - k);
    }
    return normalize(a.subarray(0, n - fade), 0.4);
  };
}

/** Редкие мягкие трели сверчков (без резкого высокого писка). */
function crickets(dur: number, groups: number): Synth {
  return (sr) => {
    const n = Math.floor(sr * dur);
    const out = new Float32Array(n);
    for (let c = 0; c < groups; c++) {
      const start = Math.random() * dur * 0.9;
      const f = 3300 + Math.random() * 700;
      const amp = 0.4 + Math.random() * 0.6;
      for (let k = 0; k < 3; k++) {
        const s = Math.floor((start + k * 0.06) * sr);
        const len = sr * 0.035;
        for (let i = 0; i < len && s + i < n; i++) {
          const e = Math.sin((Math.PI * i) / len);
          out[s + i] += Math.sin((2 * Math.PI * f * i) / sr) * e * e * amp;
        }
      }
    }
    return normalize(lowpass(out, 0.6), 0.2);
  };
}

/** Мягкое ограничение пиков: до knee сигнал не меняется, выше — плавно прижимается к 1. */
function softClipCurve(size: number, knee: number): Float32Array<ArrayBuffer> {
  const c = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee));
    c[i] = Math.sign(x) * y;
  }
  return c;
}

const SYNTHS: Record<string, Synth[]> = {
  shot_pistol: [gunshot(0.35, 110, 0.8, 0.07, 0.35), gunshot(0.35, 120, 0.8, 0.075, 0.33)],
  shot_rifle: [gunshot(0.6, 80, 1.0, 0.12, 0.3), gunshot(0.6, 85, 1.0, 0.13, 0.28)],
  shot_heavy: [gunshot(0.9, 60, 1.0, 0.2, 0.22)],
  shot_shotgun: [gunshot(0.8, 55, 0.7, 0.18, 0.18)],
  shot_supp: [gunshot(0.25, 140, 0.25, 0.04, 0.12)],
  shot_far: [gunshot(0.9, 50, 0.1, 0.25, 0.05)],
  step_grass: [step(90, 0.12, 0.08), step(100, 0.12, 0.07)],
  step_dirt: [step(110, 0.1, 0.1)],
  step_gravel: [crunchy(0.14, 7), crunchy(0.14, 8)],
  step_asphalt: [step(160, 0.08, 0.25)],
  step_concrete: [step(170, 0.08, 0.3), step(180, 0.08, 0.28)],
  step_wood: [step(140, 0.11, 0.2, 0.1)],
  step_metal: [step(260, 0.18, 0.4, 0.35), step(240, 0.18, 0.4, 0.3)],
  step_water: [rustle(0.25, 0.3, 20)],
  step_tile: [step(200, 0.07, 0.35)],
  step_sand: [crunchy(0.12, 4)],
  step_linoleum: [step(150, 0.07, 0.2)],
  reload: [click(900, 0.05, 0.28)],
  mag_out: [click(700, 0.05)],
  mag_in: [click(1100, 0.05, 0.12)],
  mag_drop: [step(300, 0.12, 0.4, 0.3)],
  // затвор: отчётливое «клац-клац» (открыл — закрыл, дослал патрон)
  bolt: [click(650, 0.05, 0.3)],
  // патрон в магазин/ствол: тонкий короткий щелчок
  round_in: [click(1750, 0.03, 0.08)],
  pump: [click(500, 0.05, 0.22)],
  dryfire: [click(1400, 0.03)],
  door: [sweep(220, 160, 0.5, 0.3, 0.4)],
  door_locked: [crunchy(0.25, 5)],
  door_unlock: [click(1300, 0.04, 0.15)],
  search: [rustle(0.6, 0.25, 7)],
  meds: [rustle(0.5, 0.3, 11)],
  pickup: [rustle(0.2, 0.25, 15)],
  bush: [rustle(0.35, 0.35, 9)],
  impact_concrete: [crunchy(0.08, 3)],
  impact_metal: [sweep(2200, 1900, 0.2, 0.3, 0.06)],
  impact_wood: [step(180, 0.08, 0.15)],
  impact_glass: [crunchy(0.2, 10)],
  impact_dirt: [step(80, 0.08, 0.1)],
  impact_flesh: [step(70, 0.12, 0.06)],
  ricochet: [sweep(3200, 1400, 0.35, 0.1, 0.2)],
  explosion: [explosion(1.6)],
  rocket_launch: [rocketLaunch(1.8)],
  pzf_arm: [click(520, 0.06, 0.3)],
  flashbang: [explosion(0.8)],
  tinnitus: [softTone(2900, 3, 0.35, 1.4)],
  breath: [rustle(0.9, 0.1, 1.2)],
  pain: [voice(140, 1), voice(125, 1)],
  voice: [voice(115, 3), voice(130, 2), voice(105, 4)],
  switch: [click(300, 0.08, 0.1)],
  flare: [rustle(1.2, 0.5, 30)],
  grenade_bounce: [sweep(1800, 1500, 0.1, 0.2, 0.03)],
  melee: [sweep(300, 120, 0.2, 0.9, 0.08)],
  hit_me: [step(60, 0.2, 0.05)],
  ui_click: [click(1500, 0.02)],
  beep: [sweep(880, 880, 0.12, 0, 0.08)],
  heartbeat: [step(50, 0.3, 0.04)],
  amb_wind: [windLoop(9, 0.02)],
  amb_crickets: [crickets(10, 14)],
  music_hub: [loopPad([55, 82.4, 110, 164.8], 12)],
};

export interface PlayOptions {
  volume?: number;
  /** -1..1 */
  pan?: number;
  muffled?: boolean;
  rate?: number;
  /** Мимо узла оглушения (звон в ушах). */
  bypassDuck?: boolean;
}

/** Выравнивание громкости записи: пик всех каналов приводится к peak. */
function normalizePeak(buf: AudioBuffer, peak: number): AudioBuffer {
  let m = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
  }
  if (m > 0) {
    const k = peak / m;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] *= k;
    }
  }
  return buf;
}

/** Максимум одновременно звучащих эффектов (тихие отбрасываются при перегрузке). */
const MAX_VOICES = 48;
/** На сколько секунд вперёд планируются отрезки фоновых петель. */
const AMBIENT_LOOKAHEAD = 20;
const AMBIENT_TICK_MS = 500;

/**
 * Фоновая петля без loop=true: буфер проигрывается отрезками встык, у каждого — явное
 * время остановки. В Chromium зацикленный AudioBufferSourceNode иногда «застревает»
 * на последних 128 сэмплах буфера и бесконечно их повторяет — получается писк/зуд
 * на 375 Гц. Отрезки с явным stop() так застрять не могут.
 */
class AmbientLoop {
  private next: number;
  private readonly live: AudioBufferSourceNode[] = [];
  private readonly gain: GainNode;

  constructor(
    private readonly ctx: AudioContext,
    private readonly buf: AudioBuffer,
    volume: number,
    out: AudioNode,
  ) {
    this.gain = ctx.createGain();
    this.gain.gain.value = volume;
    this.gain.connect(out);
    this.next = ctx.currentTime + 0.05;
    this.schedule();
  }

  schedule(): void {
    const now = this.ctx.currentTime;
    // Вкладка долго спала — начинаем заново с текущего момента
    if (this.next < now) this.next = now + 0.05;
    while (this.next < now + AMBIENT_LOOKAHEAD) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buf;
      src.connect(this.gain);
      src.start(this.next);
      src.stop(this.next + this.buf.duration);
      src.onended = () => {
        src.disconnect();
        const i = this.live.indexOf(src);
        if (i >= 0) this.live.splice(i, 1);
      };
      this.live.push(src);
      this.next += this.buf.duration;
    }
  }

  stop(): void {
    for (const s of this.live) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* уже остановлен */
      }
      s.disconnect();
    }
    this.live.length = 0;
    this.gain.disconnect();
  }
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  /** Отдельный узел оглушения — его не трогают настройки громкости. */
  private duck!: GainNode;
  private music!: GainNode;
  private limiter!: WaveShaperNode;
  private buffers = new Map<string, AudioBuffer[]>();
  /** Поправка громкости записанных звуков и их постоянный фильтр (из библиотеки). */
  private gains = new Map<string, number>();
  private lowpass = new Map<string, number>();
  private ambient: AmbientLoop[] = [];
  private ambientTimer: number | null = null;
  private muted = false;
  private volumes = { master: 0.8, sfx: 0.9, music: 0.5 };
  private activeVoices = 0;
  private tinnitusUntil = 0;

  /** Создаёт контекст (нужно после жеста пользователя). */
  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.sfx = this.ctx.createGain();
    this.duck = this.ctx.createGain();
    this.music = this.ctx.createGain();
    // Мягкий ограничитель пиков: наложение выстрелов не даёт треска. Не компрессор —
    // DynamicsCompressor в браузерах сам поднимает громкость (make-up gain) на несколько дБ.
    this.limiter = this.ctx.createWaveShaper();
    this.limiter.curve = softClipCurve(4096, 0.7);
    this.sfx.connect(this.duck);
    this.duck.connect(this.master);
    this.music.connect(this.master);
    this.master.connect(this.limiter);
    this.limiter.connect(this.ctx.destination);
    this.applyVolumes();
    const sr = this.ctx.sampleRate;
    for (const [name, synths] of Object.entries(SYNTHS)) {
      this.buffers.set(
        name,
        synths.map((s) => {
          const data = s(sr);
          const buf = (this.ctx as AudioContext).createBuffer(1, data.length, sr);
          buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
          return buf;
        }),
      );
    }
    void this.loadLibrary();
  }

  /** Подключение внешнего звука (CC0) вместо процедурного. */
  async registerBuffer(name: string, url: string): Promise<void> {
    if (!this.ctx) return;
    const data = await (await fetch(url)).arrayBuffer();
    const buf = await this.ctx.decodeAudioData(data);
    this.buffers.set(name, [buf]);
  }

  /**
   * Загрузка записанных звуков (SOUND_LIBRARY) поверх синтезированных. Идёт в фоне: пока файлы
   * грузятся, звучит синтез. Громкость выравнивается (пик 0,9 × поправка из библиотеки).
   * Файл, который браузер не смог декодировать, пропускается — остаётся синтез.
   */
  async loadLibrary(): Promise<{ loaded: number; failed: number }> {
    const ctx = this.ctx;
    if (!ctx) return { loaded: 0, failed: 0 };
    const cache = new Map<string, Promise<AudioBuffer | null>>();
    const decode = (file: string): Promise<AudioBuffer | null> => {
      let p = cache.get(file);
      if (!p) {
        const url = soundUrl(file);
        p = url
          ? fetch(url)
              .then((r) => r.arrayBuffer())
              .then((d) => ctx.decodeAudioData(d))
              .then((b) => normalizePeak(b, 0.9))
              .catch(() => null)
          : Promise.resolve(null);
        cache.set(file, p);
      }
      return p;
    };
    let loaded = 0;
    let failed = 0;
    await Promise.all(
      Object.entries(SOUND_LIBRARY).map(async ([name, e]) => {
        const bufs = (await Promise.all(e.files.map(decode))).filter((b): b is AudioBuffer => !!b);
        failed += e.files.length - bufs.length;
        if (!bufs.length) return;
        loaded += bufs.length;
        this.buffers.set(name, bufs);
        this.gains.set(name, e.gain);
        if (e.lowpass) this.lowpass.set(name, e.lowpass);
      }),
    );
    return { loaded, failed };
  }

  /** Полное заглушение (реклама, пауза платформы, скрытая вкладка); громкости из настроек не теряются. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyVolumes();
  }

  setVolumes(master: number, sfx: number, music: number): void {
    this.volumes = { master, sfx, music };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    this.master.gain.value = this.muted ? 0 : this.volumes.master;
    this.sfx.gain.value = this.volumes.sfx;
    this.music.gain.value = this.volumes.music;
  }

  /**
   * Оглушение (контузия/светошумовая): эффекты приглушаются и плавно возвращаются,
   * поверх — тихий звон в ушах. Работает на отдельном узле, поэтому изменение
   * громкости в настройках его не сбрасывает.
   */
  deafen(seconds: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const g = this.duck.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0.15, now + 0.08);
    g.linearRampToValueAtTime(1, now + seconds);
    // Звон не повторяется, пока не закончился предыдущий
    if (now >= this.tinnitusUntil) {
      this.tinnitusUntil = now + seconds;
      this.play('tinnitus', { volume: 0.05, bypassDuck: true });
    }
  }

  has(name: string): boolean {
    return this.buffers.has(name);
  }

  play(name: string, opts: PlayOptions = {}): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const variants = this.buffers.get(name);
    if (!variants || variants.length === 0) return;
    const volume = Math.max(0, Math.min(1, (opts.volume ?? 1) * (this.gains.get(name) ?? 1)));
    // При перегрузке отбрасываем тихие звуки
    if (this.activeVoices >= MAX_VOICES && volume < 0.5) return;
    const buf = variants[Math.floor(Math.random() * variants.length)];
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (opts.rate ?? 1) * (0.94 + Math.random() * 0.12);
    this.activeVoices++;
    src.onended = () => {
      this.activeVoices--;
      src.disconnect();
    };
    const gain = ctx.createGain();
    gain.gain.value = volume;
    let node: AudioNode = src;
    // Приглушение: звук через стену и/или постоянный фильтр звука (дальний выстрел)
    const cutoff = Math.min(opts.muffled ? 700 : Infinity, this.lowpass.get(name) ?? Infinity);
    if (cutoff < Infinity) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      node.connect(f);
      node = f;
    }
    node.connect(gain);
    let out: AudioNode = gain;
    if (opts.pan !== undefined && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, opts.pan));
      out.connect(p);
      out = p;
    }
    out.connect(opts.bypassDuck ? this.master : this.sfx);
    src.start();
  }

  playAmbient(names: Array<{ name: string; volume: number }>, toMusic = false): void {
    this.stopAmbient();
    const ctx = this.ctx;
    if (!ctx) return;
    for (const a of names) {
      const buf = this.buffers.get(a.name)?.[0];
      if (!buf) continue;
      this.ambient.push(new AmbientLoop(ctx, buf, a.volume, toMusic ? this.music : this.sfx));
    }
    if (this.ambient.length) this.ambientTimer = window.setInterval(() => this.ambient.forEach((l) => l.schedule()), AMBIENT_TICK_MS);
  }

  stopAmbient(): void {
    if (this.ambientTimer !== null) window.clearInterval(this.ambientTimer);
    this.ambientTimer = null;
    for (const l of this.ambient) l.stop();
    this.ambient = [];
  }
}
