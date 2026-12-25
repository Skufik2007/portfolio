using NUnit.Framework;
using SnowTD.AI;

namespace SnowTD.Tests
{
    /// <summary>Goal cells occupied by an obstacle (the base core) must still attract the field.</summary>
    public class FlowFieldGoalTests
    {
        [Test]
        public void Build_GoalCellBlocked_NeighboursStillReachGoal()
        {
            var grid = new CostGrid(5, 5);
            grid.SetBlocked(2, 2);
            var field = new FlowField(grid);
            field.Build(2, 2);
            int corner = grid.Index(0, 0);
            Assert.IsTrue(field.IsReachable(corner));
            int cell = corner;
            for (int i = 0; i < 10 && field.Next(cell) >= 0; i++) cell = field.Next(cell);
            Assert.AreEqual(grid.Index(2, 2), cell);
        }
    }
}
