using System;
using System.IO;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.World;
using UnityEditor;
using UnityEngine;
using Object = UnityEngine.Object;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Stage-3 content: flow-field config, the five MVP zombie types, the pooled zombie prefab, toxic cloud and
    /// the base core prefab. Data assets are filled only when first created so Inspector balance edits survive.
    /// </summary>
    public static class ZombieContentSetup
    {
        const string Root = "Assets/_Project";
        const string ZombiesDir = Root + "/Data/Zombies";
        const string ConfigDir = Root + "/Data/Config";
        const string PrefabsDir = Root + "/Prefabs";
        const string SpritesDir = Root + "/Art/Sprites";
        public const string FlowConfigPath = ConfigDir + "/FlowFieldConfig.asset";

        public sealed class Types
        {
            public ZombieDefinition Walker, Runner, Crawler, Fat, Screamer;
        }

        static Sprite Sprite(string name) =>
            AssetDatabase.LoadAssetAtPath<Sprite>($"{SpritesDir}/{name}.png") ?? throw new FileNotFoundException(name);

        static T Asset<T>(string path, Action<T> init) where T : ScriptableObject
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            var existing = AssetDatabase.LoadAssetAtPath<T>(path);
            if (existing != null) return existing;
            var created = ScriptableObject.CreateInstance<T>();
            init(created);
            AssetDatabase.CreateAsset(created, path);
            return created;
        }

        public static FlowFieldConfig CreateFlowConfig() => Asset<FlowFieldConfig>(FlowConfigPath, _ => { });

        public static Types CreateTypes()
        {
            return new Types
            {
                Walker = Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Walker.asset", z =>
                {
                    z.displayName = "Ходок"; z.look = PawnContentSetup.ZombiePalette(PawnBody.Average, PawnHead.Zombie, new[] { "#5f5a4e", "#4e5a62", "#6b5a44", "#3e4a3a" }, 0.15f);
                    z.maxHealth = 100; z.moveSpeed = 1.1f; z.chaseSpeed = 1.6f; z.sightRange = 9; z.attackDamage = 12; z.structureDamage = 15;
                }),
                Runner = Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Runner.asset", z =>
                {
                    z.displayName = "Бегун"; z.look = PawnContentSetup.ZombiePalette(PawnBody.Thin, PawnHead.Zombie, new[] { "#7a3f33", "#5a4a6a", "#4a5a3a" });
                    z.maxHealth = 55; z.radius = 0.28f; z.mass = 0.6f; z.moveSpeed = 1.6f; z.chaseSpeed = 4.2f; z.panicSpeed = 4.5f;
                    z.sightRange = 11; z.attackDamage = 8; z.attackInterval = 0.8f; z.structureDamage = 6; z.legCrippleDamage = 25;
                }),
                Crawler = Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Crawler.asset", z =>
                {
                    z.displayName = "Ползун"; z.look = PawnContentSetup.ZombiePalette(PawnBody.Thin, PawnHead.Zombie, new[] { "#57534a", "#4a4440" }); z.startsCrawling = true;
                    z.maxHealth = 70; z.radius = 0.3f; z.wanderSpeed = 0.35f; z.moveSpeed = 0.6f; z.chaseSpeed = 0.9f; z.panicSpeed = 1.2f;
                    z.crawlSpeedMultiplier = 1f; z.sightRange = 6; z.attackDamage = 10; z.attackInterval = 1.4f; z.structureDamage = 5;
                    z.hitWeights = new BodyPartWeights(0.3f, 0.7f, 0f);
                }),
                Fat = Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Fat.asset", z =>
                {
                    z.displayName = "Толстяк"; z.look = PawnContentSetup.ZombiePalette(PawnBody.Fat, PawnHead.Zombie, new[] { "#6d6a49", "#5e6a4a", "#7a6a50" }); z.figureScale = 1.1f;
                    z.maxHealth = 260; z.radius = 0.42f; z.mass = 2f; z.moveSpeed = 0.8f; z.chaseSpeed = 1.1f; z.panicSpeed = 1.6f;
                    z.attackDamage = 20; z.attackInterval = 1.6f; z.structureDamage = 30; z.headMultiplier = 2f; z.headshotKillDamage = 0f;
                    z.legCrippleDamage = 120; z.special = ZombieSpecial.Exploder;
                    z.surface = new SurfaceSpec(0f, 2.5f, true);
                }),
                Screamer = Asset<ZombieDefinition>($"{ZombiesDir}/Zombie_Screamer.asset", z =>
                {
                    z.displayName = "Крикун"; z.look = PawnContentSetup.ZombiePalette(PawnBody.Thin, PawnHead.Screamer, new[] { "#4d4f5c", "#5c4d55" });
                    z.maxHealth = 70; z.moveSpeed = 1.2f; z.chaseSpeed = 1.3f; z.sightRange = 12; z.sightFov = 200; z.hearing = 1.3f;
                    z.attackDamage = 6; z.structureDamage = 4; z.special = ZombieSpecial.Screamer; z.screamRadius = 30; z.screamCooldown = 15;
                }),
            };
        }

        static SpriteRenderer SpriteChild(Transform parent, string name, Sprite sprite, int order, Material mat = null)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = sprite;
            sr.sortingOrder = order;
            if (mat != null) sr.sharedMaterial = mat;
            return sr;
        }

        static void SetRef(Object target, string field, Object value)
        {
            var so = new SerializedObject(target);
            (so.FindProperty(field) ?? throw new ArgumentException(field)).objectReferenceValue = value;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        static GameObject Save(GameObject root, string name)
        {
            var prefab = PrefabUtility.SaveAsPrefabAsset(root, $"{PrefabsDir}/{name}.prefab");
            Object.DestroyImmediate(root);
            return prefab;
        }

        public static void BuildPrefabs(Material unlit)
        {
            var zombie = new GameObject("Zombie") { layer = Layers.Enemies };
            var rb = zombie.AddComponent<Rigidbody2D>();
            rb.gravityScale = 0f;
            rb.freezeRotation = true;
            rb.interpolation = RigidbodyInterpolation2D.Interpolate;
            zombie.AddComponent<CircleCollider2D>().radius = 0.32f;
            zombie.AddComponent<Health>();
            zombie.AddComponent<Bleeder>(); // colour comes from ZombieDefinition.bloodColor
            var set = AssetDatabase.LoadAssetAtPath<PawnSpriteSet>(PawnContentSetup.SpriteSetPath);
            var pawn = PawnContentSetup.AttachPawn(zombie.transform, set, PawnContentSetup.ZombiePalette(PawnBody.Average, PawnHead.Zombie, new[] { "#5f5a4e" }).Roll(new System.Random(1)));
            var zc = zombie.AddComponent<Zombie>();
            SetRef(zc, "pawn", pawn);
            SetRef(zc, "pawnSprites", set);
            Save(zombie, "Zombie");

            var toxic = new GameObject("ToxicCloud");
            toxic.AddComponent<ToxicCloud>();
            Save(toxic, "ToxicCloud");

            var core = new GameObject("BaseCore");
            var health = core.AddComponent<Health>();
            var hso = new SerializedObject(health);
            hso.FindProperty("maxHealth").floatValue = 1500f;
            var s = hso.FindProperty("surface");
            s.FindPropertyRelative("armorClass").floatValue = 6f;
            s.FindPropertyRelative("thickness").floatValue = 10f;
            s.FindPropertyRelative("isFlesh").boolValue = false;
            hso.ApplyModifiedPropertiesWithoutUndo();
            SpriteChild(core.transform, "Sprite", Sprite("campfire_logs"), SortingOrders.Walls);
            // Blocker on a child: bullets hit its StaticSurface (no friendly fire on the core); blasts and zombies reach Health.
            var blocker = new GameObject("Blocker") { layer = Layers.Obstacles };
            blocker.transform.SetParent(core.transform, false);
            blocker.AddComponent<CircleCollider2D>().radius = 0.55f;
            blocker.AddComponent<StaticSurface>();

            var bar = new GameObject("HealthBar").transform;
            bar.SetParent(core.transform, false);
            bar.localPosition = new Vector3(0f, 0.95f, 0f);
            // Above the campfire's smoke and sparks, or the smoke would hide the bar.
            var bg = SpriteChild(bar, "Bg", Sprite("fx_square"), SortingOrders.Sparks + 1, unlit);
            bg.color = new Color(0.1f, 0.12f, 0.15f, 0.85f);
            bg.transform.localScale = new Vector3(4.8f, 0.5f, 1f);
            var pivot = new GameObject("FillPivot").transform;
            pivot.SetParent(bar, false);
            pivot.localPosition = new Vector3(-0.6f, 0f, 0f);
            var fill = SpriteChild(pivot, "Fill", Sprite("fx_square"), SortingOrders.Sparks + 2, unlit);
            fill.color = new Color(1f, 0.6f, 0.2f, 1f);
            fill.transform.localPosition = new Vector3(0.6f, 0f, 0f);
            fill.transform.localScale = new Vector3(4.8f, 0.5f, 1f);
            SetRef(core.AddComponent<BaseCore>(), "healthFill", pivot);
            Save(core, "BaseCore");

            // Fences become breakable cells for the horde.
            var fencePath = $"{PrefabsDir}/Fence.prefab";
            var fenceRoot = PrefabUtility.LoadPrefabContents(fencePath);
            if (fenceRoot.GetComponent<BreakableObstacle>() == null) fenceRoot.AddComponent<BreakableObstacle>();
            PrefabUtility.SaveAsPrefabAsset(fenceRoot, fencePath);
            PrefabUtility.UnloadPrefabContents(fenceRoot);
        }
    }
}
