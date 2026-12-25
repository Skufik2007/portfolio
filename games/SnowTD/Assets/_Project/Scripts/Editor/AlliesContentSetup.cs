using System;
using System.IO;
using SnowTD.Allies;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.Survival;
using SnowTD.UI;
using UnityEditor;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.UIElements;
using Object = UnityEngine.Object;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Stage-7 content (allies): survivors and radio-squad members, the radio calls, the ally and drone prefabs, and
    /// the scene wiring (roster, radio, squad panel). Data assets are filled only when first created.
    /// </summary>
    public static class AlliesContentSetup
    {
        const string AlliesDir = "Assets/_Project/Data/Allies";
        const string PrefabsDir = "Assets/_Project/Prefabs";
        const string WeaponsDir = "Assets/_Project/Data/Weapons";
        const string AmmoDir = "Assets/_Project/Data/Ammo";
        public const string RadioPath = AlliesDir + "/RadioConfig.asset";
        public const string AllyPrefabPath = PrefabsDir + "/Ally.prefab";
        public const string DronePrefabPath = PrefabsDir + "/Drone.prefab";
        public static readonly string[] StartingSurvivors = { "Survivor_Kotov", "Survivor_Levina" };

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

        static T Load<T>(string path) where T : Object =>
            AssetDatabase.LoadAssetAtPath<T>(path) ?? throw new FileNotFoundException(path);

        static Color C(string hex) => ColorUtility.TryParseHtmlString(hex, out var c) ? c : Color.magenta;

        static PawnLook Look(PawnBody body, PawnHair hair, PawnBeard beard, bool beanie, string cloth, string skin, string hairColor, string hat) => new PawnLook
        {
            body = body, head = PawnHead.Human, hair = hair, beard = beard, beanie = beanie,
            cloth = C(cloth), skin = C(skin), hairColor = C(hairColor), hatColor = C(hat),
        };

        static AllyDefinition Ally(string file, Action<AllyDefinition> init) => Asset($"{AlliesDir}/{file}.asset", init);

        public static void CreateContent()
        {
            var tundra = Load<WeaponDefinition>($"{WeaponsDir}/Weapon_Pump_Tundra.asset");
            var shmel = Load<WeaponDefinition>($"{WeaponsDir}/Weapon_SMG_Shmel.asset");
            var soyka = Load<WeaponDefinition>($"{WeaponsDir}/Weapon_Rifle_Soyka.asset");
            var krechet = Load<WeaponDefinition>($"{WeaponsDir}/Weapon_Bolt_Krechet.asset");
            var yorsh = Load<WeaponDefinition>($"{WeaponsDir}/Weapon_Pistol_Yorsh.asset");
            var buck = Load<AmmoType>($"{AmmoDir}/Ammo_12_Buck.asset");
            var nine = Load<AmmoType>($"{AmmoDir}/Ammo_9mm.asset");
            var rifle = Load<AmmoType>($"{AmmoDir}/Ammo_545.asset");
            var bolt = Load<AmmoType>($"{AmmoDir}/Ammo_762_Bolt.asset");

            // Permanent survivors: two start at the base, two more for later recruiting (sorties and events, stage 8).
            Ally("Survivor_Kotov", a =>
            {
                a.displayName = "Сергей Котов"; a.skill = AllySkill.Builder; a.trait = AllyTrait.Walrus;
                a.look = Look(PawnBody.Fat, PawnHair.Short, PawnBeard.Full, true, "#5a6b3e", "#e0b08a", "#6b4a2a", "#3e5a7a");
                a.weapon = tundra; a.ammo = buck; a.reserveRounds = 40; a.maxHealth = 120f; a.moveSpeed = 2.8f; a.defaultOrder = AllyOrder.Follow;
            });
            Ally("Survivor_Levina", a =>
            {
                a.displayName = "Аня Левина"; a.skill = AllySkill.Medic; a.trait = AllyTrait.Marksman;
                a.look = Look(PawnBody.Thin, PawnHair.Bun, PawnBeard.None, false, "#7a3f4a", "#f0c8a8", "#2d241e", "#b8432e");
                a.weapon = shmel; a.ammo = nine; a.reserveRounds = 150; a.maxHealth = 90f; a.moveSpeed = 3.2f; a.defaultOrder = AllyOrder.Follow;
            });
            Ally("Survivor_Gusev", a =>
            {
                a.displayName = "Пётр Гусев"; a.skill = AllySkill.Mechanic; a.trait = AllyTrait.Coward;
                a.look = Look(PawnBody.Average, PawnHair.Curly, PawnBeard.Mustache, false, "#4e5a62", "#d9a77e", "#8c8c8c", "#6b2e26");
                a.weapon = soyka; a.ammo = rifle; a.reserveRounds = 120;
            });
            Ally("Survivor_Belova", a =>
            {
                a.displayName = "Ира Белова"; a.skill = AllySkill.Shooter; a.trait = AllyTrait.Marksman;
                a.look = Look(PawnBody.Thin, PawnHair.Long, PawnBeard.None, true, "#3e4a5a", "#f2d0b6", "#c9a060", "#55623f");
                a.weapon = krechet; a.ammo = bolt; a.reserveRounds = 40; a.sightRange = 18f;
            });

            // Radio squads.
            var trooper = Ally("Radio_Trooper", a =>
            {
                a.displayName = "Штурмовик"; a.skill = AllySkill.Shooter; a.temporary = true; a.defaultOrder = AllyOrder.Follow;
                a.look = Look(PawnBody.Average, PawnHair.None, PawnBeard.None, true, "#4a5a3a", "#d9a77e", "#2d241e", "#3e4a3a");
                a.weapon = soyka; a.ammo = rifle; a.reserveRounds = 150; a.maxHealth = 120f;
            });
            var sniper = Ally("Radio_Sniper", a =>
            {
                a.displayName = "Снайпер"; a.skill = AllySkill.Shooter; a.trait = AllyTrait.Marksman; a.temporary = true; a.defaultOrder = AllyOrder.Hold;
                a.look = Look(PawnBody.Thin, PawnHair.None, PawnBeard.None, true, "#e8ecef", "#e0b08a", "#2d241e", "#e8ecef");
                a.weapon = krechet; a.ammo = bolt; a.reserveRounds = 60; a.sightRange = 20f;
            });
            var medic = Ally("Radio_Medic", a =>
            {
                a.displayName = "Полевой медик"; a.skill = AllySkill.Medic; a.temporary = true; a.defaultOrder = AllyOrder.Heal;
                a.look = Look(PawnBody.Average, PawnHair.Short, PawnBeard.None, false, "#e8ecef", "#f0c8a8", "#5a4a36", "#b8432e");
                a.weapon = yorsh; a.ammo = nine; a.reserveRounds = 60; a.healPerSecond = 18f;
            });
            var engineer = Ally("Radio_Engineer", a =>
            {
                a.displayName = "Инженер"; a.skill = AllySkill.Builder; a.temporary = true; a.defaultOrder = AllyOrder.Work;
                a.look = Look(PawnBody.Average, PawnHair.Short, PawnBeard.Full, true, "#c87a2a", "#d9a77e", "#3b2c22", "#d8b25a");
                a.weapon = shmel; a.ammo = nine; a.reserveRounds = 90; a.buildSpeed = 1.6f; a.repairPerSecond = 70f;
            });

            Asset<RadioConfig>(RadioPath, r => r.calls = new[]
            {
                Call("Штурмовая группа", "Трое бойцов с автоматами идут за героем 2 минуты.", 120f,
                    new[] { trooper, trooper, trooper }, (ResourceType.Ammo, 60), (ResourceType.Fuel, 15)),
                Call("Снайпер", "Меткий стрелок занимает позицию у ядра на 2,5 минуты.", 150f, new[] { sniper }, (ResourceType.Ammo, 30), (ResourceType.Fuel, 10)),
                Call("Медик", "Лечит раненых на базе 2 минуты (тратит медикаменты).", 120f, new[] { medic }, (ResourceType.Medicine, 2), (ResourceType.Fuel, 10)),
                Call("Инженер", "Быстро строит и чинит 2,5 минуты.", 150f, new[] { engineer }, (ResourceType.Scrap, 10), (ResourceType.Fuel, 10)),
                new RadioConfig.Call { displayName = "Сторожевой дрон", description = "Кружит над базой и отстреливает зомби 2,5 минуты.",
                    drone = true, seconds = 150f, cost = Cost((ResourceType.Components, 4), (ResourceType.Fuel, 10)) },
            });
        }

        static ResourceAmount[] Cost(params (ResourceType type, int amount)[] parts) =>
            Array.ConvertAll(parts, p => new ResourceAmount(p.type, p.amount));

        static RadioConfig.Call Call(string name, string description, float seconds, AllyDefinition[] members, params (ResourceType, int)[] cost) =>
            new RadioConfig.Call { displayName = name, description = description, seconds = seconds, members = members, cost = Cost(cost) };

        static void SetRefs(Object target, params (string field, Object value)[] refs)
        {
            var so = new SerializedObject(target);
            foreach (var (field, value) in refs)
                (so.FindProperty(field) ?? throw new ArgumentException($"{target.GetType().Name}.{field}")).objectReferenceValue = value;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        public static void BuildPrefabs()
        {
            var root = new GameObject("Ally") { layer = Layers.Player };
            var rb = root.AddComponent<Rigidbody2D>();
            rb.gravityScale = 0f;
            rb.freezeRotation = true;
            rb.interpolation = RigidbodyInterpolation2D.Interpolate;
            root.AddComponent<CircleCollider2D>().radius = 0.3f;
            LightingSetup.CastShadow(root);
            root.AddComponent<Health>();
            root.AddComponent<Bleeder>();
            var set = Load<PawnSpriteSet>(PawnContentSetup.SpriteSetPath);
            var pawn = PawnContentSetup.AttachPawn(root.transform, set, PawnLook.Default);
            AtmosphereContentSetup.AddBreath(pawn);
            SetRefs(root.AddComponent<Ally>(), ("pawn", pawn), ("pawnSprites", set),
                ("survival", Load<SurvivalConfig>(SurvivalContentSetup.SurvivalPath)));
            PrefabUtility.SaveAsPrefabAsset(root, AllyPrefabPath);
            Object.DestroyImmediate(root);

            var drone = new GameObject("Drone");
            var shadow = Child(drone.transform, "Shadow", Load<Sprite>("Assets/_Project/Art/Sprites/fx_dot.png"), SortingOrders.GroundDecal + 2);
            shadow.color = new Color(0f, 0f, 0f, 0.3f);
            shadow.transform.localScale = new Vector3(2.4f, 1.4f, 1f);
            var body = Child(drone.transform, "Body", Load<Sprite>("Assets/_Project/Art/Sprites/drone.png"), SortingOrders.Canopy + 3);
            var rotor = Child(body.transform, "Rotor", Load<Sprite>("Assets/_Project/Art/Sprites/drone_rotor.png"), SortingOrders.Canopy + 4);
            SetRefs(drone.AddComponent<Drone>(), ("body", body), ("rotor", rotor), ("shadow", shadow), ("ammo", Load<AmmoType>($"{AmmoDir}/Ammo_545.asset")));
            PrefabUtility.SaveAsPrefabAsset(drone, DronePrefabPath);
            Object.DestroyImmediate(drone);
        }

        static SpriteRenderer Child(Transform parent, string name, Sprite sprite, int order)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = sprite;
            sr.sortingOrder = order;
            return sr;
        }

        /// <summary>Adds the squad systems to the open test-map scene.</summary>
        public static void BuildScene(Camera cam, InputActionAsset input, PanelSettings panel, Transform core)
        {
            var systems = new GameObject("Allies");
            var roster = systems.AddComponent<AllyRoster>();
            SetRefs(roster, ("prefab", Load<GameObject>(AllyPrefabPath).GetComponent<Ally>()), ("spawnCenter", core));
            var so = new SerializedObject(roster);
            var start = so.FindProperty("startingSurvivors");
            start.arraySize = StartingSurvivors.Length;
            for (int i = 0; i < StartingSurvivors.Length; i++)
                start.GetArrayElementAtIndex(i).objectReferenceValue = Load<AllyDefinition>($"{AlliesDir}/{StartingSurvivors[i]}.asset");
            so.ApplyModifiedPropertiesWithoutUndo();
            SetRefs(systems.AddComponent<RadioController>(), ("config", Load<RadioConfig>(RadioPath)),
                ("dronePrefab", Load<GameObject>(DronePrefabPath).GetComponent<Drone>()));

            var selection = systems.AddComponent<UnitSelection>();
            SetRefs(selection, ("actions", input), ("viewCamera", cam), ("hero", Object.FindFirstObjectByType<PlayerController>()),
                ("ringSprite", Load<Sprite>("Assets/_Project/Art/Sprites/select_ring.png")), ("boxSprite", Load<Sprite>("Assets/_Project/Art/Sprites/fx_square.png")),
                ("unlitMaterial", Load<Material>(CombatContentSetup.UnlitMaterialPath)));

            var hud = new GameObject("AlliesHUD");
            var doc = hud.AddComponent<UIDocument>();
            doc.panelSettings = panel;
            doc.visualTreeAsset = Load<VisualTreeAsset>("Assets/_Project/UI/AlliesHud.uxml");
            doc.sortingOrder = 5;
            SetRefs(hud.AddComponent<AlliesHudController>(), ("actions", input), ("viewCamera", cam));
        }
    }
}
