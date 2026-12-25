using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Waves;
using SnowTD.World;
using UnityEngine;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Day/night loop on the real test map: darkness and lights, night waves, defeat and victory.</summary>
    public class DayNightTests
    {
        static readonly string ScreenshotDir = Path.Combine(Application.dataPath, "..", "TestResults", "screens");

        DayNightController _clock;
        readonly List<string> _notices = new List<string>();

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(SceneNames.TestMap);
            yield return null;
            yield return null;
            _clock = DayNightController.Instance;
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            ZombieManager.Instance.DespawnAll();
            TestScene.RemoveAllies();
            _notices.Clear();
            Notifications.Posted += OnNotice;
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Notifications.Posted -= OnNotice;
            Time.timeScale = 1f;
            yield return null;
        }

        void OnNotice(string text, NoticeKind kind) => _notices.Add(text);

        IEnumerator SkipTo(DayPhase phase)
        {
            for (int i = 0; i < 8 && _clock.Phase != phase; i++) _clock.SkipPhase();
            yield return null;
        }

        [UnityTest]
        public IEnumerator Night_DarkensWorld_LightsTurnOn()
        {
            Assert.AreEqual(DayPhase.Morning, _clock.Phase);
            yield return SkipTo(DayPhase.Night);
            yield return new WaitForSeconds(0.5f);

            var global = Object.FindObjectsByType<Light2D>(FindObjectsSortMode.None).First(l => l.lightType == Light2D.LightType.Global);
            Assert.Less(global.intensity, 0.2f, "night should be dark");
            Assert.IsTrue(LightField.All.Any(l => l.name == "Light" && l.IsOn), "lamp posts should switch on at night");
            Assert.IsTrue(Object.FindFirstObjectByType<Flashlight>().GetComponent<LightSource>().IsOn, "the flashlight comes on in the dark");

            Vector2 core = Object.FindFirstObjectByType<BaseCore>().transform.position;
            Assert.IsTrue(LightField.IsLit(core + Vector2.right), "the campfire lights the base");
            Assert.IsFalse(LightField.IsLit(new Vector2(-28.5f, 28.5f)), "the far forest is dark");
            Capture("night_base");
        }

        [UnityTest]
        public IEnumerator Nightfall_DirectorAnnouncesAndSendsWaves()
        {
            yield return SkipTo(DayPhase.Night);
            var director = WaveDirector.Instance;
            Assert.IsNotNull(director.CurrentPlan);
            Assert.GreaterOrEqual(director.WavesTotal, 3);

            Time.timeScale = 8f;
            float end = Time.realtimeSinceStartup + 25f;
            while (Time.realtimeSinceStartup < end && director.WavesArrived == 0) yield return null;
            yield return new WaitForSeconds(director.Config.arrivalSeconds + 0.5f);
            Time.timeScale = 1f;

            Assert.GreaterOrEqual(director.WavesArrived, 1, "the first wave should arrive");
            Assert.Greater(ZombieManager.Instance.AliveCount, 0);
            Assert.IsTrue(_notices.Any(n => n.Contains(" — ") && n.Contains("групп")), "the wave should be announced with its direction");
            Capture("night_wave");
        }

        [UnityTest]
        public IEnumerator CoreDestroyed_EndsInDefeat()
        {
            var core = Object.FindFirstObjectByType<BaseCore>().GetComponent<Health>();
            core.TakeDamage(new DamageInfo(core.Max * 2f, DamageKind.Melee, core.transform.position, Vector2.zero, null));
            yield return null;
            Assert.AreEqual(SessionResult.Defeat, GameSession.Instance.Result);
            Assert.AreEqual(0f, Time.timeScale);
        }

        [UnityTest]
        public IEnumerator LastNightSurvived_LocationVictory()
        {
            int days = _clock.Cycle.TotalDays;
            for (int i = 0; i < days * 4 && GameSession.Instance.Result == SessionResult.Playing; i++) _clock.SkipPhase();
            yield return null;
            Assert.IsTrue(_clock.Cycle.LocationComplete);
            Assert.AreEqual(SessionResult.Victory, GameSession.Instance.Result);
        }

        static void Capture(string name)
        {
            var cam = Camera.main;
            var rt = new RenderTexture(1280, 720, 24);
            var previous = cam.targetTexture;
            cam.targetTexture = rt;
            cam.Render();
            RenderTexture.active = rt;
            var tex = new Texture2D(rt.width, rt.height, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
            tex.Apply();
            cam.targetTexture = previous;
            RenderTexture.active = null;
            Directory.CreateDirectory(ScreenshotDir);
            File.WriteAllBytes(Path.Combine(ScreenshotDir, name + ".png"), tex.EncodeToPNG());
            Object.Destroy(tex);
            rt.Release();
        }
    }
}
