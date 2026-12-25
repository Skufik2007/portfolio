using System;
using System.IO;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.World;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering.Universal;
using Object = UnityEngine.Object;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Stage-2 content: physics layers and query settings, unlit material, ammo/weapon/grenade/loadout assets,
    /// and combat prefabs (grenade, fire, smoke, dummies, fence, pickups, crate).
    /// Data assets are only filled when first created, so later balance edits in the Inspector are kept.
    /// </summary>
    public static class CombatContentSetup
    {
        const string Root = "Assets/_Project";
        const string SpritesDir = Root + "/Art/Sprites";
        const string AmmoDir = Root + "/Data/Ammo";
        const string WeaponsDir = Root + "/Data/Weapons";
        const string GrenadesDir = Root + "/Data/Grenades";
        const string ConfigDir = Root + "/Data/Config";
        const string PrefabsDir = Root + "/Prefabs";
        public const string UnlitMaterialPath = Root + "/Art/Materials/SpriteUnlit.mat";
        public const string LoadoutPath = ConfigDir + "/StartingLoadout.asset";
        public const string JourneyLoadoutPath = ConfigDir + "/JourneyLoadout.asset";

        public sealed class Ammo
        {
            public AmmoType P9, P9Hollow, Rev357, Buck12, Dragon12, R545, R545Ap, Bolt;
        }

        public sealed class Weapons
        {
            public WeaponDefinition Pistol, Revolver, Pump, Smg, Rifle, BoltRifle;
        }

        public static void ConfigurePhysics()
        {
            var tagManager = new SerializedObject(AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/TagManager.asset")[0]);
            var layers = tagManager.FindProperty("layers");
            for (int i = 0; i < Layers.Names.Length; i++)
                layers.GetArrayElementAtIndex(Layers.Obstacles + i).stringValue = Layers.Names[i];
            tagManager.ApplyModifiedPropertiesWithoutUndo();

            var physics = new SerializedObject(AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/Physics2DSettings.asset")[0]);
            physics.FindProperty("m_QueriesStartInColliders").boolValue = false;
            physics.FindProperty("m_QueriesHitTriggers").boolValue = false;
            physics.FindProperty("m_Gravity").vector2Value = Vector2.zero;
            physics.ApplyModifiedPropertiesWithoutUndo();

            // Thrown grenades only bounce off obstacles; smoke is a vision blocker, never a physical one.
            for (int other = 0; other < 32; other++)
            {
                Physics2D.IgnoreLayerCollision(Layers.Thrown, other, other != Layers.Obstacles);
                Physics2D.IgnoreLayerCollision(Layers.Smoke, other, true);
            }
        }

        public static Material ShaderMaterial(string shader, string name)
        {
            string path = $"{Root}/Art/Materials/{name}.mat";
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (mat != null) return mat;
            var found = Shader.Find(shader) ?? throw new InvalidOperationException($"Shader {shader} not found");
            mat = new Material(found);
            AssetDatabase.CreateAsset(mat, path);
            return mat;
        }

        public static Material UnlitMaterial()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(UnlitMaterialPath));
            var mat = AssetDatabase.LoadAssetAtPath<Material>(UnlitMaterialPath);
            if (mat != null) return mat;
            mat = new Material(Shader.Find("Universal Render Pipeline/2D/Sprite-Unlit-Default"));
            AssetDatabase.CreateAsset(mat, UnlitMaterialPath);
            return mat;
        }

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

        public static Ammo CreateAmmo() => new Ammo
        {
            P9 = Asset<AmmoType>($"{AmmoDir}/Ammo_9mm.asset", a => Set(a, "9×18 обычн.", Caliber.Pistol9, 26, 1.5f, 0.5f, 1f, 0.12f)),
            P9Hollow = Asset<AmmoType>($"{AmmoDir}/Ammo_9mm_Expansive.asset", a => Set(a, "9×18 экспансив.", Caliber.Pistol9, 26, 0.5f, 0.3f, 1.5f, 0.08f, new Color(1f, 0.7f, 0.55f))),
            Rev357 = Asset<AmmoType>($"{AmmoDir}/Ammo_357.asset", a => Set(a, ".357 обычн.", Caliber.Revolver357, 58, 2.6f, 0.6f, 1.1f, 0.15f)),
            Buck12 = Asset<AmmoType>($"{AmmoDir}/Ammo_12_Buck.asset", a => Set(a, "12к картечь", Caliber.Gauge12, 14, 0.8f, 0.4f, 1f, 0.1f)),
            Dragon12 = Asset<AmmoType>($"{AmmoDir}/Ammo_12_Incendiary.asset", a =>
            {
                Set(a, "12к зажигат.", Caliber.Gauge12, 10, 0.6f, 0.3f, 1f, 0.1f, new Color(1f, 0.5f, 0.15f));
                a.incendiary = true;
                a.igniteSeconds = 3f;
            }),
            R545 = Asset<AmmoType>($"{AmmoDir}/Ammo_545.asset", a => Set(a, "5,45 обычн.", Caliber.Rifle545, 32, 3.5f, 0.65f, 1f, 0.15f)),
            R545Ap = Asset<AmmoType>($"{AmmoDir}/Ammo_545_AP.asset", a => Set(a, "5,45 бронебойн.", Caliber.Rifle545, 28, 6.5f, 0.75f, 0.9f, 0.2f, new Color(0.7f, 0.9f, 1f))),
            Bolt = Asset<AmmoType>($"{AmmoDir}/Ammo_762_Bolt.asset", a => Set(a, "7,62 винт.", Caliber.Bolt, 95, 6f, 0.8f, 1f, 0.2f)),
        };

        static void Set(AmmoType a, string name, Caliber cal, float damage, float pen, float retained, float flesh, float blunt, Color? tracer = null)
        {
            a.displayName = name;
            a.caliber = cal;
            a.damage = damage;
            a.penetration = pen;
            a.damageRetainedPerPenetration = retained;
            a.fleshMultiplier = flesh;
            a.bluntFraction = blunt;
            if (tracer.HasValue) a.tracerColor = tracer.Value;
        }

        public static Weapons CreateWeapons() => new Weapons
        {
            Pistol = Weapon("Weapon_Pistol_Yorsh", "Пистолет «Ёрш»", s =>
            {
                s.caliber = Caliber.Pistol9; s.fireModes = FireMode.Semi; s.roundsPerMinute = 380; s.magazineSize = 15;
                s.tacticalReloadSeconds = 1.6f; s.fastReloadSeconds = 1.1f;
                s.baseSpread = 2.2f; s.bloomPerShot = 1.4f; s.bloomMax = 7f; s.recoilKick = 1.5f; s.cameraShake = 0.08f;
                s.muzzleVelocity = 55; s.range = 24; s.noiseRadius = 20;
            }),
            Revolver = Weapon("Weapon_Revolver_Poloz", "Револьвер «Полоз»", s =>
            {
                s.caliber = Caliber.Revolver357; s.fireModes = FireMode.Semi; s.roundsPerMinute = 160; s.magazineSize = 6;
                s.singleRoundReload = true; s.perRoundSeconds = 0.45f;
                s.baseSpread = 1.6f; s.bloomPerShot = 3f; s.bloomMax = 8f; s.recoilKick = 3.5f; s.cameraShake = 0.16f;
                s.muzzleVelocity = 65; s.range = 28; s.noiseRadius = 26;
            }),
            Pump = Weapon("Weapon_Pump_Tundra", "Помповый дробовик «Тундра»", s =>
            {
                s.caliber = Caliber.Gauge12; s.fireModes = FireMode.Semi; s.roundsPerMinute = 70; s.magazineSize = 6;
                s.pelletsPerShot = 8; s.pelletSpread = 7f; s.singleRoundReload = true; s.perRoundSeconds = 0.5f;
                s.baseSpread = 1.5f; s.moveSpreadAdd = 2f; s.bloomPerShot = 2f; s.recoilKick = 5f; s.cameraShake = 0.22f;
                s.muzzleVelocity = 45; s.range = 13; s.noiseRadius = 30;
            }),
            Smg = Weapon("Weapon_SMG_Shmel", "Пистолет-пулемёт «Шмель»", s =>
            {
                s.caliber = Caliber.Pistol9; s.fireModes = FireMode.Semi | FireMode.Auto; s.roundsPerMinute = 850; s.magazineSize = 30;
                s.tacticalReloadSeconds = 2f; s.fastReloadSeconds = 1.4f;
                s.baseSpread = 3f; s.bloomPerShot = 0.7f; s.bloomMax = 9f; s.bloomRecoveryPerSecond = 12f;
                s.recoilKick = 1.2f; s.recoilRecoveryPerSecond = 14f; s.cameraShake = 0.06f;
                s.muzzleVelocity = 52; s.range = 22; s.noiseRadius = 20;
            }),
            Rifle = Weapon("Weapon_Rifle_Soyka", "Автомат «Сойка»", s =>
            {
                s.caliber = Caliber.Rifle545; s.fireModes = FireMode.Semi | FireMode.Burst | FireMode.Auto; s.burstCount = 3;
                s.roundsPerMinute = 650; s.magazineSize = 30; s.tacticalReloadSeconds = 2.3f; s.fastReloadSeconds = 1.6f;
                s.baseSpread = 1.8f; s.bloomPerShot = 0.9f; s.bloomMax = 8f; s.recoilKick = 1.6f; s.cameraShake = 0.1f;
                s.muzzleVelocity = 75; s.range = 32; s.noiseRadius = 28;
            }),
            BoltRifle = Weapon("Weapon_Bolt_Krechet", "Болтовая винтовка «Кречет»", s =>
            {
                s.caliber = Caliber.Bolt; s.fireModes = FireMode.Semi; s.roundsPerMinute = 45; s.magazineSize = 5;
                s.singleRoundReload = true; s.perRoundSeconds = 0.6f;
                s.baseSpread = 0.4f; s.aimSpreadMultiplier = 0.2f; s.moveSpreadAdd = 6f; s.sprintSpreadAdd = 14f;
                s.bloomPerShot = 4f; s.bloomMax = 8f; s.recoilKick = 4f; s.cameraShake = 0.2f;
                s.muzzleVelocity = 100; s.range = 45; s.noiseRadius = 34;
            }),
        };

        /// <summary>
        /// Recoil, flash and casing settings per weapon (re-applied on every setup; muzzle and port points are
        /// measured from the held sprites by <see cref="PawnContentSetup.MeasureHeldSprites"/>).
        /// </summary>
        public static void ApplyWeaponMotion(Weapons w)
        {
            Motion(w.Pistol, 0.05f, 8f, 0.75f, 1f, 1f, CasingKind.Brass, 0f, ReloadDrop.Magazine);
            Motion(w.Revolver, 0.07f, 14f, 0.95f, 1.1f, 1.1f, CasingKind.None, 0f, ReloadDrop.SpentCasings);
            Motion(w.Smg, 0.035f, 4f, 0.8f, 1.15f, 0.9f, CasingKind.Brass, 0f, ReloadDrop.Magazine);
            Motion(w.Rifle, 0.055f, 6f, 1.1f, 1.35f, 1f, CasingKind.Brass, 0f, ReloadDrop.Magazine);
            Motion(w.Pump, 0.09f, 15f, 1.3f, 0.95f, 1.6f, CasingKind.Shell, 0.28f, ReloadDrop.None);
            Motion(w.BoltRifle, 0.08f, 12f, 1.25f, 1.6f, 0.9f, CasingKind.Brass, 0.45f, ReloadDrop.None);
        }

        static void Motion(WeaponDefinition w, float back, float degrees, float flash, float length, float width,
            CasingKind casing, float casingDelay, ReloadDrop drop)
        {
            if (w == null) return;
            var m = w.motion ??= new WeaponMotion();
            m.kickBack = back; m.kickDegrees = degrees;
            m.flashSize = flash; m.flashLength = length; m.flashWidth = width;
            m.casing = casing; m.casingDelay = casingDelay; m.reloadDrop = drop;
            EditorUtility.SetDirty(w);
        }

        static WeaponDefinition Weapon(string file, string name, Action<WeaponStats> init) =>
            Asset<WeaponDefinition>($"{WeaponsDir}/{file}.asset", w => { w.displayName = name; init(w.stats); });

        public static GrenadeDefinition[] CreateGrenades() => new[]
        {
            Asset<GrenadeDefinition>($"{GrenadesDir}/Grenade_Frag.asset", g =>
            {
                g.displayName = "Осколочная"; g.kind = GrenadeKind.Frag; g.tint = new Color(0.45f, 0.52f, 0.35f);
                g.fuseSeconds = 2.4f; g.radius = 4f; g.damage = 140f; g.penetration = 1.5f; g.cameraShake = 0.6f; g.noiseRadius = 40f;
            }),
            Asset<GrenadeDefinition>($"{GrenadesDir}/Grenade_Molotov.asset", g =>
            {
                g.displayName = "Молотов"; g.kind = GrenadeKind.Incendiary; g.tint = new Color(0.55f, 0.75f, 0.5f);
                g.detonateOnImpact = true; g.fuseSeconds = 4f; g.bounciness = 0f; g.radius = 2.2f;
                g.areaSeconds = 8f; g.areaDamagePerSecond = 18f; g.igniteSeconds = 4f; g.cameraShake = 0.15f; g.noiseRadius = 15f;
            }),
            Asset<GrenadeDefinition>($"{GrenadesDir}/Grenade_Flash.asset", g =>
            {
                g.displayName = "Светошумовая"; g.kind = GrenadeKind.Flash; g.tint = new Color(0.85f, 0.85f, 0.8f);
                g.fuseSeconds = 1.6f; g.radius = 6f; g.stunSeconds = 4f; g.cameraShake = 0.3f; g.noiseRadius = 45f;
            }),
            Asset<GrenadeDefinition>($"{GrenadesDir}/Grenade_Smoke.asset", g =>
            {
                g.displayName = "Дымовая"; g.kind = GrenadeKind.Smoke; g.tint = new Color(0.55f, 0.58f, 0.62f);
                g.fuseSeconds = 1.8f; g.radius = 3.5f; g.areaSeconds = 18f; g.cameraShake = 0f; g.noiseRadius = 8f;
            }),
        };

        public static LoadoutConfig CreateLoadout(Ammo a, Weapons w, GrenadeDefinition[] g) =>
            Asset<LoadoutConfig>(LoadoutPath, l =>
            {
                l.weapons = new[] { w.Pistol, w.Pump, w.Rifle, w.BoltRifle };
                l.ammo = new[]
                {
                    new AmmoStack { type = a.P9, count = 90 }, new AmmoStack { type = a.P9Hollow, count = 45 },
                    new AmmoStack { type = a.Rev357, count = 36 },
                    new AmmoStack { type = a.Buck12, count = 32 }, new AmmoStack { type = a.Dragon12, count = 12 },
                    new AmmoStack { type = a.R545, count = 180 }, new AmmoStack { type = a.R545Ap, count = 60 },
                    new AmmoStack { type = a.Bolt, count = 30 },
                };
                l.grenades = new[]
                {
                    new GrenadeStack { type = g[0], count = 3 }, new GrenadeStack { type = g[1], count = 2 },
                    new GrenadeStack { type = g[2], count = 2 }, new GrenadeStack { type = g[3], count = 2 },
                };
            });

        /// <summary>
        /// The hero's kit on the journey: pistol and shotgun. The ammo list is the most carried of each calibre — only
        /// calibres of guns in hand are filled, so a found rifle starts from the rounds in its case.
        /// </summary>
        public static LoadoutConfig CreateJourneyLoadout(Ammo a, Weapons w, GrenadeDefinition[] g) =>
            Asset<LoadoutConfig>(JourneyLoadoutPath, l =>
            {
                l.weapons = new[] { w.Pistol, w.Pump, null, null };
                l.ammo = new[]
                {
                    new AmmoStack { type = a.P9, count = 90 }, new AmmoStack { type = a.Buck12, count = 32 },
                    new AmmoStack { type = a.Rev357, count = 36 }, new AmmoStack { type = a.R545, count = 180 },
                    new AmmoStack { type = a.Bolt, count = 30 },
                };
                l.grenades = new[] { new GrenadeStack { type = g[0], count = 2 }, new GrenadeStack { type = g[1], count = 2 } };
            });

        // ---------- prefabs ----------

        /// <summary>Blood/debris particle system (sprites from Tools/ArtSource/fx) on the scene's combat systems object.</summary>
        public static BloodFx AddBloodFx(GameObject systems, Material glow)
        {
            var fx = systems.AddComponent<BloodFx>();
            var so = new SerializedObject(fx);
            void Sprites(string field, params string[] names)
            {
                var arr = so.FindProperty(field);
                arr.arraySize = names.Length;
                for (int i = 0; i < names.Length; i++) arr.GetArrayElementAtIndex(i).objectReferenceValue = Sprite(names[i]);
            }
            Sprites("spatterSprites", "Fx/blood_spatter_a", "Fx/blood_spatter_b", "Fx/blood_spatter_c");
            Sprites("chipSprites", "Fx/chip_a", "Fx/chip_b", "Fx/chip_c");
            so.FindProperty("dripSprite").objectReferenceValue = Sprite("Fx/blood_drip");
            so.FindProperty("sparkSprite").objectReferenceValue = Sprite("Fx/spark");
            so.FindProperty("sparkMaterial").objectReferenceValue = glow;
            so.ApplyModifiedPropertiesWithoutUndo();
            return fx;
        }

        static Sprite Sprite(string name) =>
            AssetDatabase.LoadAssetAtPath<Sprite>($"{SpritesDir}/{name}.png") ?? throw new FileNotFoundException(name);

        static SpriteRenderer SpriteChild(Transform parent, string name, string sprite, int order, Material mat = null)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = Sprite(sprite);
            sr.sortingOrder = order;
            if (mat != null) sr.sharedMaterial = mat;
            return sr;
        }

        static GameObject Save(GameObject root, string name)
        {
            var prefab = PrefabUtility.SaveAsPrefabAsset(root, $"{PrefabsDir}/{name}.prefab");
            Object.DestroyImmediate(root);
            return prefab;
        }

        static void SetRef(Object target, string field, Object value)
        {
            var so = new SerializedObject(target);
            so.FindProperty(field).objectReferenceValue = value;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        static void SetSurface(Health health, float maxHp, float armor, float thickness, bool flesh)
        {
            var so = new SerializedObject(health);
            so.FindProperty("maxHealth").floatValue = maxHp;
            var s = so.FindProperty("surface");
            s.FindPropertyRelative("armorClass").floatValue = armor;
            s.FindPropertyRelative("thickness").floatValue = thickness;
            s.FindPropertyRelative("isFlesh").boolValue = flesh;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        public static void BuildPrefabs(Material unlit)
        {
            // Grenade
            var grenade = new GameObject("Grenade") { layer = Layers.Thrown };
            var rb = grenade.AddComponent<Rigidbody2D>();
            rb.gravityScale = 0f;
            rb.collisionDetectionMode = CollisionDetectionMode2D.Continuous;
            grenade.AddComponent<CircleCollider2D>().radius = 0.12f;
            var shadow = SpriteChild(grenade.transform, "Shadow", "fx_dot", SortingOrders.GroundDecal);
            shadow.color = new Color(0f, 0f, 0f, 0.3f);
            shadow.transform.localScale = Vector3.one * 1.2f;
            var visual = new GameObject("Visual").transform;
            visual.SetParent(grenade.transform, false);
            var body = SpriteChild(visual, "Body", "grenade", SortingOrders.Canopy + 3);
            var gp = grenade.AddComponent<GrenadeProjectile>();
            SetRef(gp, "visual", visual);
            SetRef(gp, "body", body);
            Save(grenade, "Grenade");

            // Fire area
            var fire = new GameObject("FireArea");
            var glowGo = new GameObject("Glow");
            glowGo.transform.SetParent(fire.transform, false);
            var glow = glowGo.AddComponent<Light2D>();
            glow.lightType = Light2D.LightType.Point;
            glow.color = new Color(1f, 0.6f, 0.25f);
            glow.pointLightOuterRadius = 4f;
            glow.pointLightInnerRadius = 0.3f;
            glow.falloffIntensity = 0.75f;
            glow.shadowsEnabled = true;
            glow.shadowSoftness = 0.5f;
            var fa = fire.AddComponent<FireArea>();
            SetRef(fa, "glow", glow);
            Save(fire, "FireArea");

            // Smoke cloud
            var smoke = new GameObject("SmokeCloud") { layer = Layers.Smoke };
            smoke.AddComponent<CircleCollider2D>().isTrigger = true;
            var puffs = new SpriteRenderer[7];
            for (int i = 0; i < puffs.Length; i++) puffs[i] = SpriteChild(smoke.transform, $"Puff{i}", "fx_dot", SortingOrders.Canopy + 2);
            var sc = smoke.AddComponent<SmokeCloud>();
            var scSo = new SerializedObject(sc);
            var arr = scSo.FindProperty("puffs");
            arr.arraySize = puffs.Length;
            for (int i = 0; i < puffs.Length; i++) arr.GetArrayElementAtIndex(i).objectReferenceValue = puffs[i];
            scSo.ApplyModifiedPropertiesWithoutUndo();
            Save(smoke, "SmokeCloud");

            Dummy("TrainingDummy", 150f, 0f, 1.2f, unlit);
            Dummy("ArmoredDummy", 200f, 3f, 2f, unlit);

            // Fence segment
            var fence = new GameObject("Fence") { layer = Layers.Obstacles };
            var fenceSprite = SpriteChild(fence.transform, "Sprite", "fence", SortingOrders.Walls);
            var box = fence.AddComponent<BoxCollider2D>();
            box.size = new Vector2(1f, 0.25f);
            LightingSetup.CastShadow(fenceSprite);
            SetSurface(fence.AddComponent<Health>(), 120f, 1f, 1f, false);
            SetRef(fence.AddComponent<Destructible>(), "sprite", fenceSprite);
            Save(fence, "Fence");

            // Pickups
            var rack = new GameObject("WeaponPickup");
            SpriteChild(rack.transform, "Sprite", "weapon_rack", SortingOrders.Walls);
            rack.AddComponent<WeaponPickup>();
            Save(rack, "WeaponPickup");

            var crate = new GameObject("SupplyCrate") { layer = Layers.Obstacles };
            SpriteChild(crate.transform, "Sprite", "supply_crate", SortingOrders.Walls);
            crate.AddComponent<BoxCollider2D>().size = new Vector2(0.75f, 0.75f);
            crate.AddComponent<StaticSurface>();
            crate.AddComponent<SupplyCrate>();
            Save(crate, "SupplyCrate");
        }

        static void Dummy(string name, float hp, float armor, float thickness, Material unlit)
        {
            var root = new GameObject(name) { layer = Layers.Enemies };
            root.AddComponent<CircleCollider2D>().radius = 0.35f;
            var pawn = PawnContentSetup.AttachPawn(root.transform, AssetDatabase.LoadAssetAtPath<SnowTD.Characters.PawnSpriteSet>(PawnContentSetup.SpriteSetPath),
                PawnContentSetup.DummyLook(armor > 0f));

            var bar = new GameObject("HealthBar").transform;
            bar.SetParent(root.transform, false);
            bar.localPosition = new Vector3(0f, 1.15f, 0f);
            var bg = SpriteChild(bar, "Bg", "fx_square", SortingOrders.Canopy + 6, unlit);
            bg.color = new Color(0.1f, 0.12f, 0.15f, 0.85f);
            bg.transform.localScale = new Vector3(3.2f, 0.4f, 1f);
            var pivot = new GameObject("FillPivot").transform;
            pivot.SetParent(bar, false);
            pivot.localPosition = new Vector3(-0.4f, 0f, 0f);
            var fill = SpriteChild(pivot, "Fill", "fx_square", SortingOrders.Canopy + 7, unlit);
            fill.color = new Color(0.78f, 0.27f, 0.23f, 1f);
            fill.transform.localPosition = new Vector3(0.4f, 0f, 0f);
            fill.transform.localScale = new Vector3(3.2f, 0.4f, 1f);

            SetSurface(root.AddComponent<Health>(), hp, armor, thickness, true);
            var dummy = root.AddComponent<TrainingDummy>();
            SetRef(dummy, "pawn", pawn);
            SetRef(dummy, "healthFill", pivot);
            Save(root, name);
        }
    }
}
