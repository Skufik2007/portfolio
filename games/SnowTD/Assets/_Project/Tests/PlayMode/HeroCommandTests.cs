using System.Collections;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Strategy mode on the real test map: move orders pathed through the gates, attack orders, auto-engage.</summary>
    public class HeroCommandTests
    {
        PlayerController _player;
        HeroCommander _commander;
        ZombieManager _manager;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(SceneNames.TestMap);
            yield return null;
            yield return null;
            _player = Object.FindFirstObjectByType<PlayerController>();
            _commander = _player.GetComponent<HeroCommander>();
            _manager = ZombieManager.Instance;
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            foreach (var t in Object.FindObjectsByType<SnowTD.Defense.Turret>(FindObjectsSortMode.None)) t.gameObject.SetActive(false);
            _manager.DespawnAll();
            TestScene.RemoveAllies();
            yield return null;
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Time.timeScale = 1f;
            yield return null;
        }

        IEnumerator MovePlayer(Vector2 position)
        {
            _player.GetComponent<Rigidbody2D>().position = position;
            _player.transform.position = position;
            yield return null;
        }

        [Test]
        public void StartsInStrategyMode()
        {
            Assert.IsFalse(_player.DirectControl, "the game starts with the hero under orders");
            _commander.SetDirectControl(true);
            Assert.IsTrue(_player.DirectControl);
        }

        [UnityTest]
        public IEnumerator MoveOrder_FromInsideBase_LeavesThroughGateAndArrives()
        {
            yield return MovePlayer(TestMapLayoutSpawn);
            var goal = new Vector2(0.5f, 10.5f); // north of the base; the gates are south and east
            _commander.OrderMove(goal);
            Time.timeScale = 4f;
            float end = Time.realtimeSinceStartup + 25f;
            while (Time.realtimeSinceStartup < end && _commander.MoveGoal.HasValue) yield return null;
            Time.timeScale = 1f;

            Assert.IsFalse(_commander.MoveGoal.HasValue, "the hero should reach the ordered point");
            Assert.Less(Vector2.Distance(_player.transform.position, goal), 0.6f);
        }

        [UnityTest]
        public IEnumerator Idle_ZombieInRange_HeroShootsItOnHisOwn()
        {
            yield return MovePlayer(new Vector2(-20.5f, -12.5f));
            var z = _manager.Spawn(Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Ходок"),
                new Vector2(-13.5f, -12.5f));
            z.Facing = -90f; // walking away east: the hero must start the fight

            float end = Time.time + 15f;
            while (Time.time < end && z.IsAlive) yield return null;
            Assert.IsFalse(z.IsAlive, "an idle hero should engage a visible zombie in range");
        }

        [UnityTest]
        public IEnumerator AttackOrder_OnTrainingDummy_HeroClosesInAndFires()
        {
            yield return MovePlayer(new Vector2(-20.5f, 0.5f));
            var dummy = Object.FindObjectsByType<Health>(FindObjectsSortMode.None)
                .Where(h => h.GetComponent<SnowTD.World.TrainingDummy>() != null)
                .OrderBy(h => Vector2.Distance(h.transform.position, new Vector2(16.5f, 0.5f))).First();
            bool hit = false;
            dummy.Damaged += _ => hit = true;

            yield return new WaitForSeconds(1f);
            Assert.IsFalse(hit, "dummies are not engaged without an order");

            _commander.OrderAttack(dummy);
            Time.timeScale = 4f;
            float end = Time.realtimeSinceStartup + 20f;
            while (Time.realtimeSinceStartup < end && !hit) yield return null;
            Time.timeScale = 1f;
            Assert.IsTrue(hit, "the hero should walk into range and shoot the ordered target");
        }

        static Vector2 TestMapLayoutSpawn => new Vector2(0.5f, -1.5f); // TestMapLayout.PlayerSpawn (editor-only)
    }
}
