using System;
using System.IO;
using SnowTD.Building;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.UI;
using SnowTD.World;
using UnityEditor;
using UnityEngine;
using UnityEngine.UIElements;
using Object = UnityEngine.Object;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Stage-9 content: journey location rules (no ready camp, a caravan's cargo, nights before the road on), an
    /// endless clock for journey maps, and the scene wiring (night arena and its edge, build zone outline, the road on
    /// and its departure screen). Configs are filled only when first created so Inspector balance edits survive re-runs.
    /// </summary>
    public static class JourneyContentSetup
    {
        const string ConfigDir = "Assets/_Project/Data/Config";
        public const string ForestLocationPath = ConfigDir + "/LocationConfig_Forest.asset";
        public const string ForestDayNightPath = ConfigDir + "/DayNightConfig_Forest.asset";

        static T Load<T>(string path) where T : Object =>
            AssetDatabase.LoadAssetAtPath<T>(path) ?? throw new FileNotFoundException($"{typeof(T).Name} not found at {path}");

        /// <summary>Run after <see cref="DayNightContentSetup.CreateConfigs"/>: the journey clock copies its light settings.</summary>
        public static void CreateConfigs()
        {
            if (AssetDatabase.LoadAssetAtPath<LocationConfig>(ForestLocationPath) == null)
            {
                var loc = ScriptableObject.CreateInstance<LocationConfig>();
                loc.displayName = "Лесной хутор";
                loc.minNightsBeforeLeave = 3;
                loc.startingCargo = new[]
                {
                    new ResourceAmount(ResourceType.Wood, 60), new ResourceAmount(ResourceType.Scrap, 20),
                    new ResourceAmount(ResourceType.Fuel, 10), new ResourceAmount(ResourceType.Components, 5),
                    new ResourceAmount(ResourceType.Ammo, 200), new ResourceAmount(ResourceType.Medicine, 3),
                    new ResourceAmount(ResourceType.Food, 8),
                };
                AssetDatabase.CreateAsset(loc, ForestLocationPath);
            }

            var journeyClock = AssetDatabase.LoadAssetAtPath<DayNightConfig>(ForestDayNightPath);
            if (journeyClock == null)
            {
                journeyClock = Object.Instantiate(Load<DayNightConfig>(DayNightContentSetup.DayNightPath));
                AssetDatabase.CreateAsset(journeyClock, ForestDayNightPath);
            }
            DayNightContentSetup.SoftenDawn(journeyClock);
            // Journey locations end by leaving, never by the clock.
            if (journeyClock.daysPerLocation != 0) { journeyClock.daysPerLocation = 0; EditorUtility.SetDirty(journeyClock); }
        }

        /// <summary>Adds the journey rules to the open location scene (after the day/night, building and squad systems).</summary>
        public static void BuildScene(PanelSettings panel, Material unlit, Vector2 leavePoint)
        {
            var root = new GameObject("Journey");
            SetRefs(root.AddComponent<Location>(), ("config", Load<LocationConfig>(ForestLocationPath)));
            root.AddComponent<DefenseZone>();

            var edge = new GameObject("ArenaEdge");
            edge.transform.SetParent(root.transform, false);
            SetRefs(edge.AddComponent<ArenaEdgeView>(), ("unlit", unlit));

            var zone = new GameObject("BuildZone");
            zone.transform.SetParent(root.transform, false);
            zone.AddComponent<LineRenderer>().sharedMaterial = unlit;
            zone.AddComponent<BuildZoneView>();

            var leave = new GameObject("LeavePoint");
            leave.transform.position = leavePoint;
            var sign = new GameObject("Sprite");
            sign.transform.SetParent(leave.transform, false);
            sign.transform.localPosition = new Vector3(0f, 0.4f, 0f);
            var sr = sign.AddComponent<SpriteRenderer>();
            sr.sprite = Load<Sprite>("Assets/_Project/Art/Sprites/signpost.png");
            sr.sortingOrder = SortingOrders.Walls;
            var point = leave.AddComponent<LeavePoint>();
            var pso = new SerializedObject(point);
            pso.FindProperty("reach").floatValue = 2.2f;
            pso.ApplyModifiedPropertiesWithoutUndo();

            var ui = new GameObject("DepartureUI");
            var doc = ui.AddComponent<UIDocument>();
            doc.panelSettings = panel;
            doc.visualTreeAsset = Load<VisualTreeAsset>("Assets/_Project/UI/Departure.uxml");
            doc.sortingOrder = 11;
            ui.AddComponent<DeparturePanel>();
        }

        static void SetRefs(Object target, params (string field, Object value)[] refs)
        {
            var so = new SerializedObject(target);
            foreach (var (field, value) in refs)
                (so.FindProperty(field) ?? throw new ArgumentException($"{target.GetType().Name}.{field}")).objectReferenceValue = value;
            so.ApplyModifiedPropertiesWithoutUndo();
        }
    }
}
