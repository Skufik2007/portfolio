using System.Linq;
using Blinny.Core;
using NUnit.Framework;

namespace Blinny.Tests
{
    public class PancakeLogicTests
    {
        [Test]
        public void Flip_ReversesTopK_KeepsRest()
        {
            CollectionAssert.AreEqual(new[] { 2, 3, 1, 4 }, PancakeLogic.Flip(new[] { 3, 2, 1, 4 }, 2, false));
        }

        [Test]
        public void Flip_Burnt_TurnsFlippedPancakesOver()
        {
            CollectionAssert.AreEqual(new[] { -2, -3, 1 }, PancakeLogic.Flip(new[] { 3, 2, 1 }, 2, true));
        }

        [Test]
        public void Flip_Twice_IsIdentity()
        {
            var s = new[] { -4, 1, 3, -2 };
            CollectionAssert.AreEqual(s, PancakeLogic.Flip(PancakeLogic.Flip(s, 3, true), 3, true));
        }

        [Test]
        public void IsSolved_NeedsOrderAndGoldenSideUp()
        {
            Assert.IsTrue(PancakeLogic.IsSolved(new[] { 1, 2, 3 }));
            Assert.IsFalse(PancakeLogic.IsSolved(new[] { 2, 1, 3 }));
            Assert.IsFalse(PancakeLogic.IsSolved(new[] { 1, -2, 3 }));
        }

        [Test]
        public void Key_IsUniquePerStack()
        {
            Assert.AreNotEqual(PancakeLogic.Key(new[] { 1, 2 }), PancakeLogic.Key(new[] { 2, 1 }));
            Assert.AreNotEqual(PancakeLogic.Key(new[] { 1, 2 }), PancakeLogic.Key(new[] { -1, 2 }));
            Assert.AreNotEqual(PancakeLogic.Key(new[] { 1, 2 }), PancakeLogic.Key(new[] { 1, 2, 3 }));
        }
    }

    public class SolverTests
    {
        // Known worst cases: pancake numbers 0,1,3,4,5,7,8 and burnt pancake numbers 1,4,6,8,10,12.
        [TestCase(new[] { 2, 1 }, false, 1)]
        [TestCase(new[] { 1, 3, 2 }, false, 3)]
        [TestCase(new[] { -1 }, true, 1)]
        [TestCase(new[] { -1, -2 }, true, 4)]
        public void Solve_FindsShortestPath(int[] start, bool burnt, int expected)
        {
            Assert.AreEqual(expected, Solver.Solve(start, burnt).Count);
        }

        [Test]
        public void Solve_PathActuallySolves()
        {
            var start = new[] { 4, 7, 6, 1, 8, 5, 3, 2 };
            var s = start;
            foreach (int k in Solver.Solve(start, false)) s = PancakeLogic.Flip(s, k, false);
            Assert.IsTrue(PancakeLogic.IsSolved(s));
        }

        [Test]
        public void Solve_SolvedStack_ReturnsEmpty()
        {
            Assert.IsEmpty(Solver.Solve(new[] { 1, 2, 3 }, true));
        }
    }

    public class LevelGeneratorTests
    {
        [Test]
        public void Rng_MatchesWebPrototype()
        {
            var r = new Mulberry32(42);
            Assert.AreEqual(0.6011037519201636, r.Next(), 1e-15);
            Assert.AreEqual(0.44829055899754167, r.Next(), 1e-15);
            Assert.AreEqual(0.8524657934904099, r.Next(), 1e-15);
        }

        // Reference levels dumped from the web prototype (blinny-perevorot.html).
        [TestCase(1, new[] { 1, 3, 2 }, false, 3)]
        [TestCase(2, new[] { 4, 1, 3, 2 }, false, 3)]
        [TestCase(5, new[] { 1, 4, 5, 3, 2 }, false, 4)]
        [TestCase(10, new[] { 3, 2, 1 }, true, 5)]
        [TestCase(12, new[] { 1, -2, -3, 4 }, true, 6)]
        [TestCase(15, new[] { 3, 1, 4, 5, 7, 2, 6 }, false, 6)]
        [TestCase(19, new[] { 4, 7, 6, 1, 8, 5, 3, 2 }, false, 7)]
        [TestCase(20, new[] { -1, -2, -3, -4, -6, 5 }, true, 10)]
        public void Make_MatchesWebPrototype(int number, int[] start, bool burnt, int optimal)
        {
            var level = LevelGenerator.Make(number);
            CollectionAssert.AreEqual(start, level.Start);
            Assert.AreEqual(burnt, level.Burnt);
            Assert.AreEqual(optimal, level.Optimal);
        }

        [Test]
        public void Make_First50Levels_AreValidAndUnsolved()
        {
            for (int n = 1; n <= 50; n++)
            {
                var level = LevelGenerator.Make(n);
                Assert.IsFalse(PancakeLogic.IsSolved(level.Start), $"level {n}");
                CollectionAssert.AreEquivalent(Enumerable.Range(1, level.Count), level.Start.Select(System.Math.Abs), $"level {n}");
                Assert.Greater(level.Optimal, 0, $"level {n}");
            }
        }
    }

    public class GameSessionTests
    {
        [Test]
        public void PlayingOptimalPath_WinsWithThreeStars()
        {
            var session = new GameSession(LevelGenerator.Make(12));
            while (!session.IsWon) Assert.IsTrue(session.TryFlip(session.Hint()));
            Assert.AreEqual(session.Level.Optimal, session.Moves);
            Assert.AreEqual(3, session.Stars);
        }

        [Test]
        public void SingleFlip_IsRejectedInPlainMode()
        {
            var session = new GameSession(LevelGenerator.Make(1));
            Assert.IsFalse(session.TryFlip(1));
            Assert.AreEqual(0, session.Moves);
        }

        [Test]
        public void Undo_RestoresStack_AndCountsAsMove()
        {
            var session = new GameSession(LevelGenerator.Make(2));
            var before = (int[])session.Stack.Clone();
            session.TryFlip(3);
            Assert.IsTrue(session.Undo());
            CollectionAssert.AreEqual(before, session.Stack);
            Assert.AreEqual(2, session.Moves);
        }

        [Test]
        public void Restart_ResetsMovesAndHistory()
        {
            var session = new GameSession(LevelGenerator.Make(2));
            session.TryFlip(2);
            session.Restart();
            Assert.AreEqual(0, session.Moves);
            Assert.IsFalse(session.CanUndo);
            CollectionAssert.AreEqual(session.Level.Start, session.Stack);
        }

        [TestCase(5, 5, 3)]
        [TestCase(7, 5, 2)]
        [TestCase(8, 5, 1)]
        public void Stars(int moves, int optimal, int stars)
        {
            Assert.AreEqual(stars, StarRating.For(moves, optimal));
        }
    }
}
