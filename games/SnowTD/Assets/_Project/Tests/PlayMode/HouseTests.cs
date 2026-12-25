using System.Collections;
using System.Reflection;
using NUnit.Framework;
using SnowTD.World;
using UnityEngine;
using UnityEngine.Tilemaps;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>Roofed houses: the roof fades while the hero is inside, rooms stay dark until someone walks in, walls cast shadows.</summary>
    public class HouseTests
    {
        static SpriteRenderer MakeSprite(string name)
        {
            var go = new GameObject(name);
            var sr = go.AddComponent<SpriteRenderer>();
            sr.color = Color.white;
            return sr;
        }

        [UnityTest]
        public IEnumerator Roof_HidesWhileHeroInside()
        {
            var hero = new GameObject("Hero");
            hero.transform.position = new Vector3(10f, 10f, 0f);
            var sprite = MakeSprite("RoofSprite");
            var roof = sprite.gameObject.AddComponent<Roof>();
            roof.Configure(sprite, new RectInt(0, 0, 6, 5), hero.transform);

            yield return null;
            yield return null;
            Assert.AreEqual(1f, roof.Alpha, 0.001f, "the roof is solid while the hero is away");
            Assert.IsFalse(roof.Open);

            hero.transform.position = new Vector3(2.5f, 2.5f, 0f);
            yield return new WaitForSeconds(0.5f);
            Assert.IsTrue(roof.Open, "the hero is under the roof");
            Assert.Less(sprite.color.a, 0.05f, "the roof faded out");

            hero.transform.position = new Vector3(10f, 10f, 0f);
            yield return new WaitForSeconds(0.5f);
            Assert.IsFalse(roof.Open);
            Assert.Greater(sprite.color.a, 0.95f, "the roof came back");

            Object.Destroy(sprite.gameObject);
            Object.Destroy(hero);
        }

        [UnityTest]
        public IEnumerator RoomFog_LiftsWhenSomeoneWalksIn()
        {
            var hero = new GameObject("Hero");
            hero.transform.position = new Vector3(10f, 10f, 0f);
            var sprite = MakeSprite("FogSprite");
            var fog = sprite.gameObject.AddComponent<RoomFog>();
            fog.Configure(sprite, new RectInt(0, 0, 3, 3), hero.transform);

            yield return null;
            yield return null;
            yield return null;
            Assert.IsTrue(fog.gameObject.activeSelf, "the room stays dark while nobody is in it");
            Assert.IsFalse(fog.Revealed);

            hero.transform.position = new Vector3(1.5f, 1.5f, 0f);
            yield return null;
            yield return null;
            Assert.IsTrue(fog.Revealed, "the hero walked in");
            yield return new WaitForSeconds(0.6f);
            Assert.IsFalse(fog.gameObject.activeSelf, "the fog faded out and went away");

            Object.Destroy(sprite.gameObject);
            Object.Destroy(hero);
        }

        [UnityTest]
        public IEnumerator WallShadows_FollowWalls()
        {
            var gridGo = new GameObject("Grid", typeof(Grid));
            var wallsGo = new GameObject("Walls", typeof(Tilemap));
            wallsGo.transform.SetParent(gridGo.transform);
            var walls = wallsGo.GetComponent<Tilemap>();
            var wallTile = ScriptableObject.CreateInstance<Tile>();
            var shadowTile = ScriptableObject.CreateInstance<Tile>();
            walls.SetTile(new Vector3Int(0, 0, 0), wallTile);

            // inactive until the serialized fields are set, so Awake sees them
            var shadowsGo = new GameObject("Shadows");
            shadowsGo.SetActive(false);
            shadowsGo.transform.SetParent(gridGo.transform);
            var shadows = shadowsGo.AddComponent<Tilemap>();
            var ws = shadowsGo.AddComponent<WallShadows>();
            const BindingFlags flags = BindingFlags.NonPublic | BindingFlags.Instance;
            typeof(WallShadows).GetField("walls", flags).SetValue(ws, walls);
            typeof(WallShadows).GetField("shadowTile", flags).SetValue(ws, shadowTile);
            shadowsGo.SetActive(true);
            yield return null;

            Assert.IsTrue(shadows.HasTile(new Vector3Int(0, 0, 0)), "an existing wall gets a shadow");

            walls.SetTile(new Vector3Int(1, 0, 0), wallTile);
            walls.SetTile(new Vector3Int(0, 0, 0), null);
            yield return null;
            yield return null;

            Assert.IsTrue(shadows.HasTile(new Vector3Int(1, 0, 0)), "a new wall gains a shadow");
            Assert.IsFalse(shadows.HasTile(new Vector3Int(0, 0, 0)), "a removed wall loses it");

            Object.Destroy(gridGo);
            Object.Destroy(wallTile);
            Object.Destroy(shadowTile);
        }
    }
}
