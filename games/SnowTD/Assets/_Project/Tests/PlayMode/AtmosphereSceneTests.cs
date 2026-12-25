using System.Collections;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Saves;
using SnowTD.World;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>
    /// Light and atmosphere on the real test map: the picture follows the hour, the blizzard covers everything, the
    /// campfire lives and goes out, lamps and shots glow, and none of it changes how far gameplay light reaches.
    /// </summary>
    public class AtmosphereSceneTests
    {
        DayNightController _clock;
        BaseCore _core;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(SceneNames.TestMap);
            yield return null;
            yield return null;
            _clock = DayNightController.Instance;
            _core = Object.FindFirstObjectByType<BaseCore>();
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            ZombieManager.Instance.DespawnAll();
            TestScene.RemoveAllies();
        }

        IEnumerator SkipTo(DayPhase phase)
        {
            for (int i = 0; i < 8 && _clock.Phase != phase; i++) _clock.SkipPhase();
            yield return null;
            yield return null;
        }

        static float Brightest(Material material) => material.color.maxColorComponent;

        [UnityTest]
        public IEnumerator Picture_FollowsTheHour()
        {
            Assert.IsTrue(Camera.main.GetUniversalAdditionalCameraData().renderPostProcessing, "the map camera grades and glows");
            var air = Object.FindFirstObjectByType<AtmosphereController>();
            Assert.IsNotNull(air, "the scene has an atmosphere");
            var profile = air.GetComponent<Volume>().profile;
            Assert.IsTrue(profile.TryGet(out Bloom bloom) && bloom.active, "glow");
            Assert.IsTrue(profile.TryGet(out ColorAdjustments colours) && colours.active, "grading");

            Assert.AreEqual(DayPhase.Morning, _clock.Phase);
            Vector2 view = Camera.main.transform.position;
            Assert.IsTrue(air.Sun.isActiveAndEnabled, "a low sun in the morning");
            Assert.Greater(air.Sun.intensity, 0.4f);
            Assert.Less(air.Sun.transform.position.x, view.x, "on the left of the view");
            Assert.Greater(air.Sun.transform.position.y, view.y, "above it");
            Assert.IsFalse(air.Sun.shadowsEnabled, "a light this wide would wake every shadow caster on the map");
            Assert.IsNull(air.Sun.GetComponent<LightSource>(), "only a look, turrets and zombies do not count it");
            float morning = colours.postExposure.value;

            yield return SkipTo(DayPhase.Night);
            Assert.IsFalse(air.Sun.isActiveAndEnabled, "no sun at night");
            Assert.Greater(colours.postExposure.value, morning + 0.2f, "the night is lifted so the snow stays readable");
            Assert.Greater(bloom.intensity.value, 0.4f, "and fires glow");
        }

        [UnityTest]
        public IEnumerator Blizzard_CoversPeopleAndRoofs_DarkAtNight()
        {
            var overlay = Object.FindFirstObjectByType<SnowOverlay>();
            Assert.IsNotNull(overlay, "the snow in front of the camera");
            Assert.AreEqual(0, overlay.FlakesDrawn, "calm");

            yield return SkipTo(DayPhase.Day);
            WeatherController.Instance.StartNow(60f);
            yield return null;
            yield return null;
            Assert.Greater(overlay.FlakesDrawn, 300, "thick snow");
            var layers = overlay.GetComponentsInChildren<Renderer>().Where(r => r.enabled).ToList();
            Assert.GreaterOrEqual(layers.Count, 3, "haze, far and near snow");
            foreach (var r in layers)
            {
                Assert.Greater(r.sortingOrder, SortingOrders.Roof, $"{r.name} in front of people and roofs");
                Assert.Less(r.sortingOrder, SortingOrders.ArenaEdge, $"{r.name} behind the edge of the night arena");
            }
            float noon = overlay.HazeColor.grayscale;
            Assert.Greater(noon, 0.8f, "white by day");

            yield return SkipTo(DayPhase.Night);
            Assert.Less(overlay.HazeColor.grayscale, 0.5f, "not a white sheet in the dark");
            Assert.Greater(overlay.HazeColor.a, 0.2f, "still a haze");

            WeatherController.Instance.Restore(new WeatherSave { warning = -1f, remaining = 0f, strength = 0f });
            yield return null;
            yield return null;
            Assert.AreEqual(0, overlay.FlakesDrawn, "calm again");
            Assert.AreEqual(0f, overlay.HazeColor.a, 1e-3f);
        }

        [UnityTest]
        public IEnumerator Campfire_Lives_AndLightsNoFartherThanBefore()
        {
            var fire = _core.GetComponentInChildren<CampfireFx>();
            Assert.IsNotNull(fire, "the camp fire has a living part");
            yield return new WaitForSeconds(1.5f);
            Assert.Greater(fire.Sparks.particleCount, 5, "sparks");
            Assert.Greater(fire.Smoke.particleCount, 2, "smoke");
            Assert.IsTrue(fire.Flame.enabled, "flame");
            Assert.Greater(Brightest(fire.Flame.sharedMaterial), 1f, "bright enough to glow");

            var source = _core.GetComponentInChildren<LightSource>();
            Vector2 at = source.transform.position;
            Assert.AreEqual(8.5f, source.Radius, 0.01f, "how far the ground counts as lit for turrets and zombies");
            Assert.Greater(source.LevelAt(at + Vector2.right * 8.3f), 0f);
            Assert.AreEqual(0f, source.LevelAt(at + Vector2.right * 8.7f));
        }

        [UnityTest]
        public IEnumerator Campfire_DoesNotBurnTheSnowByDay()
        {
            var light = _core.GetComponentInChildren<LightSource>().GetComponent<Light2D>();
            yield return SkipTo(DayPhase.Night);
            float night = light.intensity;
            yield return SkipTo(DayPhase.Day);
            for (int i = 0; i < 8 && _clock.Cycle.Phase01 < 0.5f; i++) { _clock.Cycle.Tick(_clock.Config.daySeconds * 0.1f); yield return null; }
            _clock.Paused = true;
            Time.timeScale = 20f;
            yield return new WaitForSeconds(40f);
            Time.timeScale = 1f;
            Assert.Greater(night, 0.9f, "bright in the dark");
            Assert.Less(light.intensity, night * 0.5f, "a glow in daylight, not a white circle on the snow");
        }

        [UnityTest]
        public IEnumerator BuiltCampfire_GoesDarkWithoutWood()
        {
            var prefab = BuildModeController.Instance.CatalogItem("Build_Campfire").prefab;
            var built = Object.Instantiate(prefab, _core.transform.position + new Vector3(4f, 0f, 0f), Quaternion.identity);
            yield return new WaitForSeconds(1f);
            var fire = built.GetComponentInChildren<CampfireFx>();
            Assert.IsNotNull(fire, "the small fire is alive too");
            var source = built.GetComponentInChildren<LightSource>();
            Assert.AreEqual(6.5f, source.Radius, 0.01f, "lights as far as before");
            Assert.IsTrue(fire.Flame.enabled);
            Assert.IsTrue(built.GetComponentsInChildren<Light2D>().Any(l => l.enabled));
            Assert.IsTrue(fire.Sparks.emission.enabled);

            var burner = built.GetComponent<FuelBurner>();
            burner.RestoreFuel(0f);
            yield return null;
            yield return null;
            yield return null;
            Assert.IsFalse(fire.Flame.enabled, "no wood, no flame");
            Assert.IsFalse(built.GetComponentsInChildren<Light2D>().Any(l => l.enabled), "no light of any kind");
            Assert.IsFalse(fire.Sparks.emission.enabled, "no new sparks");
            Assert.IsFalse(fire.Smoke.emission.enabled, "no new smoke");

            burner.RestoreFuel(5f);
            yield return null;
            yield return null;
            yield return null;
            Assert.IsTrue(fire.Flame.enabled, "lit again");
            Assert.IsTrue(fire.Sparks.emission.enabled);
        }

        [UnityTest]
        public IEnumerator LampBulb_GlowsOnlyWhileLit()
        {
            var lamp = LightField.All.First(l => l.name == "Light" && l.transform.parent.name.StartsWith("LampPost"));
            Assert.IsNotNull(lamp.LitSprite, "a bulb");
            yield return null;
            Assert.IsFalse(lamp.LitSprite.enabled, "dark by day");
            yield return SkipTo(DayPhase.Night);
            Assert.IsTrue(lamp.LitSprite.enabled, "lit at night");
            Assert.Greater(Brightest(lamp.LitSprite.sharedMaterial), 1f, "bright enough to glow");
        }

        [UnityTest]
        public IEnumerator PriedDoor_ThrowsNoShadow_UntilItShuts()
        {
            yield return SkipTo(DayPhase.Night);
            var prefab = BuildModeController.Instance.CatalogItem("Build_Door").prefab;
            var door = Object.Instantiate(prefab, _core.transform.position + new Vector3(4f, 0f, 0f), Quaternion.identity).GetComponent<Door>();
            var caster = door.GetComponentInChildren<ShadowCaster2D>(true);
            yield return new WaitForSeconds(2.5f); // the culling looks for new casters every two seconds
            Assert.IsTrue(caster.enabled, "a shut door by the fire throws a shadow");

            door.ForceOpen(1.5f);
            yield return new WaitForSeconds(0.5f);
            Assert.IsFalse(caster.enabled, "pried open, it lets the light through");
            yield return new WaitForSeconds(1.5f);
            Assert.IsTrue(caster.enabled, "shut again");
        }

        /// <summary>Brighter than white is what makes a blast glow, but its orange must not clip into lemon yellow.</summary>
        [UnityTest]
        public IEnumerator Blast_StaysOrange()
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a graphics device");
            yield return SkipTo(DayPhase.Night);
            Vector2 at = (Vector2)_core.transform.position + new Vector2(3f, 3f);
            FxPool.SpawnGlow(at, new Color(1f, 0.62f, 0.25f, 0.95f), 3f, 3f, 30f);
            yield return null;
            var cam = Camera.main;
            var rt = new RenderTexture(960, 540, 24);
            var shot = new Texture2D(rt.width, rt.height, TextureFormat.RGB24, false);
            cam.targetTexture = rt;
            var colour = Mean(cam, rt, shot, at);
            cam.targetTexture = null;
            rt.Release();
            Object.Destroy(shot);
            Assert.Greater(colour.r, 0.95f, $"bright: {colour}");
            Assert.That(colour.g / colour.r, Is.InRange(0.45f, 0.8f), $"orange, neither yellow nor red: {colour}");
        }

        /// <summary>
        /// The caster of a building must not darken the building: its picture is the same with the caster on and off.
        /// Both pictures are taken within one frame, so the flicker of the fire does not matter.
        /// </summary>
        [UnityTest]
        public IEnumerator ThingsByTheFire_DoNotLieInTheirOwnShadow()
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a graphics device");
            yield return SkipTo(DayPhase.Night);
            string[] ids = { "Build_Stockpile", "Build_Workbench", "Build_Generator", "Build_Sandbags", "Build_Door", "Build_TurretMG" };
            Vector2 fire = _core.transform.position;
            var things = ids.Select((id, i) =>
            {
                float turn = (i + 0.5f) / ids.Length * 2f * Mathf.PI;
                return Object.Instantiate(BuildModeController.Instance.CatalogItem(id).prefab, fire + 3f * new Vector2(Mathf.Cos(turn), Mathf.Sin(turn)), Quaternion.identity);
            }).ToList();
            yield return new WaitForSeconds(2.5f); // the culling looks for new casters every two seconds

            var cam = Camera.main;
            var rt = new RenderTexture(960, 540, 24);
            var shot = new Texture2D(rt.width, rt.height, TextureFormat.RGB24, false);
            cam.targetTexture = rt;
            var dark = new System.Collections.Generic.List<string>();
            for (int i = 0; i < things.Count; i++)
            {
                var caster = things[i].GetComponentInChildren<ShadowCaster2D>();
                Assert.IsTrue(caster.enabled, $"{ids[i]} by the fire throws a shadow");
                Vector2 middle = things[i].transform.position;
                float with = Brightness(cam, rt, shot, middle);
                caster.enabled = false;
                float without = Brightness(cam, rt, shot, middle);
                caster.enabled = true;
                Assert.Greater(without, 25f, $"{ids[i]} is lit at all");
                // A few per cent are fair: the snow between the legs of a turret lies in their shadow.
                if (with < without * 0.95f) dark.Add($"{ids[i]} {with:0.0} instead of {without:0.0}");
            }
            cam.targetTexture = null;
            rt.Release();
            Object.Destroy(shot);
            Assert.IsEmpty(dark, "in their own shadow: " + string.Join(", ", dark));
        }

        /// <summary>Mean brightness (0..255) of the middle of a thing, drawn right now.</summary>
        static float Brightness(Camera cam, RenderTexture rt, Texture2D shot, Vector2 middle) => Mean(cam, rt, shot, middle).grayscale * 255f;

        /// <summary>Mean colour of the middle of a thing, drawn right now.</summary>
        static Color Mean(Camera cam, RenderTexture rt, Texture2D shot, Vector2 middle)
        {
            cam.Render();
            RenderTexture.active = rt;
            shot.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
            RenderTexture.active = null;
            var half = new Vector2(0.18f, 0.12f);
            Vector2 a = cam.WorldToViewportPoint(middle - half), b = cam.WorldToViewportPoint(middle + half);
            var px = shot.GetPixels(Mathf.RoundToInt(a.x * rt.width), Mathf.RoundToInt(a.y * rt.height),
                Mathf.Max(1, Mathf.RoundToInt((b.x - a.x) * rt.width)), Mathf.Max(1, Mathf.RoundToInt((b.y - a.y) * rt.height)));
            return px.Aggregate(Color.clear, (sum, c) => sum + c) / px.Length;
        }

        [UnityTest]
        public IEnumerator ShotsAndBlasts_Glow_DustDoesNot()
        {
            var pool = FxPool.Instance;
            int Glowing() => pool.GetComponentsInChildren<SpriteRenderer>().Count(r => r.enabled && Brightest(r.sharedMaterial) > 1f);
            FxPool.SpawnGlow(_core.transform.position, new Color(1f, 0.6f, 0.25f), 0.5f, 1f, 30f);
            Assert.AreEqual(1, Glowing(), "a blast glows");
            for (int i = 0; i < 200; i++) FxPool.Spawn(_core.transform.position, Color.white, 0.5f, 1f, 30f);
            Assert.AreEqual(0, Glowing(), "a puff of dust that reuses its place does not");

            var player = Object.FindFirstObjectByType<PlayerController>();
            var flash = player.GetComponentsInChildren<SpriteRenderer>(true).First(r => r.name == "MuzzleFlash");
            Assert.Greater(Brightest(flash.sharedMaterial), 1f, "muzzle flash");

            var weapons = player.GetComponent<PlayerWeapons>();
            ProjectileSystem.Instance.Fire((Vector2)_core.transform.position + Vector2.up * 2f, Vector2.up, weapons.CurrentState.LoadedAmmo, 1f, 60f, 20f, player.gameObject);
            var tracer = ProjectileSystem.Instance.GetComponentsInChildren<LineRenderer>().First(l => l.enabled);
            Assert.Greater(Brightest(tracer.sharedMaterial), 1f, "tracer");
            yield return null;
        }
    }
}
