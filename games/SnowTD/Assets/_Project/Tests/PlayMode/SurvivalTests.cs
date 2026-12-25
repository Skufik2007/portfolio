using System.Collections;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Defense;
using SnowTD.Survival;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Stage 6 on the real test map: cold and heat, wounds and medicine, snow, footprints, blizzard, ice.</summary>
    public class SurvivalTests
    {
        PlayerController _player;
        Survivor _survivor;
        Health _health;
        ZombieManager _manager;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(Core.SceneNames.TestMap);
            yield return null;
            yield return null;
            _player = Object.FindFirstObjectByType<PlayerController>();
            _survivor = _player.GetComponent<Survivor>();
            _health = _player.GetComponent<Health>();
            _player.GetComponent<HeroCommander>().SetDirectControl(true);
            var director = Object.FindFirstObjectByType<SnowTD.Waves.WaveDirector>();
            if (director != null) Object.Destroy(director);
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            _manager = ZombieManager.Instance;
            _manager.DespawnAll();
            TestScene.RemoveAllies();
            yield return null;
        }

        IEnumerator Teleport(Vector2 p)
        {
            _player.GetComponent<Rigidbody2D>().position = p;
            _player.transform.position = p;
            yield return null;
        }

        [UnityTest]
        public IEnumerator Cold_AwayFromFire_WarmsBackAtTheCampfire()
        {
            yield return Teleport(new Vector2(-14f, -18f));
            float start = _survivor.State.Temperature.Celsius;
            yield return new WaitForSeconds(2f);
            Assert.Less(_survivor.State.Temperature.Celsius, start, "cools away from heat");
            Assert.AreEqual(0f, _survivor.Heat01);

            _survivor.State.Temperature.Set(34f);
            var core = Object.FindFirstObjectByType<BaseCore>();
            yield return Teleport((Vector2)core.transform.position + Vector2.down * 1.2f);
            yield return new WaitForSeconds(1f);
            Assert.Greater(_survivor.Heat01, 0.5f);
            Assert.Greater(_survivor.State.Temperature.Celsius, 34f, "the campfire warms");
        }

        [UnityTest]
        public IEnumerator Frostbite_SlowsAndHurts()
        {
            yield return Teleport(new Vector2(-14f, -18f));
            _survivor.State.Temperature.Set(30f);
            float hp = _health.Current;
            yield return new WaitForSeconds(1.5f);
            Assert.Less(_player.SpeedModifier, 1f);
            Assert.Greater(_player.SpreadModifier, 1f);
            Assert.Less(_health.Current, hp);
        }

        [UnityTest]
        public IEnumerator ZombieBite_Wounds_MedicineTreats()
        {
            yield return Teleport(new Vector2(-14f, -18f));
            var walker = Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Ходок");
            var z = _manager.Spawn(walker, new Vector2(-20f, -18f));
            z.Health.Stun(30f);
            for (int i = 0; i < 40 && !(_survivor.State.Bleeding && _survivor.State.Infection > 0f); i++)
            {
                _health.Heal(100f);
                _health.TakeDamage(new DamageInfo(5f, DamageKind.Melee, _player.transform.position, Vector2.left, z.gameObject));
            }
            Assert.IsTrue(_survivor.State.Bleeding, "bites make you bleed sooner or later");
            Assert.Greater(_survivor.State.Infection, 0f, "and infect");
            Assert.IsTrue(_survivor.UseMedkit(), "one medkit");
            Assert.IsFalse(_survivor.State.Bleeding);
            Assert.AreEqual(0f, _survivor.State.Infection);
        }

        [UnityTest]
        public IEnumerator DeepSnow_IsSlowerThanThePath()
        {
            Vector2 deep = Vector2.zero, path = Vector2.zero;
            bool foundDeep = false, foundPath = false;
            for (int x = -30; x < 30 && !(foundDeep && foundPath); x++)
            for (int y = -30; y < -8; y++)
            {
                var p = new Vector2(x + 0.5f, y + 0.5f);
                float s = GroundSurface.SpeedAt(p);
                if (!foundDeep && s < 0.8f) { deep = p; foundDeep = true; }
                if (!foundPath && s >= 1f && GroundSurface.TakesFootprints(p)) { path = p; foundPath = true; }
            }
            Assert.IsTrue(foundDeep && foundPath, "the test map has deep snow and a trodden path");
            Assert.Less(GroundSurface.SpeedAt(deep), GroundSurface.SpeedAt(path));
            yield return Teleport(deep);
            Assert.Less(_player.GroundSpeed, 1f);
        }

        [UnityTest]
        public IEnumerator Walking_OnSnow_LeavesFootprints()
        {
            yield return Teleport(new Vector2(-14f, -18f));
            var prints = Object.FindFirstObjectByType<Footprints>();
            int Visible() => prints.GetComponentsInChildren<SpriteRenderer>().Count(s => s.enabled);
            int before = Visible();
            for (int i = 0; i < 40; i++)
            {
                var p = new Vector2(-14f + i * 0.1f, -18f);
                _player.GetComponent<Rigidbody2D>().position = p;
                _player.transform.position = p;
                yield return null;
            }
            Assert.Greater(Visible(), before + 3);
        }

        [UnityTest]
        public IEnumerator Blizzard_ChillsFaster_AndShortensTurretRange()
        {
            var turret = Object.FindObjectsByType<Turret>(FindObjectsSortMode.None).First();
            float calmRange = turret.Range;
            WeatherController.Instance.Forecast(30f);
            float end = Time.time + 25f;
            while (Time.time < end && Weather.Strength < 0.99f) yield return null;
            Assert.Greater(Weather.Strength, 0.99f, "the storm arrives after the warning");
            Assert.Greater(Weather.ColdMultiplier, 1f);
            Assert.Less(turret.Range, calmRange);
        }

        [UnityTest]
        public IEnumerator Ice_BreaksUnderLoad_ZombiesDrown()
        {
            var ice = IceSheet.Instance;
            var cell = new Vector2Int(18, 16); // the pond
            Assert.IsTrue(GroundSurface.IsIce(new Vector2(cell.x + 0.5f, cell.y + 0.5f)));
            yield return Teleport(new Vector2(-14f, -18f));
            ice.AddLoad(cell, 1.1f);
            Assert.IsTrue(ice.IsCracked(cell));
            ice.AddLoad(cell, 1f);
            Assert.IsTrue(ice.IsHole(cell));
            var walker = Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Ходок");
            var z = _manager.Spawn(walker, new Vector2(cell.x + 0.5f, cell.y + 0.5f));
            z.Health.Stun(5f);
            yield return new WaitForSeconds(0.6f);
            Assert.IsFalse(z.IsAlive, "fell through and drowned");
        }

        [UnityTest]
        public IEnumerator Ice_HeroFallsThrough_GetsAColdShock()
        {
            var ice = IceSheet.Instance;
            var cell = new Vector2Int(18, 16);
            ice.AddLoad(cell, 2.1f);
            float t = _survivor.State.Temperature.Celsius;
            yield return Teleport(new Vector2(cell.x + 0.5f, cell.y + 0.5f));
            yield return new WaitForSeconds(0.3f);
            Assert.Less(_survivor.State.Temperature.Celsius, t - 2f);
        }
    }
}
