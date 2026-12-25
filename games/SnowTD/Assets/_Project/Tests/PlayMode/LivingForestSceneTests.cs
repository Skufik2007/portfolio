using System.Collections;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Core;
using SnowTD.Saves;
using SnowTD.World;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>The living forest on the real test map: light snow falls, trees sway but stumps do not, people breathe steam.</summary>
    public class LivingForestSceneTests
    {
        static readonly int Wind = Shader.PropertyToID("_ForestWind");

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            SceneManager.LoadScene(SceneNames.TestMap);
            yield return null;
            yield return null;
            Object.FindFirstObjectByType<ZombieSpawner>().Paused = true;
            ZombieManager.Instance.DespawnAll();
            TestScene.RemoveAllies();
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Time.timeScale = 1f;
            Weather.Reset();
            yield return null;
        }

        [UnityTest]
        public IEnumerator LightSnow_FallsInFineWeather_AndGivesWayToTheBlizzard()
        {
            var overlay = Object.FindFirstObjectByType<SnowOverlay>();
            yield return null;
            Assert.AreEqual(0f, Weather.Strength);
            Assert.That(overlay.CalmFlakesDrawn, Is.InRange(60, 220), "light snow, not a blizzard");
            Assert.AreEqual(0, overlay.FlakesDrawn);

            var sheet = overlay.GetComponentsInChildren<ParticleSystem>().First(p => p.particleCount > 0);
            Assert.Greater(sheet.GetComponent<Renderer>().sortingOrder, SortingOrders.Roof, "in front of roofs and people");
            Camera.main.GetComponent<CameraRig>().enabled = false;
            yield return null;
            var before = new ParticleSystem.Particle[sheet.particleCount];
            int count = sheet.GetParticles(before);
            yield return null;
            yield return null;
            var after = new ParticleSystem.Particle[Mathf.Max(sheet.particleCount, 1)];
            count = Mathf.Min(count, sheet.GetParticles(after));
            Assert.Greater(Enumerable.Range(0, count).Count(i => after[i].position.y < before[i].position.y), count * 0.8f, "the flakes sink");

            WeatherController.Instance.StartNow(60f);
            yield return null;
            yield return null;
            Assert.AreEqual(0, overlay.CalmFlakesDrawn, "a blizzard has its own snow");
            Assert.Greater(overlay.FlakesDrawn, 300);

            WeatherController.Instance.Restore(new WeatherSave { warning = -1f, remaining = 0f, strength = 0f });
            yield return null;
            yield return null;
            Assert.Greater(overlay.CalmFlakesDrawn, 60, "and it is back in fine weather");
        }

        [UnityTest]
        public IEnumerator Wind_Blows_HarderInABlizzard()
        {
            yield return null;
            Vector4 one = Shader.GetGlobalVector(Wind);
            yield return new WaitForSeconds(0.3f);
            Vector4 two = Shader.GetGlobalVector(Wind);
            Assert.AreNotEqual(one.x, two.x, "gusts come and go");
            Assert.Greater(two.y, 0f);
            Assert.AreEqual(0f, two.z);
            WeatherController.Instance.StartNow(60f);
            yield return null;
            yield return null;
            Vector4 storm = Shader.GetGlobalVector(Wind);
            Assert.Greater(storm.y, two.y);
            Assert.Less(storm.z, 0f, "trees lean with the driven snow");
        }

        /// <summary>
        /// A pine alone in an empty place, drawn twice within one frame, in still air and in the strongest gust of a
        /// blizzard: the crown goes far, the foot of the trunk stays, and the stump that is left of it stands still.
        /// </summary>
        [UnityTest]
        public IEnumerator Tree_SwaysAtTheCrown_AndItsStumpStandsStill()
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a graphics device");
            foreach (var tree in ResourceNode.All.Where(n => n.Kind == ResourceNodeKind.Tree).Take(40))
                Assert.AreEqual("SnowTD/Tree Sway", Crown(tree).sharedMaterial.shader.name, tree.name);

            var pine = Object.Instantiate(ResourceNode.All.First(n => n.Kind == ResourceNodeKind.Tree && Crown(n).sprite.name.StartsWith("tree_pine_a")));
            var at = new Vector2(300f, 300f);
            pine.transform.position = at;
            Object.FindFirstObjectByType<SnowOverlay>().gameObject.SetActive(false);
            Object.FindFirstObjectByType<ForestWind>().enabled = false; // the test blows itself
            var cam = Camera.main;
            cam.GetComponent<CameraRig>().enabled = false;
            cam.transform.position = new Vector3(at.x, at.y + 2f, cam.transform.position.z);
            cam.orthographicSize = 3f;
            yield return null;

            var picture = new Picture(cam, 512);
            Vector2 foot = Crown(pine).transform.position;
            Assert.Less(picture.Shift(foot, 2.4f, 2.6f), -10, "the crown leans with the driven snow");
            Assert.That(picture.Shift(foot, 0f, 0.15f), Is.InRange(-1, 1), "the foot of the trunk stays in its place");

            pine.RestoreLeft(new int[pine.CaptureLeft().Length]);
            yield return null;
            Assert.IsTrue(pine.IsDepleted);
            Assert.IsTrue(Crown(pine).sprite.name.StartsWith("stump"));
            Assert.Less(picture.GreatestChange(), 12, "a stump does not sway");
            picture.Release();
        }

        static SpriteRenderer Crown(ResourceNode tree) => tree.transform.Find("Sprite").GetComponent<SpriteRenderer>();

        /// <summary>Draws the camera's view twice within a frame, in still air and in the strongest gust of a blizzard.</summary>
        sealed class Picture
        {
            const int Reach = 60; // pixels

            readonly Camera _cam;
            readonly RenderTexture _rt;
            readonly Texture2D _shot;

            public Picture(Camera cam, int size)
            {
                _cam = cam;
                _rt = new RenderTexture(size, size, 24);
                _shot = new Texture2D(size, size, TextureFormat.RGB24, false);
                cam.targetTexture = _rt;
            }

            public void Release()
            {
                _cam.targetTexture = null;
                _rt.Release();
                Object.Destroy(_shot);
            }

            /// <summary>How many pixels the gust moves the rows between two heights over a point; less than zero = to the left.</summary>
            public int Shift(Vector2 over, float from, float to)
            {
                Color32[] still = Draw(0f), gust = Draw(Gust);
                int bottom = Row(over.y + from), top = Row(over.y + to), best = 0;
                long least = long.MaxValue;
                for (int shift = -Reach; shift <= Reach; shift++)
                {
                    long sum = 0;
                    for (int y = bottom; y < top; y++)
                    for (int x = Reach; x < _rt.width - Reach; x++)
                        sum += Difference(still[y * _rt.width + x], gust[y * _rt.width + x + shift]);
                    if (sum >= least) continue;
                    least = sum;
                    best = shift;
                }
                return best;
            }

            /// <summary>Of any pixel, red, green and blue together. Never quite zero: the camera dithers each picture anew.</summary>
            public int GreatestChange()
            {
                Color32[] still = Draw(0f), gust = Draw(Gust);
                return still.Select((c, i) => Difference(c, gust[i])).Max();
            }

            static float Gust
            {
                get
                {
                    var storm = ForestWind.At(0f, 1f);
                    return storm.z - storm.y;
                }
            }

            static int Difference(Color32 a, Color32 b) => Mathf.Abs(a.r - b.r) + Mathf.Abs(a.g - b.g) + Mathf.Abs(a.b - b.b);

            int Row(float y) => Mathf.Clamp(Mathf.RoundToInt(_cam.WorldToViewportPoint(new Vector3(_cam.transform.position.x, y, 0f)).y * _rt.height), 0, _rt.height);

            Color32[] Draw(float lean)
            {
                Shader.SetGlobalVector(Wind, new Vector4(0f, 0f, lean, 0f));
                _cam.Render();
                RenderTexture.active = _rt;
                _shot.ReadPixels(new Rect(0, 0, _rt.width, _rt.height), 0, 0);
                RenderTexture.active = null;
                return _shot.GetPixels32();
            }
        }

        [UnityTest]
        public IEnumerator Hero_BreathesSteam_ZombiesDoNot()
        {
            var hero = Object.FindFirstObjectByType<PlayerController>();
            var breath = hero.GetComponentInChildren<Breath>();
            Assert.IsNotNull(breath);
            int order = breath.Steam.GetComponent<Renderer>().sortingOrder;
            Assert.That(order, Is.GreaterThan(SortingOrders.Canopy).And.LessThan(SortingOrders.RoomFog), "in front of people, hidden by a dark room and a roof");

            int most = 0, least = int.MaxValue;
            for (float end = Time.time + 7f; Time.time < end;)
            {
                most = Mathf.Max(most, breath.Steam.particleCount);
                least = Mathf.Min(least, breath.Steam.particleCount);
                yield return null;
            }
            Assert.GreaterOrEqual(most, 4, "a small cloud");
            Assert.AreEqual(0, least, "with pauses between breaths");

            var walker = Resources.FindObjectsOfTypeAll<ZombieDefinition>().First(d => d.displayName == "Ходок");
            var zombie = ZombieManager.Instance.Spawn(walker, (Vector2)hero.transform.position + Vector2.up * 6f);
            Assert.IsNull(zombie.GetComponentInChildren<Breath>(true), "the dead do not breathe");
            ZombieManager.Instance.DespawnAll();
        }
    }
}
