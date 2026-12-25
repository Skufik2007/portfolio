// Фоновая музыка: свой трек на каждом этаже. Файлы лежат в public/music и грузятся после первого клика.
// В файле кольцо окружено полусекундными запасами с обеих сторон: декодер MP3 может сдвинуть звук
// на десятки миллисекунд, а стык при этом остаётся бесшовным.
export type TrackId = "arena" | "zone" | "port";

const TRACKS: Record<TrackId, { url: string; len: number }> = {
  arena: { url: "music/arena.mp3", len: 3207273 / 44100 }, // «Броня»
  zone: { url: "music/zone.mp3", len: 3463855 / 44100 }, // «Реактор»
  port: { url: "music/port.mp3", len: 80 }, // «Наступление»
};
const LOOP_FROM = 0.25; // начало кольца внутри запаса
const FADE = 0.5; // постоянная времени плавной смены трека, с
const RETRY = 15; // повтор загрузки после ошибки, с

export class Music {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private track: TrackId | null = null;
  private level = 1; // тише на паузе и после поражения
  private volume = 0.2; // из настроек, 0..1
  private cur: { src: AudioBufferSourceNode; g: GainNode } | null = null;
  private retryAt = 0;

  attach(ctx: AudioContext, out: AudioNode) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = this.volume * this.level;
    this.bus.connect(out);
    if (this.track) void this.load(this.track);
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    this.applyGain(0.02);
  }

  // вызывается каждый кадр
  play(track: TrackId, level: number) {
    if (level !== this.level) {
      this.level = level;
      this.applyGain(0.25);
    }
    if (track !== this.track) {
      this.track = track;
      this.retryAt = 0;
      this.fadeOut();
      if (this.ctx) void this.load(track);
    } else if (this.retryAt && performance.now() > this.retryAt) {
      this.retryAt = 0;
      void this.load(track);
    }
  }

  private applyGain(tc: number) {
    if (this.ctx && this.bus) this.bus.gain.setTargetAtTime(this.volume * this.level, this.ctx.currentTime, tc);
  }

  private fadeOut() {
    if (!this.ctx || !this.cur) return;
    const { src, g } = this.cur;
    this.cur = null;
    g.gain.cancelScheduledValues(this.ctx.currentTime);
    g.gain.setTargetAtTime(0, this.ctx.currentTime, FADE);
    src.stop(this.ctx.currentTime + FADE * 6);
    src.onended = () => g.disconnect();
  }

  private async load(id: TrackId) {
    const ctx = this.ctx;
    if (!ctx || !this.bus) return;
    try {
      const res = await fetch(TRACKS[id].url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await ctx.decodeAudioData(await res.arrayBuffer());
      if (this.track !== id || this.cur) return; // пока грузилось, этаж сменился
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = LOOP_FROM;
      src.loopEnd = LOOP_FROM + TRACKS[id].len;
      const g = ctx.createGain();
      g.gain.value = 0;
      g.gain.setTargetAtTime(1, ctx.currentTime, FADE);
      src.connect(g);
      g.connect(this.bus);
      src.start(0, LOOP_FROM);
      this.cur = { src, g };
    } catch {
      // без музыки игра работает как обычно
      if (this.track === id) this.retryAt = performance.now() + RETRY * 1000;
    }
  }
}
