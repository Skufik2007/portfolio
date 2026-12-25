using System.Collections;
using System.Linq;
using System.Reflection;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Research;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Stage 11c on «Лесной хутор»: the survivor under siege and the locked store.</summary>
    public class MapEventTests
    {
        PlayerController _hero;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            Workshop.Reset();
            Arsenal.Reset();
            SceneManager.LoadScene(SceneNames.Forest);
            yield return null;
            yield return null;
            _hero = Object.FindFirstObjectByType<PlayerController>();
            var packs = Object.FindFirstObjectByType<DayPackSpawner>();
            if (packs != null) packs.enabled = false;
            ZombieManager.Instance.DespawnAll();
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Time.timeScale = 1f;
            Workshop.Reset();
            Arsenal.Reset();
            InputFocus.Clear();
            yield return null;
        }

        void Teleport(Vector2 p)
        {
            _hero.GetComponent<Rigidbody2D>().position = p;
            _hero.transform.position = p;
        }

        static void Kill(Zombie z) => z.Health.TakeDamage(new DamageInfo(9999f, DamageKind.Explosion, z.transform.position, Vector2.zero, null));

        [UnityTest]
        public IEnumerator Forest_HasALockedStore_AndHousesToHoleUpIn()
        {
            Assert.AreEqual(1, LockedStore.All.Count);
            Assert.AreEqual(3, LockedStore.All[0].GuardSpots.Count);
            Assert.IsTrue(LootCache.All.Any(c => c.Weapon != null && c.Weapon.name == "Weapon_Bolt_Krechet"), "the rifle lies in the store");
            Assert.IsTrue(LootCache.All.Any(c => c.Blueprint == "tmort"));
            var rescue = Object.FindFirstObjectByType<SurvivorRescue>();
            Assert.IsNotNull(rescue);
            Assert.GreaterOrEqual(rescue.HouseSpots.Count, 4);
            yield return null;
        }

        [UnityTest]
        public IEnumerator LockedStore_PryOpen_GuardsComeOut_PathOpens()
        {
            var store = LockedStore.All[0];
            Teleport(store.Position + Vector2.down * 1.2f);
            yield return new WaitForSeconds(0.7f);
            Assert.IsTrue(EventMarkers.All.Any(m => m.Label == "Запертый склад"), "the store is marked once the hero is near");
            int before = ZombieManager.Instance.AliveCount;
            Assert.IsFalse(store.Work(20f, _hero.gameObject), "a long job");
            Assert.IsTrue(store.Work(25f, _hero.gameObject));
            Assert.IsTrue(store.IsOpen);
            Assert.IsFalse(store.GetComponent<Collider2D>().enabled, "the doorway is free");
            yield return null;
            yield return null;
            Assert.AreEqual(before + 3, ZombieManager.Instance.AliveCount, "three guards inside");
            Assert.IsTrue(ZombieManager.Instance.Active.Where(z => z.IsAlive).All(z => z.State == ZombieState.Chase), "they come for the hero");
            Assert.IsFalse(EventMarkers.All.Any(m => m.Label == "Запертый склад"));
        }

        [UnityTest]
        public IEnumerator Survivor_ClearedAndReached_JoinsTheSquad_WithABlueprint()
        {
            var rescue = Object.FindFirstObjectByType<SurvivorRescue>();
            Assert.IsTrue(rescue.Begin(0));
            Assert.IsTrue(rescue.IsActive);
            Assert.That(rescue.Besiegers.Count, Is.InRange(6, 12));
            Assert.IsTrue(EventMarkers.All.Any(m => m.Urgent), "marked on the map");
            string name = rescue.Current.displayName;

            Teleport(rescue.SurvivorPosition + Vector2.down * 0.8f);
            yield return new WaitForSeconds(0.5f);
            Assert.IsTrue(rescue.IsActive, "zombies still around: not yet");
            foreach (var z in rescue.Besiegers.ToArray()) if (z.IsAlive) Kill(z);
            foreach (var z in ZombieManager.Instance.Active.ToArray())
                if (z.IsAlive && ((Vector2)z.transform.position - rescue.SurvivorPosition).magnitude < SurvivorRescue.ClearRadius + 2f) Kill(z);
            Teleport(rescue.SurvivorPosition + Vector2.down * 0.8f);
            yield return new WaitForSeconds(0.6f);

            Assert.IsFalse(rescue.IsActive);
            Assert.IsTrue(Ally.All.Any(a => a.DisplayName == name && !a.IsDead), $"{name} joins");
            Assert.IsTrue(Workshop.Current.HasBlueprint("tflame"), "the first one brings the flamethrower blueprint");
            Assert.IsFalse(EventMarkers.All.Any(m => m.Urgent));
        }

        [UnityTest]
        public IEnumerator Survivor_TooLate_IsLost()
        {
            var rescue = Object.FindFirstObjectByType<SurvivorRescue>();
            typeof(SurvivorRescue).GetField("timeLimit", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(rescue, 0.5f);
            Assert.IsTrue(rescue.Begin(1));
            string name = rescue.Current.displayName;
            yield return new WaitForSeconds(1f);
            Assert.IsFalse(rescue.IsActive);
            Assert.IsFalse(Ally.All.Any(a => a.DisplayName == name), "nobody came in time");
            Assert.AreEqual(1, rescue.Held, "the next call will be someone else");
        }
    }
}
