using System.Collections;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Characters;
using SnowTD.Economy;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Stage 8: chopping, stripping, hauling to base storage, ally gather orders.</summary>
    public class GatheringTests
    {
        PlayerController _player;
        PlayerBuilder _builder;
        ResourceBank _bank;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(SnowTD.Core.SceneNames.TestMap);
            yield return null;
            yield return null;
            _player = Object.FindFirstObjectByType<PlayerController>();
            _builder = _player.GetComponent<PlayerBuilder>();
            _player.GetComponent<HeroCommander>().SetDirectControl(true);
            var director = Object.FindFirstObjectByType<SnowTD.Waves.WaveDirector>();
            if (director != null) Object.Destroy(director);
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            ZombieManager.Instance.DespawnAll();
            _bank = BaseStorage.Instance.Bank;
            yield return null;
        }

        IEnumerator WaitUntil(System.Func<bool> condition, float seconds)
        {
            float end = Time.time + seconds;
            while (Time.time < end && !condition()) yield return null;
        }

        [UnityTest]
        public IEnumerator FellingATree_GivesWood_LeavesAStump_FreesThePath()
        {
            var service = FlowFieldService.Instance;
            var trees = ResourceNode.All.Where(n => n.Kind == ResourceNodeKind.Tree).ToList();
            // A lone tree that blocks its own cell (no neighbouring trunk keeps the cell blocked afterwards).
            var tree = trees.First(n => service.Grid.IsBlocked(service.IndexOf(n.Position))
                && trees.All(o => o == n || Vector2.Distance(o.Position, n.Position) > 1.6f));
            int cell = service.IndexOf(tree.Position);
            Assert.IsTrue(service.Grid.IsBlocked(cell), "a standing tree blocks its cell");
            int wood = tree.Remaining;
            var carry = new Carry(50f);
            int got = 0;
            for (int i = 0; i < 100 && !tree.IsDepleted; i++) got += tree.Work(1f, carry);
            Assert.AreEqual(wood, got);
            Assert.AreEqual(wood, carry.Get(ResourceType.Wood));
            Assert.IsTrue(tree.IsDepleted);
            Assert.IsFalse(ResourceNode.All.Contains(tree));
            yield return null;
            Assert.IsFalse(service.Grid.IsBlocked(cell), "the stump no longer blocks");
        }

        [UnityTest]
        public IEnumerator Hero_BackpackFills_AndEmptiesAtTheCampfire()
        {
            var barrel = ResourceNode.All.First(n => n.Kind == ResourceNodeKind.Fuel);
            barrel.Work(10f, _builder.Backpack);
            Assert.Greater(_builder.Backpack.Get(ResourceType.Fuel), 0);
            int fuel = _bank.Get(ResourceType.Fuel);
            var core = FlowFieldService.Instance.Core;
            _player.GetComponent<Rigidbody2D>().position = (Vector2)core.position + Vector2.down * 1.5f;
            _player.transform.position = (Vector2)core.position + Vector2.down * 1.5f;
            yield return null;
            yield return null;
            Assert.IsTrue(_builder.Backpack.IsEmpty, "dropped off at the fire");
            Assert.Greater(_bank.Get(ResourceType.Fuel), fuel);
        }

        [UnityTest]
        public IEnumerator Ally_GathersAndHaulsToStorage()
        {
            var kotov = Ally.All.First(a => a.DisplayName == "Сергей Котов");
            foreach (var other in Ally.All.Where(a => a != kotov).ToArray()) other.gameObject.SetActive(false);
            var junk = ResourceNode.All.Where(n => n.Kind == ResourceNodeKind.Scrap)
                .OrderBy(n => Vector2.Distance(n.Position, kotov.Position)).First();
            int scrap = _bank.Get(ResourceType.Scrap);
            kotov.OrderGather(junk);
            Assert.AreEqual(AllyOrder.Gather, kotov.Order);
            yield return WaitUntil(() => _bank.Get(ResourceType.Scrap) > scrap, 60f);
            Assert.Greater(_bank.Get(ResourceType.Scrap), scrap, "scrap carried back to base");
        }

        [UnityTest]
        public IEnumerator RightClickOnANode_OrdersSelectedToGather()
        {
            var levina = Ally.All.First(a => a.DisplayName == "Аня Левина");
            var barrel = ResourceNode.All.First(n => n.Kind == ResourceNodeKind.Fuel);
            var selection = UnitSelection.Instance;
            selection.SelectOnly(levina);
            typeof(UnitSelection).GetMethod("OrderAllies", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)
                .Invoke(selection, new object[] { barrel.Position });
            yield return null;
            Assert.AreEqual(AllyOrder.Gather, levina.Order);
        }
    }
}
