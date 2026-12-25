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
using SnowTD.Defense;
using SnowTD.Economy;
using SnowTD.Research;
using SnowTD.Saves;
using SnowTD.Survival;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using UnityEngine.UIElements;

namespace SnowTD.Tests
{
    /// <summary>Stage 12b on «Лесной хутор»: the run is saved at dawn and comes back the same, menu and end screen included.</summary>
    public class SaveTests
    {
        PlayerController _hero;
        BuildModeController _build;
        readonly List<string> _notices = new List<string>();

        RunSave _justLoaded;

        void OnNotice(string text, NoticeKind kind)
        {
            _notices.Add(text);
            // Posted the moment the run is back, before any time passes: comparable to the last digit.
            if (text.EndsWith("Продолжаем с рассвета")) _justLoaded = RunSaver.Instance.Capture();
        }

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            Assert.AreEqual(SaveSandbox.Folder, SaveSystem.Folder, "tests never write into the player's folder");
            SaveSystem.Delete();
            Workshop.Reset();
            Arsenal.Reset();
            JourneyState.Reset();
            Notifications.Posted += OnNotice;
            yield return LoadForest();
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Notifications.Posted -= OnNotice;
            _notices.Clear();
            _justLoaded = null;
            Time.timeScale = 1f;
            SaveSystem.ClearPending();
            SaveSystem.Problem = string.Empty;
            SaveSystem.Delete();
            Workshop.Reset();
            Arsenal.Reset();
            JourneyState.Reset();
            InputFocus.Clear();
            yield return null;
        }

        IEnumerator LoadForest()
        {
            SceneManager.LoadScene(SceneNames.Forest);
            yield return null;
            yield return null;
            Find();
        }

        void Find()
        {
            _hero = Object.FindFirstObjectByType<PlayerController>();
            _build = BuildModeController.Instance;
        }

        IEnumerator FoundCamp()
        {
            var cell = Vector2Int.FloorToInt(_hero.transform.position) + new Vector2Int(0, 3);
            Assert.IsTrue(_build.BuildNow(_build.CatalogItem("Build_CampCore"), cell));
            yield return null;
            yield return null;
        }

        static IEnumerator ToNextDawn()
        {
            int day = DayNightController.Instance.Day;
            for (int i = 0; i < 4 && DayNightController.Instance.Day == day; i++) DayNightController.Instance.SkipPhase();
            yield return null;
        }

        IEnumerator Continue()
        {
            _justLoaded = null;
            Assert.IsTrue(SaveSystem.Continue());
            yield return null;
            yield return null;
            yield return null;
            Find();
            Assert.IsNull(SaveSystem.Pending);
            Assert.IsEmpty(SaveSystem.Problem);
        }

        /// <summary>First free cell of the build zone for a building, near the fire.</summary>
        Vector2Int Spot(BuildableDefinition def)
        {
            var zone = BaseCore.Current.BuildZone;
            foreach (var cell in zone.allPositionsWithin)
                if (BuildPlacement.CanPlace(def, cell, 0, out _)) return cell;
            Assert.Fail($"no room for {def.name}");
            return default;
        }

        Vector2Int Build(string item)
        {
            var def = _build.CatalogItem(item);
            var cell = Spot(def);
            Assert.IsTrue(_build.BuildNow(def, cell), item);
            return cell;
        }

        static string Sorted<T>(List<T> list) => string.Join("\n", list.Select(x => JsonUtility.ToJson(x)).OrderBy(x => x, System.StringComparer.Ordinal));

        static readonly System.Text.RegularExpressions.Regex Number = new System.Text.RegularExpressions.Regex(@"-?\d+(\.\d+)?([eE][-+]?\d+)?");

        /// <summary>The same text, with numbers equal up to the last digit of a float (it can shift on the way through the file).</summary>
        static void AssertClose(string a, string b, string what)
        {
            Assert.AreEqual(Number.Replace(a, "#"), Number.Replace(b, "#"), what);
            var x = Number.Matches(a);
            var y = Number.Matches(b);
            for (int i = 0; i < x.Count; i++)
            {
                double p = double.Parse(x[i].Value, System.Globalization.CultureInfo.InvariantCulture);
                double q = double.Parse(y[i].Value, System.Globalization.CultureInfo.InvariantCulture);
                Assert.AreEqual(p, q, 1e-6 * System.Math.Max(1.0, System.Math.Abs(p)), $"{what}: number {i} of\n{a}\nand\n{b}");
            }
        }

        static void AssertSame(RunSave a, RunSave b)
        {
            AssertClose(Sorted(a.walls), Sorted(b.walls), "walls");
            AssertClose(Sorted(a.mapStructures), Sorted(b.mapStructures), "map doors");
            AssertClose(Sorted(a.nodes), Sorted(b.nodes), "resource nodes");
            AssertClose(Sorted(a.structures), Sorted(b.structures), "structures");
            AssertClose(Sorted(a.turrets), Sorted(b.turrets), "turrets");
            AssertClose(Sorted(a.sites), Sorted(b.sites), "sites");
            AssertClose(Sorted(a.allies), Sorted(b.allies), "allies");
            AssertClose(Sorted(a.zombies), Sorted(b.zombies), "zombies");
            AssertClose(Sorted(a.stores), Sorted(b.stores), "stores");
            CollectionAssert.AreEquivalent(a.openCaches, b.openCaches, "caches");
            CollectionAssert.AreEquivalent(a.revealedRooms, b.revealedRooms, "rooms");
            CollectionAssert.AreEquivalent(a.rescue.usedHouses, b.rescue.usedHouses, "houses");
            CollectionAssert.AreEquivalent(a.workshop.done, b.workshop.done);
            CollectionAssert.AreEquivalent(a.workshop.blueprints, b.workshop.blueprints);
            Assert.AreEqual(JsonUtility.ToJson(a.hero), JsonUtility.ToJson(b.hero), "hero");
            // Everything else in one go: lists compared above are cleared, only the stamp may differ.
            foreach (var s in new[] { a, b })
            {
                s.walls.Clear(); s.mapStructures.Clear(); s.nodes.Clear(); s.structures.Clear(); s.turrets.Clear(); s.sites.Clear();
                s.allies.Clear(); s.zombies.Clear(); s.stores.Clear(); s.openCaches.Clear(); s.revealedRooms.Clear();
                s.rescue.usedHouses.Clear(); s.workshop.done.Clear(); s.workshop.blueprints.Clear();
                s.savedAt = string.Empty;
            }
            Assert.AreEqual(JsonUtility.ToJson(a), JsonUtility.ToJson(b), "the rest");
        }

        [UnityTest]
        public IEnumerator Dawn_SavesTheRun_AndItComesBackTheSame()
        {
            Assert.AreEqual(SaveStatus.None, SaveSystem.Read().Status);
            yield return FoundCamp();
            var bank = BaseStorage.Instance.Bank;
            foreach (ResourceType t in System.Enum.GetValues(typeof(ResourceType))) bank.Add(t, 500);
            Assert.IsTrue(BaseCore.Current.TryUpgrade());
            BaseCore.Current.Health.TakeDamage(new DamageInfo(70f, DamageKind.Melee, Vector2.zero, Vector2.zero, null));

            // Base: a storehouse, spikes half used, a lamp of each kind of stock, two turrets, a wall, a blueprint.
            Build("Build_Stockpile");
            Build("Build_Spikes");
            Build("Build_Generator");
            Build("Build_Campfire");
            Build("Build_Workbench");
            Build("Build_TurretMG");
            yield return null;
            Build("Build_TurretShotgun");
            yield return null;
            yield return null;
            var spikes = Object.FindFirstObjectByType<Trap>();
            spikes.RestoreCharges(5);
            Object.FindFirstObjectByType<Generator>().RestoreFuel(21.5f);
            var mg = Turret.All.First(t => t.Buildable.name == "Build_TurretMG");
            Assert.IsTrue(mg.TryUpgrade());
            mg.CyclePriority();
            mg.SetSwitchedOn(false);
            mg.Health.TakeDamage(new DamageInfo(33f, DamageKind.Melee, Vector2.zero, Vector2.zero, null));
            var wreck = Turret.All.First(t => t.Buildable.name == "Build_TurretShotgun");
            wreck.Health.TakeDamage(new DamageInfo(99999f, DamageKind.Melee, Vector2.zero, Vector2.zero, null));
            var wallDef = _build.Catalog.items.First(d => d != null && d.IsWall);
            var wallCell = Build(wallDef.name); // after the blast
            StructureRegistry.TryGet(wallCell, out var wall);
            wall.TakeStructureDamage(40f, Vector2.zero);
            var siteDef = _build.CatalogItem("Build_Heater");
            _build.LaySite(siteDef, Spot(siteDef), 0).AddWork(siteDef.buildSeconds * 0.4f);

            // Map: a felled tree, one half cut, a wall gone, a door broken and one worn, a case, the store, a room.
            var trees = ResourceNode.All.Where(n => n.Kind == ResourceNodeKind.Tree).OrderByDescending(n => n.Remaining).ToArray();
            Vector2 stump = trees[0].Position;
            trees[0].Work(1000f, new Carry(1000f));
            Assert.IsTrue(trees[0].IsDepleted);
            trees[1].RestoreLeft(new[] { 1 });
            var mapWall = StructureRegistry.All.First(kv => WallHealthMap.Main.HasWall(kv.Key) && kv.Key != wallCell);
            var goneCell = mapWall.Key;
            mapWall.Value.TakeStructureDamage(99999f, Vector2.zero);
            var doors = Structure.All.Where(s => s.GetComponent<Door>() != null).Take(2).ToArray();
            Vector2 brokenDoor = doors[0].Position;
            doors[0].Health.TakeDamage(new DamageInfo(99999f, DamageKind.Melee, Vector2.zero, Vector2.zero, null));
            doors[1].Health.TakeDamage(new DamageInfo(12f, DamageKind.Melee, Vector2.zero, Vector2.zero, null));
            LootCache.All.First(c => c.Weapon != null && c.Weapon.name == "Weapon_SMG_Shmel").Work(10f, _hero.gameObject);
            LootCache.All.First(c => c.Blueprint == "tsnip").Work(10f, _hero.gameObject);
            LockedStore.All[0].Work(15f, _hero.gameObject);
            var room = RoomFog.All[0];
            var roomCell = room.Room.min;
            room.RestoreRevealed();
            Object.FindFirstObjectByType<SurvivorRescue>().Restore(new RescueSave { held = 1, usedHouses = new List<int> { 2 } });

            // Research, arsenal, journey.
            Workshop.Current.Grant("tshot");
            Assert.IsTrue(Workshop.Current.StartResearch(TechTree.Node("tsnip"), bank));
            Workshop.Current.Work(3f, bank);
            Assert.AreEqual(2, Workshop.Current.Enqueue(TechTree.Recipes.First(r => Workshop.Current.RecipeKnown(r)), 2, bank));
            Arsenal.Store(SaveCatalog.Load().Weapon("Weapon_Rifle_Soyka"));

            // Hero, out of reach of the fire and the storehouse: there he would restock the moment the run goes on.
            var away = (Vector2)_hero.transform.position + new Vector2(0f, -7f);
            _hero.GetComponent<Rigidbody2D>().position = away;
            _hero.transform.position = away;
            _hero.GetComponent<Health>().TakeDamage(new DamageInfo(21f, DamageKind.Status, Vector2.zero, Vector2.zero, null));
            var body = _hero.GetComponent<Survivor>().State;
            body.Restore(new BodySave { celsius = 35.5f, bleeding = true, infection = 12f, hunger = 44f, medkits = 1 });
            _hero.GetComponent<PlayerBuilder>().Backpack.Add(ResourceType.Wood, 3);
            _hero.GetComponent<PlayerWeapons>().Ammo.Take(SaveCatalog.Load().ammo[0], 3);

            // Squad: one with a new gun on guard, one downed.
            Assert.GreaterOrEqual(Ally.All.Count, 2);
            var guard = Ally.All[0];
            guard.Arm(SaveCatalog.Load().Weapon("Weapon_Revolver_Poloz"));
            for (int i = 0; i < 6; i++) guard.AddKill();
            guard.Command(AllyOrder.Guard, mg.Position, mg.transform);
            guard.Carry.Add(ResourceType.Scrap, 2);
            var downed = Ally.All[1];
            downed.Health.TakeDamage(new DamageInfo(99999f, DamageKind.Status, Vector2.zero, Vector2.zero, null));
            Assert.IsTrue(downed.IsDowned);
            string downedName = downed.DisplayName;

            for (int i = 0; i < 3; i++) DayNightController.Instance.SkipPhase(); // into the night: it clears the map outside the arena
            Assert.IsTrue(DayNightController.Instance.IsNight);
            // Zombies left over from the night: a cripple and an armoured one, far from everybody.
            var zombies = SaveCatalog.Load().zombies;
            var far = _hero.transform.position + new Vector3(-30f, 25f, 0f);
            var walker = ZombieManager.Instance.Spawn(zombies.First(z => !z.startsCrawling && z.special == ZombieSpecial.None), far);
            walker.BecomeCrawler();
            var tank = ZombieManager.Instance.Spawn(zombies.First(z => z.special == ZombieSpecial.Tanky), far + Vector3.right * 2f);
            tank.Armor.Restore(tank.Armor.Suit * 0.5f, 0f, tank.Armor.Shield);

            yield return ToNextDawn();
            CollectionAssert.Contains(_notices, "Игра сохранена");
            var saved = SaveSystem.Read();
            Assert.AreEqual(SaveStatus.Ok, saved.Status);
            var a = saved.Save;
            Assert.AreEqual(2, a.day);
            Assert.AreEqual(SceneNames.Forest, a.scene);
            Assert.GreaterOrEqual(a.zombies.Count, 2);
            Assert.AreEqual(2, a.turrets.Count);
            Assert.AreEqual(1, a.turrets.Count(t => t.health <= 0f), "the wreck");
            Assert.AreEqual(1, a.sites.Count);

            _notices.Clear();
            yield return Continue();
            CollectionAssert.AreEqual(new[] { "День 2. Продолжаем с рассвета" }, _notices, "nothing is built, found or announced a second time");
            AssertSame(a, _justLoaded);

            // The scene itself, not only its numbers.
            Assert.IsNotNull(BaseCore.Current);
            Assert.IsFalse(DayNightController.Instance.Paused);
            Assert.AreEqual(1, Location.Instance.NightsSurvived);
            Assert.IsFalse(WallHealthMap.Main.HasWall(goneCell));
            Assert.AreEqual(wallDef.wallTile.name, WallHealthMap.Main.TileAt(wallCell).name);
            Assert.IsFalse(Structure.All.Any(s => (s.Position - brokenDoor).sqrMagnitude < 0.01f));
            Assert.IsFalse(ResourceNode.All.Any(n => (n.Position - stump).sqrMagnitude < 0.01f), "the tree stays felled");
            Assert.IsFalse(RoomFog.All.Any(r => r.Room.min == roomCell));
            Assert.AreEqual(1, Object.FindObjectsByType<TurretWreck>(FindObjectsSortMode.None).Length);
            Assert.IsTrue(Ally.All.Single(x => x.DisplayName == downedName).IsDowned);
            var again = Ally.All.First(x => !x.IsDowned && x.Order == AllyOrder.Guard);
            Assert.AreEqual("Build_TurretMG", again.GuardTarget.GetComponent<Turret>().Buildable.name);
        }

        [UnityTest]
        public IEnumerator LoadedRun_GoesOn_AndSavesTheNextDawn()
        {
            yield return FoundCamp();
            yield return ToNextDawn();
            Assert.IsTrue(SaveSystem.Continue());
            yield return null;
            yield return null;
            yield return null;
            Find();
            Assert.IsNotNull(BaseCore.Current);
            float before = DayNightController.Instance.Cycle.PhaseElapsed;
            yield return new WaitForSeconds(0.5f);
            Assert.Greater(DayNightController.Instance.Cycle.PhaseElapsed, before, "the clock runs");
            yield return ToNextDawn();
            var read = SaveSystem.Read();
            Assert.AreEqual(3, read.Save.day);
            Assert.AreEqual(2, Location.Instance.NightsSurvived);
            Assert.IsTrue(File.Exists(SaveSystem.FilePath + SaveFile.SpareSuffix), "yesterday's dawn stays as a spare");

            // Losing the campfire ends the run but not the save, and the end screen offers the way back.
            BaseCore.Current.Health.TakeDamage(new DamageInfo(99999f, DamageKind.Melee, Vector2.zero, Vector2.zero, null));
            yield return null;
            Assert.AreEqual(SessionResult.Defeat, GameSession.Instance.Result);
            Assert.AreEqual(SaveStatus.Ok, SaveSystem.Read().Status);
            var button = Element<Button>("end-continue");
            Assert.AreEqual(DisplayStyle.Flex, button.resolvedStyle.display);
            Click(button);
            yield return null;
            yield return null;
            yield return null;
            Assert.AreEqual(SessionResult.Playing, GameSession.Instance.Result);
            Assert.AreEqual(3, DayNightController.Instance.Day);
            Assert.AreEqual(1f, Time.timeScale);
        }

        [UnityTest]
        public IEnumerator Victory_RemovesTheSave()
        {
            yield return FoundCamp();
            yield return ToNextDawn();
            Assert.AreEqual(SaveStatus.Ok, SaveSystem.Read().Status);
            GameSession.Instance.End(SessionResult.Victory, "Тест");
            yield return null;
            Assert.AreEqual(SaveStatus.None, SaveSystem.Read().Status);
            Assert.AreEqual(DisplayStyle.None, Element<Button>("end-continue").resolvedStyle.display);
        }

        [UnityTest]
        public IEnumerator Menu_OffersTheSavedRun_AndAsksBeforeANewOne()
        {
            yield return FoundCamp();
            yield return ToNextDawn();
            yield return LoadMenu();
            var cont = Element<Button>("continue");
            Assert.AreEqual(DisplayStyle.Flex, cont.resolvedStyle.display);
            StringAssert.Contains("день 2", Element<Label>("continue-info").text);

            Click(Element<Button>("play-forest"));
            yield return null;
            yield return null;
            Assert.AreEqual(SceneNames.MainMenu, SceneManager.GetActiveScene().name, "asks first");
            Assert.AreEqual(DisplayStyle.Flex, Element<VisualElement>("confirm-panel").resolvedStyle.display);
            Click(Element<Button>("confirm-back"));
            yield return null;
            Assert.AreEqual(DisplayStyle.Flex, Element<VisualElement>("main-panel").resolvedStyle.display);

            Click(cont);
            yield return null;
            yield return null;
            yield return null;
            Assert.AreEqual(SceneNames.Forest, SceneManager.GetActiveScene().name);
            Assert.AreEqual(2, DayNightController.Instance.Day);
        }

        [UnityTest]
        public IEnumerator Menu_WithoutASave_StartsAtOnce_AndADamagedOneIsExplained()
        {
            yield return LoadMenu();
            Assert.AreEqual(DisplayStyle.None, Element<Button>("continue").resolvedStyle.display);
            Assert.AreEqual(DisplayStyle.None, Element<Label>("save-problem").resolvedStyle.display);

            Directory.CreateDirectory(SaveSystem.Folder);
            File.WriteAllText(SaveSystem.FilePath, "SnowTD-run 1 torn\n{");
            yield return LoadMenu();
            Assert.AreEqual(DisplayStyle.None, Element<Button>("continue").resolvedStyle.display);
            StringAssert.Contains("повреждено", Element<Label>("save-problem").text);
            Click(Element<Button>("play-forest"));
            yield return null;
            yield return null;
            Assert.AreEqual(SceneNames.Forest, SceneManager.GetActiveScene().name, "a new run is always possible");

            File.WriteAllText(SaveSystem.FilePath, SaveFile.Encode(new RunSave(), RunSave.Version + 1));
            yield return LoadMenu();
            StringAssert.Contains("другой версии", Element<Label>("save-problem").text);
        }

        [UnityTest]
        public IEnumerator TestMap_NeverSaves()
        {
            SceneManager.LoadScene(SceneNames.TestMap);
            yield return null;
            yield return null;
            Assert.IsNull(RunSaver.Instance);
            yield return ToNextDawn();
            Assert.AreEqual(SaveStatus.None, SaveSystem.Read().Status);
        }

        static IEnumerator LoadMenu()
        {
            SceneManager.LoadScene(SceneNames.MainMenu);
            yield return null;
            yield return null;
            yield return null;
        }

        static T Element<T>(string name) where T : VisualElement
        {
            foreach (var doc in Object.FindObjectsByType<UIDocument>(FindObjectsSortMode.None))
            {
                var e = doc.rootVisualElement.Q<T>(name);
                if (e != null) return e;
            }
            Assert.Fail($"no element '{name}'");
            return null;
        }

        static void Click(VisualElement element)
        {
            using var e = ClickEvent.GetPooled();
            e.target = element;
            element.SendEvent(e);
        }
    }
}
