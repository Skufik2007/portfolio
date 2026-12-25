using System;
using System.Collections.Generic;

namespace Blinny.Core
{
    /// <summary>
    /// A stack is an int array, top to bottom. |value| is the pancake size (1 = smallest),
    /// the sign is the side facing up: positive = golden side up, negative = burnt side up.
    /// </summary>
    public static class PancakeLogic
    {
        public const int MaxPancakes = 8;

        /// <summary>Flips the top k pancakes. In burnt mode each flipped pancake also turns over.</summary>
        public static int[] Flip(int[] stack, int k, bool burnt)
        {
            if (k < 1 || k > stack.Length) throw new ArgumentOutOfRangeException(nameof(k));
            var result = (int[])stack.Clone();
            for (int i = 0; i < k; i++)
            {
                int v = stack[k - 1 - i];
                result[i] = burnt ? -v : v;
            }
            return result;
        }

        public static bool IsSolved(int[] stack)
        {
            for (int i = 0; i < stack.Length; i++)
                if (stack[i] != i + 1) return false;
            return true;
        }

        /// <summary>Smallest k that changes anything: one plain pancake flipped onto itself is a no-op.</summary>
        public static int MinFlip(bool burnt) => burnt ? 1 : 2;

        /// <summary>Packs a stack of up to 8 pancakes into 5 bits per pancake.</summary>
        public static long Key(int[] stack)
        {
            long key = stack.Length;
            for (int i = 0; i < stack.Length; i++)
                key = (key << 5) | (long)(stack[i] + MaxPancakes);
            return key;
        }
    }

    public static class Solver
    {
        /// <summary>
        /// Breadth-first search for a shortest sequence of flips (each move is k, the number of
        /// pancakes flipped). Returns an empty list for a solved stack.
        /// </summary>
        public static List<int> Solve(int[] start, bool burnt)
        {
            var path = new List<int>();
            if (PancakeLogic.IsSolved(start)) return path;

            int n = start.Length;
            int minK = PancakeLogic.MinFlip(burnt);
            long startKey = PancakeLogic.Key(start);
            var parent = new Dictionary<long, (long prev, int move)> { [startKey] = (0, 0) };
            var queue = new Queue<int[]>();
            queue.Enqueue(start);

            while (queue.Count > 0)
            {
                int[] state = queue.Dequeue();
                long stateKey = PancakeLogic.Key(state);
                for (int k = minK; k <= n; k++)
                {
                    int[] next = PancakeLogic.Flip(state, k, burnt);
                    long nextKey = PancakeLogic.Key(next);
                    if (parent.ContainsKey(nextKey)) continue;
                    parent[nextKey] = (stateKey, k);
                    if (PancakeLogic.IsSolved(next))
                    {
                        for (long cur = nextKey; cur != startKey; cur = parent[cur].prev)
                            path.Add(parent[cur].move);
                        path.Reverse();
                        return path;
                    }
                    queue.Enqueue(next);
                }
            }
            return null; // unreachable for valid stacks: every permutation is solvable
        }
    }

    public static class StarRating
    {
        public static int For(int moves, int optimal)
        {
            int extra = moves - optimal;
            if (extra <= 0) return 3;
            if (extra <= 2) return 2;
            return 1;
        }
    }
}
