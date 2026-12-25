// Stage 12a sound picking: cuts single shots out of the CC0 firearm recordings, converts the rest to plain 16-bit WAV
// and builds a page where every clip can be played and assigned to a game event. The choice is kept in the page
// (localStorage) and shown as JSON to copy back. Nothing is imported into Unity.
//   node Tools/sound-sample.mjs           ->  Tools/out/sound_sample/index.html
//   node Tools/sound-sample.mjs --serve   ->  also serves it on http://localhost:8765 (file:// fails on Cyrillic paths)
import { createServer } from 'node:http';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS = dirname(fileURLToPath(import.meta.url));
const RAW = join(TOOLS, 'AudioSource', 'raw');
const OUT = join(TOOLS, 'out', 'sound_sample');
const RATE = 48000;

// ---------- WAV in/out ----------

function readWav(path) {
    const b = readFileSync(path);
    let o = 12, fmt = null, data = null;
    while (o + 8 <= b.length) {
        const id = b.toString('ascii', o, o + 4), size = b.readUInt32LE(o + 4);
        if (id === 'fmt ') {
            let tag = b.readUInt16LE(o + 8);
            if (tag === 0xfffe) tag = b.readUInt16LE(o + 32); // extensible: sub-format GUID starts with the tag
            fmt = { tag, ch: b.readUInt16LE(o + 10), rate: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) };
        } else if (id === 'data') { data = b.subarray(o + 8, Math.min(b.length, o + 8 + size)); break; }
        o += 8 + size + (size & 1);
    }
    if (!fmt || !data) throw new Error(`not a wav: ${path}`);
    const bytes = fmt.bits / 8, frames = Math.floor(data.length / (bytes * fmt.ch));
    const chans = Array.from({ length: fmt.ch }, () => new Float32Array(frames));
    for (let i = 0; i < frames; i++)
        for (let c = 0; c < fmt.ch; c++) {
            const p = (i * fmt.ch + c) * bytes;
            let v;
            if (fmt.tag === 3) v = bytes === 4 ? data.readFloatLE(p) : data.readDoubleLE(p);
            else if (bytes === 2) v = data.readInt16LE(p) / 32768;
            else if (bytes === 3) v = data.readIntLE(p, 3) / 8388608;
            else if (bytes === 4) v = data.readInt32LE(p) / 2147483648;
            else v = (data[p] - 128) / 128;
            chans[c][i] = v;
        }
    return { rate: fmt.rate, chans };
}

function writeWav(path, chans) {
    const n = chans[0].length, ch = Math.min(2, chans.length);
    const b = Buffer.alloc(44 + n * ch * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n * ch * 2, 4); b.write('WAVE', 8);
    b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(ch, 22);
    b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * ch * 2, 28); b.writeUInt16LE(ch * 2, 32); b.writeUInt16LE(16, 34);
    b.write('data', 36); b.writeUInt32LE(n * ch * 2, 40);
    for (let i = 0; i < n; i++)
        for (let c = 0; c < ch; c++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, chans[c][i])) * 32767), 44 + (i * ch + c) * 2);
    writeFileSync(path, b);
}

/** Linear resample of [from, to) samples to RATE, normalised to a 0.89 peak, with a fade over the last fadeShare. */
function render(src, from, to, fadeShare) {
    const ratio = src.rate / RATE, n = Math.max(1, Math.floor((to - from) / ratio));
    const out = src.chans.slice(0, 2).map(ch => {
        const o = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const x = from + i * ratio, k = Math.floor(x), f = x - k;
            o[i] = (ch[k] ?? 0) * (1 - f) + (ch[k + 1] ?? 0) * f;
        }
        return o;
    });
    let peak = 1e-6;
    for (const o of out) for (const v of o) peak = Math.max(peak, Math.abs(v));
    const fadeFrom = Math.floor(n * (1 - fadeShare));
    for (const o of out)
        for (let i = 0; i < n; i++) {
            const fade = i < fadeFrom ? 1 : 1 - (i - fadeFrom) / Math.max(1, n - fadeFrom);
            const fadeIn = Math.min(1, i / (RATE * 0.002));
            o[i] = o[i] / peak * 0.89 * fade * fade * fadeIn;
        }
    return out;
}

/** Shot onsets: the 1 ms envelope rises past 35% of the file's peak after falling under 60% of that level. */
function onsets(src, minGap) {
    const win = Math.round(src.rate / 1000), frames = src.chans[0].length, env = [];
    for (let i = 0; i < frames; i += win) {
        let m = 0;
        for (let j = i; j < Math.min(frames, i + win); j++) for (const ch of src.chans) m = Math.max(m, Math.abs(ch[j]));
        env.push(m);
    }
    const thr = Math.max(...env) * 0.35, gap = minGap * 1000, hits = [];
    let armed = true;
    for (let t = 0; t < env.length; t++) {
        if (env[t] < thr * 0.6) armed = true;
        if (armed && env[t] >= thr && (hits.length === 0 || t - hits[hits.length - 1] >= gap)) { hits.push(t); armed = false; }
    }
    return hits.map(t => t * win);
}

// ---------- what to offer ----------

const GUN = 'x_firearm_library/Prepared SFX Library';
const K_IMP = 'x_kenney_impact-sounds/Audio', K_RPG = 'x_kenney_rpg-audio/Audio', K_UI = 'x_kenney_interface-sounds/Audio';
const SNOW = 'x_snow_shoes/Corsica_S-Snow_Shoes', ZOMB = 'x_zombies/zombies';

const SOURCES = {
    gun: 'The Free Firearm Sound Library (OpenGameArt, CC0)',
    kImp: 'Kenney Impact Sounds (kenney.nl, CC0)', kRpg: 'Kenney RPG Audio (kenney.nl, CC0)', kUi: 'Kenney Interface Sounds (kenney.nl, CC0)',
    snow: '41 snow shoe steps, Corsica_S (OpenGameArt, CC0)', zomb: 'Zombies Sound Pack, artisticdude (OpenGameArt, CC0)',
    zomby: 'Zomby SFX Pack, saturn91 (OpenGameArt, CC0)', wind: 'wind whoosh loop, SketchMan3 (OpenGameArt, CC0)',
    fire: 'Fireplace Sound loop, PagDev (OpenGameArt, CC0)', insist: 'Insistent: background loop, yd (OpenGameArt, CC0)',
    freezer: 'Abandoned passages, congusbongus (OpenGameArt, CC0)',
    boom: 'Synthesized explosion, qubodup (OpenGameArt, CC0)', crow: 'crow caw, zeroisnotnull (OpenGameArt, CC0)',
    flame: 'Fire Staff Sound Effects, LEGIT Audio (OpenGameArt, CC0)', menu: 'First Light Particles, Yoiyami (OpenGameArt, CC0)',
};

// Shots: [folder, file, shots to take, longest clip in seconds, least gap between shots].
const SHOTS = [
    ['1911', 'A_34P.wav', 2, 0.9, 0.25], ['Walther PPQ', 'X_31P.wav', 2, 0.9, 0.25], ['Bersa', 'F_41P.wav', 1, 0.9, 0.25],
    ['Ruger Mark III', 'R_30P.wav', 1, 0.9, 0.25], ['Smith & Wesson 642', 'V_22P.wav', 2, 1.1, 0.3], ['Ruger Single Six', 'S_11P.wav', 1, 1.1, 0.3],
    ['PPSh', 'P_22P.wav', 2, 0.45, 0.05], ['Carl Gustav M45', 'G_20P.wav', 2, 0.45, 0.05],
    ['AK-47', 'C_29P.wav', 2, 0.7, 0.06], ['AR-15', 'D_24P.wav', 1, 0.7, 0.06], ['SKS', 'U_14P.wav', 1, 0.9, 0.2],
    ['Mosin Nagant', 'M_21P.wav', 2, 1.6, 0.5], ['Tikka', 'W_24P.wav', 1, 1.6, 0.5], ['Savage 10 .300 Blackout', 'T_17P.wav', 1, 1.6, 0.5],
    ['1917', 'B_16P.wav', 1, 1.6, 0.5], ['Mossberg', 'N_26P.wav', 2, 1.4, 0.4], ['Model 12', 'K_17P.wav', 1, 1.4, 0.4], ['Nova', 'O_17P.wav', 1, 1.4, 0.4],
];

const GROUPS = [
    { id: 'shots', title: 'Выстрелы', hint: 'Турели берут звук по типу: пулемёт как автомат, снайперская как винтовка, дробовик как дробовик.',
        roles: ['Пистолет «Ёрш»', 'ПП «Шмель»', 'Револьвер «Полоз»', 'Автомат «Сойка»', 'Винтовка «Кречет»', 'Дробовик «Тундра»'] },
    { id: 'zombies', title: 'Голоса зомби', hint: 'В игре высота голоса слегка меняется у каждого зомби.',
        roles: ['Рычание', 'Удар', 'Смерть', 'Крик кричащего'] },
    { id: 'steps', title: 'Шаги героя по снегу', hint: 'Берите 4-6 похожих, они чередуются.', roles: ['Шаги'] },
    { id: 'work', title: 'Работа, оружие, удары', hint: '',
        roles: ['Рубка', 'Разбор металла', 'Монтировка', 'Постройка', 'Удар по стене', 'Стена рухнула', 'Дверь открыть', 'Дверь закрыть', 'Перезарядка', 'Пустой магазин', 'Ранение', 'Плевок'] },
    { id: 'ui', title: 'Интерфейс и события', hint: '', roles: ['Клик', 'Хорошее уведомление', 'Тревога', 'Наступает ночь', 'Рассвет'] },
    { id: 'ambient', title: 'Фон и музыка', hint: 'Метель в игре: тот же ветер громче и резче.', roles: ['Ветер днём', 'Метель', 'Костёр', 'Музыка ночи'] },
    { id: 'extra', title: 'Взрывы, огонь, вороны, меню', hint: 'Огонь у огнемёта звучит, пока он стреляет; у коктейля, пока горит лужа.',
        roles: ['Взрыв', 'Огнемёт', 'Огонь коктейля', 'Вороны', 'Музыка меню'] },
];

// ---------- build ----------

const clips = []; // { group, file, label, source, origin }

function emit(group, name, chans, label, source, origin) {
    writeWav(join(OUT, 'clips', name), chans);
    clips.push({ group, file: `clips/${name}`, label, source, origin });
}

function convert(group, rel, name, label, source, maxSeconds = 20) {
    const src = readWav(join(RAW, rel));
    emit(group, name, render(src, 0, Math.min(audibleEnd(src), src.rate * maxSeconds), maxSeconds < 20 ? 0.1 : 0.02), label, source, rel);
}

/** Frame after the last sample louder than 1% of the peak, plus 50 ms: drops silent tails. */
function audibleEnd(src) {
    let peak = 0;
    for (const ch of src.chans) for (const v of ch) peak = Math.max(peak, Math.abs(v));
    for (let i = src.chans[0].length - 1; i > 0; i--)
        for (const ch of src.chans) if (Math.abs(ch[i]) > peak * 0.01) return Math.min(src.chans[0].length, i + Math.round(src.rate * 0.05));
    return src.chans[0].length;
}

function copy(group, rel, name, label, source) {
    copyFileSync(join(RAW, rel), join(OUT, 'clips', name));
    clips.push({ group, file: `clips/${name}`, label, source, origin: rel });
}

function build() {
    if (!existsSync(RAW)) throw new Error(`no raw packs at ${RAW}`);
    mkdirSync(join(OUT, 'clips'), { recursive: true });

    for (const [folder, file, take, maxLen, gap] of SHOTS) {
        const rel = `${GUN}/${folder}/${file}`, src = readWav(join(RAW, rel)), all = onsets(src, gap);
        // A shot with a clean tail: the next one comes late enough (for automatics that is the last of a burst).
        const tail = Math.round(src.rate * Math.min(0.35, maxLen * 0.6));
        let hits = all.filter((h, i) => (all[i + 1] ?? Infinity) - h >= tail);
        if (hits.length === 0) hits = all;
        for (let s = 0; s < Math.min(take, hits.length); s++) {
            const from = Math.max(0, hits[s] - Math.round(src.rate * 0.004));
            const next = all[all.indexOf(hits[s]) + 1] ?? Infinity;
            const to = Math.min(src.chans[0].length, from + src.rate * maxLen, next - Math.round(src.rate * 0.004));
            const slug = folder.replace(/[^A-Za-z0-9]+/g, '_');
            emit('shots', `shot_${slug}_${s + 1}.wav`, render(src, from, to, 0.35), `${folder} · выстрел ${s + 1}`, SOURCES.gun, `${rel} @ ${(from / src.rate).toFixed(3)} s`);
        }
    }

    for (let i = 1; i <= 24; i++) convert('zombies', `${ZOMB}/zombie-${i}.wav`, `zombie_${i}.wav`, `zombie-${i}`, SOURCES.zomb);
    for (const f of readdirSync(RAW).filter(f => f.startsWith('zomby_')).sort()) copy('zombies', f, f, f.replace('zomby_', 'zomby '), SOURCES.zomby);

    for (let i = 0; i < 5; i++) copy('steps', `${K_IMP}/footstep_snow_00${i}.ogg`, `kenney_snow_${i}.ogg`, `Kenney снег ${i}`, SOURCES.kImp);
    for (let i = 1; i <= 8; i++) {
        const n = String(i).padStart(2, '0');
        copy('steps', `${SNOW}/Corsica_S-Snow_Shoes-${n}.flac`, `corsica_${n}.flac`, `Corsica ${n}`, SOURCES.snow);
    }

    const work = [
        [K_RPG, 'chop.ogg'], [K_IMP, 'impactWood_heavy_000.ogg'], [K_IMP, 'impactWood_medium_002.ogg'], [K_IMP, 'impactMining_001.ogg'],
        [K_IMP, 'impactMetal_heavy_001.ogg'], [K_IMP, 'impactMetal_medium_000.ogg'], [K_IMP, 'impactMetal_light_002.ogg'], [K_IMP, 'impactPlate_heavy_000.ogg'],
        [K_IMP, 'impactTin_medium_000.ogg'], [K_RPG, 'metalLatch.ogg'], [K_RPG, 'creak1.ogg'], [K_RPG, 'creak3.ogg'],
        [K_IMP, 'impactPlank_medium_000.ogg'], [K_IMP, 'impactPlank_medium_003.ogg'], [K_IMP, 'impactWood_heavy_003.ogg'], [K_IMP, 'impactGeneric_light_001.ogg'],
        [K_RPG, 'doorOpen_1.ogg'], [K_RPG, 'doorOpen_2.ogg'], [K_RPG, 'doorClose_1.ogg'], [K_RPG, 'doorClose_3.ogg'],
        [K_RPG, 'metalClick.ogg'], [K_RPG, 'beltHandle1.ogg'], [K_RPG, 'drawKnife1.ogg'], [K_UI, 'click_003.ogg'],
        [K_IMP, 'impactPunch_heavy_000.ogg'], [K_IMP, 'impactPunch_medium_002.ogg'], [K_IMP, 'impactSoft_heavy_000.ogg'], [K_IMP, 'impactSoft_medium_001.ogg'],
    ];
    for (const [dir, f] of work) copy('work', `${dir}/${f}`, `${dir.startsWith(K_RPG) ? 'rpg' : dir.startsWith(K_UI) ? 'ui' : 'imp'}_${f}`, f.replace('.ogg', ''), dir === K_RPG ? SOURCES.kRpg : dir === K_UI ? SOURCES.kUi : SOURCES.kImp);

    const ui = [
        [K_UI, 'click_001.ogg'], [K_UI, 'click_002.ogg'], [K_UI, 'select_001.ogg'], [K_UI, 'confirmation_001.ogg'], [K_UI, 'confirmation_002.ogg'],
        [K_UI, 'maximize_006.ogg'], [K_UI, 'error_004.ogg'], [K_UI, 'error_006.ogg'], [K_UI, 'question_001.ogg'], [K_UI, 'bong_001.ogg'],
        [K_IMP, 'impactBell_heavy_000.ogg'], [K_IMP, 'impactBell_heavy_002.ogg'], [K_IMP, 'impactBell_heavy_004.ogg'],
    ];
    for (const [dir, f] of ui) copy('ui', `${dir}/${f}`, `${dir === K_UI ? 'ui' : 'imp'}_${f}`, f.replace('.ogg', ''), dir === K_UI ? SOURCES.kUi : SOURCES.kImp);

    copy('ambient', 'wind_whoosh_loop.ogg', 'wind_whoosh_loop.ogg', 'wind whoosh loop', SOURCES.wind);
    convert('ambient', 'fire.wav', 'fire.wav', 'fireplace (первые 12 с)', SOURCES.fire, 12);
    copy('ambient', 'Insistent.ogg', 'Insistent.ogg', 'Insistent', SOURCES.insist);
    copy('ambient', 'freezer.ogg', 'freezer.ogg', 'Abandoned passages', SOURCES.freezer);

    copy('extra', 'synthetic_explosion_1.flac', 'synthetic_explosion_1.flac', 'synthetic explosion', SOURCES.boom);
    const flames = 'x_fire_staff/LEGIT Audio_FIRE STAFF - FREE/Wavs';
    for (const i of [1, 3, 5, 8, 11, 14, 18, 22, 25])
        convert('extra', `${flames}/LEGIT_FIR_Fire_Staff ${i}-Audio.wav`, `fire_staff_${i}.wav`, `Fire Staff ${i}`, SOURCES.flame);
    convert('extra', 'crow_caw.wav', 'crow_caw.wav', 'crow caw', SOURCES.crow);
    copy('extra', 'first_light_particles.wav', 'first_light_particles.wav', 'First Light Particles (2:12)', SOURCES.menu);

    writeFileSync(join(OUT, 'index.html'), page(GROUPS, clips, 'snowtd-sound-pick-v1', 'SnowTD: выбор звуков'));
    console.log(`${clips.length} clips -> ${join(OUT, 'index.html')}`);
}

// ---------- round 2: what round 1 left empty, more ambience and music ----------

const R2 = 'r2';
const OGA = t => `${t} (OpenGameArt, CC0)`;
const R2_SOURCES = {
    'tree-chop-fall-thud': 'tree chop fall thud', '100-cc0-metal-and-wood-sfx': '100 CC0 metal and wood SFX', '68-workshop-sounds': '68 Workshop Sounds',
    '35-wooden-crackshitsdestructions': '35 wooden cracks/hits/destructions', '75-cc0-breaking-falling-hit-sfx': '75 CC0 breaking / falling / hit sfx',
    '5-break-crunch-impacts': '5 break, crunch impacts', '2-gun-reloads': '2 Gun Reloads', 'gun-reload-sound-effects': 'Gun Reload Sound Effects',
    'handgun-reload-sound-effect': 'Handgun Reload Sound Effect', 'shotgun-reload-sound-effects': 'Shotgun Reload Sound effects', 'gun-reload-sounds': 'Gun reload sounds',
    '15-vocal-male-strainhurtpainjump-sounds': '15 vocal male strain/hurt/pain/jump sounds', 'grunts-male-death-and-pain': 'grunts of male death and pain',
    'man-hurt-sounds': 'Man hurt sounds', '80-cc0-creature-sfx': '80 CC0 creature SFX', '8-wet-squish-slurp-impacts': '8 wet squish, slurp impacts',
    'amb-morning-sounds-perfect-loop': 'AMB Morning Sounds', 'tree-creaking': 'Tree Creaking', 'mild-wind-background-noise': 'Mild Wind Background Noise',
    'wind': 'Wind, IgnasD', 'wind1': 'wind1', 'short-wind-sound': 'Short wind sound', 'loopable-dungeon-ambience': 'Loopable Dungeon Ambience',
    'low-rumbling': 'Low Rumbling', 'fire-crackling': 'Fire Crackling, AntumDeluge', 'forest-ambience': 'Forest Ambience', 'forgoten-tomb-ambience': 'Forgoten tomb ambience',
    'in-the-middle-of-nowhere': 'In the middle of nowhere', 'november-snow': 'November Snow', 'icy-realm-seven-and-eight': 'Icy Realm (Seven and Eight)',
    'a-new-start-short-solo-piano': 'A New Start, solo piano', 'regret-short-emotional-piano': 'Regret, emotional piano', 'at-the-end-of-hope': 'At the end of hope',
    'laments-of-the-war': 'Laments of the War', 'haunting-piano': 'Haunting piano', 'sad-scene-music-what-is-left': 'What is Left',
    'within-the-abandoned-castle': 'Within The Abandoned Castle', 'dark-forest-theme': 'Dark Forest Theme', 'tragic-ambient-main-menu': 'Tragic ambient main menu',
    'contemplation-0': 'Contemplation', 'dust-0': 'Dust', 'horror-atmosphere': 'Post Apocalyptic Wastelands, Juhani Junkala', 'night-prowler': 'Night Prowler',
    'evil-approach': 'Evil Approach', 'horror-loop': 'Horror Loop', 'spooky-loop': 'Spooky Loop', 'dark-shrine-loop': 'Dark Shrine Loop', 'derelict': 'Derelict',
    'oldschool-horror-theme': 'Oldschool Horror Theme', 'determined-pursuit-epic-orchestra-loop': 'Determined Pursuit', 'dark-theme': 'Dark Theme',
    'return-to-nowhere': 'Return to Nowhere', '2-creepy-background-songs': 'Creepy background song 1', 'mysterious': 'Mysterious',
};

const GROUPS2 = [
    { id: 'r2work', title: 'Работа и разрушение', hint: 'То, что в первой подборке осталось пустым. Разбор металла и двери можно заменить.',
        roles: ['Рубка', 'Монтировка', 'Постройка', 'Удар по стене', 'Стена рухнула', 'Разбор металла', 'Дверь открыть', 'Дверь закрыть'] },
    { id: 'r2arms', title: 'Перезарядка, ранение, плевок', hint: 'Перезарядку можно назначить по типам оружия.',
        roles: ['Перезарядка пистолета', 'Перезарядка автомата', 'Перезарядка дробовика', 'Затвор винтовки', 'Ранение', 'Плевок'] },
    { id: 'r2amb', title: 'Фон', hint: 'Длинные записи показаны первыми 30 секундами. В игре фон идёт по кругу и смешивается.',
        roles: ['Ветер днём', 'Метель', 'Ночной фон', 'Костёр', 'Рассвет', 'Скрип деревьев'] },
    { id: 'r2menu', title: 'Музыка меню', hint: 'Если выберете здесь, это заменит выбор из первой подборки.', roles: ['Музыка меню'] },
    { id: 'r2night', title: 'Музыка ночи', hint: 'Можно выбрать несколько: ночи будут чередоваться.', roles: ['Музыка ночи'] },
];

function build2() {
    const all = [];
    const add = (group, path, label) => {
        const base = path.split('/').pop();
        const name = `r2_${group}_${all.length}_${base.replace(/[^A-Za-z0-9.]+/g, '_')}`;
        const source = OGA(R2_SOURCES[slugOf(path)] ?? slugOf(path));
        if (extname(base).toLowerCase() === '.wav') {
            const src = readWav(join(RAW, R2, path));
            writeWav(join(OUT, 'clips', name), render(src, 0, Math.min(audibleEnd(src), src.rate * 30), 0.04));
        } else copyFileSync(join(RAW, R2, path), join(OUT, 'clips', name));
        all.push({ group, file: `clips/${name}`, label: label ?? base.replace(/\.(mp3\.)?(ogg|wav|mp3|flac)$/, ''), source, origin: `${R2}/${path}` });
    };
    const inDir = (dirPart, names) => {
        const dir = readdirSync(join(RAW, R2)).find(d => d.startsWith('x_') && d.includes(dirPart));
        const files = walk(join(RAW, R2, dir)).map(f => f.slice(join(RAW, R2).length + 1).replace(/\\/g, '/'));
        return names.map(n => files.find(f => f.endsWith('/' + n)) ?? (() => { throw new Error(`missing ${n} in ${dir}`); })());
    };
    const top = prefix => readdirSync(join(RAW, R2)).filter(f => f.startsWith(prefix) && !f.startsWith('x_') && /\.(ogg|wav|mp3|flac)$/.test(f)).sort();

    // Work and destruction.
    add('r2work', top('sfx').find(f => f.includes('chop-tree-fall')), 'chop tree fall');
    const metalWood = ['hammer_01.ogg', 'hammer_02.ogg', 'hammer_03.ogg', 'hammer_04.ogg', 'wood_hammer_01.ogg', 'wood_hammer_02.ogg', 'tools_01.ogg', 'tools_03.ogg',
        'tools_05.ogg', 'tools_07.ogg', 'tools_09.ogg', 'tools_11.ogg', 'wood_breaking_01.ogg', 'wood_breaking_02.ogg', 'wood_cracking_01.ogg', 'wood_cracking_03.ogg',
        'wood_hit_01.ogg', 'wood_hit_03.ogg', 'wood_hit_05.ogg', 'wood_hit_07.ogg', 'wood_slam_01.ogg', 'wood_slam_03.ogg', 'metal_hit_01.ogg', 'metal_hit_03.ogg',
        'metal_open_01.ogg', 'metal_close_01.ogg', 'door_open_01.ogg', 'lock_open_01.ogg', 'wood_close_01.ogg', 'wood_squeak_01.ogg'];
    for (const f of inDir('100-cc0-metal-and-wood', metalWood)) add('r2work', f);
    const workshop = ['scrape1', 'scrape2', 'scrape3', 'scrape5', 'ratchet1', 'dragging metal', 'quiet scrape', 'metal hammering 2', 'metal hammering 5', 'wood hammering',
        'dull hammering', 'low hammering', 'wood clap', 'metal drop', 'tool clatter', 'wood on wood thuds'].map(n => `workshop - ${n}.wav`);
    for (const f of inDir('68-workshop', workshop)) add('r2work', f);
    for (const f of inDir('35-wooden', ['crack01.mp3.flac', 'crack03.mp3.flac', 'crack05.mp3.flac', 'crack08.mp3.flac', 'impactwood01.mp3.flac', 'impactwood05.mp3.flac',
        'impactwood10.mp3.flac', 'impactwood15.mp3.flac', 'impactwood20.mp3.flac', 'impactwood24.mp3.flac'])) add('r2work', f);
    for (const f of inDir('75-cc0-breaking', ['bfh1_wood_breaking_01.ogg', 'bfh1_wood_breaking_02.ogg', 'bfh1_wood_breaking_03.ogg', 'bfh1_wood_breaking_04.ogg',
        'bfh1_breaking_01.ogg', 'bfh1_breaking_02.ogg', 'bfh1_breaking_03.ogg', 'bfh1_wood_falling_01.ogg', 'bfh1_wood_falling_02.ogg', 'bfh1_hit_01.ogg', 'bfh1_hit_05.ogg'])) add('r2work', f);
    for (const f of inDir('5-break-crunch', ['impactcrunch01.mp3.flac', 'impactcrunch02.mp3.flac', 'impactcrunch03.mp3.flac', 'impactcrunch04.mp3.flac', 'impactcrunch05.mp3.flac'])) add('r2work', f);

    // Reloads, pain, spit.
    for (const f of top('sfx').filter(f => /reload|clipload|singlebullet|shotguncock/.test(f))) add('r2arms', f);
    for (const f of inDir('2-gun-reloads', ['gun_reload.1.ogg', 'gun_reload.2.ogg'])) add('r2arms', f);
    for (const f of inDir('shotgun-reload', ['Rack.mp3', 'Shell in Chamber.mp3', 'First Shell.mp3', 'Subsequent Shells.mp3', '4 Shell Reload.mp3'])) add('r2arms', f);
    for (let i = 1; i <= 15; i++) add('r2arms', inDir('15-vocal-male', [`slightscream-${String(i).padStart(2, '0')}.flac`])[0]);
    for (const f of top('sfx').filter(f => /grunts|ManHurt/.test(f))) add('r2arms', f);
    for (const f of inDir('80-cc0-creature', ['hurt_01.ogg', 'hurt_02.ogg', 'hurt_03.ogg', 'hurt_04.ogg', 'hurt_05.ogg', 'spit_01.ogg', 'spit_02.ogg', 'spit_03.ogg'])) add('r2arms', f);
    for (let i = 1; i <= 8; i++) add('r2arms', inDir('8-wet-squish', [`impactsplat0${i}.mp3.flac`])[0]);

    for (const f of top('amb')) add('r2amb', f, R2_SOURCES[slugOf(f)] + (f.match(/wind\d(?=\.wav$)/) ? `: ${f.match(/wind\d(?=\.wav$)/)[0]}` : ''));
    for (const f of top('menu')) add('r2menu', f, R2_SOURCES[slugOf(f)]);
    for (const f of top('night')) add('r2night', f, R2_SOURCES[slugOf(f)]);

    writeFileSync(join(OUT, 'round2.html'), page(GROUPS2, all, 'snowtd-sound-pick-v2', 'SnowTD: подборка 2'));
    console.log(`${all.length} clips -> ${join(OUT, 'round2.html')}`);
}

/** The OpenGameArt slug in a round-2 file name: «group__slug__file» (some names lost the double underscore). */
function slugOf(path) {
    const head = path.split('/')[0].replace(/^x_/, '');
    const parts = head.split('__');
    if (parts.length >= 2) return parts[1];
    return Object.keys(R2_SOURCES).sort((a, b) => b.length - a.length).find(s => head.includes(`_${s}_`)) ?? head;
}

function walk(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);
}

function page(GROUPS, clips, KEY, TITLE) {
    return String.raw`<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><title>${TITLE}</title>
<style>
  :root{--bg:#1b2028;--panel:#242c37;--line:#3a4452;--text:#dde3ea;--muted:#93a4b6;--accent:#e0a040;--ok:#8fd08f}
  body{margin:0;background:var(--bg);color:var(--text);font:14px system-ui,sans-serif}
  header{position:sticky;top:0;z-index:2;background:#151a21;border-bottom:1px solid var(--line);padding:10px 16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}
  header h1{font-size:17px;margin:0} header .muted{color:var(--muted)}
  main{padding:8px 16px 40px;max-width:1200px}
  h2{font-size:15px;margin:22px 0 2px} .hint{color:var(--muted);margin:0 0 8px}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:8px}
  .clip{background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:8px;display:flex;flex-direction:column;gap:6px}
  .clip.picked{border-color:var(--accent)}
  .top{display:flex;gap:8px;align-items:center}
  button{background:#2f3a48;color:var(--text);border:1px solid #4a5868;border-radius:4px;padding:4px 10px;cursor:pointer;font:inherit}
  button.play{width:34px;flex:none} button:hover{background:#3a4858}
  .name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .src{color:var(--muted);font-size:12px}
  select{background:#1b2028;color:var(--text);border:1px solid #4a5868;border-radius:4px;padding:3px;font:inherit;width:100%}
  #summary{white-space:pre-wrap;background:#11151b;border:1px solid var(--line);border-radius:6px;padding:10px;font:12px ui-monospace,monospace;max-height:260px;overflow:auto}
  .count{color:var(--accent)}
  @media (max-width:600px){main,header{padding-left:16px;padding-right:16px}}
</style></head><body>
<header><h1>${TITLE}</h1><span class="muted">▶ слушать, справа назначить событие. Выбор сохраняется в этом браузере.</span>
<span>Выбрано: <b class="count" id="count">0</b></span><button id="copy">Скопировать выбор</button><button id="stop">Стоп</button></header>
<main id="main"></main>
<main><h2>Итог</h2><p class="hint">Пустые события будут без звука или их озвучу похожим звуком, предложу отдельно.</p><div id="summary"></div></main>
<script>
const GROUPS=${JSON.stringify(GROUPS)};
const CLIPS=${JSON.stringify(clips)};
const KEY='${KEY}';
let pick={}; try{pick=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
const audio=new Audio(); let playing=null;
function play(file,btn){ if(playing===btn&&!audio.paused){audio.pause();btn.textContent='▶';return}
  if(playing)playing.textContent='▶'; audio.src=file; audio.currentTime=0; audio.play(); btn.textContent='■'; playing=btn;
  audio.onended=()=>{btn.textContent='▶'}; }
document.getElementById('stop').onclick=()=>{audio.pause(); if(playing)playing.textContent='▶'};
const main=document.getElementById('main');
for(const g of GROUPS){
  const h=document.createElement('h2'); h.textContent=g.title; main.appendChild(h);
  if(g.hint){const p=document.createElement('p');p.className='hint';p.textContent=g.hint;main.appendChild(p)}
  const grid=document.createElement('div'); grid.className='grid'; main.appendChild(grid);
  for(const c of CLIPS.filter(c=>c.group===g.id)){
    const d=document.createElement('div'); d.className='clip';
    d.innerHTML='<div class="top"><button class="play">▶</button><div><div class="name"></div><div class="src"></div></div></div><select></select>';
    d.querySelector('.name').textContent=c.label; d.querySelector('.src').textContent=c.source;
    const b=d.querySelector('.play'); b.onclick=()=>play(c.file,b);
    const s=d.querySelector('select'); s.innerHTML='<option value="">не брать</option>'+g.roles.map(r=>'<option>'+r+'</option>').join('');
    s.value=pick[c.file]||''; d.classList.toggle('picked',!!s.value);
    s.onchange=()=>{ if(s.value)pick[c.file]=s.value; else delete pick[c.file]; d.classList.toggle('picked',!!s.value);
      try{localStorage.setItem(KEY,JSON.stringify(pick))}catch(e){} summary(); };
    grid.appendChild(d);
  }
}
function summary(){
  const by={}; for(const g of GROUPS)for(const r of g.roles)by[r]=[];
  for(const [f,r] of Object.entries(pick)){const c=CLIPS.find(c=>c.file===f); if(c&&by[r])by[r].push(c.label)}
  document.getElementById('count').textContent=Object.keys(pick).length;
  document.getElementById('summary').textContent=Object.entries(by).map(([r,l])=>r+': '+(l.length?l.join(', '):'—')).join('\n');
}
document.getElementById('copy').onclick=()=>{const t=JSON.stringify(pick,null,1); navigator.clipboard?.writeText(t); alert('Скопировано: '+Object.keys(pick).length+' звуков')};
summary();
</script></body></html>`;
}

function serve() {
    const types = { '.html': 'text/html; charset=utf-8', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.flac': 'audio/flac' };
    createServer((req, res) => {
        const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
        const path = join(OUT, rel);
        if (!path.startsWith(OUT) || !existsSync(path)) { res.writeHead(404).end(); return; }
        res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' }).end(readFileSync(path));
    }).listen(8765, () => console.log('http://localhost:8765/'));
}

build();
if (existsSync(join(RAW, R2))) build2();
if (process.argv.includes('--serve')) serve();
