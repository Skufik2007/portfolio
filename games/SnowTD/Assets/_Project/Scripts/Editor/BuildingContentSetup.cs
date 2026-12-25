using System;
using System.Collections.Generic;
using System.IO;
using SnowTD.AI;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Defense;
using SnowTD.Economy;
using SnowTD.Research;
using SnowTD.UI;
using SnowTD.World;
using UnityEditor;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.Rendering.Universal;
using UnityEngine.Tilemaps;
using UnityEngine.UIElements;
using Object = UnityEngine.Object;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Stage-5 content: the build catalog (walls, door, sandbags, traps, light, generator, turrets), building prefabs,
    /// the new turret types and ammo/upgrade data for the existing ones, and the scene wiring (base storage,
    /// build controller, build HUD). Data assets are filled only when first created so Inspector balance edits survive.
    /// </summary>
    public static class BuildingContentSetup
    {
        const string Root = "Assets/_Project";
        const string BuildDir = Root + "/Data/Building";
        const string TurretsDir = Root + "/Data/Turrets";
        const string PrefabsDir = Root + "/Prefabs";
        const string BuildPrefabsDir = PrefabsDir + "/Building";
        const string SpritesDir = Root + "/Art/Sprites";
        const string TilesDir = Root + "/Art/Tiles";
        public const string CatalogPath = BuildDir + "/BuildCatalog.asset";
        public const string SitePrefabPath = BuildPrefabsDir + "/ConstructionSite.prefab";
        public const string MarkerPrefabPath = BuildPrefabsDir + "/CellMarker.prefab";

        static readonly Color ColdLight = new Color(0.86f, 0.93f, 1f);

        static Sprite Sprite(string name) =>
            AssetDatabase.LoadAssetAtPath<Sprite>($"{SpritesDir}/{name}.png")
            ?? throw new FileNotFoundException($"Sprite '{name}' missing — run Tools/render-sprites.ps1");

        static T Load<T>(string path) where T : Object =>
            AssetDatabase.LoadAssetAtPath<T>(path) ?? throw new FileNotFoundException($"{typeof(T).Name} not found at {path}");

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

        static ResourceAmount[] Cost(params (ResourceType type, int amount)[] parts)
        {
            var list = new ResourceAmount[parts.Length];
            for (int i = 0; i < parts.Length; i++) list[i] = new ResourceAmount(parts[i].type, parts[i].amount);
            return list;
        }

        const ResourceType Wood = ResourceType.Wood, Scrap = ResourceType.Scrap, Comp = ResourceType.Components, Fuel = ResourceType.Fuel;

        /// <summary>Creates data, prefabs and the catalog. Run after <see cref="TurretContentSetup.BuildPrefabs"/>.</summary>
        public static void CreateContent(Material unlit)
        {
            Directory.CreateDirectory(BuildPrefabsDir);
            var turrets = CreateTurretTypes();
            UpdateExistingTurrets();
            var prefabs = BuildPrefabs(unlit, turrets);
            var defs = CreateBuildables(prefabs);
            LinkTurretBuildables(defs);

            var catalog = Asset<BuildCatalog>(CatalogPath, c => { });
            catalog.items = defs.ToArray();
            EditorUtility.SetDirty(catalog);
            AssetDatabase.SaveAssets();
        }

        // ---------- turrets ----------

        sealed class TurretTypes { public TurretDefinition Mg, Shotgun, Sniper, Flame, Spotlight; }

        static TurretTypes CreateTurretTypes()
        {
            var tripod = Sprite("Weapons/TMC/tmc_turret_tripod");
            return new TurretTypes
            {
                Mg = Asset<TurretDefinition>($"{TurretsDir}/Turret_MG.asset", t =>
                {
                    t.displayName = "Пулемётная турель";
                    t.icon = Sprite("Weapons/TMC/tmc_m240");
                    t.baseSprite = tripod; t.gunSprite = Sprite("Weapons/TMC/tmc_m240");
                    t.baseSize = 1.2f; t.gunSize = 1.5f;
                    t.footprint = Vector2Int.one; t.colliderRadius = 0.42f;
                    t.maxHealth = 260f; t.surface = new SurfaceSpec(2f, 3f, false);
                    t.fireKind = TurretFireKind.Direct;
                    t.minRange = 0.5f; t.range = 15f; t.turnSpeed = 150f; t.aimTolerance = 4f;
                    t.warmupSeconds = 0.3f; t.burstCount = 6; t.burstInterval = 0.09f; t.cooldownSeconds = 0.9f; t.spreadDegrees = 3f;
                    t.ammo = Load<AmmoType>(Root + "/Data/Ammo/Ammo_545.asset"); t.muzzleVelocity = 80f; t.muzzleOffset = 0.7f;
                    t.ammoResource = ResourceType.Ammo; t.ammoCapacity = 200; t.ammoPerShot = 1;
                    t.upgradeCost = Cost((Scrap, 10), (Comp, 2));
                    t.noiseRadius = 28f; t.cameraShake = 0.05f; t.recoilDistance = 0.06f;
                }),
                Shotgun = Asset<TurretDefinition>($"{TurretsDir}/Turret_Shotgun.asset", t =>
                {
                    t.displayName = "Дробовая турель";
                    t.icon = Sprite("Weapons/TMC/tmc_spas");
                    t.baseSprite = tripod; t.gunSprite = Sprite("Weapons/TMC/tmc_spas");
                    t.baseSize = 1.2f; t.gunSize = 1.4f;
                    t.footprint = Vector2Int.one; t.colliderRadius = 0.42f;
                    t.maxHealth = 280f; t.surface = new SurfaceSpec(2f, 3f, false);
                    t.fireKind = TurretFireKind.Direct;
                    t.minRange = 0f; t.range = 7f; t.turnSpeed = 180f; t.aimTolerance = 8f;
                    t.warmupSeconds = 0.2f; t.burstCount = 1; t.cooldownSeconds = 1.1f; t.spreadDegrees = 1f;
                    t.ammo = Load<AmmoType>(Root + "/Data/Ammo/Ammo_12_Buck.asset"); t.muzzleVelocity = 60f; t.muzzleOffset = 0.6f;
                    t.pelletsPerShot = 8; t.pelletSpreadDegrees = 22f; t.knockback = 1.2f;
                    t.ammoResource = ResourceType.Ammo; t.ammoCapacity = 60; t.ammoPerShot = 1;
                    t.upgradeCost = Cost((Scrap, 8), (Comp, 2));
                    t.noiseRadius = 24f; t.cameraShake = 0.08f; t.recoilDistance = 0.1f;
                }),
                Sniper = Asset<TurretDefinition>($"{TurretsDir}/Turret_Sniper.asset", t =>
                {
                    t.displayName = "Снайперская турель";
                    t.icon = Sprite("Weapons/TMC/tmc_sr25");
                    t.baseSprite = tripod; t.gunSprite = Sprite("Weapons/TMC/tmc_sr25");
                    t.baseSize = 1.2f; t.gunSize = 1.6f;
                    t.footprint = Vector2Int.one; t.colliderRadius = 0.42f;
                    t.maxHealth = 220f; t.surface = new SurfaceSpec(2f, 3f, false);
                    t.fireKind = TurretFireKind.Direct;
                    t.minRange = 3f; t.range = 26f; t.turnSpeed = 70f; t.aimTolerance = 1f;
                    t.warmupSeconds = 1.2f; t.burstCount = 1; t.cooldownSeconds = 2.4f; t.spreadDegrees = 0.15f;
                    t.ammo = Load<AmmoType>(Root + "/Data/Ammo/Ammo_762_Bolt.asset"); t.muzzleVelocity = 110f; t.muzzleOffset = 0.8f;
                    t.damageMultiplier = 1.4f;
                    t.ammoResource = ResourceType.Ammo; t.ammoCapacity = 40; t.ammoPerShot = 1;
                    t.defaultPriority = TurretTargetPriority.Special;
                    t.upgradeCost = Cost((Scrap, 12), (Comp, 3));
                    t.noiseRadius = 34f; t.cameraShake = 0.1f; t.recoilDistance = 0.14f;
                }),
                Flame = Asset<TurretDefinition>($"{TurretsDir}/Turret_Flamethrower.asset", t =>
                {
                    t.displayName = "Огнемётная турель";
                    t.icon = Sprite("Turrets/turret_flame_gun");
                    t.baseSprite = Sprite("Turrets/turret_light_base"); t.gunSprite = Sprite("Turrets/turret_flame_gun");
                    t.baseSize = 1f; t.gunSize = 1.5f;
                    t.footprint = Vector2Int.one; t.colliderRadius = 0.42f;
                    t.maxHealth = 240f; t.surface = new SurfaceSpec(2f, 3f, false);
                    t.fireKind = TurretFireKind.Flame;
                    t.minRange = 0f; t.range = 4.5f; t.turnSpeed = 160f; t.aimTolerance = 10f;
                    t.warmupSeconds = 0.3f; t.burstCount = 5; t.burstInterval = 0.12f; t.cooldownSeconds = 0.8f;
                    t.muzzleOffset = 0.7f;
                    t.flameConeDegrees = 40f; t.flameDamage = 14f; t.igniteSeconds = 4f;
                    t.ammoResource = ResourceType.Fuel; t.ammoCapacity = 60; t.ammoPerShot = 1;
                    t.upgradeCost = Cost((Scrap, 10), (Comp, 2));
                    t.noiseRadius = 14f; t.cameraShake = 0f; t.recoilDistance = 0f;
                    t.muzzleFlashColor = new Color(1f, 0.55f, 0.15f, 0.95f);
                }),
                Spotlight = Asset<TurretDefinition>($"{TurretsDir}/Turret_Spotlight.asset", t =>
                {
                    t.displayName = "Прожектор";
                    t.icon = Sprite("Turrets/turret_spot_gun");
                    t.baseSprite = Sprite("Turrets/turret_light_base"); t.gunSprite = Sprite("Turrets/turret_spot_gun");
                    t.baseSize = 1f; t.gunSize = 1.1f;
                    t.footprint = Vector2Int.one; t.colliderRadius = 0.42f;
                    t.maxHealth = 160f; t.surface = new SurfaceSpec(1f, 2f, false);
                    t.fireKind = TurretFireKind.Spotlight;
                    t.minRange = 0f; t.range = 16f; t.turnSpeed = 120f; t.aimTolerance = 5f;
                    t.warmupSeconds = 0f; t.cooldownSeconds = 0.25f;
                    t.beamConeDegrees = 22f; t.beamSlowFactor = 0.6f; t.requiresPower = true;
                    t.ammoCapacity = 0; t.ammoPerShot = 0;
                    t.upgradeCost = Cost((Scrap, 6), (Comp, 2));
                    t.noiseRadius = 0f; t.cameraShake = 0f; t.recoilDistance = 0f;
                }),
            };
        }

        /// <summary>
        /// The stage-4 guns predate magazines and upgrades: give them sensible values once (an empty upgrade cost
        /// marks an asset not yet configured, so later Inspector edits are kept).
        /// </summary>
        static void UpdateExistingTurrets()
        {
            foreach (var (file, capacity, perShot, upgrade) in new[]
            {
                ("Turret_AntiTank", 30, 1, Cost((Scrap, 15), (Comp, 4))),
                ("Turret_Mortar", 40, 4, Cost((Scrap, 12), (Comp, 3))),
            })
            {
                var t = AssetDatabase.LoadAssetAtPath<TurretDefinition>($"{TurretsDir}/{file}.asset");
                if (t == null || t.upgradeCost.Length > 0) continue;
                t.ammoResource = ResourceType.Ammo;
                t.ammoCapacity = capacity;
                t.ammoPerShot = perShot;
                t.upgradeCost = upgrade;
                EditorUtility.SetDirty(t);
            }
        }

        // ---------- prefabs ----------

        sealed class Prefabs
        {
            public GameObject Door, Sandbags, Spikes, BearTrap, Wire, Campfire, Lamp, Generator, Heater, Stockpile, Workbench;
            public GameObject Mg, Shotgun, Sniper, Flame, Spotlight;
        }

        static Prefabs BuildPrefabs(Material unlit, TurretTypes turrets)
        {
            BuildSitePrefab(unlit);
            BuildMarkerPrefab(unlit);
            return new Prefabs
            {
                Door = BuildDoor(),
                Sandbags = BuildSandbags(),
                Spikes = BuildTrap("Trap_Spikes", "trap_spikes", TrapKind.Spikes, 12, 15f, 0f, 1f),
                BearTrap = BuildTrap("Trap_Bear", "trap_bear", TrapKind.BearTrap, 1, 40f, 4f, 1f),
                Wire = BuildTrap("Trap_Wire", "trap_wire", TrapKind.BarbedWire, 30, 2f, 0f, 0.4f),
                Campfire = BuildCampfire(),
                Lamp = BuildLamp(),
                Generator = BuildGenerator(),
                Heater = BuildHeater(),
                Stockpile = BuildStockpile(),
                Workbench = BuildWorkbench(),
                Mg = TurretContentSetup.BuildTurret("Turret_MG", turrets.Mg, null),
                Shotgun = TurretContentSetup.BuildTurret("Turret_Shotgun", turrets.Shotgun, null),
                Sniper = TurretContentSetup.BuildTurret("Turret_Sniper", turrets.Sniper, null),
                Flame = TurretContentSetup.BuildTurret("Turret_Flamethrower", turrets.Flame, null),
                Spotlight = TurretContentSetup.BuildTurret("Turret_Spotlight", turrets.Spotlight, null, AddBeam),
            };
        }

        static void AddBeam(GameObject root, Turret turret)
        {
            var go = new GameObject("Beam");
            go.transform.SetParent(root.transform, false);
            var light = go.AddComponent<Light2D>();
            light.lightType = Light2D.LightType.Point;
            light.color = ColdLight;
            light.intensity = 0.8f;
            light.pointLightOuterRadius = turret.Definition.range;
            light.pointLightInnerRadius = 0.5f;
            light.falloffIntensity = 0.5f;
            light.shadowsEnabled = false; // the beam starts inside the turret's own shadow caster
            light.pointLightInnerAngle = turret.Definition.beamConeDegrees * 0.6f;
            light.pointLightOuterAngle = turret.Definition.beamConeDegrees * 1.4f;
            ConfigureLight(go.AddComponent<LightSource>(), nightOnly: true, flicker: 0f, requiresPower: false);
            SetRefs(turret, ("beam", light));
        }

        static SpriteRenderer SpriteChild(Transform parent, string name, Sprite sprite, int order, Material material = null)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = sprite;
            sr.sortingOrder = order;
            if (material != null) sr.sharedMaterial = material;
            return sr;
        }

        static GameObject NewStructure(string name, float hp, float armor, float thickness, bool blocksZombies, int layer = 0)
        {
            var root = new GameObject(name) { layer = layer };
            var health = root.AddComponent<Health>();
            var so = new SerializedObject(health);
            so.FindProperty("maxHealth").floatValue = hp;
            var s = so.FindProperty("surface");
            s.FindPropertyRelative("armorClass").floatValue = armor;
            s.FindPropertyRelative("thickness").floatValue = thickness;
            s.FindPropertyRelative("isFlesh").boolValue = false;
            so.ApplyModifiedPropertiesWithoutUndo();
            var structure = root.AddComponent<Structure>();
            var sso = new SerializedObject(structure);
            sso.FindProperty("blocksZombies").boolValue = blocksZombies;
            sso.ApplyModifiedPropertiesWithoutUndo();
            return root;
        }

        static GameObject Save(GameObject root, string name)
        {
            var prefab = PrefabUtility.SaveAsPrefabAsset(root, $"{BuildPrefabsDir}/{name}.prefab");
            Object.DestroyImmediate(root);
            return prefab;
        }

        static void BuildSitePrefab(Material unlit)
        {
            var root = new GameObject("ConstructionSite");
            var ghost = SpriteChild(root.transform, "Ghost", null, SortingOrders.Walls + 1);
            var bar = new GameObject("Progress").transform;
            bar.SetParent(root.transform, false);
            bar.localPosition = new Vector3(0f, -0.38f, 0f);
            var bg = SpriteChild(bar, "Bg", Sprite("fx_square"), SortingOrders.Canopy + 6, unlit);
            bg.color = new Color(0.1f, 0.12f, 0.15f, 0.85f);
            bg.transform.localScale = new Vector3(3.2f, 0.4f, 1f);
            var pivot = new GameObject("FillPivot").transform;
            pivot.SetParent(bar, false);
            pivot.localPosition = new Vector3(-0.4f, 0f, 0f);
            var fill = SpriteChild(pivot, "Fill", Sprite("fx_square"), SortingOrders.Canopy + 7, unlit);
            fill.color = new Color(0.55f, 0.85f, 1f, 1f);
            fill.transform.localPosition = new Vector3(0.4f, 0f, 0f);
            fill.transform.localScale = new Vector3(3.2f, 0.4f, 1f);
            var site = root.AddComponent<ConstructionSite>();
            SetRefs(site, ("ghost", ghost), ("progressFill", pivot));
            Save(root, "ConstructionSite");
        }

        static void BuildMarkerPrefab(Material unlit)
        {
            var root = new GameObject("CellMarker");
            var sr = root.AddComponent<SpriteRenderer>();
            sr.sprite = Sprite("fx_square");
            sr.sharedMaterial = unlit;
            sr.sortingOrder = SortingOrders.Canopy + 5;
            root.transform.localScale = new Vector3(3.8f, 3.8f, 1f);
            Save(root, "CellMarker");
        }

        /// <summary>Wooden door: a blocker on the obstacle layer that friendlies ignore; zombies must break it.</summary>
        static GameObject BuildDoor()
        {
            var root = NewStructure("Door", 260f, 2f, 3f, true);
            SpriteChild(root.transform, "Frame", Sprite("door_frame"), SortingOrders.Walls);
            var leaf = SpriteChild(root.transform, "Leaf", Sprite("door_leaf"), SortingOrders.Walls + 1);
            var blocker = new GameObject("Blocker") { layer = Layers.Obstacles };
            blocker.transform.SetParent(root.transform, false);
            var box = blocker.AddComponent<BoxCollider2D>();
            box.size = new Vector2(1f, 0.4f);
            LightingSetup.CastShadow(leaf);
            SetRefs(root.AddComponent<Door>(), ("blocker", box), ("leaf", leaf));
            return Save(root, "Door");
        }

        static GameObject BuildSandbags()
        {
            var root = NewStructure("Sandbags", 450f, 3f, 5f, true, Layers.Obstacles);
            var art = SpriteChild(root.transform, "Sprite", Sprite("sandbags"), SortingOrders.Walls);
            root.AddComponent<BoxCollider2D>().size = new Vector2(0.95f, 0.75f);
            LightingSetup.CastShadow(art);
            return Save(root, "Sandbags");
        }

        static GameObject BuildTrap(string name, string sprite, TrapKind kind, int charges, float damage, float stun, float slow)
        {
            var root = NewStructure(name, 80f, 1f, 1f, false);
            var sr = SpriteChild(root.transform, "Sprite", Sprite(sprite), SortingOrders.GroundDecal + 1);
            var trap = root.AddComponent<Trap>();
            var so = new SerializedObject(trap);
            so.FindProperty("kind").enumValueIndex = (int)kind;
            so.FindProperty("charges").intValue = charges;
            so.FindProperty("damage").floatValue = damage;
            so.FindProperty("stunSeconds").floatValue = stun;
            so.FindProperty("slowFactor").floatValue = slow;
            so.FindProperty("sprite").objectReferenceValue = sr;
            so.ApplyModifiedPropertiesWithoutUndo();
            return Save(root, name);
        }

        static GameObject BuildCampfire()
        {
            var root = NewStructure("Campfire", 120f, 1f, 2f, true, Layers.Obstacles);
            var logs = SpriteChild(root.transform, "Sprite", Sprite("campfire_logs"), SortingOrders.Walls);
            root.AddComponent<CircleCollider2D>().radius = 0.35f;
            var go = new GameObject("Light");
            go.transform.SetParent(root.transform, false);
            var source = AtmosphereContentSetup.LightCampfire(go, logs, 0.76f, 0.87f, 6.5f);
            var burner = root.AddComponent<FuelBurner>();
            SetRefs(burner, ("lightSource", source));
            var heat = root.AddComponent<SnowTD.Survival.HeatSource>();
            SetRefs(heat, ("fuel", burner));
            var hso = new SerializedObject(heat);
            hso.FindProperty("radius").floatValue = 3.5f;
            hso.ApplyModifiedPropertiesWithoutUndo();
            return Save(root, "Campfire");
        }

        static GameObject BuildLamp()
        {
            var root = NewStructure("ElectricLamp", 80f, 1f, 1f, true, Layers.Obstacles);
            var sprite = SpriteChild(root.transform, "Sprite", Sprite("lamp_electric"), SortingOrders.Walls);
            sprite.transform.localPosition = new Vector3(0f, 0.55f, 0f);
            root.AddComponent<CircleCollider2D>().radius = 0.12f;
            var bulb = new GameObject("Light");
            bulb.transform.SetParent(root.transform, false);
            bulb.transform.localPosition = new Vector3(0.25f, 0.9f, 0f);
            LightingSetup.Point(bulb.AddComponent<Light2D>(), LightingSetup.ColdLight, 0.55f, 5.5f, 0.15f, 0.85f);
            var lamp = bulb.AddComponent<LightSource>();
            ConfigureLight(lamp, nightOnly: true, flicker: 0f, requiresPower: true);
            AtmosphereContentSetup.AddBulb(lamp, LightingSetup.ColdLight);
            return Save(root, "ElectricLamp");
        }

        static GameObject BuildGenerator()
        {
            var root = NewStructure("Generator", 200f, 2f, 3f, true, Layers.Obstacles);
            var art = SpriteChild(root.transform, "Sprite", Sprite("generator"), SortingOrders.Walls);
            root.AddComponent<BoxCollider2D>().size = new Vector2(0.85f, 0.6f);
            LightingSetup.CastShadow(art);
            var status = SpriteChild(root.transform, "Status", Sprite("fx_dot"), SortingOrders.Walls + 1);
            status.transform.localPosition = new Vector3(0.22f, 0.05f, 0f);
            status.transform.localScale = Vector3.one * 0.6f;
            SetRefs(root.AddComponent<Generator>(), ("statusLight", status));
            return Save(root, "Generator");
        }

        /// <summary>Electric heater: warms the hero around it while a generator powers it (spec §6 «обогреватель»).</summary>
        static GameObject BuildHeater()
        {
            var root = NewStructure("Heater", 140f, 2f, 3f, true, Layers.Obstacles);
            SpriteChild(root.transform, "Sprite", Sprite("heater"), SortingOrders.Walls);
            root.AddComponent<BoxCollider2D>().size = new Vector2(0.75f, 0.6f);
            var heat = root.AddComponent<SnowTD.Survival.HeatSource>();
            var hso = new SerializedObject(heat);
            hso.FindProperty("radius").floatValue = 3.5f;
            hso.FindProperty("requiresPower").boolValue = true;
            hso.ApplyModifiedPropertiesWithoutUndo();
            var go = new GameObject("Glow");
            go.transform.SetParent(root.transform, false);
            LightingSetup.Point(go.AddComponent<Light2D>(), LightingSetup.FireLight, 0.45f, 3f, 0.2f, 0.8f, shadows: false);
            ConfigureLight(go.AddComponent<LightSource>(), nightOnly: false, flicker: 0.05f, requiresPower: true);
            return Save(root, "Heater");
        }

        /// <summary>Storehouse (2×2): backpacks are emptied here on journey locations.</summary>
        static GameObject BuildStockpile()
        {
            var root = NewStructure("Stockpile", 400f, 2f, 3f, true, Layers.Obstacles);
            var art = SpriteChild(root.transform, "Sprite", Sprite("stockpile"), SortingOrders.Walls);
            root.AddComponent<BoxCollider2D>().size = new Vector2(1.9f, 1.4f);
            LightingSetup.CastShadow(art);
            root.AddComponent<Stockpile>();
            return Save(root, "Stockpile");
        }

        /// <summary>Workbench (2×1): research and crafting, worked by whoever stands at it.</summary>
        static GameObject BuildWorkbench()
        {
            var root = NewStructure("Workbench", 300f, 2f, 3f, true, Layers.Obstacles);
            var art = SpriteChild(root.transform, "Sprite", Sprite("workbench"), SortingOrders.Walls);
            root.AddComponent<BoxCollider2D>().size = new Vector2(1.9f, 0.8f);
            LightingSetup.CastShadow(art);
            root.AddComponent<Workbench>();
            return Save(root, "Workbench");
        }

        static void ConfigureLight(LightSource source, bool nightOnly, float flicker, bool requiresPower)
        {
            var so = new SerializedObject(source);
            so.FindProperty("gameplayStrength").floatValue = 1f;
            so.FindProperty("nightOnly").boolValue = nightOnly;
            so.FindProperty("flicker").floatValue = flicker;
            so.FindProperty("requiresPower").boolValue = requiresPower;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        // ---------- buildables ----------

        static List<BuildableDefinition> CreateBuildables(Prefabs p)
        {
            BuildableDefinition Def(string file, Action<BuildableDefinition> init, GameObject prefab = null)
            {
                var d = Asset($"{BuildDir}/{file}.asset", init);
                // Prefabs are rebuilt every run, so the link is refreshed even on existing assets.
                if (prefab != null && d.prefab != prefab) { d.prefab = prefab; EditorUtility.SetDirty(d); }
                return d;
            }

            var woodTile = Load<TileBase>($"{TilesDir}/wall_wood.asset");
            var metalTile = Load<TileBase>($"{TilesDir}/wall_metal.asset");
            var list = new List<BuildableDefinition>
            {
                Def("Build_WallWood", d => Fill(d, "Деревянная стена", "Дешёвая, 300 прочности. Зомби её ломают.", BuildCategory.Walls,
                    TerrainContentSetup.Icon("wall_wood"), Cost((Wood, 4)), 2f, rotatable: false, wall: woodTile)),
                Def("Build_WallMetal", d => Fill(d, "Металлическая стена", "900 прочности, держит пули.", BuildCategory.Walls,
                    TerrainContentSetup.Icon("wall_metal"), Cost((Scrap, 4)), 3f, rotatable: false, wall: metalTile)),
                Def("Build_Door", d => Fill(d, "Дверь", "Свои проходят, зомби ломают.", BuildCategory.Walls,
                    Sprite("door_leaf"), Cost((Wood, 6)), 2.5f, rotatable: true), p.Door),
                Def("Build_Sandbags", d => Fill(d, "Мешки с песком", "Укрытие: держит пули и зомби.", BuildCategory.Walls,
                    Sprite("sandbags"), Cost((Wood, 3)), 2f, rotatable: false), p.Sandbags),

                Def("Build_TurretMG", d => Fill(d, "Пулемётная турель", "Очереди, средняя дальность. 200 патронов.", BuildCategory.Defense,
                    Sprite("Weapons/TMC/tmc_m240"), Cost((Scrap, 15), (Comp, 3)), 6f, rotatable: false), p.Mg),
                Def("Build_TurretShotgun", d => Fill(d, "Дробовая турель", "Ближний бой, отбрасывает. 60 патронов.", BuildCategory.Defense,
                    Sprite("Weapons/TMC/tmc_spas"), Cost((Scrap, 12), (Comp, 2)), 5f, rotatable: false), p.Shotgun),
                Def("Build_TurretSniper", d => Fill(d, "Снайперская турель", "Далеко и метко, бьёт особых зомби первыми.", BuildCategory.Defense,
                    Sprite("Weapons/TMC/tmc_sr25"), Cost((Scrap, 18), (Comp, 4)), 7f, rotatable: false), p.Sniper),
                Def("Build_TurretFlame", d => Fill(d, "Огнемётная турель", "Поджигает толпу вблизи. Ест топливо.", BuildCategory.Defense,
                    Sprite("Turrets/turret_flame_gun"), Cost((Scrap, 14), (Comp, 3)), 6f, rotatable: false), p.Flame),
                Def("Build_TurretAT", d => Fill(d, "Противотанковая пушка", "Тяжёлые цели, пробивает толпу. 2×2.", BuildCategory.Defense,
                    Sprite("Turrets/turret_at_icon"), Cost((Scrap, 25), (Comp, 6)), 10f, rotatable: false, footprint: new Vector2Int(2, 2)),
                    Load<GameObject>($"{PrefabsDir}/{TurretContentSetup.AtPrefab}.prefab")),
                Def("Build_TurretMortar", d => Fill(d, "Миномёт", "Навесом через стены, 4 патрона на выстрел.", BuildCategory.Defense,
                    Sprite("Turrets/turret_mortar_icon"), Cost((Scrap, 20), (Comp, 4)), 8f, rotatable: false),
                    Load<GameObject>($"{PrefabsDir}/{TurretContentSetup.MortarPrefab}.prefab")),

                Def("Build_Spikes", d => Fill(d, "Колья", "Ранят идущих по ним. 12 ударов, точить ломом.", BuildCategory.Traps,
                    Sprite("trap_spikes"), Cost((Wood, 3)), 1.5f, rotatable: false), p.Spikes),
                Def("Build_BearTrap", d => Fill(d, "Капкан", "Держит зомби 4 с. После срабатывания взвести.", BuildCategory.Traps,
                    Sprite("trap_bear"), Cost((Scrap, 3)), 1.5f, rotatable: false), p.BearTrap),
                Def("Build_Wire", d => Fill(d, "Колючая проволока", "Сильно замедляет толпу.", BuildCategory.Traps,
                    Sprite("trap_wire"), Cost((Scrap, 2)), 1.5f, rotatable: true), p.Wire),

                Def("Build_Campfire", d => Fill(d, "Костёр", "Тёплый свет. Горит на дровах.", BuildCategory.Light,
                    Sprite("campfire"), Cost((Wood, 5)), 2f, rotatable: false), p.Campfire),
                Def("Build_Lamp", d => Fill(d, "Электрофонарь", "Яркий свет ночью. Нужен генератор рядом.", BuildCategory.Light,
                    Sprite("lamp_electric"), Cost((Scrap, 3), (Comp, 1)), 2f, rotatable: false), p.Lamp),
                Def("Build_Spotlight", d => Fill(d, "Прожектор", "Ведёт лучом цель, слепит и замедляет. Нужен генератор.", BuildCategory.Light,
                    Sprite("Turrets/turret_spot_gun"), Cost((Scrap, 8), (Comp, 3)), 4f, rotatable: false), p.Spotlight),

                Def("Build_Generator", d => Fill(d, "Генератор", "Питает свет и прожекторы в радиусе 9. Шумит, ест топливо.", BuildCategory.Base,
                    Sprite("generator"), Cost((Scrap, 10), (Comp, 3)), 5f, rotatable: false), p.Generator),
                Def("Build_Heater", d => Fill(d, "Обогреватель", "Греет героя в радиусе 3,5. Нужен генератор рядом.", BuildCategory.Base,
                    Sprite("heater"), Cost((Scrap, 8), (Comp, 2)), 4f, rotatable: false), p.Heater),
                Def("Build_CampCore", d => Fill(d, "Костёр-штаб", "Сердце лагеря: база строится только вокруг него. У него греются, едят и пополняют патроны.",
                    BuildCategory.Base, Sprite("campfire"), Cost((Wood, 10)), 4f, rotatable: false), Load<GameObject>($"{PrefabsDir}/BaseCore.prefab")),
                Def("Build_Stockpile", d => Fill(d, "Склад", "Сюда отряд сносит добычу. 2×2.", BuildCategory.Base,
                    Sprite("stockpile"), Cost((Wood, 20)), 6f, rotatable: false, footprint: new Vector2Int(2, 2)), p.Stockpile),
                Def("Build_Workbench", d => Fill(d, "Верстак", "Исследования и крафт. Работа идёт, пока у верстака кто-то есть (F или приказ «Мастерская»). 2×1.",
                    BuildCategory.Base, Sprite("workbench"), Cost((Wood, 15), (Scrap, 10)), 5f, rotatable: false, footprint: new Vector2Int(2, 1)), p.Workbench),
            };
            var campCore = list.Find(d => d.name == "Build_CampCore");
            if (!campCore.foundsBase) { campCore.foundsBase = true; EditorUtility.SetDirty(campCore); }

            // Wall tiles and their art are regenerated with the terrain, so the links are refreshed on existing assets too.
            RelinkWall(list[0], woodTile, TerrainContentSetup.Icon("wall_wood"));
            RelinkWall(list[1], metalTile, TerrainContentSetup.Icon("wall_metal"));
            return list;
        }

        static void RelinkWall(BuildableDefinition d, TileBase tile, Sprite icon)
        {
            if (d.wallTile == tile && d.icon == icon) return;
            d.wallTile = tile;
            d.icon = icon;
            EditorUtility.SetDirty(d);
        }

        static void Fill(BuildableDefinition d, string name, string description, BuildCategory category, Sprite icon,
            ResourceAmount[] cost, float seconds, bool rotatable, TileBase wall = null, Vector2Int? footprint = null)
        {
            d.displayName = name;
            d.description = description;
            d.category = category;
            d.icon = icon;
            d.cost = cost;
            d.buildSeconds = seconds;
            d.rotatable = rotatable;
            d.wallTile = wall;
            d.footprint = footprint ?? Vector2Int.one;
        }

        /// <summary>Turret prefabs are regenerated each run; point each one back at its buildable (repair cost, refunds).</summary>
        static void LinkTurretBuildables(List<BuildableDefinition> defs)
        {
            foreach (var def in defs)
            {
                if (def.prefab == null) continue;
                var path = AssetDatabase.GetAssetPath(def.prefab);
                var root = PrefabUtility.LoadPrefabContents(path);
                bool changed = false;
                if (root.TryGetComponent(out Turret turret)) { SetRefs(turret, ("buildable", def)); changed = true; }
                if (root.TryGetComponent(out Structure structure)) { SetRefs(structure, ("definition", def)); changed = true; }
                if (changed) PrefabUtility.SaveAsPrefabAsset(root, path);
                PrefabUtility.UnloadPrefabContents(root);
            }
        }

        // ---------- scene ----------

        /// <summary>
        /// Adds storage, the build controller and the build HUD to the open map scene. Journey locations start with an
        /// empty store: the location's rules add the caravan's cargo.
        /// </summary>
        public static void BuildScene(GameObject player, Camera cam, InputActionAsset input, PanelSettings panel, Tilemap walls, Material unlit,
            bool startingStock = true)
        {
            var catalog = Load<BuildCatalog>(CatalogPath);

            var storage = new GameObject("BaseStorage").AddComponent<BaseStorage>();
            var sso = new SerializedObject(storage);
            var stock = sso.FindProperty("startingStock");
            var start = startingStock
                ? Cost((Wood, 120), (Scrap, 90), (Fuel, 40), (Comp, 20), (ResourceType.Ammo, 300), (ResourceType.Medicine, 5), (ResourceType.Food, 10))
                : Array.Empty<ResourceAmount>();
            stock.arraySize = start.Length;
            for (int i = 0; i < start.Length; i++)
            {
                stock.GetArrayElementAtIndex(i).FindPropertyRelative("type").enumValueIndex = (int)start[i].type;
                stock.GetArrayElementAtIndex(i).FindPropertyRelative("amount").intValue = start[i].amount;
            }
            sso.ApplyModifiedPropertiesWithoutUndo();

            // Map walls count as built ones for repair costs and demolish refunds.
            var wallMap = walls.GetComponent<WallHealthMap>();
            var wso = new SerializedObject(wallMap);
            var entries = wso.FindProperty("entries");
            foreach (var def in catalog.items)
            {
                if (def == null || !def.IsWall) continue;
                for (int i = 0; i < entries.arraySize; i++)
                {
                    var e = entries.GetArrayElementAtIndex(i);
                    if (e.FindPropertyRelative("tile").objectReferenceValue == def.wallTile) e.FindPropertyRelative("buildable").objectReferenceValue = def;
                }
            }
            wso.ApplyModifiedPropertiesWithoutUndo();

            var build = new GameObject("BuildMode");
            var ghost = SpriteChild(build.transform, "Ghost", null, SortingOrders.Canopy + 4, unlit);
            SetRefs(build.AddComponent<BuildModeController>(), ("actions", input), ("catalog", catalog),
                ("sitePrefab", Load<GameObject>(SitePrefabPath).GetComponent<ConstructionSite>()), ("ghost", ghost),
                ("cellMarkerPrefab", Load<GameObject>(MarkerPrefabPath).GetComponent<SpriteRenderer>()), ("viewCamera", cam));

            var hud = new GameObject("BuildHUD");
            var doc = hud.AddComponent<UIDocument>();
            doc.panelSettings = panel;
            doc.visualTreeAsset = Load<VisualTreeAsset>(Root + "/UI/BuildHud.uxml");
            doc.sortingOrder = 7;
            SetRefs(hud.AddComponent<BuildHudController>(), ("builder", player.GetComponent<PlayerBuilder>()));

            var bench = new GameObject("WorkbenchUI");
            var benchDoc = bench.AddComponent<UIDocument>();
            benchDoc.panelSettings = panel;
            benchDoc.visualTreeAsset = Load<VisualTreeAsset>(Root + "/UI/Workbench.uxml");
            benchDoc.sortingOrder = 9;
            SetRefs(bench.AddComponent<WorkbenchPanel>(), ("actions", input));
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
