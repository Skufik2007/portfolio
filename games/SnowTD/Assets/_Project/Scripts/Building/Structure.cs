using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Combat;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>
    /// A built prefab (door, sandbags, generator, campfire, trap). Knows what it was built as and where, registers
    /// its cells as breakable for the horde (unless it is a walk-over trap), can be repaired and demolished for a refund.
    /// </summary>
    [RequireComponent(typeof(Health))]
    public sealed class Structure : MonoBehaviour, IBreakableStructure, IRepairable
    {
        [SerializeField] BuildableDefinition definition;
        [Tooltip("Zombies must break it (walls, doors, sandbags). Off for traps they simply walk over.")]
        [SerializeField] bool blocksZombies = true;

        sealed class FootCell : IBreakable
        {
            readonly Structure _owner;
            public FootCell(Structure owner, Vector2Int cell) { _owner = owner; Cell = cell; }
            public Vector2Int Cell { get; }
            public Vector2 Position => _owner.transform.position;
            public float Health => _owner._health.Current;
            public bool IsIntact => _owner._health.IsAlive;
            public void TakeStructureDamage(float amount, Vector2 from) =>
                _owner._health.TakeDamage(new DamageInfo(amount, DamageKind.Melee, _owner.transform.position,
                    ((Vector2)_owner.transform.position - from).normalized, null));
        }

        static readonly List<Structure> AllList = new List<Structure>();
        readonly List<FootCell> _cells = new List<FootCell>();
        readonly List<Vector2Int> _scratch = new List<Vector2Int>();
        Health _health;
        bool _started;

        public static IReadOnlyList<Structure> All => AllList;
        public BuildableDefinition Definition => definition;
        public Vector2Int Origin { get; private set; }
        public int Rotation { get; private set; }
        public Health Health => _health;
        /// <summary>Taken down this frame; the object itself goes at the end of it.</summary>
        public bool IsRemoved { get; private set; }

        public Vector2 Position => transform.position;
        public float CurrentHealth => _health.Current;
        public float MaxHealth => _health.Max;
        public BuildableDefinition Buildable => definition;
        public void Repair(float amount) => _health.Heal(amount);

        void Awake()
        {
            _health = GetComponent<Health>();
            _health.Died += OnDied;
            _health.Damaged += info => { if (info.Kind == DamageKind.Melee) SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.WallHit, transform.position); };
            var size = definition != null ? definition.footprint : Vector2Int.one;
            Origin = BuildMath.OriginForCursor(transform.position, size, 0);
        }

        /// <summary>Called by the construction site right after spawning.</summary>
        public void Init(BuildableDefinition def, Vector2Int origin, int rotation)
        {
            definition = def;
            Origin = origin;
            Rotation = rotation;
            if (_started) { UnregisterCells(); BuildCells(); RegisterCells(); }
        }

        void Start()
        {
            _started = true;
            BuildCells();
            RegisterCells();
        }

        void OnEnable()
        {
            AllList.Add(this);
            Upkeep.Add(this);
            if (_started) RegisterCells();
        }

        void OnDisable()
        {
            AllList.Remove(this);
            Upkeep.Remove(this);
            UnregisterCells();
        }

        /// <summary>Cells this building covers (also used by the build grid to reject overlaps).</summary>
        public void CoveredCells(List<Vector2Int> into) =>
            BuildMath.Cells(Origin, definition != null ? definition.footprint : Vector2Int.one, Rotation, into);

        void BuildCells()
        {
            _cells.Clear();
            if (!blocksZombies) return;
            CoveredCells(_scratch);
            foreach (var c in _scratch) _cells.Add(new FootCell(this, c));
        }

        void RegisterCells() { if (_health.IsAlive) foreach (var c in _cells) StructureRegistry.Register(c); }
        void UnregisterCells() { foreach (var c in _cells) StructureRegistry.Unregister(c); }

        void OnDied()
        {
            UnregisterCells();
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.WallBreak, transform.position);
            FxPool.Spawn(transform.position, new Color(0.45f, 0.38f, 0.3f, 0.9f), 0.4f, 1.6f, 0.6f);
            Destroy(gameObject);
        }

        /// <summary>Takes the building down and returns part of its cost to base storage.</summary>
        public void Demolish()
        {
            if (definition != null && BaseStorage.Instance != null)
                BaseStorage.Instance.Bank.Add(definition.cost, definition.refundFraction * (_health.Current / _health.Max));
            Remove();
        }

        /// <summary>Gone without a refund, sound or dust.</summary>
        public void Remove()
        {
            IsRemoved = true;
            UnregisterCells();
            Destroy(gameObject);
        }
    }
}
