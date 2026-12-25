using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using UnityEngine.Tilemaps;

namespace SnowTD.Tests
{
    /// <summary>Horde behaviour on the real test map: chasing, wall breaking via the flow field, hearing, and a 300-zombie load test.</summary>
    public class ZombieTests
    {
        static readonly string ScreenshotDir = Path.Combine(Application.dataPath, "..", "TestResults", "screens");

        PlayerController _player;
        Health _playerHealth;
        ZombieManager _manager;
        FlowFieldService _flow;
        WallHealthMap _walls;
        Tilemap _wallTiles;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(SceneNames.TestMap);
            yield return null;
            yield return null;
            _player = Object.FindFirstObjectByType<PlayerController>();
            _player.GetComponent<HeroCommander>().SetDirectControl(true); // scripted input / no auto-fire from strategy mode
            _playerHealth = _player.GetComponent<Health>();
            _manager = ZombieManager.Instance;
            _flow = FlowFieldService.Instance;
            _walls = Object.FindFirstObjectByType<WallHealthMap>();
            _wallTiles = _walls.GetComponent<Tilemap>();
            Object.Destroy(Object.FindFirstObjectByType<SnowTD.Waves.WaveDirector>()); // it would un-pause the spawner at daybreak
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            // Horde-behaviour tests: the base defences would shoot the test zombies (covered by TurretTests).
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

        static ZombieDefinition Type(string displayName) =>
            Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == displayName);

        IEnumerator MovePlayer(Vector2 position)
        {
            var rb = _player.GetComponent<Rigidbody2D>();
            rb.position = position;
            _player.transform.position = position;
            yield return null;
        }

        [UnityTest]
        public IEnumerator Walker_SeesPlayer_ChasesAndHurtsThem()
        {
            yield return MovePlayer(new Vector2(0.5f, -1.5f));
            var z = _manager.Spawn(Type("Ходок"), new Vector2(4.5f, -1.5f));
            z.Facing = 90f; // facing west, toward the player

            float start = _playerHealth.Current;
            float end = Time.time + 8f;
            while (Time.time < end && _playerHealth.Current >= start) yield return null;

            Assert.AreEqual(ZombieState.Chase, z.State);
            Assert.Less(_playerHealth.Current, start, "the walker should reach and bite the player");
            Capture("zombie_chase");
        }

        [UnityTest]
        public IEnumerator ClosedBase_ZombieBreaksWeakestWall_ThenHitsCore()
        {
            yield return MovePlayer(new Vector2(-26.5f, -26.5f)); // far away: the zombie goes for the core
            var metal = _wallTiles.GetTile(new Vector3Int(7, 3, 0));
            Assert.IsNotNull(metal, "east wall should be metal");
            foreach (var cell in GateCells()) _walls.PlaceWall(cell, metal);
            yield return null;
            yield return null;

            var destroyed = new List<Vector2Int>();
            var woodBefore = new HashSet<Vector2Int>();
            foreach (var pos in _wallTiles.cellBounds.allPositionsWithin)
                if (_wallTiles.GetTile(pos) != null && _wallTiles.GetTile(pos) != metal) woodBefore.Add(new Vector2Int(pos.x, pos.y));
            _walls.WallDestroyed += destroyed.Add;
            int rebuildsBefore = _flow.Rebuilds;

            var core = Object.FindFirstObjectByType<BaseCore>().Health;
            float coreStart = core.Current;
            var z = _manager.Spawn(Type("Ходок"), new Vector2(0.5f, 10.5f));
            Time.timeScale = 6f;
            float gameStart = Time.time;
            float end = Time.realtimeSinceStartup + 40f;
            while (Time.realtimeSinceStartup < end && core.Current >= coreStart) yield return null;
            Time.timeScale = 1f;

            Assert.IsNotEmpty(destroyed, $"a closed base must be broken into; after {Time.time - gameStart:0} s the zombie is {z.State} at {(Vector2)z.transform.position}, alive: {z.IsAlive}, health {z.Health.Current:0}, active: {z.gameObject.activeInHierarchy}");
            Assert.IsTrue(destroyed.All(woodBefore.Contains), "the zombie should break wood (300 HP), not metal (900 HP)");
            Assert.Greater(_flow.Rebuilds, rebuildsBefore, "flow fields should rebuild after a wall falls");
            Assert.Less(core.Current, coreStart, "after breaking in, the zombie should attack the core");
            Capture("zombie_breach");
        }

        [UnityTest]
        public IEnumerator BreachOneCellWide_ZombieSlidesOffTheCorner()
        {
            yield return MovePlayer(new Vector2(-26.5f, -26.5f));
            var metal = _wallTiles.GetTile(new Vector3Int(7, 3, 0));
            foreach (var cell in GateCells()) _walls.PlaceWall(cell, metal);
            Assert.IsTrue(_walls.RemoveWall(new Vector2Int(0, 5), out _, out _), "a wooden wall in the north side");
            yield return null;
            yield return null;

            // On the edge of the hole's column: straight ahead is the corner of the next wall, the way through is half a cell aside.
            var z = _manager.Spawn(Type("Ходок"), new Vector2(0.002f, 6.34f));
            float end = Time.time + 6f;
            while (Time.time < end && z.transform.position.y > 5f) yield return null;
            Assert.Less(z.transform.position.y, 5f, $"stuck on the corner at {(Vector2)z.transform.position}, {z.State}");
        }

        [UnityTest]
        public IEnumerator ZombieBehindTheFire_IsShotOverIt()
        {
            var core = Object.FindFirstObjectByType<BaseCore>();
            Vector2 fire = core.transform.position;
            yield return MovePlayer(fire + new Vector2(0f, -3f));
            _player.GetComponent<HeroCommander>().SetDirectControl(false); // the hero picks targets and fires on their own
            var z = _manager.Spawn(Type("Ходок"), fire + new Vector2(0f, 1.3f));
            float end = Time.time + 12f;
            while (Time.time < end && z.IsAlive) yield return null;
            Assert.IsFalse(z.IsAlive, $"the fire hides it: {(Vector2)z.transform.position - fire} from the fire, hero {(Vector2)_player.transform.position - fire}, camp {core.Health.Normalized:P0}");
        }

        [UnityTest]
        public IEnumerator PreyBehindAStockpile_IsReachedRoundIt()
        {
            // Seen over the low storehouse, but the way there is round it.
            var build = SnowTD.Building.BuildModeController.Instance;
            var store = build.CatalogItem("Build_Stockpile");
            build.LaySite(store, new Vector2Int(-27, -25), 0).AddWork(store.buildSeconds + 1f);
            yield return MovePlayer(new Vector2(-26f, -25.7f));
            yield return null;
            var z = _manager.Spawn(Type("Танк"), new Vector2(-26f, -22.3f));
            z.Facing = 180f;
            float end = Time.time + 15f;
            while (Time.time < end && Vector2.Distance(z.transform.position, _player.transform.position) > 1.4f) yield return null;
            Assert.Less(Vector2.Distance(z.transform.position, _player.transform.position), 1.5f, $"{z.State} at {(Vector2)z.transform.position}");
        }

        [UnityTest]
        public IEnumerator OpenGate_ZombieWalksAroundWalls_WithoutBreakingAny()
        {
            yield return MovePlayer(new Vector2(-26.5f, -26.5f));
            var destroyed = new List<Vector2Int>();
            _walls.WallDestroyed += destroyed.Add;
            var core = Object.FindFirstObjectByType<BaseCore>().Health;
            float coreStart = core.Current;

            _manager.Spawn(Type("Ходок"), new Vector2(0.5f, 10.5f)); // north side: the gates are south and east
            Time.timeScale = 6f;
            float end = Time.realtimeSinceStartup + 30f;
            while (Time.realtimeSinceStartup < end && core.Current >= coreStart) yield return null;
            Time.timeScale = 1f;

            Assert.Less(core.Current, coreStart, "the zombie should reach the core through a gate");
            Assert.IsEmpty(destroyed, "with a gate open no wall should be broken");
        }

        [UnityTest]
        public IEnumerator Noise_OutOfSight_ZombieInvestigates()
        {
            yield return MovePlayer(new Vector2(-20.5f, -12.5f));
            var z = _manager.Spawn(Type("Ходок"), new Vector2(-8.5f, -12.5f));
            z.Facing = -90f; // facing east, away from the player
            yield return new WaitForSeconds(0.3f);
            float before = Vector2.Distance(z.transform.position, _player.transform.position);

            NoiseEvents.Emit(_player.transform.position, 20f);
            yield return new WaitForSeconds(2.5f);

            Assert.That(z.State == ZombieState.Investigate || z.State == ZombieState.Chase, $"state was {z.State}");
            Assert.Less(Vector2.Distance(z.transform.position, _player.transform.position), before - 1f);
        }

        [UnityTest]
        public IEnumerator Horde300_RunsWithinFrameBudget()
        {
            yield return MovePlayer(new Vector2(0.5f, -1.5f));
            var types = new[] { Type("Ходок"), Type("Бегун"), Type("Ползун"), Type("Толстяк"), Type("Крикун") };
            var grid = _flow.Grid;
            var rng = new System.Random(3);
            int spawned = 0;
            while (spawned < 300)
            {
                int idx = rng.Next(grid.Count);
                if (grid.IsBlocked(idx) || grid.IsBreakable(idx)) continue;
                Vector2 p = _flow.CenterOf(idx);
                if (Vector2.Distance(p, _player.transform.position) < 12f) continue;
                _manager.Spawn(types[spawned % types.Length], p);
                spawned++;
            }
            for (int i = 0; i < 30; i++) yield return null; // warm-up

            var frames = new List<float>();
            float end = Time.realtimeSinceStartup + 4f;
            float last = Time.realtimeSinceStartup;
            while (Time.realtimeSinceStartup < end)
            {
                yield return null;
                float now = Time.realtimeSinceStartup;
                frames.Add((now - last) * 1000f);
                last = now;
            }
            frames.Sort();
            float avg = frames.Average();
            float p95 = frames[(int)(frames.Count * 0.95f)];
            Debug.Log($"[Horde300] alive {_manager.AliveCount}, frames {frames.Count}, avg {avg:F2} ms, p95 {p95:F2} ms");
            Capture("horde_300");
            Assert.GreaterOrEqual(_manager.AliveCount, 280);
            Assert.Less(avg, 33.3f, "editor batch budget: under 30 FPS means the player build would be far below 60");
        }

        static IEnumerable<Vector2Int> GateCells()
        {
            for (int x = -1; x <= 1; x++) yield return new Vector2Int(x, -5); // south gate
            for (int y = -1; y <= 1; y++) yield return new Vector2Int(7, y);  // east gate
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
