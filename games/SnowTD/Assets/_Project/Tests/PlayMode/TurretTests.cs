using System.Collections;
using System.IO;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Defense;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Turrets on the real test map: anti-tank gun at the south gate and the mortar inside the base.</summary>
    public class TurretTests
    {
        static readonly string ScreenshotDir = Path.Combine(Application.dataPath, "..", "TestResults", "screens");

        ZombieManager _manager;
        PlayerController _player;
        Turret _antiTank, _mortar;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(Core.SceneNames.TestMap);
            yield return null;
            yield return null;
            _manager = ZombieManager.Instance;
            _player = Object.FindFirstObjectByType<PlayerController>();
            _player.GetComponent<HeroCommander>().SetDirectControl(true); // scripted input / no auto-fire from strategy mode
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            _manager.DespawnAll();
            TestScene.RemoveAllies();
            var turrets = Object.FindObjectsByType<Turret>(FindObjectsSortMode.None);
            _antiTank = turrets.First(t => t.Definition.fireKind == TurretFireKind.Direct);
            _mortar = turrets.First(t => t.Definition.fireKind == TurretFireKind.Mortar);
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
        public IEnumerator Footprint_RegistersBreakableCells()
        {
            yield return null;
            Vector2 p = _antiTank.transform.position;
            int cells = 0;
            for (int dx = -1; dx <= 0; dx++)
            for (int dy = -1; dy <= 0; dy++)
                if (StructureRegistry.TryGet(new Vector2Int(Mathf.FloorToInt(p.x) + dx, Mathf.FloorToInt(p.y) + dy), out var s) && s.IsIntact) cells++;
            Assert.AreEqual(4, cells, "the 2×2 anti-tank gun should own four breakable cells");
            Assert.IsTrue(StructureRegistry.TryGet(StructureRegistry.CellOf(_mortar.transform.position), out _), "mortar cell");
        }

        [UnityTest]
        public IEnumerator AntiTank_ShootsColumnApproachingFromSouth()
        {
            _mortar.gameObject.SetActive(false);
            yield return MovePlayer(new Vector2(4f, -4.5f));
            var walker = Type("Ходок");
            var column = Enumerable.Range(0, 3).Select(i => _manager.Spawn(walker, new Vector2(4.5f, -20.5f - i * 0.8f))).ToArray();

            float end = Time.time + 20f;
            bool captured = false;
            while (Time.time < end && column.Any(z => z.IsAlive))
            {
                if (!captured && _antiTank.Target != null && column.Any(z => z.Health.Current < z.Health.Max)) { Capture("turret_at"); captured = true; }
                yield return null;
            }
            if (!captured) Capture("turret_at");

            int dead = column.Count(z => !z.IsAlive);
            Debug.Log($"[TurretTests] AT gun killed {dead}/3, gun angle {_antiTank.GunAngle:F0}");
            Assert.GreaterOrEqual(dead, 2, "120-damage AP shells should cut down most of the column before it reaches the gun");
            Assert.IsTrue(_antiTank.Health.IsAlive);
        }

        [UnityTest]
        public IEnumerator Mortar_ShellsCrowdOutOfSight()
        {
            _antiTank.gameObject.SetActive(false);
            yield return MovePlayer(new Vector2(-4.5f, -12f));
            var walker = Type("Ходок");
            var crowd = Enumerable.Range(0, 6)
                .Select(i => _manager.Spawn(walker, new Vector2(-12.5f + (i % 3) * 0.7f, -16.5f - (i / 3) * 0.7f))).ToArray();
            foreach (var z in crowd) z.State = ZombieState.Stunned; // hold them in place

            float end = Time.time + 14f;
            bool shellSeen = false;
            while (Time.time < end && crowd.Count(z => z.Health.Current < z.Health.Max) < 3)
            {
                foreach (var z in crowd) if (z.IsAlive) z.Health.Stun(0.5f);
                if (!shellSeen && Object.FindFirstObjectByType<MortarShell>() != null)
                {
                    shellSeen = true;
                    yield return new WaitForSeconds(1.1f);
                    Capture("turret_mortar_flight");
                }
                yield return null;
            }
            Capture("turret_mortar_impact");

            int hurt = crowd.Count(z => z.Health.Current < z.Health.Max);
            Debug.Log($"[TurretTests] mortar hurt {hurt}/6");
            Assert.IsTrue(shellSeen, "the mortar should have fired");
            Assert.GreaterOrEqual(hurt, 3, "one shell should hit several zombies in a tight group");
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
