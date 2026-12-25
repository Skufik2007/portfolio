using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Waves;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering.Universal;
using Object = UnityEngine.Object;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Zombie models and special infected from the Zombieland RimWorld mod (Andreas Pardeike, MIT; art copied by
    /// Tools/import-zombieland-art.ps1): sprite imports, the <see cref="ZombielandSprites"/> set, the pooled zombie
    /// prefab's extra parts (spitter blob, special light), spit and goo prefabs, the seven special zombie types and
    /// their place in the night waves. Balance assets are filled only when first created; looks are refreshed every run.
    /// </summary>
    public static class ZombielandContentSetup
    {
        const string ArtDir = "Assets/_Project/Art/Sprites/Zombieland";
        const string ZombiesDir = "Assets/_Project/Data/Zombies";
        const string PrefabsDir = "Assets/_Project/Prefabs";
        public const string SpritesPath = "Assets/_Project/Data/Config/ZombielandSprites.asset";
        public const string SpitPrefabPath = PrefabsDir + "/SpitBall.prefab";
        const float FramePixelsPerUnit = 85f; // RimWorld draws a 128-px pawn frame 1.5 cells wide

        public static bool IsZombielandArt(string path) => path.Contains("/Zombieland/");

        // ---------- imports ----------

        static float PixelsPerUnit(string name)
        {
            if (name.StartsWith("zl_bomb_vest")) return FramePixelsPerUnit * 4f;  // 512-px frame
            if (name.StartsWith("zl_spitter")) return 512f;                       // 1024 px → 2 cells
            if (name.StartsWith("zl_confused")) return 400f;
            if (name.StartsWith("zl_arc") || name == "zl_shine") return 200f;
            if (name == "zl_spit_ball") return 220f;
            if (name.StartsWith("zl_sticky_goo")) return 40f;
            if (name == "zl_toxic_aura") return 70f;
            return FramePixelsPerUnit;
        }

        public static void ConfigureImports()
        {
            foreach (var guid in AssetDatabase.FindAssets("t:Texture2D", new[] { ArtDir }))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                string name = Path.GetFileNameWithoutExtension(path);
                var importer = (TextureImporter)AssetImporter.GetAtPath(path);
                importer.textureType = TextureImporterType.Sprite;
                importer.spriteImportMode = SpriteImportMode.Single;
                importer.spritePixelsPerUnit = PixelsPerUnit(name);
                importer.filterMode = FilterMode.Bilinear;
                importer.mipmapEnabled = false;
                importer.alphaIsTransparency = true;
                importer.wrapMode = TextureWrapMode.Clamp;
                importer.textureCompression = TextureImporterCompression.Uncompressed;
                var settings = new TextureImporterSettings();
                importer.ReadTextureSettings(settings);
                settings.spriteMeshType = SpriteMeshType.FullRect;
                settings.spriteAlignment = (int)SpriteAlignment.Center;
                importer.SetTextureSettings(settings);
                importer.SaveAndReimport();
            }
        }

        static Sprite S(string name) =>
            AssetDatabase.LoadAssetAtPath<Sprite>($"{ArtDir}/{name}.png") ?? throw new FileNotFoundException($"{name} — run Tools/import-zombieland-art.ps1");

        static readonly string[] Facing = { "S", "E", "N" };

        public static ZombielandSprites CreateSpriteSet()
        {
            var set = AssetDatabase.LoadAssetAtPath<ZombielandSprites>(SpritesPath);
            if (set == null)
            {
                set = ScriptableObject.CreateInstance<ZombielandSprites>();
                AssetDatabase.CreateAsset(set, SpritesPath);
            }

            string[] bodies = { "thin", "male", "female", "fat", "hulk" };
            set.bodies = new Sprite[bodies.Length * 3];
            set.glows = new Sprite[bodies.Length * 3];
            for (int b = 0; b < bodies.Length; b++)
            for (int f = 0; f < 3; f++)
            {
                set.bodies[b * 3 + f] = S($"zl_body_{bodies[b]}_{Facing[f]}");
                set.glows[b * 3 + f] = S($"zl_glow_{(bodies[b] == "hulk" ? "male" : bodies[b])}_{Facing[f]}");
            }

            set.heads = new Sprite[ZombielandSprites.HeadCount * 3];
            int h = 0;
            foreach (var gender in new[] { "male", "female" })
            foreach (var width in new[] { "average", "narrow" })
            foreach (var shape in new[] { "normal", "pointy", "wide" })
            {
                for (int f = 0; f < 3; f++) set.heads[h * 3 + f] = S($"zl_head_{gender}_{width}_{shape}_{Facing[f]}");
                h++;
            }

            set.stains = AssetDatabase.FindAssets("zl_stain_ t:Sprite", new[] { ArtDir })
                .Select(g => AssetDatabase.LoadAssetAtPath<Sprite>(AssetDatabase.GUIDToAssetPath(g))).OrderBy(s => s.name).ToArray();
            set.skins = SkinPalette();

            set.tankySuit = new Sprite[ZombielandSprites.WearStates * 3];
            set.tankyHelmet = new Sprite[ZombielandSprites.WearStates * 3];
            set.tankyShield = new Sprite[ZombielandSprites.WearStates * 2];
            for (int w = 0; w < ZombielandSprites.WearStates; w++)
            {
                for (int f = 0; f < 3; f++)
                {
                    set.tankySuit[w * 3 + f] = S($"zl_tanky_suit_{w}_{Facing[f]}");
                    set.tankyHelmet[w * 3 + f] = S($"zl_tanky_helmet_{w}_{Facing[f]}");
                }
                for (int f = 0; f < 2; f++) set.tankyShield[w * 2 + f] = S($"zl_tanky_shield_{w}_{Facing[f]}");
            }
            set.minerHelmet = Facing.Select(f => S($"zl_miner_helmet_{f}")).ToArray();
            set.bombVest = Facing.Select(f => S($"zl_bomb_vest_{f}")).ToArray();
            set.bumps = new[] { S("zl_bump_small"), S("zl_bump_medium"), S("zl_bump_large") };
            set.arcs = Enumerable.Range(0, 4).Select(i => S($"zl_arc_{i}")).ToArray();
            set.confused = Enumerable.Range(1, 7).Select(i => S($"zl_confused_{i}")).ToArray();
            set.stickyGoo = new[] { S("zl_sticky_goo_a"), S("zl_sticky_goo_b"), S("zl_sticky_goo_c") };
            set.spitter = new[] { S("zl_spitter_back"), S("zl_spitter_middle"), S("zl_spitter_front") };
            set.rageEye = S("zl_rage_eye");
            set.bombLight = S("zl_bomb_light");
            set.toxicAura = S("zl_toxic_aura");
            set.shine = S("zl_shine");
            set.spitBall = S("zl_spit_ball");
            set.blood = S("zl_blood");
            EditorUtility.SetDirty(set);
            return set;
        }

        /// <summary>
        /// The mod's 4×4 skin colour swatch, read from the centre of each square and lifted ×1.7: the mod tunes it for
        /// RimWorld's lighting, on our snow it reads as near-black.
        /// </summary>
        static Color[] SkinPalette()
        {
            var tex = new Texture2D(2, 2);
            tex.LoadImage(File.ReadAllBytes($"{ArtDir}/zl_skin_colors.png"));
            var colors = new List<Color>();
            int step = tex.width / 4;
            for (int y = 0; y < 4; y++)
            for (int x = 0; x < 4; x++)
                colors.Add(Lift(tex.GetPixel(x * step + step / 2, y * step + step / 2), 1.7f));
            Object.DestroyImmediate(tex);
            return colors.ToArray();
        }

        static Color Lift(Color c, float k) => new Color(Mathf.Clamp01(c.r * k), Mathf.Clamp01(c.g * k), Mathf.Clamp01(c.b * k), 1f);

        // ---------- prefabs ----------

        static void SetRefs(Object target, params (string field, Object value)[] refs)
        {
            var so = new SerializedObject(target);
            foreach (var (field, value) in refs)
                (so.FindProperty(field) ?? throw new ArgumentException($"{target.GetType().Name}.{field}")).objectReferenceValue = value;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        static SpriteRenderer SpriteChild(Transform parent, string name, Sprite sprite, int order)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = sprite;
            sr.sortingOrder = order;
            return sr;
        }

        /// <summary>Adds the Zombieland parts to the pooled zombie prefab (run after ZombieContentSetup.BuildPrefabs).</summary>
        public static void UpdateZombiePrefab(ZombielandSprites set)
        {
            string path = $"{PrefabsDir}/Zombie.prefab";
            var root = PrefabUtility.LoadPrefabContents(path);

            var view = new GameObject("SpitterView");
            view.transform.SetParent(root.transform, false);
            view.transform.localPosition = new Vector3(0f, 0.25f, 0f);
            var group = view.AddComponent<UnityEngine.Rendering.SortingGroup>();
            group.sortingOrder = SortingOrders.CharacterBody;
            SpriteChild(view.transform, "Back", set.spitter[0], 0);
            SpriteChild(view.transform, "Middle", set.spitter[1], 1);
            SpriteChild(view.transform, "Front", set.spitter[2], 2);
            view.SetActive(false);

            var lightGo = new GameObject("SpecialLight");
            lightGo.transform.SetParent(root.transform, false);
            lightGo.transform.localPosition = new Vector3(0f, 0.6f, 0f);
            var light = lightGo.AddComponent<Light2D>();
            light.lightType = Light2D.LightType.Point;
            light.intensity = 0.6f;
            light.pointLightInnerRadius = 0.2f;
            light.pointLightOuterRadius = 3f;
            light.falloffIntensity = 0.8f;
            light.shadowsEnabled = false;
            light.enabled = false;

            SetRefs(root.GetComponent<Zombie>(), ("zombieArt", set), ("spitterView", view), ("specialLight", light));
            PrefabUtility.SaveAsPrefabAsset(root, path);
            PrefabUtility.UnloadPrefabContents(root);
        }

        public static void BuildPrefabs(ZombielandSprites set)
        {
            var goo = new GameObject("GooPatch");
            var gooSprite = SpriteChild(goo.transform, "Sprite", set.stickyGoo[0], SortingOrders.GroundDecal + 2);
            gooSprite.color = new Color(0.6f, 0.68f, 0.3f, 0.85f);
            SetRefs(goo.AddComponent<GooPatch>(), ("sprite", gooSprite));
            var gooPrefab = PrefabUtility.SaveAsPrefabAsset(goo, $"{PrefabsDir}/GooPatch.prefab").GetComponent<GooPatch>();
            Object.DestroyImmediate(goo);

            var ball = new GameObject("SpitBall");
            var shadow = SpriteChild(ball.transform, "Shadow", AssetDatabase.LoadAssetAtPath<Sprite>("Assets/_Project/Art/Sprites/fx_dot.png"), SortingOrders.GroundDecal + 3);
            shadow.color = new Color(0f, 0f, 0f, 0.3f);
            var body = SpriteChild(ball.transform, "Body", set.spitBall, SortingOrders.Canopy + 2);
            SetRefs(ball.AddComponent<SpitBall>(), ("body", body), ("shadow", shadow), ("gooPrefab", gooPrefab));
            PrefabUtility.SaveAsPrefabAsset(ball, SpitPrefabPath);
            Object.DestroyImmediate(ball);
        }

        // ---------- zombie types ----------

        static T Asset<T>(string path, Action<T> init) where T : ScriptableObject
        {
            var existing = AssetDatabase.LoadAssetAtPath<T>(path);
            if (existing != null) return existing;
            var created = ScriptableObject.CreateInstance<T>();
            init(created);
            AssetDatabase.CreateAsset(created, path);
            return created;
        }

        static ZombieLookPalette Look(ZombieBody[] bodies, ZombieGear gear = ZombieGear.None, float femaleHeads = 0.4f,
            bool glowing = false, bool bumps = false, bool albino = false, int stains = 2) =>
            new ZombieLookPalette { bodies = bodies, gear = gear, femaleHeadChance = femaleHeads, glowing = glowing, bumps = bumps, albino = albino, maxStains = stains };

        static readonly ZombieBody[] Common = { ZombieBody.Male, ZombieBody.Female, ZombieBody.Thin };

        /// <summary>(file, wave cost, wave weight, first night) for the new special types.</summary>
        static readonly (string file, float cost, float weight, int night)[] Specials =
        {
            ("Zombie_Tanky", 8f, 1f, 3), ("Zombie_Miner", 4f, 1.5f, 2), ("Zombie_Electrifier", 4f, 1.2f, 2),
            ("Zombie_Albino", 3f, 1.5f, 1), ("Zombie_Toxic", 3f, 2f, 2), ("Zombie_Bomber", 6f, 1f, 3), ("Zombie_Spitter", 5f, 1f, 2),
        };

        public static void CreateTypes()
        {
            Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Tanky.asset", z =>
            {
                z.displayName = "Танк"; z.special = ZombieSpecial.Tanky;
                z.maxHealth = 220; z.radius = 0.4f; z.mass = 3f; z.wanderSpeed = 0.4f; z.moveSpeed = 0.6f; z.chaseSpeed = 0.9f; z.panicSpeed = 1.2f;
                z.attackDamage = 25; z.attackInterval = 1.6f; z.structureDamage = 60; z.legCrippleDamage = 0; z.headshotKillDamage = 30;
                z.surface = new SurfaceSpec(0f, 2f, true);
            });
            Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Miner.asset", z =>
            {
                z.displayName = "Шахтёр"; z.special = ZombieSpecial.Miner;
                z.maxHealth = 120; z.moveSpeed = 0.9f; z.chaseSpeed = 1.3f; z.structureDamage = 20; z.digDamageMultiplier = 4f;
            });
            Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Electrifier.asset", z =>
            {
                z.displayName = "Электрик"; z.special = ZombieSpecial.Electrifier;
                z.maxHealth = 90; z.moveSpeed = 1f; z.chaseSpeed = 1.4f; z.sightRange = 11; z.empRadius = 4f; z.empSeconds = 6f; z.empInterval = 3f;
            });
            Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Albino.asset", z =>
            {
                z.displayName = "Альбинос"; z.special = ZombieSpecial.Albino;
                z.maxHealth = 50; z.radius = 0.27f; z.mass = 0.5f; z.moveSpeed = 2f; z.chaseSpeed = 4.6f; z.panicSpeed = 5f;
                z.attackDamage = 6; z.attackInterval = 0.7f; z.structureDamage = 4; z.legCrippleDamage = 20; z.sightRange = 12;
            });
            Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Toxic.asset", z =>
            {
                z.displayName = "Ядовитый"; z.special = ZombieSpecial.Toxic;
                z.maxHealth = 110; z.moveSpeed = 0.9f; z.chaseSpeed = 1.3f; z.deathBlastRadius = 2.6f; z.toxicSeconds = 8f; z.toxicDamagePerSecond = 8f;
                z.bloodColor = new Color(0.35f, 0.45f, 0.12f, 0.85f);
            });
            Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Bomber.asset", z =>
            {
                z.displayName = "Смертник"; z.special = ZombieSpecial.Bomber;
                z.maxHealth = 90; z.radius = 0.38f; z.mass = 2f; z.moveSpeed = 1.4f; z.chaseSpeed = 2.6f;
                z.deathBlastRadius = 2.8f; z.deathBlastDamage = 90f; z.fuseDistance = 1.3f; z.fuseSeconds = 0.9f; z.legCrippleDamage = 60;
            });
            Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Spitter.asset", z =>
            {
                z.displayName = "Плевун"; z.special = ZombieSpecial.Spitter;
                z.maxHealth = 160; z.radius = 0.55f; z.mass = 3f; z.wanderSpeed = 0.3f; z.moveSpeed = 0.5f; z.chaseSpeed = 0.6f; z.panicSpeed = 0.9f;
                z.attackDamage = 8; z.structureDamage = 10; z.hitWeights = new BodyPartWeights(0.1f, 0.9f, 0f);
                z.headshotKillDamage = 0f; z.legCrippleDamage = 0f; z.sightRange = 14; z.sightFov = 360;
                z.bloodColor = new Color(0.35f, 0.4f, 0.15f, 0.85f);
            });
        }

        /// <summary>Gives every zombie type its Zombieland look (visual only, refreshed each run).</summary>
        public static void AssignLooks()
        {
            var looks = new Dictionary<string, ZombieLookPalette>
            {
                ["Zombie_Walker"] = Look(Common),
                ["Zombie_Runner"] = Look(new[] { ZombieBody.Thin }, femaleHeads: 0.5f),
                ["Zombie_Crawler"] = Look(new[] { ZombieBody.Thin, ZombieBody.Male }, stains: 3),
                ["Zombie_Fat"] = Look(new[] { ZombieBody.Fat }, femaleHeads: 0.2f),
                ["Zombie_Screamer"] = Look(new[] { ZombieBody.Thin, ZombieBody.Female }, femaleHeads: 0.8f, stains: 1),
                ["Zombie_Tanky"] = Look(new[] { ZombieBody.Hulk }, ZombieGear.Tanky, 0f, stains: 0),
                ["Zombie_Miner"] = Look(new[] { ZombieBody.Male }, ZombieGear.Miner, 0f),
                ["Zombie_Electrifier"] = Look(new[] { ZombieBody.Male, ZombieBody.Thin }, glowing: true, stains: 0),
                ["Zombie_Albino"] = Look(new[] { ZombieBody.Thin }, femaleHeads: 0.5f, albino: true, stains: 1),
                ["Zombie_Toxic"] = Look(new[] { ZombieBody.Male, ZombieBody.Fat }, bumps: true),
                ["Zombie_Bomber"] = Look(new[] { ZombieBody.Hulk }, ZombieGear.BombVest, 0f, stains: 0),
                ["Zombie_Spitter"] = Look(new[] { ZombieBody.Fat }, stains: 0),
            };
            foreach (var (file, look) in looks)
            {
                var def = AssetDatabase.LoadAssetAtPath<ZombieDefinition>($"{ZombiesDir}/{file}.asset");
                if (def == null) continue;
                def.zombieLook = look;
                EditorUtility.SetDirty(def);
            }
        }

        /// <summary>Adds the special types to the night waves once (existing entries and their tuning are kept).</summary>
        public static void AddToWaves()
        {
            var config = AssetDatabase.LoadAssetAtPath<WaveDirectorConfig>(DayNightContentSetup.WavesPath);
            if (config == null) return;
            var entries = config.entries.ToList();
            foreach (var (file, cost, weight, night) in Specials)
            {
                var def = AssetDatabase.LoadAssetAtPath<ZombieDefinition>($"{ZombiesDir}/{file}.asset");
                if (def == null || entries.Any(e => e.type == def)) continue;
                entries.Add(new WaveDirectorConfig.Entry { type = def, cost = cost, weight = weight, minNight = night, special = true });
            }
            config.entries = entries.ToArray();
            EditorUtility.SetDirty(config);
        }
    }
}
