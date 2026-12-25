using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.Building
{
    public enum TrapKind { Spikes, BearTrap, BarbedWire }

    /// <summary>
    /// Walk-over trap. Spikes wound everything that crosses and wear out; a bear trap clamps the first zombie
    /// (stun + damage) and must be re-armed with scrap; barbed wire slows and scratches. Re-arming and restoring
    /// spike charges is a refill the hero does by holding F.
    /// </summary>
    [RequireComponent(typeof(Structure))]
    public sealed class Trap : MonoBehaviour, IRefillable
    {
        const float TickSeconds = 0.2f;

        [SerializeField] TrapKind kind;
        [SerializeField, Min(0.1f)] float radius = 0.5f;
        [SerializeField, Min(0f)] float damage = 15f;
        [Tooltip("Spikes: hits before blunt; bear trap: 1.")]
        [SerializeField, Min(1)] int charges = 12;
        [SerializeField, Min(0f)] float stunSeconds = 4f;
        [SerializeField, Range(0.05f, 1f)] float slowFactor = 0.4f;
        [SerializeField] ResourceType rearmResource = ResourceType.Scrap;
        [SerializeField] SpriteRenderer sprite;

        readonly Collider2D[] _hits = new Collider2D[16];
        readonly Dictionary<Zombie, float> _cooldowns = new Dictionary<Zombie, float>();
        int _charges;
        float _tick;

        public TrapKind Kind => kind;
        public int Charges => _charges;
        public bool Armed => _charges > 0;

        public Vector2 Position => transform.position;
        public ResourceType RefillResource => rearmResource;
        public int RefillCapacity => charges;
        public int RefillCurrent => _charges;
        public string RefillLabel => kind == TrapKind.BearTrap ? "взвести" : "заточить";
        public void Refill(int amount) { _charges = Mathf.Min(charges, _charges + amount); Tint(); }

        void Awake() { _charges = kind == TrapKind.BarbedWire ? int.MaxValue / 2 : charges; }
        public void RestoreCharges(int saved) { if (kind != TrapKind.BarbedWire) _charges = Mathf.Clamp(saved, 0, charges); Tint(); }
        void OnEnable() { if (kind != TrapKind.BarbedWire) Upkeep.Add(this); }
        void OnDisable() => Upkeep.Remove(this);

        void Update()
        {
            _tick -= Time.deltaTime;
            if (_tick > 0f || !Armed) return;
            _tick = TickSeconds;

            var filter = new ContactFilter2D { useLayerMask = true, layerMask = 1 << Layers.Enemies, useTriggers = false };
            int n = Physics2D.OverlapCircle(transform.position, radius, filter, _hits);
            for (int i = 0; i < n && Armed; i++)
            {
                var z = _hits[i].GetComponentInParent<Zombie>();
                if (z == null || !z.IsAlive) continue;
                switch (kind)
                {
                    case TrapKind.Spikes:
                        if (_cooldowns.TryGetValue(z, out float until) && Time.time < until) break;
                        _cooldowns[z] = Time.time + 1f;
                        Hurt(z, damage);
                        _charges--;
                        break;
                    case TrapKind.BearTrap:
                        Hurt(z, damage);
                        z.Health.Stun(stunSeconds);
                        _charges = 0;
                        FxPool.Spawn(transform.position, new Color(0.7f, 0.72f, 0.75f, 0.9f), 0.3f, 0.9f, 0.3f);
                        NoiseEvents.Emit(transform.position, 6f);
                        break;
                    case TrapKind.BarbedWire:
                        z.Slow(slowFactor, 0.6f);
                        if (!_cooldowns.TryGetValue(z, out float next) || Time.time >= next)
                        {
                            _cooldowns[z] = Time.time + 1f;
                            Hurt(z, damage);
                        }
                        break;
                }
            }
            if (_cooldowns.Count > 64) _cooldowns.Clear();
            Tint();
        }

        static void Hurt(Zombie z, float amount) =>
            z.Health.TakeDamage(new DamageInfo(amount, DamageKind.Melee, z.transform.position, Vector2.zero, null));

        void Tint()
        {
            if (sprite == null) return;
            sprite.color = Armed ? Color.white : new Color(0.55f, 0.55f, 0.55f, 1f);
        }
    }
}
