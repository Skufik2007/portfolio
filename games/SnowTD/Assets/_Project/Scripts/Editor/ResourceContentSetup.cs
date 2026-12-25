using System.IO;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.World;
using UnityEditor;
using UnityEngine;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Stage-8 gathering props: car wreck, junk pile, fuel barrel and supply box prefabs (trees are made choppable in
    /// <see cref="TerrainContentSetup"/>), and a few of them placed around the test map.
    /// </summary>
    public static class ResourceContentSetup
    {
        const string PrefabsDir = "Assets/_Project/Prefabs";
        const string SpritesDir = "Assets/_Project/Art/Sprites";
        public const string CarWreck = "CarWreck", JunkPile = "JunkPile", FuelBarrel = "FuelBarrel", LootBox = "LootBox";
        public const string WeaponCase = "WeaponCase", Stash = "Stash", SteelDoor = "SteelDoor", ArmyCrate = "ArmyCrate";

        static Sprite Sprite(string name) =>
            AssetDatabase.LoadAssetAtPath<Sprite>($"{SpritesDir}/{name}.png") ?? throw new FileNotFoundException(name);

        static ResourceNode.Yield Y(ResourceType type, int amount) => new ResourceNode.Yield { type = type, amount = amount };

        public static void BuildPrefabs()
        {
            Build(CarWreck, "car_wreck", ResourceNodeKind.Scrap, 1.5f, 12f, go =>
            {
                var box = go.AddComponent<BoxCollider2D>();
                box.size = new Vector2(1.75f, 0.8f);
                go.AddComponent<StaticSurface>(); // steel body: stops pistol rounds
                return box;
            }, Y(ResourceType.Scrap, 10), Y(ResourceType.Components, 2), Y(ResourceType.Fuel, 3));
            Build(JunkPile, "junk_pile", ResourceNodeKind.Scrap, 1.2f, 10f, go =>
            {
                var c = go.AddComponent<CircleCollider2D>();
                c.radius = 0.4f;
                return c;
            }, Y(ResourceType.Scrap, 6), Y(ResourceType.Components, 1));
            Build(FuelBarrel, "fuel_barrel", ResourceNodeKind.Fuel, 0.6f, 4f, go =>
            {
                var c = go.AddComponent<CircleCollider2D>();
                c.radius = 0.28f;
                return c;
            }, Y(ResourceType.Fuel, 8));
            Build(LootBox, "loot_box", ResourceNodeKind.Container, 0.25f, 3f, go =>
            {
                var box = go.AddComponent<BoxCollider2D>();
                box.size = new Vector2(0.65f, 0.45f);
                return box;
            }, Y(ResourceType.Food, 3), Y(ResourceType.Medicine, 1), Y(ResourceType.Ammo, 40));
        }

        /// <summary>Stage 11b: an army gun case and a blueprint safe; the map fills in what lies inside.</summary>
        public static void BuildCachePrefabs()
        {
            foreach (var (name, sprite, kind) in new[] { (WeaponCase, "weapon_case", CacheKind.WeaponCase), (Stash, "stash", CacheKind.Stash) })
            {
                var root = new GameObject(name);
                var art = new GameObject("Sprite").AddComponent<SpriteRenderer>();
                art.transform.SetParent(root.transform, false);
                art.sprite = Sprite(sprite);
                art.sortingOrder = SortingOrders.Walls;
                root.AddComponent<LootCache>().Configure(kind, null, null, 0, null, art);
                PrefabUtility.SaveAsPrefabAsset(root, $"{PrefabsDir}/{name}.prefab");
                Object.DestroyImmediate(root);
            }
        }

        /// <summary>Stage 11c: the locked store's steel door (zombies cannot break it) and its army crate of supplies.</summary>
        public static void BuildStorePrefabs()
        {
            var root = new GameObject(SteelDoor) { layer = Layers.Obstacles };
            var art = new GameObject("Sprite").AddComponent<SpriteRenderer>();
            art.transform.SetParent(root.transform, false);
            art.sprite = Sprite("door_leaf");
            art.color = new Color(0.55f, 0.6f, 0.66f, 1f); // steel
            art.sortingOrder = SortingOrders.Walls + 1;
            var blocker = root.AddComponent<BoxCollider2D>();
            blocker.size = Vector2.one;
            LightingSetup.CastShadow(art);
            var store = root.AddComponent<LockedStore>();
            var so = new SerializedObject(store);
            so.FindProperty("blocker").objectReferenceValue = blocker;
            so.FindProperty("art").objectReferenceValue = art;
            so.ApplyModifiedPropertiesWithoutUndo();
            PrefabUtility.SaveAsPrefabAsset(root, $"{PrefabsDir}/{SteelDoor}.prefab");
            Object.DestroyImmediate(root);

            Build(ArmyCrate, "supply_crate", ResourceNodeKind.Container, 0.25f, 3f, go =>
            {
                var box = go.AddComponent<BoxCollider2D>();
                box.size = new Vector2(0.7f, 0.5f);
                return box;
            }, Y(ResourceType.Components, 10), Y(ResourceType.Ammo, 100), Y(ResourceType.Powder, 10));
        }

        /// <summary>The placed steel door: which zombies guard the store and where they wait.</summary>
        public static void FillStore(GameObject placed, System.Collections.Generic.List<Vector2> guards)
        {
            var so = new SerializedObject(placed.GetComponent<LockedStore>());
            so.FindProperty("guard").objectReferenceValue = AssetDatabase.LoadAssetAtPath<SnowTD.AI.ZombieDefinition>("Assets/_Project/Data/Zombies/Zombie_Walker.asset")
                ?? throw new FileNotFoundException("Zombie_Walker");
            var spots = so.FindProperty("guardSpots");
            spots.arraySize = guards.Count;
            for (int i = 0; i < guards.Count; i++) spots.GetArrayElementAtIndex(i).vector2Value = guards[i];
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        /// <summary>Fills a placed cache (a prefab instance in the scene) with its contents.</summary>
        public static void FillCache(GameObject placed, CacheKind kind, string weapon, string ammo, int rounds, string blueprint)
        {
            var so = new SerializedObject(placed.GetComponent<LootCache>());
            so.FindProperty("kind").enumValueIndex = (int)kind;
            so.FindProperty("weapon").objectReferenceValue = weapon != null
                ? AssetDatabase.LoadAssetAtPath<WeaponDefinition>($"Assets/_Project/Data/Weapons/{weapon}.asset") ?? throw new FileNotFoundException(weapon) : null;
            so.FindProperty("ammo").objectReferenceValue = ammo != null
                ? AssetDatabase.LoadAssetAtPath<AmmoType>($"Assets/_Project/Data/Ammo/{ammo}.asset") ?? throw new FileNotFoundException(ammo) : null;
            so.FindProperty("ammoCount").intValue = rounds;
            so.FindProperty("blueprint").stringValue = blueprint ?? string.Empty;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        static void Build(string name, string sprite, ResourceNodeKind kind, float secondsPerUnit, float noise,
            System.Func<GameObject, Collider2D> collider, params ResourceNode.Yield[] yields)
        {
            var root = new GameObject(name) { layer = Layers.Obstacles };
            var art = new GameObject("Sprite").AddComponent<SpriteRenderer>();
            art.transform.SetParent(root.transform, false);
            art.sprite = Sprite(sprite);
            art.sortingOrder = SortingOrders.Walls;
            var blocker = collider(root);
            LightingSetup.CastShadow(art);
            var node = root.AddComponent<ResourceNode>();
            node.Configure(kind, secondsPerUnit, yields);
            node.SetVisuals(art, null, null); // stays where it is once emptied, dimmed
            var so = new SerializedObject(node);
            so.FindProperty("noiseRadius").floatValue = noise;
            so.ApplyModifiedPropertiesWithoutUndo();
            PrefabUtility.SaveAsPrefabAsset(root, $"{PrefabsDir}/{name}.prefab");
            Object.DestroyImmediate(root);
        }

        /// <summary>Scatters gathering props around the test map, clearing trees under them.</summary>
        public static void PlaceOnTestMap(Transform trees)
        {
            var root = new GameObject("Resources").transform;
            var spots = new (string prefab, Vector2 position, float angle)[]
            {
                (CarWreck, new Vector2(-10.5f, -14f), 12f), (CarWreck, new Vector2(14f, 14.5f), -20f),
                (JunkPile, new Vector2(12.5f, 10.5f), 0f), (JunkPile, new Vector2(-14.5f, 8.5f), 0f), (JunkPile, new Vector2(-6.5f, 17.5f), 0f),
                (FuelBarrel, new Vector2(-12.5f, -5.5f), 0f), (FuelBarrel, new Vector2(-13.3f, -6.2f), 0f), (FuelBarrel, new Vector2(9.5f, -11.5f), 0f),
                (LootBox, new Vector2(-16.5f, 14.5f), 0f), (LootBox, new Vector2(17.5f, -13.5f), 0f), (LootBox, new Vector2(5.5f, 15.5f), 0f),
            };
            foreach (var (prefab, position, angle) in spots)
            {
                var clear = new System.Collections.Generic.List<GameObject>();
                foreach (Transform t in trees)
                    if (Vector2.Distance(t.position, position) < 1.6f) clear.Add(t.gameObject);
                foreach (var t in clear) Object.DestroyImmediate(t);
                var go = (GameObject)PrefabUtility.InstantiatePrefab(AssetDatabase.LoadAssetAtPath<GameObject>($"{PrefabsDir}/{prefab}.prefab"), root);
                go.transform.SetPositionAndRotation(position, Quaternion.Euler(0f, 0f, angle));
            }
        }
    }
}
