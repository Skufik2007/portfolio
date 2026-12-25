using System;
using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>Hit points plus armor, burning and stun statuses. Bullets read the surface; explosions and fire call TakeDamage.</summary>
    public sealed class Health : MonoBehaviour, IDamageable, IStatusReceiver
    {
        [SerializeField, Min(1f)] float maxHealth = 100f;
        [SerializeField] SurfaceSpec surface = new SurfaceSpec(0f, 1f, true);
        [SerializeField, Min(0f)] float burnDamagePerSecond = 8f;

        float _burnTimer;
        float _stunTimer;
        IDamageModifier _modifier;

        public float Current { get; private set; }
        public float Max => maxHealth;
        public float Normalized => Current / maxHealth;
        public bool IsAlive => Current > 0f;
        public bool IsBurning => _burnTimer > 0f;
        public bool IsStunned => _stunTimer > 0f;

        public event Action<DamageInfo> Damaged;
        public event Action Died;

        void Awake()
        {
            Current = maxHealth;
            _modifier = GetComponent<IDamageModifier>();
        }

        /// <summary>Sets max health and armor at runtime (pooled zombies reuse one prefab per type).</summary>
        public void Configure(float max, SurfaceSpec spec)
        {
            maxHealth = Mathf.Max(1f, max);
            surface = spec;
            Revive();
        }

        public SurfaceProps GetSurface(Vector2 point) => surface.ToProps();

        public void TakeDamage(in DamageInfo info)
        {
            if (!IsAlive || info.Amount <= 0f) return;
            float amount = info.Amount;
            bool kill = false;
            if (_modifier != null) amount = _modifier.ModifyIncomingDamage(info, amount, out kill);
            Current = kill ? 0f : Mathf.Max(0f, Current - amount);
            if (info.IgniteSeconds > 0f) Ignite(info.IgniteSeconds);
            Damaged?.Invoke(info);
            if (!IsAlive) { _burnTimer = 0f; _stunTimer = 0f; Died?.Invoke(); }
        }

        /// <summary>Changes maximum health (upgrades) keeping the current health share.</summary>
        public void SetMax(float max)
        {
            float share = maxHealth > 0f ? Current / maxHealth : 1f;
            maxHealth = Mathf.Max(1f, max);
            Current = maxHealth * share;
        }

        /// <summary>Restores health up to the maximum (repairs, medicine). Does nothing to the dead.</summary>
        public void Heal(float amount)
        {
            if (!IsAlive || amount <= 0f) return;
            Current = Mathf.Min(maxHealth, Current + amount);
        }

        public void Ignite(float seconds) { if (IsAlive) _burnTimer = Mathf.Max(_burnTimer, seconds); }
        public void Stun(float seconds) { if (IsAlive) _stunTimer = Mathf.Max(_stunTimer, seconds); }

        public void Revive()
        {
            Current = maxHealth;
            _burnTimer = 0f;
            _stunTimer = 0f;
        }

        /// <summary>Back on their feet with a share of full health (a downed ally picked up).</summary>
        public void Revive(float fraction)
        {
            Revive();
            Current = maxHealth * Mathf.Clamp(fraction, 0.01f, 1f);
        }

        /// <summary>Sets saved hit points without damage or death events; 0 = already destroyed.</summary>
        public void Restore(float current)
        {
            Current = Mathf.Clamp(current, 0f, maxHealth);
            _burnTimer = 0f;
            _stunTimer = 0f;
        }

        void Update()
        {
            float dt = Time.deltaTime;
            if (_stunTimer > 0f) _stunTimer -= dt;
            if (_burnTimer > 0f)
            {
                _burnTimer -= dt;
                TakeDamage(new DamageInfo(burnDamagePerSecond * dt, DamageKind.Fire, transform.position, Vector2.zero, null));
            }
        }
    }
}
