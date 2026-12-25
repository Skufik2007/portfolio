using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;
using UnityEngine.Tilemaps;

namespace SnowTD.Tests
{
    /// <summary>
    /// Not a check: sends many lone walkers at a closed base from all sides and writes down every one that gets stuck.
    /// Run explicitly: -testFilter SnowTD.Tests.StallHunt
    /// </summary>
    [Explicit("Long search, run on request")]
    public class StallHunt
    {
        [UnityTest, Timeout(3000000)]
        public IEnumerator ClosedBase_ManyApproaches()
        {
            var report = new List<string>();
            int walkers = 0;
            for (int round = 0; round < 12; round++)
            {
                SceneManager.LoadScene(SceneNames.TestMap);
                yield return null;
                yield return null;
                var hero = Object.FindFirstObjectByType<PlayerController>();
                hero.GetComponent<HeroCommander>().SetDirectControl(true);
                Object.Destroy(Object.FindFirstObjectByType<SnowTD.Waves.WaveDirector>());
                Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
                foreach (var t in Object.FindObjectsByType<SnowTD.Defense.Turret>(FindObjectsSortMode.None)) t.gameObject.SetActive(false);
                ZombieManager.Instance.DespawnAll();
                TestScene.RemoveAllies();
                yield return null;
                hero.GetComponent<Rigidbody2D>().position = new Vector2(-26.5f, -26.5f);
                hero.transform.position = new Vector2(-26.5f, -26.5f);
                var walls = Object.FindFirstObjectByType<WallHealthMap>();
                var metal = walls.GetComponent<Tilemap>().GetTile(new Vector3Int(7, 3, 0));
                for (int x = -1; x <= 1; x++) walls.PlaceWall(new Vector2Int(x, -5), metal);
                for (int y = -1; y <= 1; y++) walls.PlaceWall(new Vector2Int(7, y), metal);
                yield return null;
                yield return null;
                var core = Object.FindFirstObjectByType<BaseCore>().Health;
                core.SetMax(1e6f);
                core.Restore(1e6f);
                var walker = Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Ходок");
                var rng = new System.Random(round);
                for (int i = 0; i < 14; i++)
                {
                    float a = (i + (float)rng.NextDouble()) / 14f * Mathf.PI * 2f;
                    Vector2 p = new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * (10f + (float)rng.NextDouble() * 6f);
                    if (Physics2D.OverlapCircle(p, 0.4f, Layers.ObstaclesMask) != null) continue;
                    ZombieManager.Instance.Spawn(walker, p);
                    walkers++;
                }
                var watch = new StallWatch();
                Time.timeScale = 6f;
                float end = Time.time + 90f;
                float realEnd = Time.realtimeSinceStartup + 60f;
                while (Time.time < end && Time.realtimeSinceStartup < realEnd && Time.timeScale > 0f) { watch.Sample(); yield return null; }
                if (Time.time < end) report.Add($"round {round}: stopped early at {90f - (end - Time.time):0} s, session {GameSession.Instance?.Result} {GameSession.Instance?.Reason}, day {SnowTD.World.DayNightController.Instance?.Day} {SnowTD.World.DayNightController.Instance?.Phase}, hero {hero.GetComponent<SnowTD.Combat.Health>().Current:0} hp at {(Vector2)hero.transform.position}");
                Time.timeScale = 1f;
                foreach (var c in watch.Cases) report.Add($"round {round}: {c}");
            }
            report.Insert(0, $"{walkers} walkers, {report.Count} stalls");
            string dir = Path.Combine(Application.dataPath, "..", "TestResults", "playthrough");
            Directory.CreateDirectory(dir);
            File.WriteAllLines(Path.Combine(dir, "stall-hunt.txt"), report);
            Debug.Log("HUNT " + report[0]);
        }
    }
}
