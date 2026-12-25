using System.Collections.Generic;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.AI
{
    /// <summary>
    /// Owns the map's cost grid and the flow fields the horde follows: toward the base core, toward the player
    /// (rebuilt when the player changes cell) and toward recent noise sources (small LRU cache). Any structure
    /// change marks everything dirty; fields are rebuilt once in the next LateUpdate.
    /// </summary>
    public sealed class FlowFieldService : MonoBehaviour
    {
        [SerializeField] FlowFieldConfig config;
        [SerializeField] Tilemap ground;
        [SerializeField] Transform player;

        CostGrid _grid;
        Vector2Int _origin;
        readonly Collider2D[] _probe = new Collider2D[8];
        readonly HashSet<int> _breakableCells = new HashSet<int>();

        FlowField _coreField, _playerField, _heroField;
        Vector2? _heroGoal;
        Transform _core;
        int _playerCell = -1;
        float _playerTimer;
        bool _dirty = true;

        sealed class CachedField { public FlowField Field; public int Goal; public float LastUsed; }
        readonly List<CachedField> _noiseFields = new List<CachedField>();
        readonly List<CachedField> _friendlyFields = new List<CachedField>();

        public static FlowFieldService Instance { get; private set; }
        public CostGrid Grid => _grid;
        public FlowField CoreField => _core != null ? _coreField : null;
        public FlowField PlayerField => player != null ? _playerField : null;
        public Transform Core => _core;
        public int Rebuilds { get; private set; }

        void Awake()
        {
            Instance = this;
            var b = ground.cellBounds;
            _origin = new Vector2Int(b.xMin, b.yMin);
            _grid = new CostGrid(b.size.x, b.size.y);
            BuildStaticCosts();
            _coreField = NewField();
            _playerField = NewField();
            StructureRegistry.Changed += MarkDirty;
        }

        void OnDestroy()
        {
            StructureRegistry.Changed -= MarkDirty;
            if (Instance == this) Instance = null;
        }

        FlowField NewField() => new FlowField(_grid) { BreakCostPerHealth = config.breakCostPerHealth };

        public void SetCore(Transform core) { _core = core; _dirty = true; }
        public void SetPlayer(Transform target) { player = target; _playerCell = -1; }
        public void MarkDirty() => _dirty = true;

        void BuildStaticCosts()
        {
            for (int y = 0; y < _grid.Height; y++)
            for (int x = 0; x < _grid.Width; x++)
                if (StaticBlocked(x, y)) _grid.SetBlocked(x, y);
        }

        bool StaticBlocked(int x, int y)
        {
            var cell = new Vector3Int(x + _origin.x, y + _origin.y, 0);
            if (ground.GetTile(cell) == null) return true;
            var filter = new ContactFilter2D { useLayerMask = true, layerMask = Layers.SolidMask, useTriggers = false };
            Vector2 center = new Vector2(cell.x + 0.5f, cell.y + 0.5f);
            int n = Physics2D.OverlapCircle(center, config.obstacleProbeRadius, filter, _probe);
            for (int i = 0; i < n; i++)
            {
                var col = _probe[i];
                // Walls, fences and turrets are breakable cells handled through the registry, not static blockers.
                if (col.GetComponentInParent<WallHealthMap>() != null || col.GetComponentInParent<IBreakableStructure>() != null) continue;
                if (col is EdgeCollider2D) continue; // map bounds edge
                return true;
            }
            return false;
        }

        /// <summary>Re-probes one cell after the map changed there (a tree felled, a wreck removed) and rebuilds the fields.</summary>
        public void RescanCell(Vector2 world)
        {
            if (!TryLocal(StructureRegistry.CellOf(world), out int x, out int y)) return;
            Physics2D.SyncTransforms();
            if (StaticBlocked(x, y)) _grid.SetBlocked(x, y);
            else _grid.SetOpen(x, y);
            _dirty = true;
        }

        void ApplyBreakables()
        {
            foreach (int i in _breakableCells) _grid.SetOpen(i % _grid.Width, i / _grid.Width);
            _breakableCells.Clear();
            foreach (var kv in StructureRegistry.All)
            {
                if (!kv.Value.IsIntact || !TryLocal(kv.Key, out int x, out int y)) continue;
                int idx = _grid.Index(x, y);
                if (_grid.IsBlocked(idx)) continue;
                _grid.SetBreakable(x, y, kv.Value.Health);
                _breakableCells.Add(idx);
            }
        }

        void LateUpdate()
        {
            if (_dirty)
            {
                _dirty = false;
                ApplyBreakables();
                if (_core != null) Build(_coreField, _core.position);
                _noiseFields.Clear();
                _friendlyFields.Clear();
                _playerCell = -1;
                if (_heroGoal.HasValue) Build(_heroField, _heroGoal.Value);
            }

            if (player == null) return;
            _playerTimer -= Time.deltaTime;
            int cell = IndexOf(player.position);
            if (cell != _playerCell && _playerTimer <= 0f)
            {
                _playerCell = cell;
                _playerTimer = config.playerFieldInterval;
                Build(_playerField, player.position);
            }
        }

        void Build(FlowField field, Vector2 goal)
        {
            var c = StructureRegistry.CellOf(goal);
            field.Build(c.x - _origin.x, c.y - _origin.y);
            Rebuilds++;
        }

        /// <summary>
        /// Field the hero walks on toward an ordered point. Structures are impassable (he never breaks walls, he goes
        /// round through the gates); rebuilt automatically when the map changes. One field: a new order replaces the old.
        /// </summary>
        public FlowField HeroFieldTo(Vector2 point)
        {
            _heroField ??= FriendlyField();
            _heroGoal = point;
            Build(_heroField, point);
            return _heroField;
        }

        /// <summary>A field for friendlies: structures are impassable except their own doors.</summary>
        FlowField FriendlyField() => new FlowField(_grid)
        {
            BreakCostPerHealth = float.PositiveInfinity,
            Passable = i => SnowTD.Building.Door.TryGetAt(WorldCellOf(i), out _),
        };

        /// <summary>Field an ally walks toward a point on (never through walls, through doors). Cached per goal cell.</summary>
        public FlowField FriendlyFieldTo(Vector2 point) => Cached(_friendlyFields, point, FriendlyField);

        /// <summary>Field toward an arbitrary point (noise). Cached per goal cell; least recently used is evicted.</summary>
        public FlowField FieldTo(Vector2 point) => Cached(_noiseFields, point, NewField);

        FlowField Cached(List<CachedField> cache, Vector2 point, System.Func<FlowField> create)
        {
            int goal = IndexOf(point);
            if (goal < 0) return null;
            foreach (var c in cache)
                if (c.Goal == goal) { c.LastUsed = Time.time; return c.Field; }

            CachedField slot;
            if (cache.Count < config.maxNoiseFields)
            {
                slot = new CachedField { Field = create() };
                cache.Add(slot);
            }
            else
            {
                slot = cache[0];
                foreach (var c in cache) if (c.LastUsed < slot.LastUsed) slot = c;
            }
            slot.Goal = goal;
            slot.LastUsed = Time.time;
            Build(slot.Field, point);
            return slot.Field;
        }

        bool TryLocal(Vector2Int world, out int x, out int y)
        {
            x = world.x - _origin.x;
            y = world.y - _origin.y;
            return _grid.InBounds(x, y);
        }

        public int IndexOf(Vector2 world)
        {
            var c = StructureRegistry.CellOf(world);
            return TryLocal(c, out int x, out int y) ? _grid.Index(x, y) : -1;
        }

        public Vector2 CenterOf(int index) =>
            new Vector2(index % _grid.Width + _origin.x + 0.5f, index / _grid.Width + _origin.y + 0.5f);

        public Vector2Int WorldCellOf(int index) =>
            new Vector2Int(index % _grid.Width + _origin.x, index / _grid.Width + _origin.y);

        /// <summary>The whole map in world cells.</summary>
        public RectInt MapRect
        {
            get
            {
                var o = WorldCellOf(0);
                return new RectInt(o.x, o.y, _grid.Width, _grid.Height);
            }
        }

        /// <summary>
        /// Direction to follow from <paramref name="position"/> on <paramref name="field"/>. If the next cell is a
        /// structure, it is returned as <paramref name="blocker"/> so the caller can attack it.
        /// </summary>
        public bool TryStep(FlowField field, Vector2 position, out Vector2 direction, out IBreakable blocker)
        {
            direction = Vector2.zero;
            blocker = null;
            if (field == null) return false;
            int here = IndexOf(position);
            if (here < 0) return false;
            int next = field.Next(here);
            // Standing in a cell with no direction (pushed into a tree's cell, spawned on an obstacle):
            // step to the best reachable neighbour instead of freezing.
            if (next < 0 && here != field.GoalIndex) next = BestNeighbour(field, here);
            if (next < 0) return false;
            if (_grid.IsBreakable(next)) StructureRegistry.TryGet(WorldCellOf(next), out blocker);

            Vector2 target = CenterOf(next);
            // Look one cell further when the path is straight so walkers do not zig-zag between cell centres.
            int after = field.Next(next);
            if (after >= 0 && blocker == null && !_grid.IsBreakable(after)) target = Vector2.Lerp(target, CenterOf(after), 0.5f);
            direction = (target - position).normalized;
            return true;
        }

        int BestNeighbour(FlowField field, int index)
        {
            int cx = index % _grid.Width, cy = index / _grid.Width;
            int best = -1;
            float bestValue = float.PositiveInfinity;
            for (int oy = -1; oy <= 1; oy++)
            for (int ox = -1; ox <= 1; ox++)
            {
                if (ox == 0 && oy == 0) continue;
                int x = cx + ox, y = cy + oy;
                if (!_grid.InBounds(x, y)) continue;
                int n = _grid.Index(x, y);
                float v = field.Integration(n);
                if (v < bestValue) { bestValue = v; best = n; }
            }
            return best;
        }

        void OnDrawGizmosSelected()
        {
            var field = PlayerField ?? CoreField;
            if (field == null || _grid == null) return;
            Gizmos.color = new Color(0.3f, 0.8f, 1f, 0.6f);
            for (int i = 0; i < _grid.Count; i++)
            {
                int next = field.Next(i);
                if (next < 0) continue;
                Vector2 a = CenterOf(i), b = CenterOf(next);
                Gizmos.DrawLine(a, Vector2.Lerp(a, b, 0.4f));
            }
        }
    }
}
