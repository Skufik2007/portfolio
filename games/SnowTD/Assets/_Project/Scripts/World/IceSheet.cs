using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// Ice on ponds (spec §6): walkable, but heavy zombies and crowds load it. A loaded cell cracks, then breaks into a
    /// hole of icy water: zombies in it drown, the hero who steps in gets a cold shock and wades slowly. Holes freeze
    /// over again with time. Cells are ground-tilemap cells flagged as ice by <see cref="GroundSurface"/>.
    /// </summary>
    public sealed class IceSheet : MonoBehaviour
    {
        [SerializeField] Sprite crackSprite;
        [SerializeField] Sprite holeSprite;
        [Tooltip("Zombies at least this heavy load the ice on their own (bloaters, brutes, bosses).")]
        [SerializeField, Min(0.1f)] float heavyMass = 2f;
        [Tooltip("This many zombies on one cell load it like a heavy one.")]
        [SerializeField, Min(1)] int crowd = 4;
        [Tooltip("Load per second from one heavy zombie or a crowd; a cell cracks at 1 and breaks at 2.")]
        [SerializeField, Min(0f)] float loadPerSecond = 0.5f;
        [SerializeField, Min(0f)] float relaxPerSecond = 0.05f;
        [SerializeField, Min(1f)] float refreezeSeconds = 45f;
        [SerializeField, Min(0f)] float coldShock = 4f;
        [SerializeField, Range(0.05f, 1f)] float wadeSlow = 0.45f;

        const float Tick = 0.25f;

        sealed class Cell { public float Load; public float HoleTimer; public SpriteRenderer Decal; }

        readonly Dictionary<Vector2Int, Cell> _cells = new Dictionary<Vector2Int, Cell>();
        readonly Dictionary<Vector2Int, int> _crowd = new Dictionary<Vector2Int, int>();
        readonly List<Vector2Int> _scratch = new List<Vector2Int>();
        Transform _player;
        SnowTD.Survival.Survivor _survivor;
        SnowTD.Characters.PlayerController _controller;
        float _timer, _shockCooldown;
        bool _inWater;

        public static IceSheet Instance { get; private set; }

        void Awake() => Instance = this;
        void OnDestroy() { if (Instance == this) Instance = null; }

        public bool IsCracked(Vector2Int cell) => _cells.TryGetValue(cell, out var c) && c.Load >= 1f;
        public bool IsHole(Vector2Int cell) => _cells.TryGetValue(cell, out var c) && c.HoleTimer > 0f;

        void Update()
        {
            float dt = Time.deltaTime;
            if (dt <= 0f) return;
            if (_shockCooldown > 0f) _shockCooldown -= dt;
            HeroInWater();
            _timer -= dt;
            if (_timer > 0f) return;
            _timer = Tick;
            LoadFromZombies();
            Relax();
        }

        void LoadFromZombies()
        {
            var manager = ZombieManager.Instance;
            if (manager == null) return;
            _crowd.Clear();
            foreach (var z in manager.Active)
            {
                if (!z.IsAlive) continue;
                Vector2 p = z.Body.position;
                if (!GroundSurface.IsIce(p)) continue;
                var cell = StructureRegistry.CellOf(p);
                if (IsHole(cell)) { Drown(z); continue; }
                _crowd[cell] = _crowd.TryGetValue(cell, out int n) ? n + 1 : 1;
                if (z.Definition.mass >= heavyMass) AddLoad(cell, loadPerSecond * Tick * (z.Definition.mass / heavyMass));
            }
            foreach (var kv in _crowd)
                if (kv.Value >= crowd) AddLoad(kv.Key, loadPerSecond * Tick * kv.Value / crowd);
        }

        /// <summary>Adds load to a cell (also used by tests and future bosses).</summary>
        public void AddLoad(Vector2Int cell, float amount)
        {
            if (!_cells.TryGetValue(cell, out var c)) _cells[cell] = c = new Cell();
            if (c.HoleTimer > 0f) return;
            bool wasCracked = c.Load >= 1f;
            c.Load += amount;
            if (c.Load >= 2f) Break(cell, c);
            else if (!wasCracked && c.Load >= 1f)
            {
                ShowDecal(cell, c, crackSprite, new Color(1f, 1f, 1f, 0.85f));
                NoiseEvents.Emit(new Vector2(cell.x + 0.5f, cell.y + 0.5f), 6f);
            }
        }

        void Break(Vector2Int cell, Cell c)
        {
            c.HoleTimer = refreezeSeconds;
            Vector2 center = new Vector2(cell.x + 0.5f, cell.y + 0.5f);
            ShowDecal(cell, c, holeSprite, Color.white);
            FxPool.Spawn(center, new Color(0.75f, 0.88f, 1f, 0.9f), 0.3f, 1.4f, 0.5f);
            NoiseEvents.Emit(center, 10f);
            CameraShake.Request(center, 0.08f);
        }

        void Relax()
        {
            _scratch.Clear();
            foreach (var kv in _cells)
            {
                var c = kv.Value;
                if (c.HoleTimer > 0f)
                {
                    c.HoleTimer -= Tick;
                    if (c.HoleTimer <= 0f) { c.Load = 1.2f; ShowDecal(kv.Key, c, crackSprite, new Color(1f, 1f, 1f, 0.85f)); } // thin new ice
                    continue;
                }
                c.Load = Mathf.Max(0f, c.Load - relaxPerSecond * Tick);
                if (c.Load < 1f && c.Decal != null) { Destroy(c.Decal.gameObject); c.Decal = null; }
                if (c.Load <= 0f) _scratch.Add(kv.Key);
            }
            foreach (var key in _scratch) _cells.Remove(key);
        }

        void ShowDecal(Vector2Int cell, Cell c, Sprite sprite, Color color)
        {
            if (sprite == null) return;
            if (c.Decal == null)
            {
                var go = new GameObject("Ice");
                go.transform.SetParent(transform, false);
                go.transform.position = new Vector3(cell.x + 0.5f, cell.y + 0.5f, 0f);
                c.Decal = go.AddComponent<SpriteRenderer>();
                c.Decal.sortingOrder = SortingOrders.GroundDecal - 1;
            }
            c.Decal.sprite = sprite;
            c.Decal.color = color;
        }

        static void Drown(Zombie z)
        {
            FxPool.Spawn(z.Body.position, new Color(0.6f, 0.75f, 0.9f, 0.9f), 0.25f, 1.1f, 0.6f);
            z.Health.TakeDamage(new DamageInfo(z.Health.Max * 10f, DamageKind.Status, z.Body.position, Vector2.zero, null));
        }

        void HeroInWater()
        {
            if (_player == null)
            {
                _controller = FindFirstObjectByType<SnowTD.Characters.PlayerController>();
                if (_controller == null) return;
                _player = _controller.transform;
                _survivor = _controller.GetComponent<SnowTD.Survival.Survivor>();
            }
            bool inWater = IsHole(StructureRegistry.CellOf(_player.position));
            if (inWater && !_inWater) Notifications.Post("Герой провалился под лёд!", NoticeKind.Danger);
            _inWater = inWater;
            if (!inWater) return;
            _controller.Slow(wadeSlow, 0.3f);
            if (_shockCooldown > 0f || _survivor == null) return;
            _shockCooldown = 1.5f;
            _survivor.Shock(coldShock);
        }
    }
}
