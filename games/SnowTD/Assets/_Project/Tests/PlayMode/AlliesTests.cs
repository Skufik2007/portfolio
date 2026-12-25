using System.Collections;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Economy;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Stage 7 on the real test map: the starting squad, orders, combat, wounds, work, radio.</summary>
    public class AlliesTests
    {
        PlayerController _player;
        ZombieManager _manager;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(SceneNames.TestMap);
            yield return null;
            yield return null;
            _player = Object.FindFirstObjectByType<PlayerController>();
            _player.GetComponent<HeroCommander>().SetDirectControl(true);
            var director = Object.FindFirstObjectByType<SnowTD.Waves.WaveDirector>();
            if (director != null) Object.Destroy(director);
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            _manager = ZombieManager.Instance;
            _manager.DespawnAll();
            yield return null;
        }

        Ally Named(string name) => Ally.All.First(a => a.DisplayName == name);
        static ZombieDefinition Walker => Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Ходок");

        IEnumerator Teleport(Component c, Vector2 p)
        {
            c.GetComponent<Rigidbody2D>().position = p;
            c.transform.position = p;
            yield return null;
        }

        IEnumerator WaitUntil(System.Func<bool> condition, float seconds)
        {
            float end = Time.time + seconds;
            while (Time.time < end && !condition()) yield return null;
        }

        [UnityTest]
        public IEnumerator StartingSquad_TwoSurvivorsAtTheBase()
        {
            yield return null;
            Assert.AreEqual(2, Ally.All.Count(a => !a.IsTemporary));
            var kotov = Named("Сергей Котов");
            Assert.AreEqual(AllySkill.Builder, kotov.Definition.skill);
            Assert.AreEqual(AllyTrait.Walrus, kotov.Definition.trait);
            Assert.AreEqual(AllyOrder.Follow, kotov.Order);
            Assert.IsTrue(ZombieTargets.All.Contains(kotov.Health), "zombies hunt allies too");
        }

        [UnityTest]
        public IEnumerator Ally_ShootsAZombieInSight()
        {
            var levina = Named("Аня Левина");
            Named("Сергей Котов").gameObject.SetActive(false);
            levina.Command(AllyOrder.Hold, new Vector2(-14f, -18f));
            yield return Teleport(levina, new Vector2(-14f, -18f));
            yield return Teleport(_player, new Vector2(-24f, 20f));
            var z = _manager.Spawn(Walker, new Vector2(-14f, -24f));
            z.Health.Stun(30f);
            yield return WaitUntil(() => !z.IsAlive, 8f);
            Assert.IsFalse(z.IsAlive, "the ally shot it");
            Assert.GreaterOrEqual(levina.Kills, 1, "kill credited");
        }

        [UnityTest]
        public IEnumerator Zombie_HuntsTheNearestLiving_EvenAnAlly()
        {
            var kotov = Named("Сергей Котов");
            foreach (var a in Ally.All.Where(a => a != kotov).ToArray()) a.gameObject.SetActive(false);
            var flags = System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance;
            typeof(Ally).GetField("_magazine", flags).SetValue(kotov, 0); // unarmed: it must not shoot the zombie before we look
            typeof(Ally).GetField("_reserve", flags).SetValue(kotov, 0);
            kotov.Command(AllyOrder.Hold, new Vector2(-14f, -18f));
            yield return Teleport(kotov, new Vector2(-14f, -18f));
            yield return Teleport(_player, new Vector2(-24f, 20f));
            var z = _manager.Spawn(Walker, new Vector2(-14f, -21f));
            z.Facing = 0f; // looking north at the ally
            yield return WaitUntil(() => z.State == ZombieState.Chase, 2f);
            Assert.AreSame(kotov.Health, z.Target);
        }

        [UnityTest]
        public IEnumerator Downed_AllyCanBePickedUp_OrDiesForGood()
        {
            var kotov = Named("Сергей Котов");
            kotov.Health.TakeDamage(new DamageInfo(1000f, DamageKind.Explosion, kotov.transform.position, Vector2.zero, null));
            Assert.IsTrue(kotov.IsDowned);
            Assert.IsFalse(ZombieTargets.All.Contains(kotov.Health), "zombies leave the fallen alone");
            Assert.AreSame(kotov, Revive.Nearest(kotov.Position, 1f));
            Assert.IsFalse(kotov.AddReviveWork(1f));
            Assert.IsTrue(kotov.AddReviveWork(2.5f), "three seconds of first aid");
            Assert.IsFalse(kotov.IsDowned);
            Assert.Greater(kotov.Health.Current, 0f);

            var levina = Named("Аня Левина");
            levina.Health.TakeDamage(new DamageInfo(1000f, DamageKind.Explosion, levina.transform.position, Vector2.zero, null));
            typeof(Ally).GetField("_downTimer", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).SetValue(levina, 0.1f);
            yield return new WaitForSeconds(0.3f);
            Assert.IsTrue(levina.IsDead, "nobody came: gone for good");
        }

        [UnityTest]
        public IEnumerator HoldOrder_WalksToThePoint()
        {
            var kotov = Named("Сергей Котов");
            var point = new Vector2(-3.5f, -2.5f); // inside the base
            kotov.Command(AllyOrder.Hold, point);
            yield return WaitUntil(() => Vector2.Distance(kotov.Position, point) < 0.6f, 10f);
            Assert.Less(Vector2.Distance(kotov.Position, point), 0.6f);
        }

        [UnityTest]
        public IEnumerator Builder_RaisesABlueprint()
        {
            var kotov = Named("Сергей Котов");
            var wall = BuildModeController.Instance.Catalog.items.First(d => d.displayName == "Деревянная стена");
            var cell = new Vector2Int(-3, -3);
            Assert.IsTrue(BuildPlacement.CanPlace(wall, cell, 0, out _));
            var sitePrefab = (ConstructionSite)typeof(BuildModeController)
                .GetField("sitePrefab", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)
                .GetValue(BuildModeController.Instance);
            Object.Instantiate(sitePrefab).Begin(wall, cell, 0);
            yield return Teleport(_player, new Vector2(-24f, 20f));
            kotov.Command(AllyOrder.Work);
            yield return WaitUntil(() => WallHealthMap.Main.HasWall(cell), 15f);
            Assert.IsTrue(WallHealthMap.Main.HasWall(cell), "the builder finished the wall");
        }

        [UnityTest]
        public IEnumerator Medic_HealsTheHero_WithBaseMedicine()
        {
            var levina = Named("Аня Левина");
            Named("Сергей Котов").gameObject.SetActive(false);
            var hero = _player.GetComponent<Health>();
            hero.TakeDamage(new DamageInfo(50f, DamageKind.Explosion, _player.transform.position, Vector2.zero, null));
            float hp = hero.Current;
            int medicine = BaseStorage.Instance.Bank.Get(ResourceType.Medicine);
            yield return WaitUntil(() => hero.Current > hp + 10f, 12f);
            Assert.Greater(hero.Current, hp + 10f, "the medic patched the hero up");
            Assert.LessOrEqual(BaseStorage.Instance.Bank.Get(ResourceType.Medicine), medicine);
            Assert.AreEqual(AllySkill.Medic, levina.Definition.skill);
        }

        [UnityTest]
        public IEnumerator Selection_OrdersGoOnlyToTheSelectedUnit()
        {
            var kotov = Named("Сергей Котов");
            var levina = Named("Аня Левина");
            var commander = _player.GetComponent<HeroCommander>();
            commander.SetDirectControl(false);
            var selection = UnitSelection.Instance;
            selection.SelectOnly(kotov);
            yield return null;
            Assert.IsFalse(selection.HeroSelected);
            Assert.IsFalse(commander.AcceptsOrders, "the hero ignores right-clicks while an ally is selected");

            var point = new Vector2(-1.5f, -3.5f); // open ground, away from the mortar and the core (a click there would mean "guard")
            typeof(UnitSelection).GetMethod("OrderAllies", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).Invoke(selection, new object[] { point });
            Assert.AreEqual(AllyOrder.Hold, kotov.Order);
            Assert.Less(Vector2.Distance(kotov.HoldPoint, point), 0.01f);
            Assert.AreEqual(AllyOrder.Follow, levina.Order, "the unselected ally keeps its order");
            Assert.IsFalse(commander.MoveGoal.HasValue);

            selection.SelectHero();
            yield return null;
            Assert.IsTrue(commander.AcceptsOrders);
        }

        [UnityTest]
        public IEnumerator Radio_CallsASquad_AndADrone()
        {
            var radio = RadioController.Instance;
            int fuel = BaseStorage.Instance.Bank.Get(ResourceType.Fuel);
            Assert.IsTrue(radio.TryCall(0), "assault group");
            Assert.Less(BaseStorage.Instance.Bank.Get(ResourceType.Fuel), fuel, "paid for");
            Assert.IsNotNull(radio.Blocker(0), "cooldown after a call");
            yield return WaitUntil(() => Ally.All.Count(a => a.IsTemporary) >= 3, radio.Config.arrivalDelay + 3f);
            Assert.AreEqual(3, Ally.All.Count(a => a.IsTemporary), "three troopers walked in");

            typeof(RadioController).GetField("_cooldown", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).SetValue(radio, 0f);
            int droneCall = System.Array.FindIndex(radio.Config.calls, c => c.drone);
            Assert.IsTrue(radio.TryCall(droneCall));
            yield return null;
            Assert.IsNotNull(Object.FindFirstObjectByType<Drone>(), "drone launched");
        }
    }
}
