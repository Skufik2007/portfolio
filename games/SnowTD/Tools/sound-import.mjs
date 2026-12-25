// Stage 12a: copies the sounds the user picked (two rounds on the Tools/sound-sample.mjs pages) into the project.
// Short sounds become mono 44.1 kHz WAV, loops and music OGG Vorbis; each lands in a folder named after its
// SoundId / bank slot, where the editor setup (AudioContentSetup) collects them. Writes Audio/CREDITS.md.
// Needs ffmpeg (FFMPEG env var or the ScreenREC copy) and the processed clips from Tools/sound-sample.mjs.
//   node Tools/sound-sample.mjs && node Tools/sound-import.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(TOOLS);
const CLIPS = join(TOOLS, 'out', 'sound_sample', 'clips');
const RAW = join(TOOLS, 'AudioSource', 'raw');
const AUDIO = join(ROOT, 'Assets', '_Project', 'Audio');
const FFMPEG = process.env.FFMPEG || 'C:/Program Files (x86)/ScreenREC/ffmpeg/ffmpeg.exe';

const OGA = slug => `https://opengameart.org/content/${slug}`;
const SRC = {
    gun: ['The Free Firearm Sound Library', OGA('the-free-firearm-sound-library')],
    zomb: ['Zombies Sound Pack (artisticdude)', OGA('zombies-sound-pack')],
    snow: ['41 snow shoe steps (Corsica_S, extracted by Iwan Gabovitch)', OGA('41-snow-shoe-steps')],
    kImp: ['Kenney Impact Sounds', 'https://kenney.nl/assets/impact-sounds'],
    kRpg: ['Kenney RPG Audio', 'https://kenney.nl/assets/rpg-audio'],
    kUi: ['Kenney Interface Sounds', 'https://kenney.nl/assets/interface-sounds'],
    boom: ['Synthesized explosion (qubodup)', OGA('synthesized-explosion')],
    flame: ['Fire Staff Sound Effects (LEGIT Audio)', OGA('fire-staff-sound-effects')],
    crow: ['crow caw (zeroisnotnull)', OGA('crow-caw')],
    insist: ['Insistent: background loop (yd)', OGA('insistent-background-loop')],
    wood100: ['100 CC0 metal and wood SFX', OGA('100-cc0-metal-and-wood-sfx')],
    chopFall: ['tree chop fall thud', OGA('tree-chop-fall-thud')],
    wood35: ['35 wooden cracks/hits/destructions', OGA('35-wooden-crackshitsdestructions')],
    reloadFx: ['Gun Reload Sound Effects', OGA('gun-reload-sound-effects')],
    reloads: ['Gun reload sounds', OGA('gun-reload-sounds')],
    handgun: ['Handgun Reload Sound Effect', OGA('handgun-reload-sound-effect')],
    reload2: ['2 Gun Reloads', OGA('2-gun-reloads')],
    shotgun: ['Shotgun Reload Sound effects', OGA('shotgun-reload-sound-effects')],
    pain: ['15 vocal male strain/hurt/pain/jump sounds', OGA('15-vocal-male-strainhurtpainjump-sounds')],
    splat: ['8 wet squish, slurp impacts', OGA('8-wet-squish-slurp-impacts')],
    tombs: ['Forgoten tomb ambience', OGA('forgoten-tomb-ambience')],
    dungeon: ['Loopable Dungeon Ambience', OGA('loopable-dungeon-ambience')],
    fire: ['Fire Crackling (AntumDeluge)', OGA('fire-crackling')],
    wind: ['Wind (IgnasD)', OGA('wind')],
    wind1: ['wind1', OGA('wind1')],
    mildWind: ['Mild Wind Background Noise', OGA('mild-wind-background-noise')],
    nowhere: ['In the middle of nowhere', OGA('in-the-middle-of-nowhere')],
    contemplation: ['Contemplation', OGA('contemplation-0')],
    tragic: ['Tragic ambient main menu', OGA('tragic-ambient-main-menu')],
    november: ['November Snow', OGA('november-snow')],
    juhani: ['Post Apocalyptic Wastelands (Juhani Junkala)', OGA('horror-atmosphere')],
};

const c = (file, src) => ({ path: join(CLIPS, file), src });
const r = (rel, src) => ({ path: join(RAW, rel), src });
const W100 = 'r2/x_sfx__100-cc0-metal-and-wood-sfx__100-CC0-wood-metal-SFX';
const W35 = 'r2/x_sfx__35-wooden-crackshitsdestructions__independent_nu_ljudbank-wood_crack_hit_destruction/wood_impact';

// [kind, folder, sources]; kind: sfx (Audio/Sfx/<SoundId>), loop (Audio/Ambience/<slot>), music (Audio/Music/<slot>).
const TABLE = [
    ['sfx', 'ShotPistol', [c('shot_Walther_PPQ_1.wav', 'gun'), c('shot_Walther_PPQ_2.wav', 'gun')]],
    ['sfx', 'ShotSmg', [c('shot_Ruger_Mark_III_1.wav', 'gun')]],
    ['sfx', 'ShotRevolver', [c('shot_Smith_Wesson_642_1.wav', 'gun')]],
    ['sfx', 'ShotRifle', [c('shot_AK_47_2.wav', 'gun')]],
    ['sfx', 'ShotBolt', [c('shot_SKS_1.wav', 'gun')]],
    ['sfx', 'ShotShotgun', [c('shot_Nova_1.wav', 'gun')]],
    ['sfx', 'ReloadPistol', [r('r2/sfx__handgun-reload-sound-effect__reload.wav', 'handgun'), r('r2/sfx__gun-reload-sounds__gunreload1.wav', 'reloads')]],
    ['sfx', 'ReloadRifle', [r('r2/x_sfx__2-gun-reloads__gun_reload_-_starninjas/gun_reload.1.ogg', 'reload2'), r('r2/x_sfx__2-gun-reloads__gun_reload_-_starninjas/gun_reload.2.ogg', 'reload2')]],
    ['sfx', 'ReloadShotgun', [r('r2/sfx__gun-reload-sound-effects__clipload1.wav', 'reloadFx'), r('r2/x_sfx__shotgun-reload-sound-effects__shotgunsounds/ShotgunSounds/4 Shell Reload.mp3', 'shotgun')]],
    ['sfx', 'ReloadBolt', [r('r2/sfx__gun-reload-sounds__assaultriflereload1_0.wav', 'reloads')]],
    ['sfx', 'EmptyClick', [c('rpg_metalClick.ogg', 'kRpg')]],
    ['sfx', 'ZombieGroan', [1, 2, 3, 4, 5, 6].map(i => c(`zombie_${i}.wav`, 'zomb'))],
    ['sfx', 'ZombieAttack', [c('zombie_11.wav', 'zomb'), c('zombie_8.wav', 'zomb')]],
    ['sfx', 'ZombieDeath', [c('zombie_16.wav', 'zomb'), c('zombie_13.wav', 'zomb')]],
    ['sfx', 'ZombieScream', [c('zombie_9.wav', 'zomb')]],
    ['sfx', 'Spit', [r('r2/x_sfx__8-wet-squish-slurp-impacts__independent_nu_ljudbank-wet_squish_slurp_impacts/impsplat/impactsplat01.mp3.flac', 'splat'),
        r('r2/x_sfx__8-wet-squish-slurp-impacts__independent_nu_ljudbank-wet_squish_slurp_impacts/impsplat/impactsplat02.mp3.flac', 'splat')]],
    ['sfx', 'Footstep', ['02', '03', '04', '05', '06', '07', '08'].map(n => c(`corsica_${n}.flac`, 'snow'))],
    ['sfx', 'Hurt', ['01', '04', '06'].map(n => r(`r2/x_sfx__15-vocal-male-strainhurtpainjump-sounds__slightscreams/slightscream-${n}.flac`, 'pain'))],
    ['sfx', 'Chop', [r(`${W100}/wood_hammer_01.ogg`, 'wood100'), r(`${W100}/wood_hammer_02.ogg`, 'wood100'), r(`${W100}/wood_breaking_01.ogg`, 'wood100'),
        r('r2/sfx__tree-chop-fall-thud__chop-tree-fall.ogg', 'chopFall')]],
    ['sfx', 'Scavenge', [c('imp_impactMetal_heavy_001.ogg', 'kImp'), c('imp_impactMetal_medium_000.ogg', 'kImp'), c('imp_impactMetal_light_002.ogg', 'kImp')]],
    ['sfx', 'Pry', [r(`${W100}/hammer_04.ogg`, 'wood100')]],
    ['sfx', 'Build', [r(`${W100}/wood_hit_01.ogg`, 'wood100'), r(`${W100}/tools_05.ogg`, 'wood100')]],
    // Nothing was picked for a blow on a wall: the softer of the building knocks stands in.
    ['sfx', 'WallHit', [r(`${W100}/wood_hit_01.ogg`, 'wood100')]],
    ['sfx', 'WallBreak', [r(`${W35}/impactwood01.mp3.flac`, 'wood35'), r(`${W35}/impactwood24.mp3.flac`, 'wood35')]],
    ['sfx', 'DoorOpen', [c('rpg_doorOpen_2.ogg', 'kRpg')]],
    ['sfx', 'DoorClose', [c('rpg_doorClose_1.ogg', 'kRpg')]],
    ['sfx', 'Explosion', [c('synthetic_explosion_1.flac', 'boom')]],
    ['sfx', 'Flame', [c('fire_staff_5.wav', 'flame')]],
    ['sfx', 'FirePool', [c('fire_staff_22.wav', 'flame')]],
    ['sfx', 'Crow', [c('crow_caw.wav', 'crow')]],
    ['sfx', 'Click', [c('ui_click_002.ogg', 'kUi')]],
    ['sfx', 'NoticeGood', [c('ui_confirmation_001.ogg', 'kUi')]],
    ['sfx', 'NoticeWarning', [c('ui_error_006.ogg', 'kUi')]],
    ['sfx', 'Nightfall', [c('imp_impactBell_heavy_000.ogg', 'kImp')]],
    ['loop', 'WindDay', [r('r2/amb__wind__Wind.ogg', 'wind'), r('r2/amb_mild-wind-background-noise_wind_background_noise_2.wav', 'mildWind')]],
    ['loop', 'Blizzard', ['1', '3', '5'].map(n => r(`r2/amb__wind1__wind${n}.wav`, 'wind1'))],
    ['loop', 'NightBed', [r('r2/amb__forgoten-tomb-ambience__Forgoten_tombs_1.mp3', 'tombs'), r('r2/amb__loopable-dungeon-ambience__dungeon_ambient_1.ogg', 'dungeon')]],
    ['loop', 'Campfire', [r('r2/amb__fire-crackling__fire-1.ogg', 'fire')]],
    ['music', 'Menu', [r('r2/menu__contemplation-0__Contemplation.mp3', 'contemplation'), r('r2/menu__tragic-ambient-main-menu__ambientmain_0.ogg', 'tragic'),
        r('r2/menu_november-snow_155_November_snow-33_tape_leveled.mp3', 'november')]],
    ['music', 'Night', [r('Insistent.ogg', 'insist'), r('r2/night_horror-atmosphere_Juhani_Junkala_-_Post_Apocalyptic_Wastelands_Loop_Ready_.ogg', 'juhani')]],
    // The dawn sting: the first 20 seconds of an ambient piece, fading out.
    ['music', 'Dawn', [r('r2/amb__in-the-middle-of-nowhere__unknown_space_ambience.mp3', 'nowhere')]],
];

const FOLDER = { sfx: 'Sfx', loop: 'Ambience', music: 'Music' };

function ffmpeg(args) {
    execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
}

function main() {
    if (!existsSync(FFMPEG)) throw new Error(`ffmpeg not found at ${FFMPEG} (set FFMPEG)`);
    if (!existsSync(CLIPS)) throw new Error('run node Tools/sound-sample.mjs first: the processed clips are missing');
    const credits = [];
    const written = new Set();
    for (const [kind, folder, sources] of TABLE) {
        const dir = join(AUDIO, FOLDER[kind], folder);
        mkdirSync(dir, { recursive: true });
        sources.forEach((s, i) => {
            if (!existsSync(s.path)) throw new Error(`missing source ${s.path}`);
            const ext = kind === 'sfx' ? 'wav' : 'ogg';
            const out = join(dir, `${folder}_${i + 1}.${ext}`);
            if (kind === 'sfx') ffmpeg(['-i', s.path, '-ac', '1', '-ar', '44100', '-c:a', 'pcm_s16le', out]);
            else if (folder === 'Dawn') ffmpeg(['-i', s.path, '-t', '20', '-af', 'afade=t=out:st=14:d=6', '-ar', '44100', '-c:a', 'libvorbis', '-q:a', '5', out]);
            else ffmpeg(['-i', s.path, '-ar', '44100', '-c:a', 'libvorbis', '-q:a', '5', out]);
            written.add(out);
            const [title, url] = SRC[s.src];
            credits.push(`| ${FOLDER[kind]}/${folder}/${basename(out)} | ${title} | ${url} | ${basename(s.path)} |`);
        });
        // Clips no longer in the table go (their .meta with them).
        for (const f of readdirSync(dir))
            if (!f.endsWith('.meta') && !written.has(join(dir, f))) { rmSync(join(dir, f)); rmSync(join(dir, f + '.meta'), { force: true }); }
    }
    writeFileSync(join(AUDIO, 'CREDITS.md'), [
        '# Звуки и музыка',
        '',
        'Все файлы под лицензией CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/): указание автора не требуется, список ведётся для порядка.',
        'Отобраны пользователем на страницах `Tools/sound-sample.mjs` (2026-10-29/30), перенесены `Tools/sound-import.mjs`.',
        '',
        '| Файл | Источник | Страница | Исходный файл |',
        '|---|---|---|---|',
        ...credits,
        '',
    ].join('\n'));
    console.log(`${written.size} files -> ${AUDIO}`);
}

main();
