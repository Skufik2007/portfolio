// Сборка звуковой библиотеки: art/sounds (скачанные CC0-паки) → src/assets/sounds + src/data/audio/sounds.json.
// Длинные записи выстрелов нарезаются на отдельные выстрелы (вместе с эхом стрельбища), остальное копируется.
// Запуск из корня проекта: node tools/sounds/build-sounds.mjs
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findOnsets, readWav, writeWav } from './wav.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = join(root, 'art', 'sounds');
const outDir = join(root, 'src', 'assets', 'sounds');
const lib = JSON.parse(readFileSync(join(root, 'tools', 'sounds', 'library.json'), 'utf8'));

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

/** Первые выстрелы (эхо в пределах 0,55 с после выстрела пропускается). */
function shotStarts(w) {
  const { onsets } = findOnsets(w.samples, w.rate, 0.35, 0.3);
  const firsts = [];
  let prev = -1e9;
  for (const o of onsets) {
    if ((o - prev) / w.rate > 0.55) firsts.push(o);
    prev = o;
  }
  return firsts;
}

function cutShot(w, starts, k, dur) {
  const s0 = Math.max(0, starts[k] - Math.round(0.003 * w.rate));
  const next = starts[k + 1] ?? w.samples.length;
  const len = Math.min(Math.round(dur * w.rate), next - s0 - Math.round(0.01 * w.rate), w.samples.length - s0);
  const out = w.samples.slice(s0, s0 + len);
  // плавное начало (2 мс) и затухание последних 35%
  const fin = Math.round(0.002 * w.rate);
  for (let i = 0; i < fin && i < out.length; i++) out[i] *= i / fin;
  const fout = Math.round(len * 0.35);
  for (let i = 0; i < fout; i++) out[len - 1 - i] *= i / fout;
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i] = (out[i] / peak) * 0.9;
  return out;
}

const manifest = {};
let bytes = 0;
for (const [name, def] of Object.entries(lib.sounds)) {
  const entry = { files: [], gain: def.gain ?? 1 };
  if (def.lowpass) entry.lowpass = def.lowpass;
  if (def.cut) {
    const w = readWav(join(src, def.cut.src));
    const starts = shotStarts(w);
    def.cut.shots.forEach((k, i) => {
      if (k >= starts.length) throw new Error(`${name}: в ${def.cut.src} нет выстрела №${k} (найдено ${starts.length})`);
      const file = `${name}_${i + 1}.wav`;
      writeWav(join(outDir, file), cutShot(w, starts, k, def.cut.dur), w.rate);
      entry.files.push(file);
    });
  } else if (def.seg) {
    // фрагменты записи по времени [начало, конец] (с): плавные края, нормализация
    const w = readWav(join(src, def.seg.src));
    def.seg.ranges.forEach(([a, b], i) => {
      const s0 = Math.max(0, Math.round(a * w.rate));
      const s1 = Math.min(w.samples.length, Math.round(b * w.rate));
      const out = w.samples.slice(s0, s1);
      const fin = Math.round(0.003 * w.rate);
      // затухание: доля длины (fadeOut, для выстрелов с эхом) или короткое
      const fout = def.seg.fadeOut ? Math.round(out.length * def.seg.fadeOut) : Math.round(Math.min(0.05, (s1 - s0) / w.rate / 4) * w.rate);
      for (let k = 0; k < fin && k < out.length; k++) out[k] *= k / fin;
      for (let k = 0; k < fout && k < out.length; k++) out[out.length - 1 - k] *= k / fout;
      let peak = 0;
      for (const v of out) peak = Math.max(peak, Math.abs(v));
      if (peak > 0) for (let k = 0; k < out.length; k++) out[k] = (out[k] / peak) * 0.9;
      const file = `${name}_${i + 1}.wav`;
      writeWav(join(outDir, file), out, w.rate);
      entry.files.push(file);
    });
  } else if (def.files) {
    def.files.forEach((f, i) => {
      const file = `${name}_${i + 1}${extname(f)}`;
      copyFileSync(join(src, f), join(outDir, file));
      entry.files.push(file);
    });
  } else if (def.same) {
    entry.same = def.same;
  }
  manifest[name] = entry;
}
// «same» — те же файлы, что у другого звука (со своей громкостью)
for (const e of Object.values(manifest)) {
  if (e.same) {
    e.files = manifest[e.same].files;
    delete e.same;
  }
}
for (const f of readdirSync(outDir)) bytes += statSync(join(outDir, f)).size;
mkdirSync(join(root, 'src', 'data', 'audio'), { recursive: true });
writeFileSync(
  join(root, 'src', 'data', 'audio', 'sounds.json'),
  JSON.stringify({ comment: 'Сгенерировано tools/sounds/build-sounds.mjs из tools/sounds/library.json. Звуки без записи здесь синтезируются (AudioEngine).', sounds: manifest }, null, 2) + '\n',
);
console.log(`Звуков: ${Object.keys(manifest).length}, файлов: ${readdirSync(outDir).length}, ${(bytes / 1024).toFixed(0)} КБ`);
