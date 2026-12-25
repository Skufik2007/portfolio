using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Saves;
using SnowTD.Waves;
using SnowTD.World;
using UnityEngine;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>
    /// Not a check: one small camp at every hour, in blizzards and in a night fight, and two houses of which one is lived
    /// in, without the HUD, into TestResults/atmosphere-shots; notes.txt holds the brightness of each picture and the cost
    /// of drawing it. Run explicitly: -testFilter SnowTD.Tests.AtmosphereShots
    /// </summary>
    [Explicit("Takes screenshots, run on request")]
    public class AtmosphereShots
    {
        const int Width = 1920, Height = 1080;
        static readonly string Dir = Path.Combine(Application.dataPath, "..", "TestResults", "atmosphere-shots");
        static readonly Vector2Int Site = new Vector2Int(-38, 1); // a farmstead spot with houses and trees in the frame

        readonly List<string> _notes = new List<string>();

        [SetUp]
        public void SetUp() { Directory.CreateDirectory(Dir); NewJourney.Reset(); }

        [TearDown]
        public void TearDown()
        {
            Time.timeScale = 1f;
            NewJourney.Reset();
            File.WriteAllLines(Path.Combine(Dir, "notes.txt"), _notes);
        }

        // ---------- capture ----------

        IEnumerator Shoot(string name)
        {
            var cam = Camera.main;
            var rt = new RenderTexture(Width, Height, 24);
            rt.Create();
            cam.targetTexture = rt;
            for (int i = 0; i < 5; i++) yield return null;
            RenderTexture.active = rt;
            var tex = new Texture2D(Width, Height, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, Width, Height), 0, 0);
            tex.Apply();
            RenderTexture.active = null;
            var px = tex.GetPixels32();
            double sum = 0;
            int white = 0;
            foreach (var p in px)
            {
                sum += 0.2126 * p.r + 0.7152 * p.g + 0.0722 * p.b;
                if (p.r > 250 && p.g > 250 && p.b > 250) white++;
            }
            _notes.Add($"{name}: mean brightness {sum / px.Length:0.0} of 255, burnt out {100.0 * white / px.Length:0.00}%");
            File.WriteAllBytes(Path.Combine(Dir, name + ".png"), tex.EncodeToPNG());
            cam.targetTexture = null;
            Object.Destroy(tex);
            rt.Release();
        }

        /// <summary>A picture of a moment when somebody's muzzle flash shows.</summary>
        IEnumerator ShootOnFire(string name)
        {
            yield return Real(0.5f);
            float end = Time.realtimeSinceStartup + 3f;
            while (Time.realtimeSinceStartup < end && !Object.FindObjectsByType<PawnRenderer>(FindObjectsSortMode.None).Any(p => p.FlashVisible)) yield return null;
            Time.timeScale = 0f;
            yield return Shoot(name);
            Time.timeScale = 1f;
        }

        /// <summary>Time of one camera render with the GPU made to finish it.</summary>
        IEnumerator Clock(string name)
        {
            var cam = Camera.main;
            var rt = new RenderTexture(Width, Height, 24);
            rt.Create();
            cam.targetTexture = rt;
            cam.enabled = false; // only the renders timed here
            var one = new Texture2D(1, 1, TextureFormat.RGB24, false);
            var times = new List<double>();
            for (int i = 0; i < 260; i++)
            {
                yield return null;
                double t = Time.realtimeSinceStartupAsDouble;
                cam.Render();
                RenderTexture.active = rt;
                one.ReadPixels(new Rect(Width / 2, Height / 2, 1, 1), 0, 0);
                RenderTexture.active = null;
                if (i >= 60) times.Add((Time.realtimeSinceStartupAsDouble - t) * 1000.0);
            }
            times.Sort();
            _notes.Add($"{name}: one camera render, finished on the GPU, median {times[times.Count / 2]:0.00} ms, 95% {times[(int)(times.Count * 0.95)]:0.00} ms");
            cam.targetTexture = null;
            cam.enabled = true;
            Object.Destroy(one);
            rt.Release();
        }

        /// <summary>The cost of a picture with the light and atmosphere on it and with them taken off, in turns.</summary>
        IEnumerator ClockBoth(string name)
        {
            yield return Clock(name);
            Dress(false);
            yield return Clock(name + ", bare");
            Dress(true);
            yield return Clock(name + ", again");
        }

        /// <summary>Grading and glow, the low sun, the wind, the living part of fires and houses, breath and the snow in front of the camera.</summary>
        static void Dress(bool on)
        {
            foreach (var wind in Object.FindObjectsByType<ForestWind>(FindObjectsInactive.Include, FindObjectsSortMode.None)) wind.gameObject.SetActive(on);
            foreach (var breath in Object.FindObjectsByType<Breath>(FindObjectsInactive.Include, FindObjectsSortMode.None)) breath.gameObject.SetActive(on);
            foreach (var house in Object.FindObjectsByType<HouseLife>(FindObjectsInactive.Include, FindObjectsSortMode.None))
            {
                house.enabled = on;
                foreach (var part in house.GetComponentsInChildren<ParticleSystem>(true)) part.gameObject.SetActive(on);
                foreach (var part in house.GetComponentsInChildren<Light2D>(true)) part.gameObject.SetActive(on);
            }
            Camera.main.GetUniversalAdditionalCameraData().renderPostProcessing = on;
            foreach (var air in Object.FindObjectsByType<AtmosphereController>(FindObjectsInactive.Include, FindObjectsSortMode.None)) air.gameObject.SetActive(on);
            foreach (var snow in Object.FindObjectsByType<SnowOverlay>(FindObjectsInactive.Include, FindObjectsSortMode.None)) snow.gameObject.SetActive(on);
            foreach (var fire in Object.FindObjectsByType<CampfireFx>(FindObjectsInactive.Include, FindObjectsSortMode.None))
                foreach (Transform part in fire.transform) part.gameObject.SetActive(on);
        }

        // ---------- the scene ----------

        static IEnumerator Real(float seconds)
        {
            float end = Time.realtimeSinceStartup + seconds;
            while (Time.realtimeSinceStartup < end) yield return null;
        }

        static IEnumerator Load()
        {
            Time.timeScale = 1f;
            SceneManager.LoadScene(SceneNames.Forest);
            for (int i = 0; i < 4; i++) yield return null;
            yield return Real(1.5f);
        }

        static void Stand(Component who, Vector2 at)
        {
            var body = who.GetComponent<Rigidbody2D>();
            if (body != null) body.position = at;
            who.transform.position = at;
        }

        /// <summary>A fire, a storehouse, a workbench, two guns and a piece of wall.</summary>
        static IEnumerator Camp()
        {
            var build = BuildModeController.Instance;
            Vector2 at = (Vector2)Site + new Vector2(0.5f, 0.5f);
            Stand(Object.FindFirstObjectByType<PlayerController>(), at + new Vector2(-1.4f, -2.1f));
            var places = new[] { new Vector2(1.5f, -2.0f), new Vector2(-2.6f, -0.4f), new Vector2(2.6f, -1.2f), new Vector2(0.2f, -2.9f) };
            int k = 0;
            foreach (var a in Ally.All) if (k < places.Length) Stand(a, at + places[k++]);
            Physics2D.SyncTransforms();
            yield return null;
            Assert.IsTrue(build.BuildNow(build.CatalogItem("Build_CampCore"), Site), "camp");
            yield return null;
            yield return null;
            void Put(string item, int x, int y) => build.BuildNow(build.CatalogItem(item), Site + new Vector2Int(x, y));
            Put("Build_Stockpile", 2, 0);
            Put("Build_Workbench", -4, 1);
            Put("Build_TurretMG", -3, 3);
            Put("Build_TurretMG", 3, 3);
            foreach (int x in new[] { -4, -3, -2, 2, 3, 4 }) Put("Build_WallWood", x, 4);
            foreach (int y in new[] { 3, 2 }) { Put("Build_WallWood", -4, y); Put("Build_WallWood", 4, y); }
            yield return null;
            Calm();
            var cam = Camera.main;
            if (cam.GetComponent<CameraRig>() is CameraRig rig) rig.enabled = false;
            cam.transform.SetPositionAndRotation(new Vector3(at.x, at.y + 0.6f, cam.transform.position.z), Quaternion.identity);
            cam.orthographicSize = 7.5f;
        }

        static void Calm()
        {
            WeatherController.Instance.Restore(new WeatherSave { warning = -1f, remaining = 0f, strength = 0f });
            ZombieManager.Instance.DespawnAll();
        }

        /// <summary>Moves the clock to a share of a phase and lets the light and the smoke settle. No wave comes meanwhile.</summary>
        static IEnumerator Hour(DayPhase phase, float share)
        {
            foreach (var waves in Object.FindObjectsByType<WaveDirector>(FindObjectsSortMode.None)) waves.enabled = false;
            var clock = DayNightController.Instance;
            clock.Paused = true;
            for (int i = 0; i < 8 && clock.Phase != phase; i++) { clock.SkipPhase(); yield return null; }
            clock.Cycle.Tick(share * clock.Cycle.PhaseDuration);
            Time.timeScale = 10f;
            yield return Real(3f);
            Time.timeScale = 1f;
            yield return Real(1.5f);
            Calm();
        }

        [UnityTest, Timeout(900000)]
        public IEnumerator Record()
        {
            yield return Load();
            Time.timeScale = 0f;
            yield return Shoot("morning_first_minute");

            yield return Load();
            yield return Camp();
            yield return Hour(DayPhase.Morning, 0f);
            Time.timeScale = 0f;
            yield return Shoot("morning");
            yield return Hour(DayPhase.Day, 0.45f);
            Time.timeScale = 0f;
            yield return Shoot("noon");
            yield return ClockBoth("noon");
            Time.timeScale = 1f;
            WeatherController.Instance.StartNow(120f);
            yield return Real(2f);
            Time.timeScale = 0f;
            yield return Shoot("blizzard_day");
            yield return Hour(DayPhase.Evening, 0.25f);
            Time.timeScale = 0f;
            yield return Shoot("evening");
            yield return Hour(DayPhase.Night, 0f);
            Time.timeScale = 0f;
            yield return Shoot("night");
            yield return ClockBoth("night");
            Time.timeScale = 1f;
            WeatherController.Instance.StartNow(120f);
            yield return Real(2f);
            Time.timeScale = 0f;
            yield return Shoot("blizzard_night");
            yield return ClockBoth("blizzard_night");

            Time.timeScale = 1f;
            Calm();
            var walker = Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Ходок");
            Vector2 fire = (Vector2)Site + new Vector2(0.5f, 0.5f);
            for (int i = 0; i < 14; i++) ZombieManager.Instance.Spawn(walker, fire + new Vector2(-6f + i, i % 2 == 0 ? 8f : 9.2f));
            for (int shot = 1; shot <= 3; shot++) yield return ShootOnFire("fight_" + shot);
            // From the sides: a gun aimed up the screen is hidden behind its owner together with its flash.
            Calm();
            for (int i = 0; i < 12; i++) ZombieManager.Instance.Spawn(walker, fire + new Vector2(i % 2 == 0 ? -9f : 9f, -4f + 0.6f * i));
            for (int shot = 1; shot <= 3; shot++) yield return ShootOnFire("fight_side_" + shot);

            Calm();
            yield return Real(1f);
            var frag = Resources.FindObjectsOfTypeAll<GrenadeDefinition>().First(d => d.kind == GrenadeKind.Frag);
            GrenadeEffects.Detonate(frag, fire + new Vector2(-6f, -3f), Object.FindFirstObjectByType<PlayerController>().gameObject);
            yield return new WaitForSeconds(0.04f);
            Time.timeScale = 0f;
            yield return Shoot("blast");
        }

        /// <summary>Two neighbouring houses, an ally in one of them, by day, at night and in a blizzard; then the hero at home.</summary>
        [UnityTest, Timeout(900000)]
        public IEnumerator RecordHouses()
        {
            yield return Load();
            Object.FindFirstObjectByType<DayPackSpawner>().enabled = false;
            var rescue = Object.FindFirstObjectByType<SurvivorRescue>();
            rescue.enabled = false; // nobody else moves in
            var hero = Object.FindFirstObjectByType<PlayerController>();
            Vector2 outside = hero.transform.position;
            var homes = rescue.HouseSpots;
            Vector2 lived = homes[0], empty = homes[1];
            foreach (var a in homes)
                foreach (var b in homes)
                    if (a != b && (a - b).sqrMagnitude < (lived - empty).sqrMagnitude) { lived = a; empty = b; }
            var tenant = Ally.All[0];
            Stand(tenant, lived);
            tenant.Command(AllyOrder.Hold, lived);
            var cam = Camera.main;
            cam.GetComponent<CameraRig>().enabled = false;
            Vector2 middle = (lived + empty) / 2f + Vector2.up * 1.5f;
            cam.transform.position = new Vector3(middle.x, middle.y, cam.transform.position.z);
            cam.orthographicSize = 7.5f;
            _notes.Add($"lived in {lived}, empty {empty}");

            yield return Hour(DayPhase.Day, 0.45f);
            yield return Shoot("houses_day");
            yield return Film("film_day", 72);
            WeatherController.Instance.StartNow(120f);
            yield return Real(4f);
            yield return Shoot("houses_blizzard");
            Calm();
            yield return Hour(DayPhase.Evening, 0.5f);
            yield return Shoot("houses_evening");
            yield return Hour(DayPhase.Night, 0f);
            yield return Shoot("houses_night");
            yield return Film("film_night", 72);
            yield return ClockBoth("houses_night");
            WeatherController.Instance.StartNow(120f);
            yield return Real(4f);
            yield return Shoot("houses_blizzard_night");
            Calm();

            Stand(tenant, outside);
            tenant.Command(AllyOrder.Hold, outside);
            Stand(hero, lived);
            yield return Real(16f);
            yield return Shoot("hero_home_night");
        }

        /// <summary>The hero and two allies close up: breath, the light snow and the trees behind them.</summary>
        [UnityTest, Timeout(900000)]
        public IEnumerator RecordBreath()
        {
            yield return Load();
            var hero = Object.FindFirstObjectByType<PlayerController>();
            yield return Hour(DayPhase.Day, 0.45f);
            var cam = Camera.main;
            cam.GetComponent<CameraRig>().enabled = false;
            cam.transform.position = new Vector3(hero.transform.position.x, hero.transform.position.y + 1f, cam.transform.position.z);
            cam.orthographicSize = 7.5f;
            for (int i = 0; i < 6; i++)
            {
                yield return Real(0.45f);
                yield return Shoot("breath_" + i);
            }
            yield return Hour(DayPhase.Night, 0f);
            for (int i = 6; i < 9; i++)
            {
                yield return Real(0.45f);
                yield return Shoot("breath_" + i);
            }
        }

        /// <summary>Small frames, 12 a second, for a moving picture.</summary>
        IEnumerator Film(string name, int frames)
        {
            string dir = Path.Combine(Dir, name);
            Directory.CreateDirectory(dir);
            const int width = 960, height = 540;
            var cam = Camera.main;
            var rt = new RenderTexture(width, height, 24);
            rt.Create();
            cam.targetTexture = rt;
            var tex = new Texture2D(width, height, TextureFormat.RGB24, false);
            Time.captureFramerate = 12;
            for (int i = 0; i < frames; i++)
            {
                yield return null; // the camera has drawn the last frame; the end of a frame is never reported in batch mode
                RenderTexture.active = rt;
                tex.ReadPixels(new Rect(0, 0, width, height), 0, 0);
                RenderTexture.active = null;
                File.WriteAllBytes(Path.Combine(dir, $"{i:000}.png"), tex.EncodeToPNG());
            }
            Time.captureFramerate = 0;
            cam.targetTexture = null;
            Object.Destroy(tex);
            rt.Release();
        }
    }
}
