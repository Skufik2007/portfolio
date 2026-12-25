using System.Collections.Generic;
using NUnit.Framework;
using SnowTD.Building;
using UnityEngine;

namespace SnowTD.Tests
{
    /// <summary>Footprint rotation, cell coverage, centres, cursor snapping, repair and refill maths of the building grid.</summary>
    public class BuildMathTests
    {
        [Test]
        public void RotatedSize_EvenRotation_KeepsSize()
        {
            var size = new Vector2Int(2, 1);
            Assert.AreEqual(size, BuildMath.RotatedSize(size, 0));
            Assert.AreEqual(size, BuildMath.RotatedSize(size, 2));
        }

        [Test]
        public void RotatedSize_OddRotation_SwapsWidthAndHeight()
        {
            var size = new Vector2Int(2, 1);
            Assert.AreEqual(new Vector2Int(1, 2), BuildMath.RotatedSize(size, 1));
            Assert.AreEqual(new Vector2Int(1, 2), BuildMath.RotatedSize(size, 3));
        }

        [Test]
        public void Cells_2x1Rotation0_CoversHorizontalPair()
        {
            var cells = new List<Vector2Int>();
            BuildMath.Cells(new Vector2Int(3, 4), new Vector2Int(2, 1), 0, cells);
            CollectionAssert.AreEqual(
                new[] { new Vector2Int(3, 4), new Vector2Int(4, 4) },
                cells);
        }

        [Test]
        public void Cells_2x1Rotation1_CoversVerticalPair()
        {
            var cells = new List<Vector2Int>();
            BuildMath.Cells(new Vector2Int(3, 4), new Vector2Int(2, 1), 1, cells);
            CollectionAssert.AreEqual(
                new[] { new Vector2Int(3, 4), new Vector2Int(3, 5) },
                cells);
        }

        [Test]
        public void Cells_Footprint_CountEqualsWidthTimesHeight()
        {
            var cells = new List<Vector2Int>();
            BuildMath.Cells(Vector2Int.zero, new Vector2Int(3, 2), 0, cells);
            Assert.AreEqual(6, cells.Count);
            BuildMath.Cells(Vector2Int.zero, new Vector2Int(3, 2), 1, cells);
            Assert.AreEqual(6, cells.Count);
        }

        [Test]
        public void Cells_ExistingContents_AreCleared()
        {
            var cells = new List<Vector2Int> { new Vector2Int(9, 9) };
            BuildMath.Cells(Vector2Int.zero, new Vector2Int(1, 1), 0, cells);
            CollectionAssert.AreEqual(new[] { Vector2Int.zero }, cells);
        }

        [Test]
        public void Center_1x1At2_3_IsCellCentre()
        {
            Vector2 c = BuildMath.Center(new Vector2Int(2, 3), new Vector2Int(1, 1), 0);
            Assert.AreEqual(2.5f, c.x, 1e-4f);
            Assert.AreEqual(3.5f, c.y, 1e-4f);
        }

        [Test]
        public void Center_2x2AtOrigin_IsOneOne()
        {
            Vector2 c = BuildMath.Center(Vector2Int.zero, new Vector2Int(2, 2), 0);
            Assert.AreEqual(1f, c.x, 1e-4f);
            Assert.AreEqual(1f, c.y, 1e-4f);
        }

        [Test]
        public void OriginForCursor_OddSize_SnapsToCursorCell()
        {
            Assert.AreEqual(new Vector2Int(2, 3),
                BuildMath.OriginForCursor(new Vector2(2.6f, 3.4f), new Vector2Int(1, 1), 0));
        }

        [Test]
        public void OriginForCursor_EvenSize_SnapsToNearestCorner()
        {
            Assert.AreEqual(Vector2Int.zero,
                BuildMath.OriginForCursor(new Vector2(1.1f, 0.9f), new Vector2Int(2, 2), 0));
        }

        [Test]
        public void RepairCost_NothingMissing_ReturnsZero()
        {
            Assert.AreEqual(0, BuildMath.RepairCost(10, 0f, 100f, 0.5f));
        }

        [Test]
        public void RepairCost_HalfMissing_ScalesWithFraction()
        {
            // 10 * 0.5 * 0.5 = 2.5, rounded up to 3
            Assert.AreEqual(3, BuildMath.RepairCost(10, 50f, 100f, 0.5f));
        }

        [Test]
        public void RepairCost_AnyDamage_ReturnsAtLeastOne()
        {
            // 10 * 0.5 * 0.01 = 0.05, rounded up to 1
            Assert.AreEqual(1, BuildMath.RepairCost(10, 1f, 100f, 0.5f));
        }

        [Test]
        public void RepairCost_MissingAboveMax_ClampsToFullCost()
        {
            // missing ratio clamps to 1: 10 * 0.5 * 1 = 5
            Assert.AreEqual(5, BuildMath.RepairCost(10, 200f, 100f, 0.5f));
        }

        [Test]
        public void RefillAmount_LimitedByCapacity()
        {
            Assert.AreEqual(6, BuildMath.RefillAmount(10, 4, 100));
        }

        [Test]
        public void RefillAmount_LimitedByAvailability()
        {
            Assert.AreEqual(2, BuildMath.RefillAmount(10, 4, 2));
        }

        [Test]
        public void RefillAmount_FullOrNoStock_NeverNegative()
        {
            Assert.AreEqual(0, BuildMath.RefillAmount(10, 12, 50));
            Assert.AreEqual(0, BuildMath.RefillAmount(10, 4, -5));
        }
    }
}
