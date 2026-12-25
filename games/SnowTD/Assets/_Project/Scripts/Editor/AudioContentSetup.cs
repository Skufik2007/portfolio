using System.Collections.Generic;
using System.IO;
using System.Linq;
using SnowTD.Audio;
using SnowTD.Combat;
using SnowTD.Defense;
using UnityEditor;
using UnityEngine;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Stage 12a: import settings for Assets/_Project/Audio (put there by Tools/sound-import.mjs), the sound bank in
    /// Resources built from its folders, and which sound each weapon and turret makes. The bank is rebuilt on every
    /// setup from <see cref="Mix"/>: tune the mix there, not in the Inspector.
    /// </summary>
    public static class AudioContentSetup
    {
        const string Root = "Assets/_Project";
        const string AudioDir = Root + "/Audio";
        const string SfxDir = AudioDir + "/Sfx";
        const string AmbienceDir = AudioDir + "/Ambience";
        const string MusicDir = AudioDir + "/Music";
        public const string BankPath = Root + "/Resources/" + SoundBank.ResourcePath + ".asset";

        // volume, pitch jitter, voices, cooldown, near, far
        static readonly Dictionary<SoundId, (float vol, float jitter, int voices, float cooldown, float near, float far)> Mix =
            new Dictionary<SoundId, (float, float, int, float, float, float)>
            {
                [SoundId.ShotPistol] = (0.7f, 0.05f, 6, 0.03f, 10f, 40f),
                [SoundId.ShotSmg] = (0.6f, 0.05f, 8, 0.02f, 10f, 40f),
                [SoundId.ShotRevolver] = (0.8f, 0.04f, 4, 0.05f, 10f, 42f),
                [SoundId.ShotRifle] = (0.7f, 0.05f, 8, 0.02f, 10f, 44f),
                [SoundId.ShotBolt] = (0.85f, 0.04f, 4, 0.05f, 12f, 48f),
                [SoundId.ShotShotgun] = (0.85f, 0.04f, 4, 0.05f, 10f, 42f),
                [SoundId.ReloadPistol] = (0.6f, 0.04f, 3, 0.1f, 6f, 22f),
                [SoundId.ReloadRifle] = (0.6f, 0.04f, 3, 0.1f, 6f, 22f),
                [SoundId.ReloadShotgun] = (0.6f, 0.04f, 3, 0.1f, 6f, 22f),
                [SoundId.ReloadBolt] = (0.6f, 0.04f, 3, 0.1f, 6f, 22f),
                [SoundId.EmptyClick] = (0.6f, 0.05f, 1, 0.2f, 6f, 20f),
                [SoundId.ZombieGroan] = (0.5f, 0.1f, 3, 0.25f, 6f, 26f),
                [SoundId.ZombieAttack] = (0.55f, 0.08f, 4, 0.08f, 6f, 24f),
                [SoundId.ZombieDeath] = (0.6f, 0.1f, 4, 0.05f, 8f, 28f),
                [SoundId.ZombieScream] = (0.9f, 0.05f, 2, 0.5f, 12f, 45f),
                [SoundId.Spit] = (0.6f, 0.1f, 3, 0.1f, 6f, 24f),
                [SoundId.Footstep] = (0.35f, 0.1f, 2, 0.15f, 6f, 18f),
                [SoundId.Hurt] = (0.75f, 0.06f, 2, 0.45f, 8f, 26f),
                [SoundId.Chop] = (0.6f, 0.08f, 4, 0.05f, 6f, 24f),
                [SoundId.Scavenge] = (0.6f, 0.08f, 4, 0.05f, 6f, 24f),
                [SoundId.Pry] = (0.6f, 0.08f, 4, 0.05f, 6f, 24f),
                [SoundId.Build] = (0.6f, 0.08f, 4, 0.05f, 6f, 24f),
                [SoundId.WallHit] = (0.45f, 0.1f, 3, 0.12f, 6f, 26f),
                [SoundId.WallBreak] = (0.8f, 0.08f, 3, 0.1f, 10f, 34f),
                [SoundId.DoorOpen] = (0.55f, 0.05f, 2, 0.2f, 5f, 18f),
                [SoundId.DoorClose] = (0.55f, 0.05f, 2, 0.2f, 5f, 18f),
                [SoundId.Explosion] = (1f, 0.08f, 4, 0.05f, 16f, 55f),
                [SoundId.Flame] = (0.6f, 0.05f, 2, 1.2f, 8f, 28f),
                [SoundId.FirePool] = (0.6f, 0.03f, 2, 1f, 8f, 26f),
                [SoundId.Crow] = (0.5f, 0.15f, 1, 4f, 10f, 40f),
                [SoundId.Click] = (0.5f, 0.03f, 2, 0.05f, 10f, 32f),
                [SoundId.NoticeGood] = (0.5f, 0f, 1, 0.4f, 10f, 32f),
                [SoundId.NoticeWarning] = (0.5f, 0f, 1, 0.6f, 10f, 32f),
                [SoundId.Nightfall] = (0.8f, 0f, 1, 5f, 10f, 32f),
            };

        public static void ConfigureImports()
        {
            foreach (var path in ClipPaths(AudioDir))
            {
                if (!(AssetImporter.GetAtPath(path) is AudioImporter importer)) continue;
                bool longPiece = !path.StartsWith(SfxDir);
                var s = importer.defaultSampleSettings;
                var want = s;
                want.loadType = longPiece ? AudioClipLoadType.Streaming : AudioClipLoadType.DecompressOnLoad;
                want.compressionFormat = AudioCompressionFormat.Vorbis;
                want.quality = longPiece ? 0.6f : 0.75f;
                bool background = longPiece;
                if (want.loadType == s.loadType && want.compressionFormat == s.compressionFormat && Mathf.Approximately(want.quality, s.quality)
                    && importer.loadInBackground == background) continue;
                importer.defaultSampleSettings = want;
                importer.loadInBackground = background;
                importer.SaveAndReimport();
            }
        }

        /// <summary>Builds the bank from the folders: Sfx/&lt;SoundId&gt;, Ambience/&lt;slot&gt;, Music/&lt;slot&gt;.</summary>
        public static SoundBank CreateBank()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(BankPath));
            var bank = AssetDatabase.LoadAssetAtPath<SoundBank>(BankPath);
            if (bank == null)
            {
                bank = ScriptableObject.CreateInstance<SoundBank>();
                AssetDatabase.CreateAsset(bank, BankPath);
            }
            var entries = new List<SoundBank.Entry>();
            foreach (SoundId id in System.Enum.GetValues(typeof(SoundId)))
            {
                if (id == SoundId.None) continue;
                var clips = Clips($"{SfxDir}/{id}");
                if (clips.Length == 0) Debug.LogWarning($"[AudioContentSetup] no clips for {id}");
                if (!Mix.TryGetValue(id, out var m)) m = (vol: 0.7f, jitter: 0.05f, voices: 3, cooldown: 0.05f, near: 8f, far: 30f);
                entries.Add(new SoundBank.Entry
                {
                    id = id, clips = clips, volume = m.vol, pitchJitter = m.jitter, maxVoices = m.voices, cooldown = m.cooldown,
                    near = m.near, far = m.far,
                });
            }
            bank.entries = entries.ToArray();
            bank.windDay = Clips($"{AmbienceDir}/WindDay");
            bank.blizzard = Clips($"{AmbienceDir}/Blizzard");
            bank.nightBed = Clips($"{AmbienceDir}/NightBed");
            bank.campfire = Clips($"{AmbienceDir}/Campfire");
            bank.menuMusic = Clips($"{MusicDir}/Menu");
            bank.nightMusic = Clips($"{MusicDir}/Night");
            bank.dawn = Clips($"{MusicDir}/Dawn").FirstOrDefault();
            EditorUtility.SetDirty(bank);
            return bank;
        }

        /// <summary>Shot and reload sound of every weapon by calibre, fire sound of every turret by its kind.</summary>
        public static void AssignWeaponSounds()
        {
            foreach (var guid in AssetDatabase.FindAssets("t:WeaponDefinition"))
            {
                var w = AssetDatabase.LoadAssetAtPath<WeaponDefinition>(AssetDatabase.GUIDToAssetPath(guid));
                if (w == null) continue;
                var m = w.motion ??= new WeaponMotion();
                (m.shot, m.reload) = w.stats.caliber switch
                {
                    Caliber.Pistol9 when (w.stats.fireModes & FireMode.Auto) != 0 => (SoundId.ShotSmg, SoundId.ReloadRifle),
                    Caliber.Pistol9 => (SoundId.ShotPistol, SoundId.ReloadPistol),
                    Caliber.Revolver357 => (SoundId.ShotRevolver, SoundId.ReloadPistol),
                    Caliber.Gauge12 => (SoundId.ShotShotgun, SoundId.ReloadShotgun),
                    Caliber.Bolt => (SoundId.ShotBolt, SoundId.ReloadBolt),
                    _ => (SoundId.ShotRifle, SoundId.ReloadRifle),
                };
                EditorUtility.SetDirty(w);
            }
            foreach (var guid in AssetDatabase.FindAssets("t:TurretDefinition"))
            {
                var t = AssetDatabase.LoadAssetAtPath<TurretDefinition>(AssetDatabase.GUIDToAssetPath(guid));
                if (t == null) continue;
                string n = t.name;
                t.fireSound = t.fireKind switch
                {
                    TurretFireKind.Flame => SoundId.Flame,
                    TurretFireKind.Mortar => SoundId.ShotShotgun,
                    _ when n.Contains("Sniper") || n.Contains("AntiTank") => SoundId.ShotBolt,
                    _ when n.Contains("Shotgun") => SoundId.ShotShotgun,
                    _ when n.Contains("Spotlight") => SoundId.None,
                    _ => SoundId.ShotRifle,
                };
                EditorUtility.SetDirty(t);
            }
        }

        static AudioClip[] Clips(string folder) =>
            AssetDatabase.IsValidFolder(folder)
                ? ClipPaths(folder).OrderBy(p => p).Select(AssetDatabase.LoadAssetAtPath<AudioClip>).Where(c => c != null).ToArray()
                : new AudioClip[0];

        static IEnumerable<string> ClipPaths(string folder) =>
            AssetDatabase.IsValidFolder(folder)
                ? AssetDatabase.FindAssets("t:AudioClip", new[] { folder }).Select(AssetDatabase.GUIDToAssetPath).Distinct()
                : Enumerable.Empty<string>();
    }
}
