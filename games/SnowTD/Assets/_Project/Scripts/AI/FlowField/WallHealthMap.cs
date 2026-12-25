using System;
using System.Collections.Generic;
using SnowTD.Combat;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.AI
{
    /// <summary>
    /// Gives every wall tile its own health. Zombies damage cells; a damaged tile darkens, a destroyed one is removed
    /// from the tilemap and the flow fields rebuild. <see cref="PlaceWall"/> adds walls at runtime (building, tests).
    /// </summary>
    [RequireComponent(typeof(Tilemap))]
    public sealed class WallHealthMap : MonoBehaviour
    {
        [Serializable]
        public struct Entry
        {
            public TileBase tile;
            [Min(1f)] public float maxHealth;
            [Tooltip("What this wall is built as (repair cost, demolish refund). Optional for map walls.")]
            public SnowTD.Building.BuildableDefinition buildable;
        }

        [SerializeField] Entry[] entries = Array.Empty<Entry>();
        [SerializeField, Min(1f)] float fallbackHealth = 500f;
        [SerializeField] Color damagedTint = new Color(0.45f, 0.4f, 0.38f, 1f);

        sealed class WallCell : IBreakable, SnowTD.Building.IRepairable
        {
            public WallHealthMap Owner;
            public SnowTD.Building.BuildableDefinition Def;
            public Vector2Int Cell { get; set; }
            public Vector2 Position => new Vector2(Cell.x + 0.5f, Cell.y + 0.5f);
            public float Health { get; set; }
            public float Max;
            public bool IsIntact => Health > 0f;
            public void TakeStructureDamage(float amount, Vector2 from) => Owner.Damage(this, amount);
            public float CurrentHealth => Health;
            public float MaxHealth => Max;
            public SnowTD.Building.BuildableDefinition Buildable => Def;
            public void Repair(float amount) => Owner.RepairCell(this, amount);
        }

        Tilemap _tilemap;
        readonly Dictionary<Vector2Int, WallCell> _cells = new Dictionary<Vector2Int, WallCell>();
        // The map as it came: saves keep only what differs from it.
        readonly Dictionary<Vector2Int, string> _original = new Dictionary<Vector2Int, string>();
        // Wall tiles shuddering from blows: cell → (seconds left, amplitude).
        const float ShakeSeconds = 0.15f;
        readonly Dictionary<Vector2Int, Vector2> _shaking = new Dictionary<Vector2Int, Vector2>();
        readonly List<Vector2Int> _shakeScratch = new List<Vector2Int>();

        public event Action<Vector2Int> WallDestroyed;
        /// <summary>The map's wall layer (building places walls here).</summary>
        public static WallHealthMap Main { get; private set; }

        void Awake()
        {
            Main = this;
            _tilemap = GetComponent<Tilemap>();
            var bounds = _tilemap.cellBounds;
            foreach (var pos in bounds.allPositionsWithin)
            {
                var tile = _tilemap.GetTile(pos);
                if (tile == null) continue;
                var cell = new Vector2Int(pos.x, pos.y);
                Add(cell, tile, notify: false);
                _original[cell] = tile.name;
            }
        }

        void OnEnable()
        {
            foreach (var c in _cells.Values) { StructureRegistry.Register(c); SnowTD.Building.Upkeep.Add(c); }
        }

        void OnDisable()
        {
            foreach (var c in _cells.Values) { StructureRegistry.Unregister(c); SnowTD.Building.Upkeep.Remove(c); }
        }

        public bool HasWall(Vector2Int cell) => _cells.ContainsKey(cell);
        public TileBase TileAt(Vector2Int cell) => _tilemap.GetTile(new Vector3Int(cell.x, cell.y, 0));

        /// <summary>Removes a wall (demolish); returns its definition and remaining health share for the refund.</summary>
        public bool RemoveWall(Vector2Int cell, out SnowTD.Building.BuildableDefinition def, out float health01)
        {
            def = null;
            health01 = 0f;
            if (!_cells.TryGetValue(cell, out var c)) return false;
            def = c.Def;
            health01 = c.Health / c.Max;
            _tilemap.SetTile(new Vector3Int(cell.x, cell.y, 0), null);
            _cells.Remove(cell);
            StructureRegistry.Unregister(c);
            SnowTD.Building.Upkeep.Remove(c);
            return true;
        }

        void RepairCell(WallCell c, float amount)
        {
            if (!c.IsIntact) return;
            c.Health = Mathf.Min(c.Max, c.Health + amount);
            Tint(c);
        }

        void Tint(WallCell c) => _tilemap.SetColor(new Vector3Int(c.Cell.x, c.Cell.y, 0), Color.Lerp(damagedTint, Color.white, c.Health / c.Max));

        // ---------- saves ----------

        /// <summary>Every cell that differs from the map: built, replaced, worn or gone.</summary>
        public void CaptureChanges(List<SnowTD.Saves.WallSave> into)
        {
            foreach (var c in _cells.Values)
            {
                string tile = TileAt(c.Cell).name;
                bool same = _original.TryGetValue(c.Cell, out string was) && was == tile;
                if (!same || c.Health < c.Max) into.Add(new SnowTD.Saves.WallSave { cell = c.Cell, tile = tile, health = c.Health });
            }
            foreach (var cell in _original.Keys)
                if (!_cells.ContainsKey(cell)) into.Add(new SnowTD.Saves.WallSave { cell = cell });
        }

        /// <summary>Puts one saved cell back; false when this map knows no such wall.</summary>
        public bool RestoreCell(SnowTD.Saves.WallSave save)
        {
            if (string.IsNullOrEmpty(save.tile)) return RemoveWall(save.cell, out _, out _);
            var tile = TileAt(save.cell);
            if (tile == null || tile.name != save.tile)
            {
                tile = null;
                foreach (var e in entries) if (e.tile != null && e.tile.name == save.tile) tile = e.tile;
                if (tile == null) return false;
                PlaceWall(save.cell, tile);
            }
            var c = _cells[save.cell];
            c.Health = Mathf.Clamp(save.health, 1f, c.Max);
            Tint(c);
            return true;
        }

        /// <summary>Blast damage to every wall cell within <paramref name="radius"/> (bombers, spit), falling off with distance.</summary>
        public void DamageAround(Vector2 center, float radius, float damage)
        {
            var hit = new List<WallCell>();
            int r = Mathf.CeilToInt(radius);
            var c0 = StructureRegistry.CellOf(center);
            for (int dx = -r; dx <= r; dx++)
            for (int dy = -r; dy <= r; dy++)
                if (_cells.TryGetValue(new Vector2Int(c0.x + dx, c0.y + dy), out var c) && (c.Position - center).magnitude <= radius + 0.5f) hit.Add(c);
            foreach (var c in hit)
                Damage(c, damage * Mathf.Clamp01(1f - (c.Position - center).magnitude / (radius + 1f)) + damage * 0.25f);
        }

        public float HealthAt(Vector2Int cell) => _cells.TryGetValue(cell, out var c) ? c.Health : 0f;

        /// <summary>The wall tile at <paramref name="cell"/> shudders for a moment (a blow landed).</summary>
        public void Shake(Vector2Int cell, float amplitude)
        {
            if (!_cells.ContainsKey(cell)) return;
            _shaking[cell] = new Vector2(ShakeSeconds, amplitude);
        }

        public bool IsShaking(Vector2Int cell) => _shaking.ContainsKey(cell);

        void LateUpdate()
        {
            if (_shaking.Count == 0) return;
            float dt = Time.deltaTime;
            _shakeScratch.Clear();
            _shakeScratch.AddRange(_shaking.Keys);
            foreach (var cell in _shakeScratch)
            {
                var s = _shaking[cell];
                s.x -= dt;
                var pos = new Vector3Int(cell.x, cell.y, 0);
                if (s.x <= 0f || !_cells.ContainsKey(cell))
                {
                    _shaking.Remove(cell);
                    if (_tilemap.HasTile(pos)) _tilemap.SetTransformMatrix(pos, Matrix4x4.identity);
                    continue;
                }
                _shaking[cell] = s;
                float k = s.x / ShakeSeconds * s.y;
                _tilemap.SetTransformMatrix(pos, Matrix4x4.Translate(new Vector3(UnityEngine.Random.Range(-k, k), UnityEngine.Random.Range(-k, k) * 0.5f, 0f)));
            }
        }

        public void PlaceWall(Vector2Int cell, TileBase tile)
        {
            var pos = new Vector3Int(cell.x, cell.y, 0);
            _tilemap.SetTile(pos, tile);
            if (_cells.TryGetValue(cell, out var old)) { StructureRegistry.Unregister(old); SnowTD.Building.Upkeep.Remove(old); }
            Add(cell, tile, notify: true);
        }

        void Add(Vector2Int cell, TileBase tile, bool notify)
        {
            float max = MaxFor(tile);
            var c = new WallCell { Owner = this, Cell = cell, Health = max, Max = max, Def = DefFor(tile) };
            _cells[cell] = c;
            var pos = new Vector3Int(cell.x, cell.y, 0);
            _tilemap.SetTileFlags(pos, TileFlags.None);
            _tilemap.SetColor(pos, Color.white);
            if (notify && isActiveAndEnabled) { StructureRegistry.Register(c); SnowTD.Building.Upkeep.Add(c); }
        }

        SnowTD.Building.BuildableDefinition DefFor(TileBase tile)
        {
            foreach (var e in entries) if (e.tile == tile) return e.buildable;
            return null;
        }

        float MaxFor(TileBase tile)
        {
            foreach (var e in entries) if (e.tile == tile) return e.maxHealth;
            return fallbackHealth;
        }

        void Damage(WallCell c, float amount)
        {
            if (!c.IsIntact || amount <= 0f) return;
            c.Health = Mathf.Max(0f, c.Health - amount);
            var pos = new Vector3Int(c.Cell.x, c.Cell.y, 0);
            if (c.IsIntact)
            {
                SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.WallHit, c.Position);
                _tilemap.SetColor(pos, Color.Lerp(damagedTint, Color.white, c.Health / c.Max));
                FxPool.Spawn(c.Position + UnityEngine.Random.insideUnitCircle * 0.3f, new Color(0.5f, 0.4f, 0.3f, 0.8f), 0.1f, 0.35f, 0.3f);
                return;
            }
            _tilemap.SetTile(pos, null);
            _cells.Remove(c.Cell);
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.WallBreak, c.Position);
            FxPool.Spawn(c.Position, new Color(0.45f, 0.38f, 0.3f, 0.9f), 0.4f, 1.4f, 0.6f);
            StructureRegistry.Unregister(c);
            SnowTD.Building.Upkeep.Remove(c);
            WallDestroyed?.Invoke(c.Cell);
        }
    }
}
