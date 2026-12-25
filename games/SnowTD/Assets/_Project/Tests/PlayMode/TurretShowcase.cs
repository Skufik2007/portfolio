using System.Collections;
using System.IO;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>
    /// Not a check: records a staged wave against the south defences to TestResults/showcase/*.jpg for a visual review.
    /// Run explicitly: -testFilter SnowTD.Tests.TurretShowcase
    /// </summary>
    [Explicit("Records a demo, run on request")]
    public class TurretShowcase
    {
        static readonly string Dir = Path.Combine(Application.dataPath, "..", "TestResults", "showcase");

        [UnityTest]
        public IEnumerator RecordSouthGateWave()
        {
            SceneManager.LoadScene(Core.SceneNames.TestMap);
            yield return null;
            yield return null;
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            ZombieManager.Instance.DespawnAll();
            TestScene.RemoveAllies();

            // Fixed wide camera over the south gate.
            var cam = Camera.main;
            cam.GetComponent<CameraRig>().enabled = false;
            cam.transform.position = new Vector3(0f, -10f, -10f);
            cam.orthographicSize = 10f;

            var player = Object.FindFirstObjectByType<Characters.PlayerController>();
            player.GetComponent<Characters.HeroCommander>().SetDirectControl(true); // the hero stays out of the fight
            player.GetComponent<Rigidbody2D>().position = new Vector2(2.5f, 3.5f);
            player.transform.position = new Vector2(2.5f, 3.5f);

            var rng = new System.Random(7);
            ZombieDefinition Type(string name) =>
                System.Linq.Enumerable.First(Resources.FindObjectsOfTypeAll<ZombieDefinition>(), d => d.displayName == name);
            var walker = Type("Ходок");
            var runner = Type("Бегун");
            var fat = Type("Толстяк");
            void Spawn(ZombieDefinition d, float x, float y)
            {
                var z = ZombieManager.Instance.Spawn(d, new Vector2(x + (float)rng.NextDouble() * 0.6f, y + (float)rng.NextDouble() * 0.6f));
                z.Facing = 0f; // looking north, toward the base
            }

            for (int i = 0; i < 12; i++) Spawn(walker, -5f + (i % 4) * 1.4f, -24f - (i / 4) * 1.3f);
            Spawn(fat, 0.5f, -27f);
            for (int i = 0; i < 3; i++) Spawn(runner, 6f + i, -30f);
            for (int i = 0; i < 6; i++) Spawn(walker, -12f + (i % 3) * 0.9f, -21f - (i / 3) * 0.9f);

            Directory.CreateDirectory(Dir);
            foreach (var f in Directory.GetFiles(Dir, "*.jpg")) File.Delete(f);
            var rt = new RenderTexture(960, 540, 24);
            var tex = new Texture2D(rt.width, rt.height, TextureFormat.RGB24, false);
            Time.captureDeltaTime = 1f / 30f;
            try
            {
                for (int frame = 0; frame < 30 * 22; frame++)
                {
                    yield return null;
                    if (frame % 3 != 0) continue;
                    cam.targetTexture = rt;
                    cam.Render();
                    cam.targetTexture = null;
                    RenderTexture.active = rt;
                    tex.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
                    RenderTexture.active = null;
                    File.WriteAllBytes(Path.Combine(Dir, $"f{frame / 3:D4}.jpg"), tex.EncodeToJPG(72));
                }
            }
            finally
            {
                Time.captureDeltaTime = 0f;
                Object.Destroy(tex);
                rt.Release();
            }
            Debug.Log($"[Showcase] alive after wave: {ZombieManager.Instance.AliveCount}");
        }
    }
}
