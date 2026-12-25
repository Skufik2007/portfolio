using NUnit.Framework;
using SnowTD.Building;
using UnityEngine;

namespace SnowTD.Tests
{
    /// <summary>The build zone around the campfire, the night arena and campfire levels.</summary>
    public class BaseAreaTests
    {
        [Test]
        public void Square_OddSize_HasCenterInTheMiddle()
        {
            var r = BaseArea.Square(new Vector2Int(0, -52), 9);
            Assert.AreEqual(new RectInt(-4, -56, 9, 9), r);
            Assert.IsTrue(r.Contains(new Vector2Int(-4, -52)));
            Assert.IsTrue(r.Contains(new Vector2Int(4, -52)));
            Assert.IsFalse(r.Contains(new Vector2Int(5, -52)), "xMax is exclusive");
        }

        [Test]
        public void Arena_CentredOnFire_FullSizeAwayFromEdge()
        {
            var map = new RectInt(-80, -80, 160, 160);
            var r = BaseArea.Arena(new Vector2Int(0, 0), 64, map);
            Assert.AreEqual(new RectInt(-32, -32, 65, 65), r);
        }

        [Test]
        public void Arena_ShrinksNearEdge_StayingCentred()
        {
            var map = new RectInt(-80, -80, 160, 160);
            var r = BaseArea.Arena(new Vector2Int(10, -56), 64, map);
            Assert.AreEqual(new RectInt(10 - 24, -80, 49, 49), r, "24 cells to the south edge: 24 on every side");
            Assert.IsTrue(map.Contains(new Vector2Int(r.xMin, r.yMin)) && map.Contains(new Vector2Int(r.xMax - 1, r.yMax - 1)));
        }

        [Test]
        public void EdgeDistance_CountsCellsToNearestBorder()
        {
            var map = new RectInt(-80, -80, 160, 160);
            Assert.AreEqual(0, BaseArea.EdgeDistance(new Vector2Int(-80, 0), map));
            Assert.AreEqual(0, BaseArea.EdgeDistance(new Vector2Int(0, 79), map));
            Assert.AreEqual(28, BaseArea.EdgeDistance(new Vector2Int(0, -52), map));
            Assert.AreEqual(79, BaseArea.EdgeDistance(new Vector2Int(0, 0), map));
            Assert.Less(BaseArea.EdgeDistance(new Vector2Int(0, 80), map), 0, "outside");
        }

        [Test]
        public void ClampInside_KeepsMargin()
        {
            var r = new RectInt(0, 0, 10, 10);
            Assert.AreEqual(new Vector2(0.5f, 9.5f), BaseArea.ClampInside(new Vector2(-5f, 20f), r, 0.5f));
            Assert.AreEqual(new Vector2(3f, 4f), BaseArea.ClampInside(new Vector2(3f, 4f), r, 0.5f));
        }

        [Test]
        public void Levels_GrowZoneTo33_AlwaysOdd()
        {
            Assert.AreEqual(9, BaseLevels.ZoneSize(1));
            Assert.AreEqual(33, BaseLevels.ZoneSize(BaseLevels.Max));
            for (int l = 1; l <= BaseLevels.Max; l++) Assert.AreEqual(1, BaseLevels.ZoneSize(l) % 2, "odd, so the fire is centred");
            for (int l = 2; l <= BaseLevels.Max; l++) Assert.Greater(BaseLevels.ZoneSize(l), BaseLevels.ZoneSize(l - 1));
        }

        [Test]
        public void Levels_UpgradeCostOnlyBelowMax()
        {
            Assert.IsNotEmpty(BaseLevels.UpgradeCost(1));
            Assert.IsEmpty(BaseLevels.UpgradeCost(BaseLevels.Max));
        }
    }
}
