using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using SnowTD.EditorTools;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Tests
{
    /// <summary>The rules of the living forest: whose house smokes and shines, where its windows are, how hard the wind blows, how much it snows.</summary>
    public class LivingForestTests
    {
        const float Step = 0.1f;

        static void Pass(ref Hearth hearth, bool someoneInside, float seconds)
        {
            for (int i = Mathf.RoundToInt(seconds / Step); i > 0; i--) hearth.Tick(someoneInside, Step);
        }

        // ---------- whose house smokes ----------

        [Test]
        public void EmptyHouse_StaysDarkAndCold()
        {
            var hearth = new Hearth();
            Pass(ref hearth, false, 120f);
            Assert.AreEqual(0f, hearth.Lamp);
            Assert.AreEqual(0f, hearth.Stove);
            Assert.IsTrue(hearth.Cold);
        }

        [Test]
        public void RunningThrough_LightsNothing()
        {
            var hearth = new Hearth();
            Pass(ref hearth, true, Hearth.SettleSeconds - 0.5f);
            Assert.IsTrue(hearth.Cold, "a moment in the house is not living in it");
            Pass(ref hearth, false, 1f);
            Pass(ref hearth, true, Hearth.SettleSeconds - 0.5f);
            Assert.IsTrue(hearth.Cold, "and short visits do not add up");
        }

        [Test]
        public void Staying_LightsTheLamp_ThenTheStoveDraws()
        {
            var hearth = new Hearth();
            Pass(ref hearth, true, Hearth.SettleSeconds + Hearth.LampSeconds + 0.5f);
            Assert.AreEqual(1f, hearth.Lamp, "the lamp is quick");
            Assert.That(hearth.Stove, Is.GreaterThan(0f).And.LessThan(0.6f), "the stove takes its time");
            Pass(ref hearth, true, Hearth.KindleSeconds);
            Assert.AreEqual(1f, hearth.Stove);
        }

        [Test]
        public void LastOneOut_TakesTheLight_TheStoveSmokesOnAndDies()
        {
            var hearth = new Hearth();
            Pass(ref hearth, true, 60f);
            Pass(ref hearth, false, Hearth.LampSeconds + 0.2f);
            Assert.AreEqual(0f, hearth.Lamp, "no light in an empty house");
            Assert.Greater(hearth.Stove, 0.8f, "embers");
            Pass(ref hearth, false, Hearth.DieSeconds);
            Assert.IsTrue(hearth.Cold, "then nothing");
        }

        // ---------- windows ----------

        static ForestMapLayout.House House(int width, int height, Vector2Int outward, Vector2Int door, int partition = -1) => new ForestMapLayout.House
        {
            Rect = new RectInt(10, 20, width, height), DoorOutward = outward, Door = new Vector2Int(10, 20) + door,
            PartitionX = partition < 0 ? -1 : 10 + partition,
        };

        static IEnumerable<ForestMapLayout.House> Houses()
        {
            yield return House(5, 4, Vector2Int.down, new Vector2Int(2, 0));
            yield return House(6, 5, Vector2Int.up, new Vector2Int(1, 4));
            yield return House(7, 5, Vector2Int.left, new Vector2Int(0, 2));
            yield return House(8, 5, Vector2Int.down, new Vector2Int(2, 0), partition: 4);
            yield return House(9, 6, Vector2Int.right, new Vector2Int(8, 3), partition: 4);
        }

        [Test]
        public void Windows_AreInOuterWalls_ClearOfCornersAndTheDoor()
        {
            foreach (var house in Houses())
            {
                var r = house.Rect;
                var windows = HouseContentSetup.Windows(house);
                Assert.GreaterOrEqual(windows.Count, 3, $"{r.width}x{r.height}: light falls out on most sides");
                var door = new Vector2(house.Door.x + 0.5f, house.Door.y + 0.5f);
                foreach (var w in windows)
                {
                    Vector2 outward = Quaternion.Euler(0f, 0f, w.angle) * Vector2.up;
                    Vector2 inside = w.at - outward * 1f, outside = w.at + outward * 0.1f;
                    Assert.IsTrue(Roof.Contains(r, inside), $"{r.width}x{r.height}: the house is behind the window at {w.at}");
                    Assert.IsFalse(Roof.Contains(r, outside), $"{r.width}x{r.height}: and the snow in front of it");
                    float along = Mathf.Abs(outward.x) > 0.5f ? w.at.y : w.at.x;
                    float from = Mathf.Abs(outward.x) > 0.5f ? r.yMin : r.xMin, to = Mathf.Abs(outward.x) > 0.5f ? r.yMax : r.xMax;
                    Assert.That(along, Is.InRange(from + 1.4f, to - 1.4f), $"{r.width}x{r.height}: not in a corner");
                    if (Vector2.Dot(outward, house.DoorOutward) > 0.9f)
                        Assert.Greater(Vector2.Distance(w.at - outward * 0.8f, door), 0.8f, $"{r.width}x{r.height}: not in the front door");
                }
            }
        }

        [Test]
        public void Windows_EveryRoomHasOne()
        {
            foreach (var house in Houses())
                foreach (var room in house.Rooms)
                    Assert.IsTrue(HouseContentSetup.Windows(house).Any(w => w.at.x > room.xMin - 1.5f && w.at.x < room.xMax + 1.5f),
                        $"{house.Rect.width}x{house.Rect.height}: room {room}");
        }

        // ---------- wind and snow ----------

        [Test]
        public void Wind_RocksTreesGently_AndBendsThemInAStorm()
        {
            Vector4 calm = ForestWind.At(1f, 0f), storm = ForestWind.At(1f, 1f);
            const float crown = 4f; // tiles from the stiff foot to the top of the tallest pine
            Assert.That(calm.y * crown, Is.InRange(0.05f, 0.2f), "a few pixels in calm weather");
            Assert.AreEqual(0f, calm.z, "and upright");
            Assert.Greater(storm.y, calm.y * 1.5f, "harder in a blizzard");
            Assert.Less(storm.z, 0f, "leaning to the left, where the snow is driven");
            Assert.Less((storm.y - storm.z) * crown, 0.8f, "but still trees, not grass");
        }

        [Test]
        public void LightSnow_ComesAndGoes_AndGivesWayToTheBlizzard()
        {
            var shares = Enumerable.Range(0, 600).Select(s => SnowOverlay.LightSnow(s, 0f)).ToList();
            Assert.GreaterOrEqual(shares.Min(), 0.3f, "never stops for good");
            Assert.LessOrEqual(shares.Max(), 1f);
            Assert.Greater(shares.Max() - shares.Min(), 0.3f, "now thinner, now thicker");
            Assert.Less(shares.Zip(shares.Skip(1), (a, b) => Mathf.Abs(a - b)).Max(), 0.08f, "without jumps");
            Assert.AreEqual(0f, SnowOverlay.LightSnow(5f, 1f), "a blizzard has its own snow");
        }
    }
}
