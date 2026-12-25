using System.Collections;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;
using SnowTD.Allies;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.Tilemaps;
using UnityEngine.TestTools;

namespace SnowTD.Tests
{
    /// <summary>«Лесной хутор»: the first journey location loads and has what the stage promises.</summary>
    public class ForestSceneTests
    {
        [UnityTest]
        public IEnumerator Forest_HasCampVillageAndThingsToGather()
        {
            SceneManager.LoadScene(SnowTD.Core.SceneNames.Forest);
            yield return null;
            yield return null;

            Assert.IsNull(Object.FindFirstObjectByType<BaseCore>(), "no ready camp: the player lights the campfire");
            Assert.IsTrue(SnowTD.World.DayNightController.Instance.Paused, "the day waits for the camp");
            var player = Object.FindFirstObjectByType<PlayerController>();
            Assert.Less(player.transform.position.y, -45f, "the squad arrives at the southern road end");
            Assert.AreEqual(2, Ally.All.Count(a => !a.IsTemporary));
            Assert.Less(Ally.All.Max(a => Vector2.Distance(a.transform.position, player.transform.position)), 6f, "together");
            Assert.IsNotNull(LeavePoint.Instance, "the road on to Seversk");
            Assert.Greater(LeavePoint.Instance.transform.position.x, 70f, "at the eastern road end");

            var walls = WallHealthMap.Main;
            int wallCells = 0;
            for (int x = -30; x < 30; x++)
            for (int y = -22; y < 12; y++)
                if (walls.HasWall(new Vector2Int(x, y))) wallCells++;
            Assert.Greater(wallCells, 60, "village houses have walls");
            Assert.Greater(Object.FindObjectsByType<Door>(FindObjectsSortMode.None).Length, 4, "and doors");

            Assert.Greater(ResourceNode.All.Count(n => n.Kind == ResourceNodeKind.Tree), 800, "a forest to chop");
            Assert.Greater(ResourceNode.All.Count(n => n.Kind == ResourceNodeKind.Container), 8, "supplies left in houses");
            Assert.Greater(ResourceNode.All.Count(n => n.Kind == ResourceNodeKind.Scrap), 10, "wrecks and junk");

            Assert.GreaterOrEqual(Roof.All.Count, 18, "roofed houses on the street, the lane and the outlying spots");
            Assert.GreaterOrEqual(RoomFog.All.Count, 2, "houses with inner doors have dark rooms");
            var wallMap = walls.GetComponent<Tilemap>();
            bool ruin = false;
            for (int x = -30; x <= 30 && !ruin; x++)
            for (int y = -22; y <= 12 && !ruin; y++)
            {
                var tile = wallMap.GetTile(new Vector3Int(x, y, 0));
                if (tile != null && tile.name.Contains("ruin")) ruin = true;
            }
            Assert.IsTrue(ruin, "roofless ruins");

            var service = FlowFieldService.Instance;
            var field = service.FriendlyFieldTo(player.transform.position);
            Assert.IsTrue(field.IsReachable(service.IndexOf(new Vector2(0.5f, -6.5f))), "the road leads from the arrival clearing to the village");
            Assert.IsTrue(field.IsReachable(service.IndexOf(LeavePoint.Instance.transform.position)), "and on to the road east");
        }

        [UnityTest]
        public IEnumerator NearestNode_MatchesAFullScan()
        {
            SceneManager.LoadScene(SnowTD.Core.SceneNames.Forest);
            yield return null;
            var rng = new System.Random(7);
            foreach (float radius in new[] { 0.9f, 2f, 22f })
                for (int i = 0; i < 200; i++)
                {
                    var from = new Vector2(rng.Next(-80, 80) + 0.37f, rng.Next(-80, 80) + 0.61f);
                    var kind = i % 3 == 0 ? ResourceNodeKind.Tree : (ResourceNodeKind?)null;
                    var scan = ResourceNode.All.Where(n => !kind.HasValue || n.Kind == kind.Value)
                        .Where(n => (n.Position - from).sqrMagnitude < radius * radius)
                        .OrderBy(n => (n.Position - from).sqrMagnitude).FirstOrDefault();
                    var found = ResourceNode.Nearest(from, radius, kind);
                    if (scan == null) { Assert.IsNull(found, $"nothing within {radius} of {from}"); continue; }
                    Assert.IsNotNull(found, $"a node within {radius} of {from}");
                    Assert.AreEqual((scan.Position - from).sqrMagnitude, (found.Position - from).sqrMagnitude, 1e-4f, $"nearest to {from}");
                }
        }

        [UnityTest]
        public IEnumerator ShadowCulling_KeepsShadowsNearLitView_DropsFarOnes()
        {
            SceneManager.LoadScene(SnowTD.Core.SceneNames.Forest);
            yield return null;
            yield return null;
            var culling = Object.FindFirstObjectByType<ShadowCulling>();
            Assert.IsNotNull(culling, "the map has shadow culling");
            // A shadowed light on screen, on the tree closest to the camera, so the test does not depend on the hour.
            var cam = Camera.main;
            var closest = ResourceNode.All.Where(n => n.Kind == ResourceNodeKind.Tree)
                .OrderBy(n => Vector2.Distance(n.Position, cam.transform.position)).First();
            var light = new GameObject("TestLight").AddComponent<UnityEngine.Rendering.Universal.Light2D>();
            light.lightType = UnityEngine.Rendering.Universal.Light2D.LightType.Point;
            light.pointLightOuterRadius = 6f;
            light.shadowsEnabled = true;
            light.intensity = 1f;
            light.transform.position = closest.Position;
            yield return new WaitForSecondsRealtime(2.5f); // a rescan picks the light up
            culling.Refresh();

            Assert.Greater(culling.ManagedCount, 1000, "trees and props are managed");
            var trees = ResourceNode.All.Where(n => n.Kind == ResourceNodeKind.Tree)
                .Select(n => n.GetComponentInChildren<UnityEngine.Rendering.Universal.ShadowCaster2D>(true)).Where(c => c != null).ToList();
            var near = trees.Where(c => Vector2.Distance(c.transform.position, light.transform.position) < 5f).ToList();
            var far = trees.Where(c => Vector2.Distance(c.transform.position, cam.transform.position) > 60f).ToList();
            Assert.IsNotEmpty(near);
            Assert.IsNotEmpty(far);
            Assert.IsTrue(near.All(c => c.enabled), "trees inside the light keep their shadows");
            Assert.IsTrue(far.All(c => !c.enabled), "trees far off screen drop theirs");

            Object.Destroy(culling);
            yield return null;
            Assert.IsTrue(far.All(c => c.enabled), "switching culling off gives every shadow back");
        }
    }
}
