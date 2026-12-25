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
using SnowTD.UI;
using SnowTD.Waves;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Stage 9 on «Лесной хутор»: lighting the camp, the build zone, the storehouse, the night arena, leaving.</summary>
    public class OutpostTests
    {
        PlayerController _hero;
        BuildModeController _build;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(SceneNames.Forest);
            yield return null;
            yield return null;
            _hero = Object.FindFirstObjectByType<PlayerController>();
            _build = BuildModeController.Instance;
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Time.timeScale = 1f;
            InputFocus.Clear();
            Arsenal.Reset(); // the leaving test records what the squad carried
            yield return null;
        }

        Vector2Int CampCell => Vector2Int.FloorToInt(_hero.transform.position) + new Vector2Int(0, 3);

        IEnumerator FoundCamp()
        {
            Assert.IsTrue(_build.BuildNow(_build.CatalogItem("Build_CampCore"), CampCell), "the campfire can go by the arrival clearing");
            yield return null;
            yield return null;
            Assert.IsNotNull(BaseCore.Current);
        }

        void Teleport(Vector2 p)
        {
            var body = _hero.GetComponent<Rigidbody2D>();
            body.position = p;
            _hero.transform.position = p;
        }

        [UnityTest]
        public IEnumerator Forest_StartsWithoutCamp_ClockStopped()
        {
            Assert.IsNull(BaseCore.Current, "no ready camp on a journey location");
            var clock = DayNightController.Instance;
            Assert.IsTrue(clock.Paused);
            yield return new WaitForSeconds(1f);
            Assert.AreEqual(DayPhase.Morning, clock.Phase);
            Assert.AreEqual(0f, clock.Cycle.PhaseElapsed, 1e-4f, "the day waits for the camp");
        }

        [UnityTest]
        public IEnumerator FoundingCamp_StartsClock_AndRegistersCore()
        {
            yield return FoundCamp();
            Assert.IsFalse(DayNightController.Instance.Paused);
            Assert.AreEqual(BaseCore.Current.transform, FlowFieldService.Instance.Core);
            yield return new WaitForSeconds(0.5f);
            Assert.Greater(DayNightController.Instance.Cycle.PhaseElapsed, 0f, "the clock runs");
        }

        [UnityTest]
        public IEnumerator Placement_RespectsBuildZone()
        {
            var wall = _build.CatalogItem("Build_WallWood");
            Assert.IsFalse(BuildPlacement.CanPlace(wall, CampCell + new Vector2Int(2, 0), 0, out string before));
            StringAssert.Contains("костёр", before, "nothing before the campfire");

            yield return FoundCamp();
            var core = BaseCore.Current;
            Assert.IsTrue(BuildPlacement.CanPlace(wall, core.Cell + new Vector2Int(2, 0), 0, out string near), near);
            Assert.IsFalse(BuildPlacement.CanPlace(wall, core.Cell + new Vector2Int(6, 0), 0, out string far));
            StringAssert.Contains("вне зоны", far);

            BaseStorage.Instance.Bank.Add(BaseLevels.UpgradeCost(1));
            Assert.IsTrue(core.TryUpgrade());
            Assert.AreEqual(17, core.BuildZone.width);
            Assert.IsTrue(BuildPlacement.CanPlace(wall, core.Cell + new Vector2Int(6, 0), 0, out string grown), grown);
        }

        [UnityTest]
        public IEnumerator BuildZone_HasTheFireInTheMiddle()
        {
            yield return FoundCamp();
            var core = BaseCore.Current;
            var wall = _build.CatalogItem("Build_WallWood");
            var zone = core.BuildZone;
            Assert.AreEqual(core.Cell.x - zone.xMin, zone.xMax - 1 - core.Cell.x, "as many cells left and right of the fire");
            Assert.AreEqual(core.Cell.y - zone.yMin, zone.yMax - 1 - core.Cell.y, "as many cells below and above the fire");
            Assert.IsTrue(BuildPlacement.CanPlace(wall, core.Cell + new Vector2Int(-4, 0), 0, out string left), left);
            Assert.IsTrue(BuildPlacement.CanPlace(wall, core.Cell + new Vector2Int(4, 0), 0, out string right), right);
            Assert.IsFalse(BuildPlacement.CanPlace(wall, core.Cell + new Vector2Int(-5, 0), 0, out _));
            Assert.IsFalse(BuildPlacement.CanPlace(wall, core.Cell + new Vector2Int(5, 0), 0, out _));
        }

        [UnityTest]
        public IEnumerator CampCore_RefusedAtTheEdge_OnIce_AndInsideRoofedHouses()
        {
            var def = _build.CatalogItem("Build_CampCore");
            var map = FlowFieldService.Instance.MapRect;
            int margin = Location.Instance.Config.campEdgeMargin;
            Assert.AreEqual(24, margin);
            Assert.IsTrue(BuildPlacement.CanPlace(def, CampCell, 0, out string arrival), "the arrival clearing is fine: " + arrival);

            var edge = new Vector2Int(CampCell.x, map.yMin + margin - 1);
            Assert.IsFalse(BuildPlacement.CampSiteAllowed(edge, out string tooClose));
            StringAssert.Contains("краю", tooClose);
            Assert.IsTrue(BuildPlacement.CampSiteAllowed(edge + Vector2Int.up, out string justIn), justIn);

            var ice = new Vector2Int(42, 38); // the lake centre
            Assert.IsFalse(BuildPlacement.CampSiteAllowed(ice, out string onIce));
            StringAssert.Contains("льду", onIce);

            var roof = Roof.All.First();
            var floor = Vector2Int.FloorToInt(roof.House.center);
            Assert.IsFalse(BuildPlacement.CampSiteAllowed(floor, out string indoors));
            StringAssert.Contains("крышей", indoors);
            yield return null;
        }

        [UnityTest]
        public IEnumerator CampCore_OnlyOnce()
        {
            var def = _build.CatalogItem("Build_CampCore");
            Assert.IsTrue(BuildPlacement.Offered(def));
            Assert.IsFalse(BuildPlacement.Offered(_build.CatalogItem("Build_WallWood")), "only the campfire before the camp");
            yield return FoundCamp();
            Assert.IsFalse(BuildPlacement.CanPlace(def, CampCell + new Vector2Int(0, -2), 0, out string reason));
            StringAssert.Contains("лагерь уже разбит", reason);
            Assert.IsFalse(BuildPlacement.Offered(def));
            Assert.IsTrue(BuildPlacement.Offered(_build.CatalogItem("Build_WallWood")));
        }

        [UnityTest]
        public IEnumerator Backpack_UnloadsAtStockpile_NotAtFire()
        {
            yield return FoundCamp();
            var core = BaseCore.Current;
            var bank = BaseStorage.Instance.Bank;
            var pack = _hero.GetComponent<PlayerBuilder>().Backpack;
            pack.Add(ResourceType.Wood, 5);
            int wood = bank.Get(ResourceType.Wood);

            Teleport((Vector2)core.transform.position + new Vector2(-1.5f, 0f));
            yield return null;
            yield return null;
            Assert.AreEqual(wood, bank.Get(ResourceType.Wood), "the campfire takes no deliveries on a journey");
            Assert.IsFalse(pack.IsEmpty);

            Assert.IsTrue(_build.BuildNow(_build.CatalogItem("Build_Stockpile"), core.Cell + new Vector2Int(1, 1)));
            int afterBuild = bank.Get(ResourceType.Wood);
            var store = Stockpile.All.Single();
            Teleport((Vector2)store.transform.position + new Vector2(0f, -1.6f));
            yield return null;
            yield return null;
            Assert.AreEqual(afterBuild + 5, bank.Get(ResourceType.Wood), "unloaded at the storehouse");
            Assert.IsTrue(pack.IsEmpty);
        }

        [UnityTest]
        public IEnumerator Night_ClosesArenaAroundCamp()
        {
            yield return FoundCamp();
            var core = BaseCore.Current;
            var type = Resources.FindObjectsOfTypeAll<ZombieDefinition>().First();
            var straggler = ZombieManager.Instance.Spawn(type, (Vector2)core.transform.position + new Vector2(0f, 55f));
            Teleport((Vector2)core.transform.position + new Vector2(0f, 45f));

            var clock = DayNightController.Instance;
            for (int i = 0; i < 4 && !clock.IsNight; i++) clock.SkipPhase();
            yield return new WaitForFixedUpdate();
            yield return null;

            var zone = DefenseZone.Current;
            Assert.IsTrue(zone.Active);
            int half = Mathf.Min(Location.Instance.Config.arenaSize / 2, BaseArea.EdgeDistance(core.Cell, FlowFieldService.Instance.MapRect));
            Assert.AreEqual(half * 2 + 1, zone.Arena.width);
            Assert.AreEqual(half * 2 + 1, zone.Arena.height);
            Assert.AreEqual(core.Cell, new Vector2Int(zone.Arena.xMin + half, zone.Arena.yMin + half), "the fire in the middle of the arena");
            Assert.IsTrue(zone.Arena.Contains(Vector2Int.FloorToInt(_hero.transform.position)), "the hero is brought inside");
            Assert.IsFalse(straggler.gameObject.activeSelf, "zombies outside are gone");

            clock.SkipPhase(); // dawn
            yield return null;
            Assert.IsFalse(zone.Active);
        }

        [UnityTest]
        public IEnumerator Night_WavesSpawnInsideArena()
        {
            yield return FoundCamp();
            // After a skipped day the radio may call before the first wave, and the zombies round the survivor's house
            // stand outside the arena.
            Object.FindFirstObjectByType<SurvivorRescue>().enabled = false;
            ZombieManager.Instance.DespawnAll();
            var clock = DayNightController.Instance;
            for (int i = 0; i < 4 && !clock.IsNight; i++) clock.SkipPhase();
            yield return null;
            var arena = DefenseZone.Current.Arena;

            Time.timeScale = 20f;
            float until = Time.realtimeSinceStartup + 30f;
            while (WaveDirector.Instance.WavesArrived == 0 && Time.realtimeSinceStartup < until) yield return null;
            Time.timeScale = 1f;
            Assert.Greater(WaveDirector.Instance.WavesArrived, 0, "a wave came");
            var zombies = ZombieManager.Instance.Active.Where(z => z.gameObject.activeSelf).ToList();
            Assert.IsNotEmpty(zombies);
            foreach (var z in zombies)
                Assert.IsTrue(arena.Contains(Vector2Int.FloorToInt(z.transform.position)), $"zombie at {z.transform.position} inside {arena}");
        }

        [UnityTest]
        public IEnumerator Leaving_LockedUntilThirdNight_ThenEndsInVictory()
        {
            yield return FoundCamp();
            var leave = LeavePoint.Instance;
            Assert.IsNotNull(leave);
            StringAssert.Contains("после 3-й ночи", leave.Prompt);

            var clock = DayNightController.Instance;
            for (int i = 0; i < 12; i++) clock.SkipPhase(); // three full days: morning of day 4
            yield return null;
            Assert.AreEqual(4, clock.Day);
            Assert.IsTrue(Location.Instance.CanLeave);
            StringAssert.Contains("Отправиться", leave.Prompt);

            var kotov = Ally.All.First(a => a.DisplayName == "Сергей Котов");
            var rifle = Resources.FindObjectsOfTypeAll<WeaponDefinition>().First(w => w.name == "Weapon_Rifle_Soyka");
            kotov.Arm(rifle);

            var panel = Object.FindFirstObjectByType<DeparturePanel>();
            panel.Open();
            Assert.IsTrue(panel.IsOpen);
            panel.Depart();
            Assert.AreEqual(SessionResult.Victory, GameSession.Instance.Result);
            Assert.AreEqual(3, JourneyState.Survivors.Count, "the hero and two survivors");
            Assert.Greater(JourneyState.Cargo.Count, 0);
            Assert.AreSame(rifle, Arsenal.AllyCarried[kotov.Definition.name], "his gun goes on with him");
            Assert.AreEqual(2, Arsenal.AllyCarried.Count);
        }

        [UnityTest]
        public IEnumerator DayPacks_ComeInGroupsOfOneToTen()
        {
            var packs = Object.FindFirstObjectByType<DayPackSpawner>();
            Assert.IsNotNull(packs);
            int before = ZombieManager.Instance.Active.Count;
            int n = packs.SpawnNow();
            Assert.GreaterOrEqual(n, 1);
            Assert.LessOrEqual(n, 10);
            var fresh = ZombieManager.Instance.Active.Skip(before).ToList();
            Assert.AreEqual(n, fresh.Count);
            Vector2 hero = _hero.transform.position;
            foreach (var z in fresh)
            {
                float d = Vector2.Distance(hero, z.transform.position);
                Assert.GreaterOrEqual(d, packs.MinDistance - 2.5f);
                Assert.LessOrEqual(d, packs.MaxDistance + 2.5f);
            }
            yield return null;
        }
    }
}
