using System;
using System.IO;
using SnowTD.Characters;
using SnowTD.Core;
using SnowTD.World;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using Object = UnityEngine.Object;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Light and atmosphere content: the atmosphere config, the glowing, soft-dot and tree materials, the living campfire,
    /// chimney smoke, breath, lamp bulbs, the low sun, the wind in the trees and the snow in front of the camera.
    /// The config and materials are filled only when first created so Inspector edits survive re-runs.
    /// </summary>
    public static class AtmosphereContentSetup
    {
        const string SpritesDir = "Assets/_Project/Art/Sprites";
        const string MaterialsDir = "Assets/_Project/Art/Materials";
        const string UnlitShader = "Universal Render Pipeline/2D/Sprite-Unlit-Default";
        const string LitShader = "Universal Render Pipeline/2D/Sprite-Lit-Default";
        const string TreeShader = "SnowTD/Tree Sway";
        public const string ConfigPath = "Assets/_Project/Data/Config/AtmosphereConfig.asset";

        // Loaded on every access: building a scene unloads unused assets, so a kept reference would go stale.
        public static Material Glow => LoadMaterial("Glow");
        public static Material Flame => LoadMaterial("Flame");
        public static Material Sparks => LoadMaterial("Sparks");
        public static Material SoftLit => LoadMaterial("SoftLit");
        public static Material SoftUnlit => LoadMaterial("SoftUnlit");
        /// <summary>Crowns with needles.</summary>
        public static Material TreeSoft => LoadMaterial("TreeSoft");
        /// <summary>Bare trunks: there is little for the wind to push.</summary>
        public static Material TreeStiff => LoadMaterial("TreeStiff");

        static string MaterialPath(string name) => $"{MaterialsDir}/{name}.mat";

        static T Load<T>(string path) where T : Object =>
            AssetDatabase.LoadAssetAtPath<T>(path) ?? throw new FileNotFoundException($"{typeof(T).Name} not found at {path}");

        static Material LoadMaterial(string name) => Load<Material>(MaterialPath(name));

        static Sprite Sprite(string name) => Load<Sprite>($"{SpritesDir}/{name}.png");

        public static void CreateAssets()
        {
            if (AssetDatabase.LoadAssetAtPath<AtmosphereConfig>(ConfigPath) == null)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(ConfigPath));
                AssetDatabase.CreateAsset(ScriptableObject.CreateInstance<AtmosphereConfig>(), ConfigPath);
            }

            var soft = Load<Texture2D>($"{SpritesDir}/fx_soft.png");
            // Colours above 1 are meant: bloom picks them up.
            CreateMaterial("Glow", UnlitShader, new Color(1.9f, 1.55f, 1.2f));
            CreateMaterial("Flame", UnlitShader, new Color(1.5f, 0.95f, 0.75f));
            CreateMaterial("Sparks", UnlitShader, new Color(3.6f, 0.95f, 0.16f), soft);
            CreateMaterial("SoftLit", LitShader, Color.white, soft); // snow and smoke take the light of the place
            CreateMaterial("SoftUnlit", UnlitShader, Color.white, soft);
            CreateMaterial("TreeSoft", TreeShader, Color.white, give: 1f);
            CreateMaterial("TreeStiff", TreeShader, Color.white, give: 0.35f);
        }

        /// <summary><paramref name="give"/>: how far the wind bends it, for the tree shader only.</summary>
        static void CreateMaterial(string name, string shader, Color color, Texture2D texture = null, float? give = null)
        {
            string path = MaterialPath(name);
            if (AssetDatabase.LoadAssetAtPath<Material>(path) != null) return;
            Directory.CreateDirectory(MaterialsDir);
            var found = Shader.Find(shader) ?? throw new InvalidOperationException($"Shader {shader} not found");
            var mat = new Material(found);
            mat.SetColor("_Color", color);
            if (texture != null) mat.SetTexture("_MainTex", texture);
            if (give.HasValue) mat.SetFloat("_Give", give.Value);
            AssetDatabase.CreateAsset(mat, path);
        }

        /// <summary>
        /// Turns an empty child at the origin of a campfire into its light, flame, sparks and smoke.
        /// <paramref name="reach"/> is how far the ground counts as lit for the game, whatever the look does.
        /// </summary>
        public static LightSource LightCampfire(GameObject light, SpriteRenderer logs, float size, float strength, float reach)
        {
            var main = light.AddComponent<Light2D>();
            LightingSetup.Point(main, new Color(1f, 0.60f, 0.30f), 1.15f * strength, 10.5f * size, 0.4f, 0.55f);
            main.shadowIntensity = 0.7f;
            main.shadowSoftness = 0.6f;
            main.volumetricEnabled = true;
            main.volumeIntensity = 0.05f;

            var heart = ChildLight(light.transform, "Heart", new Color(1f, 0.72f, 0.40f), 0.45f * strength, 3.8f * size, 0.1f, 0.75f);
            heart.volumetricEnabled = true;
            heart.volumeIntensity = 0.1f;
            var far = ChildLight(light.transform, "Far", new Color(1f, 0.52f, 0.28f), 0.26f * strength, 17f * size, 1f, 0.65f);

            // The flame is drawn on the same canvas as the logs: the foot below lets it grow and lean from its base.
            var foot = Child(logs.transform, "FlameFoot", new Vector3(0f, -0.31f, 0f));
            var flame = Child(foot, "Flame", new Vector3(0f, 0.31f, 0f)).gameObject.AddComponent<SpriteRenderer>();
            flame.sprite = Sprite("campfire_flame");
            flame.sharedMaterial = Flame;
            flame.sortingOrder = logs.sortingOrder + 1;

            var sparks = BuildSparks(light.transform, size);
            var smoke = BuildSmoke(light.transform, size);

            var source = light.AddComponent<LightSource>();
            var so = new SerializedObject(source);
            so.FindProperty("gameplayStrength").floatValue = 1f;
            so.FindProperty("nightOnly").boolValue = false;
            so.FindProperty("requiresPower").boolValue = false;
            so.FindProperty("flicker").floatValue = 0.15f;
            so.FindProperty("gameplayRadius").floatValue = reach;
            so.FindProperty("daylightShare").floatValue = 0.25f;
            var companions = so.FindProperty("companions");
            companions.arraySize = 2;
            companions.GetArrayElementAtIndex(0).objectReferenceValue = heart;
            companions.GetArrayElementAtIndex(1).objectReferenceValue = far;
            so.FindProperty("litSprite").objectReferenceValue = flame;
            so.ApplyModifiedPropertiesWithoutUndo();

            SetRefs(light.AddComponent<CampfireFx>(), ("flame", flame), ("flameFoot", foot), ("sparks", sparks),
                ("smoke", smoke), ("heart", heart));
            return source;
        }

        static Transform Child(Transform parent, string name, Vector3 position)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = position;
            return go.transform;
        }

        static Light2D ChildLight(Transform parent, string name, Color color, float intensity, float outer, float inner, float falloff)
        {
            var light = Child(parent, name, new Vector3(0f, 0.1f, 0f)).gameObject.AddComponent<Light2D>();
            LightingSetup.Point(light, color, intensity, outer, inner, falloff, shadows: false);
            return light;
        }

        static ParticleSystem BuildSparks(Transform parent, float size)
        {
            var sparks = Particles(parent, "Sparks", Sparks, SortingOrders.Sparks, 19f, new Vector2(1.6f, 2.4f),
                new Vector2(0.077f, 0.143f) * size, new Vector2(0f, 0.2f), new Vector2(0.35f, 0.05f) * size,
                new Vector2(-0.3f, 0.3f) * size, new Vector2(1.2f, 1.7f) * size, 64);
            SizeOverLife(sparks, 1f, 0.45f);
            ColorOverLife(sparks, new Color(0.72f, 0.44f, 0.375f),
                new GradientAlphaKey(1f, 0f), new GradientAlphaKey(0.75f, 0.5f), new GradientAlphaKey(0.44f, 0.75f), new GradientAlphaKey(0f, 1f));
            var noise = sparks.noise;
            noise.enabled = true;
            noise.strength = 0.25f;
            noise.frequency = 0.8f;
            noise.scrollSpeed = 0.3f;
            return sparks;
        }

        static ParticleSystem BuildSmoke(Transform parent, float size)
        {
            var smoke = Particles(parent, "Smoke", SoftLit, SortingOrders.Smoke, 3.3f, new Vector2(4.2f, 4.8f),
                new Vector2(2.8f, 3.4f) * size, new Vector2(0f, 0.7f * size), new Vector2(0.3f, 0.05f) * size,
                new Vector2(-0.12f, 0.12f) * size, new Vector2(0.85f, 1.1f) * size, 32);
            SpreadAndFade(smoke, 0.26f);
            return smoke;
        }

        /// <summary>Smoke of a stove, rising from the transform it is put at; <see cref="HouseLife"/> feeds it.</summary>
        public static ParticleSystem ChimneySmoke()
        {
            var smoke = Particles(null, "ChimneySmoke", SoftLit, SortingOrders.Smoke, 3f, new Vector2(4.5f, 5.5f),
                new Vector2(1.5f, 2f), Vector2.zero, new Vector2(0.12f, 0.05f),
                new Vector2(-0.07f, 0.07f), new Vector2(0.6f, 0.8f), 32);
            SpreadAndFade(smoke, 0.17f);
            return smoke;
        }

        /// <summary>Gives a person's pawn steam from the mouth.</summary>
        public static void AddBreath(PawnRenderer pawn)
        {
            var steam = Particles(pawn.transform, "Breath", SoftLit, SortingOrders.Breath, 0f, new Vector2(1.2f, 1.7f),
                new Vector2(0.42f, 0.58f), Vector2.zero, Vector2.zero, new Vector2(-0.05f, 0.05f), new Vector2(0.06f, 0.16f), 48);
            SpreadAndFade(steam, 0.24f);
            SetRefs(steam.gameObject.AddComponent<Breath>(), ("pawn", pawn), ("steam", steam));
        }

        /// <summary>A puff grows from a share of its size to the whole and melts away.</summary>
        static void SpreadAndFade(ParticleSystem smoke, float from)
        {
            var main = smoke.main;
            main.startColor = new Color(0.92f, 0.93f, 0.97f, 0.3f); // CampfireFx.DriveSmoke repaints it in play
            SizeOverLife(smoke, from, 1f);
            ColorOverLife(smoke, Color.white,
                new GradientAlphaKey(0f, 0f), new GradientAlphaKey(1f, 0.1f), new GradientAlphaKey(0.42f, 0.75f), new GradientAlphaKey(0f, 1f));
        }

        /// <summary>A looping world-space emitter; pairs are (min, max) of a random value.</summary>
        static ParticleSystem Particles(Transform parent, string name, Material material, int order, float rate, Vector2 life,
            Vector2 startSize, Vector2 at, Vector2 box, Vector2 velocityX, Vector2 velocityY, int max)
        {
            var go = Child(parent, name, Vector3.zero).gameObject;
            var system = go.AddComponent<ParticleSystem>();
            var main = system.main;
            main.loop = true;
            main.playOnAwake = true;
            main.prewarm = false;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.scalingMode = ParticleSystemScalingMode.Local;
            main.startSpeed = 0f;
            main.startLifetime = new ParticleSystem.MinMaxCurve(life.x, life.y);
            main.startSize = new ParticleSystem.MinMaxCurve(startSize.x, startSize.y);
            main.maxParticles = max;

            var emission = system.emission;
            emission.rateOverTime = rate;
            var shape = system.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.position = at;
            shape.scale = box;

            // All three axes have to share one curve mode.
            var velocity = system.velocityOverLifetime;
            velocity.enabled = true;
            velocity.space = ParticleSystemSimulationSpace.World;
            velocity.x = new ParticleSystem.MinMaxCurve(velocityX.x, velocityX.y);
            velocity.y = new ParticleSystem.MinMaxCurve(velocityY.x, velocityY.y);
            velocity.z = new ParticleSystem.MinMaxCurve(0f, 0f);

            // Zero here: CampfireFx writes the wind in play, for chimneys and breath too.
            var force = system.forceOverLifetime;
            force.enabled = true;
            force.space = ParticleSystemSimulationSpace.World;
            force.x = new ParticleSystem.MinMaxCurve(0f);
            force.y = new ParticleSystem.MinMaxCurve(0f);
            force.z = new ParticleSystem.MinMaxCurve(0f);

            var renderer = go.GetComponent<ParticleSystemRenderer>();
            renderer.renderMode = ParticleSystemRenderMode.Billboard;
            renderer.sortMode = ParticleSystemSortMode.None;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            renderer.lightProbeUsage = LightProbeUsage.Off;
            renderer.maxParticleSize = 1f;
            renderer.sharedMaterial = material;
            renderer.sortingOrder = order;
            return system;
        }

        static void SizeOverLife(ParticleSystem system, float from, float to)
        {
            var size = system.sizeOverLifetime;
            size.enabled = true;
            size.size = new ParticleSystem.MinMaxCurve(1f, AnimationCurve.Linear(0f, from, 1f, to));
        }

        /// <summary>Turns from the material's own colour to <paramref name="end"/> halfway: a spark cools from yellow to red.</summary>
        static void ColorOverLife(ParticleSystem system, Color end, params GradientAlphaKey[] alpha)
        {
            var gradient = new Gradient();
            gradient.SetKeys(new[] { new GradientColorKey(Color.white, 0.4f), new GradientColorKey(end, 0.5f) }, alpha);
            var color = system.colorOverLifetime;
            color.enabled = true;
            color.color = gradient;
        }

        /// <summary>A glowing bulb on a lamp's drawing, shown only while its light is on.</summary>
        public static void AddBulb(LightSource lamp, Color color)
        {
            var bulb = Child(lamp.transform.parent, "Bulb", new Vector3(0.28f, 1.16f, 0f));
            bulb.localScale = new Vector3(0.42f, 0.26f, 1f);
            var sr = bulb.gameObject.AddComponent<SpriteRenderer>();
            sr.sprite = Sprite("fx_soft");
            sr.sharedMaterial = Glow;
            sr.color = color;
            sr.sortingOrder = SortingOrders.Walls + 1;
            SetRefs(lamp, ("litSprite", sr));
        }

        /// <summary>Adds the graded picture, the low sun, the wind and the snow in front of the camera to the open map scene.</summary>
        public static void BuildScene(Camera cam)
        {
            var data = cam.GetUniversalAdditionalCameraData();
            data.renderPostProcessing = true;
            data.dithering = true; // soft gradients on snow would band otherwise

            var air = new GameObject("Atmosphere");
            air.AddComponent<Volume>().isGlobal = true;
            var sun = Child(air.transform, "LowSun", Vector3.zero).gameObject.AddComponent<Light2D>();
            // No shadows: a light this wide would wake every shadow caster on the map.
            LightingSetup.Point(sun, Color.white, 0f, 34f, 2f, 0.4f, shadows: false);
            SetRefs(air.AddComponent<AtmosphereController>(), ("config", Load<AtmosphereConfig>(ConfigPath)), ("sun", sun));

            new GameObject("ForestWind").AddComponent<ForestWind>();
            SetRefs(new GameObject("SnowOverlay").AddComponent<SnowOverlay>(), ("hazeSprite", Sprite("fx_square")),
                ("unlit", Load<Material>(CombatContentSetup.UnlitMaterialPath)), ("litSnow", SoftLit), ("paleSnow", SoftUnlit));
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
