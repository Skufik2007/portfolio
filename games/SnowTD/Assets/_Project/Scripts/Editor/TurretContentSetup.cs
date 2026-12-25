using System;
using System.IO;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Defense;
using UnityEditor;
using UnityEngine;
using Object = UnityEngine.Object;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Stage-4 content: the anti-tank gun and the infantry mortar (balance and placeholder art from the
    /// Fortifications - Industrial RimWorld mod, see Tools/import-turret-art.ps1), their ammo and prefabs.
    /// Data assets are filled only when first created so Inspector balance edits survive.
    /// </summary>
    public static class TurretContentSetup
    {
        const string Root = "Assets/_Project";
        const string TurretsDir = Root + "/Data/Turrets";
        const string AmmoDir = Root + "/Data/Ammo";
        const string PrefabsDir = Root + "/Prefabs";
        const string SpritesDir = Root + "/Art/Sprites";
        public const string AtPrefab = "Turret_AT";
        public const string MortarPrefab = "Turret_Mortar";

        public sealed class Types
        {
            public TurretDefinition AntiTank, Mortar;
        }

        static Sprite Sprite(string name) =>
            AssetDatabase.LoadAssetAtPath<Sprite>($"{SpritesDir}/{name}.png")
            ?? throw new FileNotFoundException($"Sprite '{name}' missing — run Tools/import-turret-art.ps1");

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

        public static Types CreateTypes()
        {
            var shell57 = Asset<AmmoType>($"{AmmoDir}/Ammo_57mm_AP.asset", a =>
            {
                a.displayName = "57 мм бронебойн."; a.caliber = Caliber.Cannon57;
                a.damage = 120f; a.penetration = 12f; a.damageRetainedPerPenetration = 0.8f;
                a.fleshMultiplier = 1f; a.bluntFraction = 0.35f; a.tracerColor = new Color(1f, 0.9f, 0.6f, 1f);
            });

            return new Types
            {
                // FT_TurretAT: 50 dmg, AP 0.75, range 50, warmup 1 s, cooldown 3 s, 750 HP, 3×3.
                AntiTank = Asset<TurretDefinition>($"{TurretsDir}/Turret_AntiTank.asset", t =>
                {
                    t.displayName = "Противотанковая пушка";
                    t.icon = Sprite("Turrets/turret_at_icon");
                    t.baseSprite = Sprite("Turrets/turret_at_base");
                    t.gunSprite = Sprite("Turrets/turret_at_gun");
                    t.footprint = new Vector2Int(2, 2); t.colliderRadius = 0.8f;
                    t.maxHealth = 750f; t.surface = new SurfaceSpec(4f, 6f, false);
                    t.fireKind = TurretFireKind.Direct;
                    t.minRange = 2f; t.range = 22f; t.turnSpeed = 60f; t.aimTolerance = 2f;
                    t.warmupSeconds = 1f; t.burstCount = 1; t.cooldownSeconds = 3f; t.spreadDegrees = 0.4f;
                    t.ammo = shell57; t.muzzleVelocity = 90f; t.muzzleOffset = 1.25f;
                    t.noiseRadius = 40f; t.cameraShake = 0.35f; t.recoilDistance = 0.25f;
                }),
                // FT_Turret_Mortar: indirect, min range 9.9, warmup 6 s, scatter 6, 150 HP, 1×1.
                Mortar = Asset<TurretDefinition>($"{TurretsDir}/Turret_Mortar.asset", t =>
                {
                    t.displayName = "Пехотный миномёт";
                    t.icon = Sprite("Turrets/turret_mortar_icon");
                    t.baseSprite = Sprite("Turrets/turret_mortar_base");
                    t.gunSprite = Sprite("Turrets/turret_mortar_gun");
                    t.footprint = Vector2Int.one; t.colliderRadius = 0.4f;
                    t.maxHealth = 250f; t.surface = new SurfaceSpec(2f, 3f, false);
                    t.fireKind = TurretFireKind.Mortar;
                    t.minRange = 6f; t.range = 30f; t.turnSpeed = 120f; t.aimTolerance = 6f;
                    t.warmupSeconds = 2f; t.burstCount = 1; t.cooldownSeconds = 4f;
                    t.muzzleOffset = 0.35f;
                    t.shellSprite = Sprite("grenade");
                    t.shellDamage = 110f; t.shellRadius = 2.6f; t.shellPenetration = 2f;
                    t.shellFlightSeconds = 2.4f; t.scatterRadius = 1.8f;
                    t.noiseRadius = 30f; t.cameraShake = 0.15f; t.recoilDistance = 0.1f;
                }),
            };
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

        static void SetRefs(Object target, params (string field, Object value)[] refs)
        {
            var so = new SerializedObject(target);
            foreach (var (field, value) in refs)
                (so.FindProperty(field) ?? throw new ArgumentException($"{target.GetType().Name}.{field}")).objectReferenceValue = value;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        static GameObject Save(GameObject root, string name)
        {
            var prefab = PrefabUtility.SaveAsPrefabAsset(root, $"{PrefabsDir}/{name}.prefab");
            Object.DestroyImmediate(root);
            return prefab;
        }

        public static void BuildPrefabs(Types types)
        {
            var shell = new GameObject("MortarShell");
            var shadow = SpriteChild(shell.transform, "Shadow", Sprite("fx_dot"), SortingOrders.GroundDecal);
            shadow.color = new Color(0f, 0f, 0f, 0.3f);
            var body = SpriteChild(shell.transform, "Body", types.Mortar.shellSprite, SortingOrders.Canopy + 2);
            body.color = new Color(0.42f, 0.44f, 0.4f, 1f);
            var shellComp = shell.AddComponent<MortarShell>();
            SetRefs(shellComp, ("body", body), ("shadow", shadow));
            var shellPrefab = Save(shell, "MortarShell").GetComponent<MortarShell>();

            BuildTurret(AtPrefab, types.AntiTank, null);
            BuildTurret(MortarPrefab, types.Mortar, shellPrefab);
        }

        /// <summary>Builds a turret prefab; <paramref name="extra"/> adds parts (e.g. a floodlight beam) before saving.</summary>
        public static GameObject BuildTurret(string name, TurretDefinition def, MortarShell shell, Action<GameObject, Turret> extra = null)
        {
            var root = new GameObject(name);
            // Static body: the projectile system skips colliders of the shooter's own rigidbody.
            root.AddComponent<Rigidbody2D>().bodyType = RigidbodyType2D.Static;
            root.AddComponent<Health>();
            var baseSr = SpriteChild(root.transform, "Base", def.baseSprite, SortingOrders.TurretBase);
            var gunSr = SpriteChild(root.transform, "Gun", def.gunSprite, SortingOrders.TurretGun);
            LightingSetup.CastShadow(baseSr);

            // Blocker: stops zombies and bullets; the player's rounds hit its armor, not the turret's health.
            var blocker = new GameObject("Blocker") { layer = Layers.Obstacles };
            blocker.transform.SetParent(root.transform, false);
            blocker.AddComponent<CircleCollider2D>().radius = def.colliderRadius;
            var surface = blocker.AddComponent<StaticSurface>();
            var sso = new SerializedObject(surface);
            var s = sso.FindProperty("surface");
            s.FindPropertyRelative("armorClass").floatValue = def.surface.armorClass;
            s.FindPropertyRelative("thickness").floatValue = def.surface.thickness;
            s.FindPropertyRelative("isFlesh").boolValue = false;
            sso.ApplyModifiedPropertiesWithoutUndo();

            var turret = root.AddComponent<Turret>();
            SetRefs(turret, ("definition", def), ("baseRenderer", baseSr), ("gunRenderer", gunSr), ("shellPrefab", shell));
            extra?.Invoke(root, turret);
            return Save(root, name);
        }
    }
}
