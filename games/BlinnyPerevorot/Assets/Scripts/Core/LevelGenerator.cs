namespace Blinny.Core
{
    public sealed class Level
    {
        public int Number;
        public int Count;
        public bool Burnt;
        public int[] Start;
        public int Optimal;
    }

    /// <summary>mulberry32, bit-for-bit the same as the web prototype so both produce identical levels.</summary>
    public sealed class Mulberry32
    {
        uint _a;
        public Mulberry32(uint seed) { _a = seed; }

        public double Next()
        {
            unchecked
            {
                _a += 0x6D2B79F5;
                uint t = _a;
                t = (t ^ (t >> 15)) * (t | 1);
                t ^= t + (t ^ (t >> 7)) * (t | 61);
                return (t ^ (t >> 14)) / 4294967296.0;
            }
        }
    }

    public static class LevelGenerator
    {
        // count, burnt, minimum optimal moves; difficulty ramps and alternates modes
        static readonly (int n, bool burnt, int min)[] Table =
        {
            (3, false, 2), (4, false, 3), (4, false, 3), (5, false, 4), (5, false, 4), (5, false, 5),
            (6, false, 5), (6, false, 6), (6, false, 6), (3, true, 4), (3, true, 5), (4, true, 5),
            (4, true, 6), (4, true, 7), (7, false, 6), (7, false, 7), (5, true, 7), (5, true, 8),
        };

        public static (int n, bool burnt, int min) Spec(int level)
        {
            if (level >= 1 && level <= Table.Length) return Table[level - 1];
            return level % 2 == 1 ? (8, false, 7) : (6, true, 9);
        }

        public static Level Make(int level)
        {
            var (n, burnt, min) = Spec(level);
            var rng = new Mulberry32((uint)(level * 7919 + 13));
            int[] bestStack = null;
            int bestOpt = -1;

            for (int tries = 0; tries < 40; tries++)
            {
                var sizes = new int[n];
                for (int i = 0; i < n; i++) sizes[i] = i + 1;
                for (int i = n - 1; i > 0; i--)
                {
                    int j = (int)(rng.Next() * (i + 1));
                    (sizes[i], sizes[j]) = (sizes[j], sizes[i]);
                }
                var stack = new int[n];
                for (int i = 0; i < n; i++)
                    stack[i] = burnt && rng.Next() >= 0.5 ? -sizes[i] : sizes[i];

                if (PancakeLogic.IsSolved(stack)) continue;
                int opt = Solver.Solve(stack, burnt).Count;
                if (opt > bestOpt) { bestOpt = opt; bestStack = stack; }
                if (opt >= min) break;
            }

            return new Level { Number = level, Count = n, Burnt = burnt, Start = bestStack, Optimal = bestOpt };
        }
    }
}
