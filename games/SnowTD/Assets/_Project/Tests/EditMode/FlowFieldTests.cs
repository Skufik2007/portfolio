using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using SnowTD.AI;

namespace SnowTD.Tests
{
    /// <summary>Dijkstra flow field: open routing, walls with gaps, breakable walls, corner cutting and rebuilds.</summary>
    public class FlowFieldTests
    {
        const int MaxSteps = 200;
        const float BreakCostPerHealth = 0.1f;

        static FlowField CreateField(CostGrid grid) => new FlowField(grid) { BreakCostPerHealth = BreakCostPerHealth };

        /// <summary>Follows Next pointers from start until none is left, returning every visited cell index.</summary>
        static List<int> FollowPath(FlowField field, int start)
        {
            var path = new List<int> { start };
            int current = start;
            for (int step = 0; step < MaxSteps; step++)
            {
                int next = field.Next(current);
                if (next < 0) break;
                path.Add(next);
                current = next;
            }
            return path;
        }

        [Test]
        public void Build_OpenGridFromCorner_ReachesGoalInFiveStepsOrFewer()
        {
            var grid = new CostGrid(5, 5);
            var field = CreateField(grid);
            field.Build(4, 4);

            var path = FollowPath(field, grid.Index(0, 0));

            Assert.LessOrEqual(path.Count - 1, 5);
            Assert.AreEqual(grid.Index(4, 4), path[path.Count - 1]);
        }

        [Test]
        public void Build_OpenGrid_GoalHasZeroIntegrationAndNoNext()
        {
            var grid = new CostGrid(5, 5);
            var field = CreateField(grid);
            field.Build(4, 4);
            int goal = grid.Index(4, 4);

            Assert.AreEqual(0f, field.Integration(goal), 1e-6f);
            Assert.AreEqual(-1, field.Next(goal));
        }

        [Test]
        public void Build_WallWithOneGap_PathPassesGapAndNeverEntersBlockedCell()
        {
            const int width = 7, height = 7, wallX = 3, gapY = 3;
            var grid = new CostGrid(width, height);
            for (int y = 0; y < height; y++)
            {
                if (y != gapY) grid.SetBlocked(wallX, y);
            }
            var field = CreateField(grid);
            field.Build(6, 6);

            var path = FollowPath(field, grid.Index(0, 0));

            Assert.AreEqual(grid.Index(6, 6), path[path.Count - 1]);
            Assert.Contains(grid.Index(wallX, gapY), path);
            Assert.IsFalse(path.Any(grid.IsBlocked));
        }

        [Test]
        public void Build_FullyBlockedWall_CellsBehindWallAreUnreachable()
        {
            var grid = new CostGrid(7, 5);
            for (int y = 0; y < 5; y++) grid.SetBlocked(3, y);
            var field = CreateField(grid);
            field.Build(6, 2);

            int start = grid.Index(0, 2);
            Assert.IsFalse(field.IsReachable(start));
            Assert.AreEqual(-1, field.Next(start));
            Assert.IsTrue(field.IsReachable(grid.Index(4, 2)));
        }

        [Test]
        public void Build_ClosedBreakableWall_PathCrossesWeakestCell()
        {
            const int width = 7, height = 5, wallX = 3, weakY = 1;
            var grid = new CostGrid(width, height);
            for (int y = 0; y < height; y++)
            {
                grid.SetBreakable(wallX, y, y == weakY ? 50f : 500f);
            }
            var field = CreateField(grid);
            field.Build(6, 3);

            var path = FollowPath(field, grid.Index(0, 3));

            Assert.AreEqual(grid.Index(6, 3), path[path.Count - 1]);
            var wallCells = path.Where(i => i % width == wallX).ToList();
            CollectionAssert.AreEqual(new[] { grid.Index(wallX, weakY) }, wallCells);
        }

        [Test]
        public void Build_OpenGapFarAwayVsStrongBreakableWall_PathPrefersOpenGap()
        {
            // Detour to the gap is roughly 12 cost; crossing the wall costs 6 + 1000 * 0.1 = 106.
            const int width = 7, height = 9, wallX = 3, gapY = 0;
            var grid = new CostGrid(width, height);
            for (int y = 0; y < height; y++) grid.SetBreakable(wallX, y, 1000f);
            grid.SetOpen(wallX, gapY);
            var field = CreateField(grid);
            field.Build(6, 4);

            var path = FollowPath(field, grid.Index(0, 4));

            Assert.AreEqual(grid.Index(6, 4), path[path.Count - 1]);
            Assert.Contains(grid.Index(wallX, gapY), path);
            Assert.IsFalse(path.Any(grid.IsBreakable));
        }

        [Test]
        public void Build_DiagonalPinch_WalkerNeverCutsBetweenBlockedCorners()
        {
            var grid = new CostGrid(5, 5);
            grid.SetBlocked(2, 2);
            grid.SetBlocked(3, 1);
            var field = CreateField(grid);
            field.Build(3, 2);

            var path = FollowPath(field, grid.Index(2, 1));

            Assert.AreEqual(grid.Index(3, 2), path[path.Count - 1]);
            Assert.Greater(path.Count, 2);
            for (int i = 1; i < path.Count; i++)
            {
                int ax = path[i - 1] % grid.Width, ay = path[i - 1] / grid.Width;
                int bx = path[i] % grid.Width, by = path[i] / grid.Width;
                if (ax == bx || ay == by) continue;
                bool squeezed = grid.IsBlocked(grid.Index(bx, ay)) && grid.IsBlocked(grid.Index(ax, by));
                Assert.IsFalse(squeezed, $"Diagonal step ({ax},{ay})->({bx},{by}) squeezes between blocked cells.");
            }
        }

        [Test]
        public void Build_CellOpenedAfterBlocked_RebuildShortensRoute()
        {
            var grid = new CostGrid(5, 5);
            for (int y = 0; y < 4; y++) grid.SetBlocked(2, y);
            var field = CreateField(grid);
            field.Build(4, 0);
            var before = FollowPath(field, grid.Index(0, 0));
            Assert.AreEqual(grid.Index(4, 0), before[before.Count - 1]);

            grid.SetOpen(2, 0);
            field.Build(4, 0);
            var after = FollowPath(field, grid.Index(0, 0));

            Assert.AreEqual(grid.Index(4, 0), after[after.Count - 1]);
            Assert.AreEqual(5, after.Count);
            Assert.Less(after.Count, before.Count);
        }
    }
}
