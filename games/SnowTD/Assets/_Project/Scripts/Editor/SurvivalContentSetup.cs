using System;
using System.IO;
using SnowTD.Survival;
using SnowTD.UI;
using SnowTD.World;
using UnityEditor;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.Tilemaps;
using UnityEngine.UIElements;
using Object = UnityEngine.Object;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Stage-6 content (survival): configs, the hero's survival and footprint components, warmth on fires, and the
    /// scene systems — ground lookup (snow speed, footprints, ice), footprint pool, ice sheet, weather, survival HUD.
    /// Configs are filled only when first created so Inspector balance edits survive.
    /// </summary>
    public static class SurvivalContentSetup
    {
        const string ConfigDir = "Assets/_Project/Data/Config";
        const string SpritesDir = "Assets/_Project/Art/Sprites";
        public const string SurvivalPath = ConfigDir + "/SurvivalConfig.asset";
        public const string WeatherPath = ConfigDir + "/WeatherConfig.asset";

        static T Asset<T>(string path) where T : ScriptableObject
        {
            var existing = AssetDatabase.LoadAssetAtPath<T>(path);
            if (existing != null) return existing;
            var created = ScriptableObject.CreateInstance<T>();
            AssetDatabase.CreateAsset(created, path);
            return created;
        }

        static Sprite Sprite(string name) =>
            AssetDatabase.LoadAssetAtPath<Sprite>($"{SpritesDir}/{name}.png") ?? throw new FileNotFoundException(name);

        static void SetRefs(Object target, params (string field, Object value)[] refs)
        {
            var so = new SerializedObject(target);
            foreach (var (field, value) in refs)
                (so.FindProperty(field) ?? throw new ArgumentException($"{target.GetType().Name}.{field}")).objectReferenceValue = value;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        public static void CreateConfigs()
        {
            Asset<SurvivalConfig>(SurvivalPath);
            Asset<WeatherConfig>(WeatherPath);
        }

        /// <summary>Called while the player prefab is being built.</summary>
        public static void AddToPlayer(GameObject player, InputActionAsset input)
        {
            SetRefs(player.AddComponent<Survivor>(), ("config", AssetDatabase.LoadAssetAtPath<SurvivalConfig>(SurvivalPath)), ("actions", input));
            player.AddComponent<FootprintEmitter>();
        }

        /// <summary>The base-core fire warms the hero (run after the core prefab is (re)built).</summary>
        public static void UpdatePrefabs()
        {
            const string path = "Assets/_Project/Prefabs/BaseCore.prefab";
            var root = PrefabUtility.LoadPrefabContents(path);
            if (root.GetComponent<HeatSource>() == null) root.AddComponent<HeatSource>();
            var so = new SerializedObject(root.GetComponent<HeatSource>());
            so.FindProperty("radius").floatValue = 4.5f;
            so.ApplyModifiedPropertiesWithoutUndo();
            PrefabUtility.SaveAsPrefabAsset(root, path);
            PrefabUtility.UnloadPrefabContents(root);
        }

        /// <summary>Adds the survival systems to the open test-map scene.</summary>
        public static void BuildScene(GameObject player, Tilemap ground, PanelSettings panel,
            TileBase snow, TileBase snowDeep, TileBase path, TileBase dirt, TileBase ice, TileBase floor, TileBase floorRuin)
        {
            var systems = new GameObject("Survival");

            var surface = systems.AddComponent<GroundSurface>();
            var so = new SerializedObject(surface);
            so.FindProperty("ground").objectReferenceValue = ground;
            var entries = so.FindProperty("entries");
            var table = new (TileBase tile, float speed, bool prints, bool isIce)[]
            {
                (snow, 0.9f, true, false), (snowDeep, 0.72f, true, false), (path, 1f, true, false), (dirt, 1f, false, false), (ice, 1f, false, true),
                (floor, 1f, false, false),
                (floorRuin, 0.95f, true, false),
            };
            entries.arraySize = table.Length;
            for (int i = 0; i < table.Length; i++)
            {
                var e = entries.GetArrayElementAtIndex(i);
                e.FindPropertyRelative("tile").objectReferenceValue = table[i].tile;
                e.FindPropertyRelative("speed").floatValue = table[i].speed;
                e.FindPropertyRelative("footprints").boolValue = table[i].prints;
                e.FindPropertyRelative("ice").boolValue = table[i].isIce;
            }
            so.ApplyModifiedPropertiesWithoutUndo();

            SetRefs(new GameObject("Footprints").AddComponent<Footprints>(), ("sprite", Sprite("fx_footprint")));
            SetRefs(new GameObject("IceSheet").AddComponent<IceSheet>(), ("crackSprite", Sprite("ice_crack")), ("holeSprite", Sprite("ice_hole")));
            SetRefs(new GameObject("Weather").AddComponent<WeatherController>(), ("config", AssetDatabase.LoadAssetAtPath<WeatherConfig>(WeatherPath)));

            var hud = new GameObject("SurvivalHUD");
            var doc = hud.AddComponent<UIDocument>();
            doc.panelSettings = panel;
            doc.visualTreeAsset = AssetDatabase.LoadAssetAtPath<VisualTreeAsset>("Assets/_Project/UI/SurvivalHud.uxml");
            doc.sortingOrder = 5;
            SetRefs(hud.AddComponent<SurvivalHudController>(), ("survivor", player.GetComponent<Survivor>()));
        }
    }
}
