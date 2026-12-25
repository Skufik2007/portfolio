using System.Collections;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.Research;
using SnowTD.UI;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Stage 11a in the scenes: research locks on the journey, the bench worked by an ally, the window, the hero's resupply.</summary>
    public class WorkbenchTests
    {
        BuildModeController _build;

        IEnumerator Load(string scene)
        {
            Workshop.Reset();
            SceneManager.LoadScene(scene);
            yield return null;
            yield return null;
            _build = BuildModeController.Instance;
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Time.timeScale = 1f;
            InputFocus.Clear();
            Workshop.Reset();
            yield return null;
        }

        IEnumerator FoundForestCamp(PlayerController hero)
        {
            var cell = Vector2Int.FloorToInt(hero.transform.position) + new Vector2Int(0, 3);
            Assert.IsTrue(_build.BuildNow(_build.CatalogItem("Build_CampCore"), cell));
            yield return null;
            yield return null;
            Assert.IsNotNull(BaseCore.Current);
        }

        [UnityTest]
        public IEnumerator Journey_LockedBuildingsOpenWithResearch()
        {
            yield return Load(SceneNames.Forest);
            yield return FoundForestCamp(Object.FindFirstObjectByType<PlayerController>());
            var metal = _build.CatalogItem("Build_WallMetal");
            var wood = _build.CatalogItem("Build_WallWood");
            var bench = _build.CatalogItem("Build_Workbench");
            Assert.IsNotNull(bench, "the workbench is in the build menu");
            Assert.IsTrue(BuildPlacement.Unlocked(wood));
            Assert.IsTrue(BuildPlacement.Unlocked(bench));
            Assert.IsFalse(BuildPlacement.Unlocked(metal), "metal walls need research on the journey");

            _build.Open();
            _build.Select(metal);
            Assert.IsNull(_build.Selected, "a locked building cannot be picked");
            Workshop.Current.Grant("metal");
            _build.Select(metal);
            Assert.AreSame(metal, _build.Selected);
            _build.Close();
        }

        [UnityTest]
        public IEnumerator Ally_OnWorkshopOrder_WorksTheBench()
        {
            yield return Load(SceneNames.TestMap);
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            ZombieManager.Instance.DespawnAll();
            var kotov = Ally.All.First(a => a.DisplayName == "Сергей Котов");
            foreach (var other in Ally.All.Where(a => a != kotov).ToArray()) other.gameObject.SetActive(false);

            var core = BaseCore.Current;
            var def = _build.CatalogItem("Build_Workbench");
            Vector2Int spot = default;
            bool built = false;
            for (int dx = -5; dx <= 5 && !built; dx++)
                for (int dy = -5; dy <= 5 && !built; dy++)
                {
                    spot = core.Cell + new Vector2Int(dx, dy);
                    built = _build.BuildNow(def, spot);
                }
            Assert.IsTrue(built, "room for a bench near the fire");
            yield return null;
            Assert.AreEqual(1, Workbench.All.Count);

            var bank = BaseStorage.Instance.Bank;
            bank.Add(TechTree.Node("molot").Cost);
            Assert.IsTrue(Workshop.Current.StartResearch(TechTree.Node("molot"), bank));
            kotov.Command(AllyOrder.Craft);
            var pawn = kotov.GetComponentInChildren<PawnRenderer>();

            float end = Time.time + 40f;
            while (Time.time < end && Workshop.Current.Progress <= 0f) yield return null;
            Assert.Greater(Workshop.Current.Progress, 0f, "the research moves while he works");
            Assert.IsTrue(pawn.IsWorking);
            Assert.AreEqual(PawnTool.Hammer, pawn.WorkTool);
            StringAssert.Contains(kotov.DisplayName, Workbench.Worker);

            kotov.Command(AllyOrder.Hold, kotov.Position);
            yield return null;
            yield return null;
            float stopped = Workshop.Current.Progress;
            yield return new WaitForSeconds(0.5f);
            Assert.AreEqual(stopped, Workshop.Current.Progress, 1e-4f, "nobody at the bench, nothing moves");
            Assert.IsNull(Workbench.Worker);
        }

        [UnityTest]
        public IEnumerator Window_OpensOnRequest_AndTakesTheMouse()
        {
            yield return Load(SceneNames.TestMap);
            var panel = Object.FindFirstObjectByType<WorkbenchPanel>();
            Assert.IsNotNull(panel, "every map scene carries the workbench window");
            Workbench.RequestWindow();
            yield return null;
            Assert.IsTrue(panel.IsOpen);
            Assert.IsTrue(InputFocus.WorldBlocked);
            panel.Close();
            Assert.IsFalse(InputFocus.WorldBlocked);
        }

        [UnityTest]
        public IEnumerator Journey_HeroRefillsAtTheCampFire()
        {
            yield return Load(SceneNames.Forest);
            var hero = Object.FindFirstObjectByType<PlayerController>();
            yield return FoundForestCamp(hero);
            var weapons = hero.GetComponent<PlayerWeapons>();
            var type = weapons.CurrentState.LoadedAmmo;
            int full = weapons.Ammo.Count(type);
            weapons.Ammo.Take(type, 10);
            var bank = BaseStorage.Instance.Bank;
            bank.Add(ResourceType.Ammo, 50);
            int stock = bank.Get(ResourceType.Ammo);

            Vector2 near = (Vector2)BaseCore.Current.transform.position + Vector2.down * 1.5f;
            hero.GetComponent<Rigidbody2D>().position = near;
            hero.transform.position = near;
            yield return new WaitForSeconds(1.2f);
            // Magazines were filled from the pouch at the start, so the top-up may go a little past where it was.
            Assert.GreaterOrEqual(weapons.Ammo.Count(type), full, "topped up to the loadout");
            Assert.LessOrEqual(bank.Get(ResourceType.Ammo), stock - 10, "paid from the base's cartridges");
            int settled = bank.Get(ResourceType.Ammo);
            yield return new WaitForSeconds(0.7f);
            Assert.AreEqual(settled, bank.Get(ResourceType.Ammo), "full pouches take nothing more");
        }
    }
}
