using System.Collections;
using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Characters;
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
    /// The village on the real forest map: a house smokes and shines only while someone is in it, and it does not snow
    /// into a room that shows.
    /// </summary>
    public class HouseLifeTests
    {
        PlayerController _hero;
        Ally _ally;
        SurvivorRescue _rescue;
        HouseLife[] _houses;
        HouseLife _house;
        Vector2 _room, _far;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            NewJourney.Reset();
            SceneManager.LoadScene(SceneNames.Forest);
            yield return null;
            yield return null;
            // Only the test decides who is in a house: no roaming packs, no waves, no calls for help.
            foreach (var packs in Object.FindObjectsByType<DayPackSpawner>(FindObjectsSortMode.None)) packs.enabled = false;
            foreach (var waves in Object.FindObjectsByType<WaveDirector>(FindObjectsSortMode.None)) waves.enabled = false;
            ZombieManager.Instance.DespawnAll();
            _rescue = Object.FindFirstObjectByType<SurvivorRescue>();
            _rescue.enabled = false;
            DayNightController.Instance.Paused = true;

            _hero = Object.FindFirstObjectByType<PlayerController>();
            _ally = Ally.All[0];
            _far = _hero.transform.position;
            _houses = Object.FindObjectsByType<HouseLife>(FindObjectsSortMode.None);
            _room = _rescue.HouseSpots[0];
            _house = _houses.First(h => Roof.Contains(h.House, _room));
            // Particles off screen do not move, so the camera watches the house.
            var cam = Camera.main;
            cam.GetComponent<CameraRig>().enabled = false;
            cam.transform.position = new Vector3(_house.House.center.x, _house.House.center.y, cam.transform.position.z);
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Time.timeScale = 1f;
            Weather.Reset();
            NewJourney.Reset();
            InputFocus.Clear();
            yield return null;
        }

        static IEnumerator Pass(float seconds)
        {
            Time.timeScale = 6f;
            yield return new WaitForSeconds(seconds);
            Time.timeScale = 1f;
            yield return null;
        }

        /// <summary>The middle of a phase, with the light already settled.</summary>
        static IEnumerator Hour(DayPhase phase)
        {
            var clock = DayNightController.Instance;
            for (int i = 0; i < 8 && clock.Phase != phase; i++) clock.SkipPhase();
            clock.Cycle.Tick(0.5f * clock.Cycle.PhaseDuration);
            yield return Pass(20f);
        }

        static void Put(Component who, Vector2 at)
        {
            who.GetComponent<Rigidbody2D>().position = at;
            who.transform.position = at;
        }

        void SendAlly(Vector2 at)
        {
            Put(_ally, at);
            _ally.Command(AllyOrder.Hold, at);
        }

        static bool Smokes(HouseLife house) => house.GetComponentsInChildren<ParticleSystem>().Any(p => p.emission.enabled);
        static int Puffs(HouseLife house) => house.GetComponentsInChildren<ParticleSystem>().Sum(p => p.particleCount);
        static List<Light2D> Lit(HouseLife house) => house.GetComponentsInChildren<Light2D>().Where(l => l.enabled && l.intensity > 0f).ToList();

        void AssertOthersAreEmpty(string when)
        {
            foreach (var other in _houses.Where(h => h != _house))
            {
                Assert.IsFalse(Smokes(other), $"{other.name} is empty, no smoke {when}");
                Assert.IsEmpty(Lit(other), $"{other.name} is empty, no light {when}");
            }
        }

        [UnityTest]
        public IEnumerator EmptyVillage_IsDarkAndCold()
        {
            Assert.GreaterOrEqual(_houses.Length, 18, "every roofed house can come to life");
            Assert.AreEqual(Roof.All.Count, _houses.Length);
            yield return Hour(DayPhase.Day);
            Assert.IsFalse(Smokes(_house), "no smoke by day");
            AssertOthersAreEmpty("by day");
            yield return Hour(DayPhase.Night);
            Assert.IsFalse(Smokes(_house), "no smoke at night");
            Assert.IsEmpty(Lit(_house), "no light at night");
            AssertOthersAreEmpty("at night");
        }

        [UnityTest]
        public IEnumerator AllyInside_SmokeFromTheChimney_WindowsInTheDark_UntilHeLeaves()
        {
            yield return Hour(DayPhase.Day);
            for (int visit = 0; visit < 2; visit++)
            {
                SendAlly(_room);
                yield return Pass(Hearth.SettleSeconds * 0.6f);
                Assert.IsTrue(_house.SomeoneInside);
                Assert.IsFalse(Smokes(_house), "a stove is not lit at the door, and short visits do not add up");
                SendAlly(_far);
                yield return Pass(0.5f);
                Assert.IsFalse(_house.SomeoneInside);
            }
            SendAlly(_room);
            yield return Pass(17f);
            Assert.IsTrue(Smokes(_house), "smoke");
            Assert.Greater(Puffs(_house), 5);
            var smoke = _house.GetComponentInChildren<ParticleSystemRenderer>();
            Assert.Greater(smoke.sortingOrder, SortingOrders.Roof, "over the roof");
            Assert.IsEmpty(Lit(_house), "nobody lights a lamp at noon");
            AssertOthersAreEmpty("while the next one is lived in");

            yield return Hour(DayPhase.Night);
            Assert.IsTrue(Smokes(_house), "smoke at night too");
            var windows = Lit(_house);
            Assert.GreaterOrEqual(windows.Count, 3, "light on the snow on most sides");
            foreach (var light in windows)
            {
                Assert.IsFalse(Roof.Contains(_house.House, light.transform.position), "outside the walls");
                Assert.Greater(light.intensity, 0.5f);
                Assert.IsFalse(light.shadowsEnabled);
                Assert.IsNull(light.GetComponent<LightSource>(), "only a look, turrets and zombies do not count it");
            }
            AssertOthersAreEmpty("at night");

            SendAlly(_far);
            yield return Pass(Hearth.LampSeconds + 1f);
            Assert.IsFalse(_house.SomeoneInside);
            Assert.IsEmpty(Lit(_house), "the light went with him");
            Assert.IsTrue(Smokes(_house), "the stove still smokes");
            yield return Pass(Hearth.DieSeconds + 8f);
            Assert.IsFalse(Smokes(_house), "and dies out");
            Assert.AreEqual(0, Puffs(_house));
        }

        [UnityTest]
        public IEnumerator HeroInside_RoomAndWindowsAreLit_NoSmokeWithoutARoof()
        {
            yield return Hour(DayPhase.Night);
            Put(_hero, _room);
            yield return Pass(14f);
            Assert.IsTrue(Roof.All.First(r => r.House.Equals(_house.House)).Open);
            Assert.IsFalse(Smokes(_house), "the chimney is gone with the roof");
            var lights = Lit(_house);
            Assert.AreEqual(1, lights.Count(l => Roof.Contains(_house.House, l.transform.position)), "the room that shows is lit");
            Assert.GreaterOrEqual(lights.Count, 4, "and so are the windows");
            Assert.IsTrue(lights.All(l => l.GetComponent<LightSource>() == null), "a look only");

            Put(_hero, _far);
            yield return Pass(Hearth.LampSeconds + 1f);
            Assert.IsEmpty(Lit(_house), "nobody is left, no light");
            Assert.IsTrue(Smokes(_house), "the roof is back and the stove is still warm");
        }

        [UnityTest]
        public IEnumerator SurvivorWhoCalls_IsGivenAwayBySmoke()
        {
            yield return Hour(DayPhase.Day);
            Assert.IsTrue(_rescue.Begin(0));
            yield return Pass(14f);
            Assert.IsTrue(_house.SomeoneInside, "the one who has locked himself in");
            Assert.IsTrue(Smokes(_house));
            AssertOthersAreEmpty("while he waits");
        }

        [UnityTest]
        public IEnumerator OpenRoom_LetsNoSnowIn()
        {
            Put(_hero, _room);
            yield return Pass(1f);
            var overlay = Object.FindFirstObjectByType<SnowOverlay>();
            AssertDryRoom(overlay, "in fine weather", 0);
            WeatherController.Instance.StartNow(60f);
            yield return null;
            yield return null;
            AssertDryRoom(overlay, "in a blizzard", 5);
        }

        void AssertDryRoom(SnowOverlay overlay, string when, int passing)
        {
            int inside = 0, outside = 0;
            foreach (var sheet in overlay.GetComponentsInChildren<ParticleSystem>())
            {
                var flakes = new ParticleSystem.Particle[sheet.particleCount];
                int count = sheet.GetParticles(flakes);
                for (int i = 0; i < count; i++)
                {
                    if (!Roof.Contains(_house.House, flakes[i].position)) { if (flakes[i].startColor.a > 0) outside++; continue; }
                    inside++;
                    Assert.AreEqual(0, flakes[i].startColor.a, $"no flake shows in the room {when}");
                }
            }
            Assert.GreaterOrEqual(inside, passing, $"flakes pass over the house {when}");
            Assert.Greater(outside, 40, $"it snows outside {when}");
        }

        [UnityTest]
        public IEnumerator Ally_Breathes_UntilHeFalls()
        {
            var cam = Camera.main;
            cam.transform.position = new Vector3(_far.x, _far.y, cam.transform.position.z);
            SendAlly(_far + Vector2.right * 2f);
            var breath = _ally.GetComponentInChildren<Breath>();
            Assert.IsNotNull(breath);
            int most = 0;
            for (float end = Time.time + 6f; Time.time < end;) { most = Mathf.Max(most, breath.Steam.particleCount); yield return null; }
            Assert.GreaterOrEqual(most, 4, "steam");

            _ally.Health.TakeDamage(new SnowTD.Combat.DamageInfo(9999f, SnowTD.Combat.DamageKind.Bullet, _ally.Position, Vector2.right, null));
            yield return Pass(3f);
            Assert.AreEqual(0, breath.Steam.particleCount, "no steam from the fallen");
        }
    }
}
