using System.Collections;
using System.IO;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Combat;
using SnowTD.Defense;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Blood Animations port on the real map: directional sprays, bleeding drips, wall debris and ricochets.</summary>
    public class BloodTests
    {
        static readonly string ScreenshotDir = Path.Combine(Application.dataPath, "..", "TestResults", "screens");

        ZombieManager _manager;
        BloodFx _blood;
        Camera _cam;
        AmmoType _rifle;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(Core.SceneNames.TestMap);
            yield return null;
            yield return null;
            _manager = ZombieManager.Instance;
            _blood = BloodFx.Instance;
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            foreach (var t in Object.FindObjectsByType<Turret>(FindObjectsSortMode.None)) t.gameObject.SetActive(false);
            _manager.DespawnAll();
            TestScene.RemoveAllies();
            // The hero auto-fires at zombies in range; keep the test shots the only ones.
            Object.FindFirstObjectByType<SnowTD.Characters.PlayerWeapons>().enabled = false;
            // Fixed camera for screenshots.
            _cam = Camera.main;
            _cam.GetComponent<CameraRig>().enabled = false;
            _rifle = Resources.FindObjectsOfTypeAll<AmmoType>().First(a => a.caliber == Caliber.Bolt);
            yield return null;
        }

        void Look(Vector2 at, float size = 3.5f)
        {
            _cam.transform.position = new Vector3(at.x, at.y, -10f);
            _cam.orthographicSize = size;
        }

        Zombie SpawnHeld(Vector2 at)
        {
            var def = Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Толстяк");
            var z = _manager.Spawn(def, at);
            return z;
        }

        [UnityTest]
        public IEnumerator RifleHit_SpraysBloodAlongTheShot_ThenBleeds()
        {
            Vector2 at = new Vector2(0.5f, -14.5f);
            var z = SpawnHeld(at);
            var bleeder = z.GetComponent<Bleeder>();
            Assert.IsNotNull(bleeder, "zombie prefab should bleed");
            Look(at);
            yield return null;
            _blood.Clear();

            z.Health.Stun(10f);
            ProjectileSystem.Instance.Fire(at + Vector2.left * 4f, Vector2.right, _rifle, 1f, 90f, 10f, null);
            yield return new WaitForSeconds(0.8f);
            Capture("blood_spray");

            // Measured from the entry wound on the near side of the body.
            int ahead = _blood.CountAhead(at + Vector2.left * 0.45f, Vector2.right);
            int behind = _blood.ActiveCount - ahead;
            Debug.Log($"[BloodTests] spray particles {_blood.ActiveCount}: ahead {ahead}, behind {behind}; bleed {bleeder.BleedRate:P0}");
            Assert.Greater(_blood.ActiveCount, 10, "a 95-damage round should throw a visible spray");
            Assert.Greater(ahead, behind * 2, "blood flies on along the bullet, not back toward the shooter");
            Assert.Greater(bleeder.BleedRate, 0f, "a wound should start bleeding");

            // Let the wound drip for a while.
            for (int i = 0; i < 40; i++) { z.Health.Stun(1f); yield return new WaitForSeconds(0.1f); }
            Capture("blood_bleeding");
        }

        [UnityTest]
        public IEnumerator Kill_LeavesDeathGushAndStains()
        {
            Vector2 at = new Vector2(0.5f, -14.5f);
            var z = SpawnHeld(at);
            Look(at);
            yield return null;
            _blood.Clear();
            _blood.stainChance = 1f;
            for (int i = 0; i < 6 && z.IsAlive; i++)
            {
                z.Health.Stun(2f);
                ProjectileSystem.Instance.Fire(at + new Vector2(-3f, (i % 3 - 1) * 0.15f), Vector2.right, _rifle, 1f, 90f, 10f, null);
                yield return new WaitForSeconds(0.25f);
            }
            yield return new WaitForSeconds(1.5f);
            Capture("blood_kill");
            Assert.IsFalse(z.IsAlive);
            Assert.Greater(_blood.StainCount, 5, "with stain chance 100 % the landed blood should soak in");
        }

        [UnityTest]
        public IEnumerator WallAndMetal_ThrowDebrisAndSparks_NoBlood()
        {
            // West wooden wall of the base at x = -7 (cells -7..-6).
            Vector2 wall = new Vector2(-7.5f, 0.5f);
            Look(wall + Vector2.left * 1.5f, 2.5f);
            yield return null;
            _blood.Clear();
            ProjectileSystem.Instance.Fire(wall + Vector2.left * 4f, Vector2.right, _rifle, 1f, 90f, 6f, null);
            yield return new WaitForSeconds(0.25f);
            Capture("impact_wood");
            Assert.Greater(_blood.ActiveCount, 0, "wood should splinter");
            Assert.AreEqual(_blood.ActiveCount, _blood.CountAhead(wall + Vector2.left * 4f, Vector2.right),
                "chips stay between the shooter and the wall");

            yield return new WaitForSeconds(1.5f);
            _blood.Clear();
            // Metal back-stop on the range (TestMapLayout.RangePlateX = 22, rows -3..2): the rifle round cannot pass.
            Vector2 plate = new Vector2(22f, 0.5f);
            Look(plate + Vector2.left * 1.5f, 2.5f);
            var pistol = Resources.FindObjectsOfTypeAll<AmmoType>().First(a => a.caliber == Caliber.Pistol9);
            ProjectileSystem.Instance.Fire(plate + Vector2.left * 4f, Vector2.right, pistol, 1f, 90f, 6f, null);
            yield return new WaitForSeconds(0.08f);
            Capture("impact_metal");
            Assert.Greater(_blood.ActiveCount, 0, "metal should throw chips and a spark");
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
