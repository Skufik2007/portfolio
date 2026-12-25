using System;

namespace SnowTD.AI
{
    /// <summary>
    /// Grid of movement costs shared by every flow field. A cell is open (cost ≥ 1), blocked, or breakable:
    /// breakable cells (walls, fences) can be crossed at an extra cost proportional to their remaining health,
    /// so an integrated field naturally routes around walls when a door is open and through the weakest
    /// section when everything is closed.
    /// </summary>
    public sealed class CostGrid
    {
        public const float Blocked = float.PositiveInfinity;

        public readonly int Width;
        public readonly int Height;
        readonly float[] _cost;
        readonly float[] _breakHealth;

        public CostGrid(int width, int height)
        {
            if (width <= 0 || height <= 0) throw new ArgumentOutOfRangeException(nameof(width));
            Width = width;
            Height = height;
            _cost = new float[width * height];
            _breakHealth = new float[width * height];
            for (int i = 0; i < _cost.Length; i++) _cost[i] = 1f;
        }

        public int Count => _cost.Length;
        public int Index(int x, int y) => y * Width + x;
        public bool InBounds(int x, int y) => x >= 0 && y >= 0 && x < Width && y < Height;

        public float Cost(int index) => _cost[index];
        public float BreakHealth(int index) => _breakHealth[index];
        public bool IsBreakable(int index) => _breakHealth[index] > 0f;
        public bool IsBlocked(int index) => float.IsPositiveInfinity(_cost[index]);

        public void SetOpen(int x, int y, float cost = 1f) { int i = Index(x, y); _cost[i] = Math.Max(1f, cost); _breakHealth[i] = 0f; }
        public void SetBlocked(int x, int y) { int i = Index(x, y); _cost[i] = Blocked; _breakHealth[i] = 0f; }
        public void SetBreakable(int x, int y, float health) { int i = Index(x, y); _cost[i] = 1f; _breakHealth[i] = Math.Max(0.001f, health); }
    }

    /// <summary>
    /// Integration field toward one or more goal cells (Dijkstra, 8-way, no corner cutting) and the resulting
    /// per-cell "next cell" pointer. Pure C# so it can be unit tested and later moved to Jobs/Burst.
    /// </summary>
    public sealed class FlowField
    {
        static readonly int[] Dx = { 1, -1, 0, 0, 1, 1, -1, -1 };
        static readonly int[] Dy = { 0, 0, 1, -1, 1, -1, 1, -1 };
        const float Diagonal = 1.41421356f;

        readonly CostGrid _grid;
        readonly float[] _integration;
        readonly int[] _next;
        readonly MinHeap _heap;

        public float BreakCostPerHealth { get; set; } = 0.1f;
        /// <summary>Breakable cells friendlies simply walk through (their own doors); null = none.</summary>
        public Func<int, bool> Passable { get; set; }
        public int GoalIndex { get; private set; } = -1;

        public FlowField(CostGrid grid)
        {
            _grid = grid ?? throw new ArgumentNullException(nameof(grid));
            _integration = new float[grid.Count];
            _next = new int[grid.Count];
            _heap = new MinHeap(grid.Count);
        }

        public float Integration(int index) => _integration[index];

        /// <summary>Next cell to step into from <paramref name="index"/>, or -1 if unreachable / at the goal.</summary>
        public int Next(int index) => _next[index];

        public bool IsReachable(int index) => !float.IsPositiveInfinity(_integration[index]);

        public void Build(int goalX, int goalY)
        {
            GoalIndex = _grid.InBounds(goalX, goalY) ? _grid.Index(goalX, goalY) : -1;
            for (int i = 0; i < _integration.Length; i++) { _integration[i] = float.PositiveInfinity; _next[i] = -1; }
            if (GoalIndex < 0) return;

            _heap.Clear();
            _integration[GoalIndex] = 0f;
            _heap.Push(GoalIndex, 0f);

            while (_heap.TryPop(out int current, out float dist))
            {
                if (dist > _integration[current]) continue;
                int cx = current % _grid.Width, cy = current / _grid.Width;

                for (int d = 0; d < 8; d++)
                {
                    int nx = cx + Dx[d], ny = cy + Dy[d];
                    if (!_grid.InBounds(nx, ny)) continue;
                    int n = _grid.Index(nx, ny);
                    if (_grid.IsBlocked(n)) continue;
                    if (d >= 4 && (Hard(cx + Dx[d], cy) || Hard(cx, cy + Dy[d]))) continue; // no diagonal squeeze past walls

                    // Cost to move from n into current: entering current is what n's walker pays.
                    // The goal may itself be occupied (the core stands on its cell): reaching it always costs a plain step.
                    float enter = current == GoalIndex ? 1f : _grid.Cost(current);
                    float step = (d >= 4 ? Diagonal : 1f) * enter + (current == GoalIndex ? 0f : EnterPenalty(current));
                    float candidate = dist + step;
                    if (candidate < _integration[n])
                    {
                        _integration[n] = candidate;
                        _next[n] = current;
                        _heap.Push(n, candidate);
                    }
                }
            }
        }

        float EnterPenalty(int index) => _grid.IsBreakable(index) && !IsPassable(index) ? _grid.BreakHealth(index) * BreakCostPerHealth : 0f;

        bool IsPassable(int index) => Passable != null && Passable(index);

        bool Hard(int x, int y)
        {
            if (!_grid.InBounds(x, y)) return true;
            int i = _grid.Index(x, y);
            return _grid.IsBlocked(i) || (_grid.IsBreakable(i) && !IsPassable(i));
        }

        /// <summary>Binary min-heap of (index, priority) with a fixed capacity, allowing duplicate entries.</summary>
        sealed class MinHeap
        {
            int[] _items;
            float[] _priorities;
            int _count;

            public MinHeap(int capacity)
            {
                _items = new int[Math.Max(16, capacity)];
                _priorities = new float[_items.Length];
            }

            public void Clear() => _count = 0;

            public void Push(int item, float priority)
            {
                if (_count == _items.Length)
                {
                    Array.Resize(ref _items, _items.Length * 2);
                    Array.Resize(ref _priorities, _priorities.Length * 2);
                }
                int i = _count++;
                while (i > 0)
                {
                    int parent = (i - 1) >> 1;
                    if (_priorities[parent] <= priority) break;
                    _items[i] = _items[parent];
                    _priorities[i] = _priorities[parent];
                    i = parent;
                }
                _items[i] = item;
                _priorities[i] = priority;
            }

            public bool TryPop(out int item, out float priority)
            {
                if (_count == 0) { item = -1; priority = 0f; return false; }
                item = _items[0];
                priority = _priorities[0];
                int lastItem = _items[--_count];
                float lastPriority = _priorities[_count];
                int i = 0;
                while (true)
                {
                    int child = 2 * i + 1;
                    if (child >= _count) break;
                    if (child + 1 < _count && _priorities[child + 1] < _priorities[child]) child++;
                    if (_priorities[child] >= lastPriority) break;
                    _items[i] = _items[child];
                    _priorities[i] = _priorities[child];
                    i = child;
                }
                _items[i] = lastItem;
                _priorities[i] = lastPriority;
                return true;
            }
        }
    }
}
