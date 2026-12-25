using System.Collections.Generic;

namespace Blinny.Core
{
    /// <summary>One attempt at one level: current stack, move counter, undo history.</summary>
    public sealed class GameSession
    {
        readonly Stack<int[]> _history = new Stack<int[]>();

        public Level Level { get; }
        public int[] Stack { get; private set; }
        public int Moves { get; private set; }
        public bool CanUndo => _history.Count > 0;
        public bool IsWon => PancakeLogic.IsSolved(Stack);
        public int Stars => StarRating.For(Moves, Level.Optimal);

        public GameSession(Level level)
        {
            Level = level;
            Stack = (int[])level.Start.Clone();
        }

        /// <summary>Flips the top k pancakes. Returns false for moves that are not allowed.</summary>
        public bool TryFlip(int k)
        {
            if (IsWon || k < PancakeLogic.MinFlip(Level.Burnt) || k > Stack.Length) return false;
            _history.Push(Stack);
            Stack = PancakeLogic.Flip(Stack, k, Level.Burnt);
            Moves++;
            return true;
        }

        /// <summary>Undo counts as a move so it can't be used to farm stars.</summary>
        public bool Undo()
        {
            if (!CanUndo || IsWon) return false;
            Stack = _history.Pop();
            Moves++;
            return true;
        }

        public void Restart()
        {
            _history.Clear();
            Stack = (int[])Level.Start.Clone();
            Moves = 0;
        }

        /// <summary>The next move of a shortest solution from the current stack, or 0 if solved.</summary>
        public int Hint()
        {
            var path = Solver.Solve(Stack, Level.Burnt);
            return path.Count > 0 ? path[0] : 0;
        }
    }
}
