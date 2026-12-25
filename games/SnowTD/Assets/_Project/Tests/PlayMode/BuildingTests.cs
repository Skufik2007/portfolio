using System.Collections;
using System.IO;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Core;
using SnowTD.Defense;
using SnowTD.Economy;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.LowLevel;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Stage 5 on the real test map: blueprints built by hand, turret magazines, repair, demolition, traps.</summary>
    public class BuildingTests
    {
        static readonly string ScreenshotDir = Path.Combine(Application.dataPath, "..", "TestResults", "screens");

        Mouse _mouse;
        Keyboard _keyboard;
        PlayerController _player;
        BuildModeController _build;
        ResourceBank _bank;
        InputSettings.BackgroundBehavior _savedBackground;
        InputSettings.EditorInputBehaviorInPlayMode _savedEditorInput;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            _savedBackground = InputSystem.settings.backgroundBehavior;
            _savedEditorInput = InputSystem.settings.editorInputBehaviorInPlayMode;
            InputSystem.settings.backgroundBehavior = InputSettings.BackgroundBehavior.IgnoreFocus;
            InputSystem.settings.editorInputBehaviorInPlayMode = InputSettings.EditorInputBehaviorInPlayMode.AllDeviceInputAlwaysGoesToGameView;
            _mouse = InputSystem.AddDevice<Mouse>("TestMouse");
            _keyboard = InputSystem.AddDevice<Keyboard>("TestKeyboard");
            SceneManager.LoadScene(SceneNames.TestMap);
            yield return null;
            yield return null;
            _player = Object.FindFirstObjectByType<PlayerController>();
            _player.GetComponent<HeroCommander>().SetDirectControl(true);
            var director = Object.FindFirstObjectByType<SnowTD.Waves.WaveDirector>();
            if (director != null) Object.Destroy(director);
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            ZombieManager.Instance.DespawnAll();
            TestScene.RemoveAllies();
            _build = BuildModeController.Instance;
            _bank = BaseStorage.Instance.Bank;
            yield return null;
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Time.timeScale = 1f;
            InputSystem.RemoveDevice(_mouse);
            InputSystem.RemoveDevice(_keyboard);
            InputSystem.settings.backgroundBehavior = _savedBackground;
            InputSystem.settings.editorInputBehaviorInPlayMode = _savedEditorInput;
            yield return null;
        }

        // ---------- helpers ----------

        BuildableDefinition Def(string displayName) => _build.Catalog.items.First(d => d.displayName == displayName);

        IEnumerator Teleport(Vector2 position)
        {
            _player.GetComponent<Rigidbody2D>().position = position;
            _player.transform.position = position;
            yield return null;
        }

        void SetMouse(Vector2 world, bool lmb)
        {
            Vector3 screen = Camera.main.WorldToScreenPoint(new Vector3(world.x, world.y, 0f));
            InputSystem.QueueStateEvent(_mouse, new MouseState { position = new Vector2(screen.x, screen.y) }.WithButton(MouseButton.Left, lmb));
        }

        IEnumerator Tap(Key key)
        {
            InputSystem.QueueStateEvent(_keyboard, new KeyboardState(key));
            yield return null;
            InputSystem.QueueStateEvent(_keyboard, new KeyboardState());
            yield return null;
        }

        IEnumerator ClickWorld(Vector2 world)
        {
            for (int i = 0; i < 3; i++) { SetMouse(world, false); yield return null; }
            SetMouse(world, true);
            yield return null;
            SetMouse(world, false);
            yield return null;
        }

        IEnumerator HoldF(float seconds)
        {
            float end = Time.time + seconds;
            while (Time.time < end)
            {
                InputSystem.QueueStateEvent(_keyboard, new KeyboardState(Key.F));
                yield return null;
            }
            InputSystem.QueueStateEvent(_keyboard, new KeyboardState());
            yield return null;
        }

        /// <summary>A free 1×1 cell a few steps from the hero, inside the camera view.</summary>
        Vector2Int FreeCellNear(Vector2 around, BuildableDefinition def)
        {
            for (int r = 2; r <= 5; r++)
            for (int dx = -r; dx <= r; dx++)
            for (int dy = -r; dy <= r; dy++)
            {
                if (Mathf.Max(Mathf.Abs(dx), Mathf.Abs(dy)) != r) continue;
                var cell = new Vector2Int(Mathf.FloorToInt(around.x) + dx, Mathf.FloorToInt(around.y) + dy);
                if (BuildPlacement.CanPlace(def, cell, 0, out _)) return cell;
            }
            Assert.Fail("no free cell near the hero");
            return default;
        }

        static Vector2 Center(Vector2Int cell) => new Vector2(cell.x + 0.5f, cell.y + 0.5f);

        /// <summary>Lays a paid blueprint and finishes it at once (the hold-F path has its own test).</summary>
        T BuildInstantly<T>(BuildableDefinition def, Vector2Int cell) where T : Component
        {
            Assert.IsTrue(_bank.TrySpend(def.cost), $"storage can pay for {def.displayName}");
            var site = Object.Instantiate(SitePrefab());
            site.Begin(def, cell, 0);
            Assert.IsTrue(site.AddWork(def.buildSeconds + 1f));
            return Object.FindObjectsByType<T>(FindObjectsSortMode.None)
                .OrderBy(c => ((Vector2)c.transform.position - Center(cell)).sqrMagnitude).First();
        }

        /// <summary>The construction-site prefab the build controller spawns, read from its serialized field.</summary>
        static ConstructionSite SitePrefab() => (ConstructionSite)typeof(BuildModeController)
                .GetField("sitePrefab", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)
                .GetValue(BuildModeController.Instance);

        // ---------- tests ----------

        [UnityTest]
        public IEnumerator Blueprint_PaidOnPlacement_BuiltByHoldingF()
        {
            var wall = Def("Деревянная стена");
            var cell = FreeCellNear(_player.transform.position, wall);
            int woodBefore = _bank.Get(ResourceType.Wood);

            yield return Tap(Key.X);
            Assert.IsTrue(BuildModeController.Active, "X opens build mode");
            _build.Select(wall);
            yield return ClickWorld(Center(cell));
            Assert.AreEqual(1, ConstructionSite.All.Count, "a blueprint is laid");
            Assert.AreEqual(woodBefore - 4, _bank.Get(ResourceType.Wood), "the wall is paid on placement");
            Capture("build_blueprint");
            yield return Tap(Key.X);
            Assert.IsFalse(BuildModeController.Active);
            Assert.AreEqual(1f, Time.timeScale, "closing build mode resumes time");

            yield return Teleport(Center(cell) + new Vector2(1.1f, 0f));
            Assert.IsFalse(WallHealthMap.Main.HasWall(cell));
            yield return HoldF(wall.buildSeconds + 0.6f);
            Assert.AreEqual(0, ConstructionSite.All.Count, "the blueprint is gone");
            Assert.IsTrue(WallHealthMap.Main.HasWall(cell), "holding F raises the wall");
        }

        [UnityTest]
        public IEnumerator Turret_SpendsAmmo_AndHeroRefillsFromStorage()
        {
            var def = Def("Пулемётная турель");
            var cell = FreeCellNear(_player.transform.position + Vector3.down * 2f, def);
            var mg = BuildInstantly<Turret>(def, cell);
            Assert.AreEqual(def, mg.Buildable);
            Assert.AreEqual(mg.Definition.ammoCapacity, mg.Ammo, "a new turret comes loaded");

            var walker = Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Ходок");
            var z = ZombieManager.Instance.Spawn(walker, Center(cell) + new Vector2(0f, -9f));
            float end = Time.time + 10f;
            while (Time.time < end && z.IsAlive) yield return null;
            Assert.Less(mg.Ammo, mg.Definition.ammoCapacity, "every shot draws on the magazine");

            int stock = _bank.Get(ResourceType.Ammo), before = mg.Ammo;
            yield return Teleport(Center(cell) + new Vector2(0.9f, 0f));
            yield return HoldF(1.5f);
            Assert.Greater(mg.Ammo, before, "hold F tops the magazine up");
            // The gun may still finish a burst while it is topped up, so storage pays at least what the magazine gained.
            Assert.LessOrEqual(_bank.Get(ResourceType.Ammo), stock - (mg.Ammo - before), "rounds come out of base storage");
        }

        [UnityTest]
        public IEnumerator Turret_WithEmptyMagazine_HoldsFire()
        {
            var def = Def("Пулемётная турель");
            var cell = FreeCellNear(_player.transform.position + Vector3.down * 2f, def);
            var mg = BuildInstantly<Turret>(def, cell);
            typeof(Turret).GetProperty(nameof(Turret.Ammo)).GetSetMethod(true).Invoke(mg, new object[] { 0 });
            Assert.IsTrue(mg.OutOfAmmo);
            foreach (var other in Turret.All.Where(t => t != mg).ToArray()) other.gameObject.SetActive(false); // map guns would shoot it

            var walker = Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Ходок");
            var z = ZombieManager.Instance.Spawn(walker, Center(cell) + new Vector2(0f, -8f));
            float hp = z.Health.Current;
            yield return new WaitForSeconds(3f);
            Assert.AreEqual(hp, z.Health.Current, "no free shots");
            Assert.AreEqual(0, mg.Ammo);
        }

        [UnityTest]
        public IEnumerator Repair_HealsWall_AndCostsWood()
        {
            var wall = Def("Деревянная стена");
            var cell = FreeCellNear(_player.transform.position, wall);
            WallHealthMap.Main.PlaceWall(cell, wall.wallTile);
            yield return null;
            Assert.IsTrue(StructureRegistry.TryGet(cell, out var breakable));
            breakable.TakeStructureDamage(200f, Center(cell) + Vector2.down);
            float damaged = breakable.Health;
            int wood = _bank.Get(ResourceType.Wood);

            yield return Teleport(Center(cell) + new Vector2(1.1f, 0f));
            yield return HoldF(2.5f);
            Assert.Greater(breakable.Health, damaged, "hold F repairs");
            Assert.Less(_bank.Get(ResourceType.Wood), wood, "repairs cost part of the wall's wood");
        }

        [UnityTest]
        public IEnumerator Demolish_RefundsPartOfTheCost()
        {
            var def = Def("Генератор");
            var cell = FreeCellNear(_player.transform.position, def);
            BuildInstantly<Generator>(def, cell);
            int scrap = _bank.Get(ResourceType.Scrap);
            yield return null;

            yield return Tap(Key.X);
            _build.SetDemolish();
            yield return ClickWorld(Center(cell));
            yield return Tap(Key.X);
            yield return null;
            Assert.AreEqual(0, Object.FindObjectsByType<Generator>(FindObjectsSortMode.None).Length, "demolished");
            Assert.AreEqual(scrap + 5, _bank.Get(ResourceType.Scrap), "half of 10 scrap comes back");
        }

        [UnityTest]
        public IEnumerator Traps_HurtStunAndSlow()
        {
            var walker = Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Ходок");
            Vector2 origin = (Vector2)_player.transform.position + new Vector2(0f, -3f);
            var spikesCell = FreeCellNear(origin, Def("Колья"));
            BuildInstantly<Trap>(Def("Колья"), spikesCell);
            var bearCell = FreeCellNear(origin, Def("Капкан"));
            BuildInstantly<Trap>(Def("Капкан"), bearCell);
            var wireCell = FreeCellNear(origin, Def("Колючая проволока"));
            BuildInstantly<Trap>(Def("Колючая проволока"), wireCell);
            yield return Teleport(new Vector2(-12f, 20f)); // out of sight: the zombies stand still

            var a = ZombieManager.Instance.Spawn(walker, Center(spikesCell));
            var b = ZombieManager.Instance.Spawn(walker, Center(bearCell));
            var c = ZombieManager.Instance.Spawn(walker, Center(wireCell));
            float end = Time.time + 0.6f;
            bool stunned = false, slowed = false;
            while (Time.time < end)
            {
                stunned |= b.Health.IsStunned;
                slowed |= c.SpeedMultiplier < 0.99f;
                yield return null;
            }
            Assert.Less(a.Health.Current, a.Health.Max, "spikes hurt");
            Assert.IsTrue(stunned, "the bear trap holds its victim");
            Assert.IsTrue(slowed, "barbed wire slows");
            Assert.IsTrue(Upkeep.Refillables.OfType<Trap>().Any(t => t.Kind == TrapKind.BearTrap && !t.Armed), "a sprung trap needs re-arming");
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
