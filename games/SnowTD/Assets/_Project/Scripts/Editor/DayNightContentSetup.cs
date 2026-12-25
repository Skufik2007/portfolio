using System;
using System.IO;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.UI;
using SnowTD.Waves;
using SnowTD.World;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering.Universal;
using UnityEngine.UIElements;
using Object = UnityEngine.Object;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Stage-4 content: day/night and wave director configs, gameplay lights on the core, fires and lamp posts,
    /// and the scene wiring (clock, flashlight, director, win/lose session, world HUD).
    /// Configs are filled only when first created so Inspector balance edits survive re-runs.
    /// </summary>
    public static class DayNightContentSetup
    {
        const string ConfigDir = "Assets/_Project/Data/Config";
        const string PrefabsDir = "Assets/_Project/Prefabs";
        public const string DayNightPath = ConfigDir + "/DayNightConfig.asset";
        public const string WavesPath = ConfigDir + "/WaveDirectorConfig.asset";

        static T Asset<T>(string path, Action<T> init) where T : ScriptableObject
        {
            var existing = AssetDatabase.LoadAssetAtPath<T>(path);
            if (existing != null) return existing;
            var created = ScriptableObject.CreateInstance<T>();
            init(created);
            AssetDatabase.CreateAsset(created, path);
            return created;
        }

        static ZombieDefinition Zombie(string file) =>
            AssetDatabase.LoadAssetAtPath<ZombieDefinition>($"Assets/_Project/Data/Zombies/{file}.asset") ?? throw new FileNotFoundException(file);

        public static void CreateConfigs()
        {
            var dayNight = Asset<DayNightConfig>(DayNightPath, _ => { });
            // Lighting v2: a little more moonlight so snow reads at night (only if still at the old default).
            if (Mathf.Approximately(dayNight.nightIntensity, 0.07f))
            {
                dayNight.nightIntensity = 0.12f;
                dayNight.nightColor = new Color(0.5f, 0.62f, 0.9f);
                EditorUtility.SetDirty(dayNight);
            }
            SoftenDawn(dayNight);
            Asset<WaveDirectorConfig>(WavesPath, c => c.entries = new[]
            {
                Entry(Zombie("Zombie_Walker"), 1f, 10f, 1, false),
                Entry(Zombie("Zombie_Crawler"), 1.5f, 3f, 1, false),
                Entry(Zombie("Zombie_Runner"), 2f, 4f, 1, false),
                Entry(Zombie("Zombie_Screamer"), 4f, 1.5f, 1, true),
                Entry(Zombie("Zombie_Fat"), 5f, 2f, 2, true),
            });
        }

        /// <summary>A brighter, bluer dawn under the low sun (only if still at the old default).</summary>
        public static void SoftenDawn(DayNightConfig config)
        {
            var old = new Color(0.85f, 0.8f, 0.9f);
            if (config.dawnColor != old || !Mathf.Approximately(config.dawnIntensity, 0.5f)) return;
            config.dawnColor = new Color(0.90f, 0.90f, 1f);
            config.dawnIntensity = 0.68f;
            EditorUtility.SetDirty(config);
        }

        static WaveDirectorConfig.Entry Entry(ZombieDefinition type, float cost, float weight, int minNight, bool special) =>
            new WaveDirectorConfig.Entry { type = type, cost = cost, weight = weight, minNight = minNight, special = special };

        /// <summary>Gameplay lights on existing prefabs: a warm campfire on the core, light from molotov fires, lamp posts.</summary>
        public static void UpdatePrefabs()
        {
            EditPrefab($"{PrefabsDir}/BaseCore.prefab", root =>
            {
                var old = root.GetComponentInChildren<LightSource>();
                if (old != null) Object.DestroyImmediate(old.gameObject); // rebuilt so tuning changes apply
                var oldFlame = root.transform.Find("Sprite/FlameFoot"); // the flame hangs on the logs, not on the light
                if (oldFlame != null) Object.DestroyImmediate(oldFlame.gameObject);
                var go = new GameObject("CampfireLight");
                go.transform.SetParent(root.transform, false);
                AtmosphereContentSetup.LightCampfire(go, root.transform.Find("Sprite").GetComponent<SpriteRenderer>(), 1f, 1f, 8.5f);
            });

            EditPrefab($"{PrefabsDir}/FireArea.prefab", root =>
            {
                var light = root.GetComponentInChildren<Light2D>();
                if (light != null && light.GetComponent<LightSource>() == null) Configure(light.gameObject.AddComponent<LightSource>(), 1f, false, 0f);
            });

            var lamp = new GameObject("LampPost") { layer = Layers.Obstacles };
            var sprite = new GameObject("Sprite");
            sprite.transform.SetParent(lamp.transform, false);
            sprite.transform.localPosition = new Vector3(0f, 0.55f, 0f);
            var sr = sprite.AddComponent<SpriteRenderer>();
            sr.sprite = AssetDatabase.LoadAssetAtPath<Sprite>("Assets/_Project/Art/Sprites/lamp_post.png");
            sr.sortingOrder = SortingOrders.Walls;
            lamp.AddComponent<CircleCollider2D>().radius = 0.12f;
            lamp.AddComponent<StaticSurface>();
            var bulb = new GameObject("Light");
            bulb.transform.SetParent(lamp.transform, false);
            bulb.transform.localPosition = new Vector3(0.25f, 0.9f, 0f);
            LightingSetup.Point(bulb.AddComponent<Light2D>(), LightingSetup.LampLight, 0.6f, 5.5f, 0.2f, 0.75f);
            var source = bulb.AddComponent<LightSource>();
            Configure(source, 1f, nightOnly: true, flicker: 0.03f);
            AtmosphereContentSetup.AddBulb(source, LightingSetup.LampLight);
            PrefabUtility.SaveAsPrefabAsset(lamp, $"{PrefabsDir}/LampPost.prefab");
            Object.DestroyImmediate(lamp);
        }

        static void EditPrefab(string path, Action<GameObject> edit)
        {
            var root = PrefabUtility.LoadPrefabContents(path);
            edit(root);
            PrefabUtility.SaveAsPrefabAsset(root, path);
            PrefabUtility.UnloadPrefabContents(root);
        }

        static void Configure(LightSource source, float strength, bool nightOnly, float flicker)
        {
            var so = new SerializedObject(source);
            so.FindProperty("gameplayStrength").floatValue = strength;
            so.FindProperty("nightOnly").boolValue = nightOnly;
            so.FindProperty("flicker").floatValue = flicker;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        static void SetRefs(Object target, params (string field, Object value)[] refs)
        {
            var so = new SerializedObject(target);
            foreach (var (field, value) in refs)
                (so.FindProperty(field) ?? throw new ArgumentException($"{target.GetType().Name}.{field}")).objectReferenceValue = value;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        /// <summary>
        /// Adds the day/night systems to the open map scene. A journey location has no core yet (the campfire is lit in
        /// play) and its own endless clock: the director, session and HUD find the core when it appears.
        /// </summary>
        public static void BuildScene(Light2D globalLight, GameObject player, PanelSettings panel, Vector2[] lampPositions, string dayNightPath = DayNightPath)
        {
            var dayNight = AssetDatabase.LoadAssetAtPath<DayNightConfig>(dayNightPath);
            var waves = AssetDatabase.LoadAssetAtPath<WaveDirectorConfig>(WavesPath);
            var playerHealth = player.GetComponent<Health>();
            var core = Object.FindFirstObjectByType<BaseCore>();
            var coreHealth = core != null ? core.GetComponent<Health>() : null;

            var clock = new GameObject("DayNight");
            SetRefs(clock.AddComponent<DayNightController>(), ("config", dayNight), ("globalLight", globalLight));

            var flash = new GameObject("Flashlight");
            var light = flash.AddComponent<Light2D>();
            light.lightType = Light2D.LightType.Point;
            light.color = new Color(1f, 0.97f, 0.88f);
            light.intensity = 0.7f;
            light.pointLightOuterRadius = 10f;
            light.pointLightInnerRadius = 0.5f;
            light.falloffIntensity = 0.6f;
            light.shadowsEnabled = true;
            light.shadowIntensity = 0.8f;
            light.shadowSoftness = 0.4f;
            light.pointLightInnerAngle = 26f;
            light.pointLightOuterAngle = 54f;
            Configure(flash.AddComponent<LightSource>(), 1f, false, 0f);
            SetRefs(flash.AddComponent<Flashlight>(), ("player", player.GetComponent<PlayerController>()));

            var lamps = new GameObject("Lamps").transform;
            var lampPrefab = AssetDatabase.LoadAssetAtPath<GameObject>($"{PrefabsDir}/LampPost.prefab");
            foreach (var p in lampPositions)
            {
                var lamp = (GameObject)PrefabUtility.InstantiatePrefab(lampPrefab, lamps);
                lamp.transform.position = p;
            }
            new GameObject("ShadowCulling").AddComponent<ShadowCulling>(); // shadows only near lights that reach the view


            var director = new GameObject("WaveDirector");
            SetRefs(director.AddComponent<WaveDirector>(), ("config", waves), ("playerHealth", playerHealth),
                ("coreHealth", coreHealth), ("daySpawner", Object.FindFirstObjectByType<ZombieSpawner>()),
                ("dayPacks", Object.FindFirstObjectByType<DayPackSpawner>()));

            SetRefs(new GameObject("GameSession").AddComponent<GameSession>(), ("playerHealth", playerHealth),
                ("coreHealth", coreHealth), ("respawnPoint", core != null ? core.transform : null), ("rules", waves));

            var hud = new GameObject("WorldHUD");
            var doc = hud.AddComponent<UIDocument>();
            doc.panelSettings = panel;
            doc.visualTreeAsset = AssetDatabase.LoadAssetAtPath<VisualTreeAsset>("Assets/_Project/UI/WorldHud.uxml");
            doc.sortingOrder = 6;
            SetRefs(hud.AddComponent<WorldHudController>(), ("coreHealth", coreHealth));
        }
    }
}
