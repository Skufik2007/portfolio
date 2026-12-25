using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>Registers a destructible object (fence, door) as a breakable cell for the flow fields.</summary>
    [RequireComponent(typeof(Health))]
    public sealed class BreakableObstacle : MonoBehaviour, IBreakable, IBreakableStructure
    {
        Health _health;

        public Vector2Int Cell { get; private set; }
        public Vector2 Position => transform.position;
        public float Health => _health != null ? _health.Current : 0f;
        public bool IsIntact => _health != null && _health.IsAlive;

        void Awake()
        {
            _health = GetComponent<Health>();
            Cell = StructureRegistry.CellOf(transform.position);
            _health.Died += () => StructureRegistry.Unregister(this);
        }

        bool _started;

        void Start() { _started = true; if (_health.IsAlive) StructureRegistry.Register(this); }
        void OnEnable() { if (_started && _health.IsAlive) StructureRegistry.Register(this); }
        void OnDisable() => StructureRegistry.Unregister(this);

        public void TakeStructureDamage(float amount, Vector2 from) =>
            _health.TakeDamage(new DamageInfo(amount, DamageKind.Melee, transform.position, ((Vector2)transform.position - from).normalized, null));
    }
}
