using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>Lets a body report where the last hit landed, so headshots splash twice the blood.</summary>
    public interface IHitLocationSource
    {
        bool LastHitWasHead { get; }
    }

    /// <summary>
    /// Makes a <see cref="Health"/> bleed like the Blood Animations mod: every wound sprays blood along the blow,
    /// opens a bleed that drips onto the ground (chance per half-second = bleed rate / 4) and slowly clots,
    /// and death throws a final gush. Fire burns, it does not bleed.
    /// </summary>
    [RequireComponent(typeof(Health))]
    public sealed class Bleeder : MonoBehaviour
    {
        [SerializeField] Color bloodColor = new Color(0.67f, 0.11f, 0.07f, 0.85f);
        [Tooltip("Body size for drip height and spread (mod: BodySize).")]
        [SerializeField, Min(0.1f)] float bodySize = 1f;
        [Tooltip("Bleed rate lost per second as the wound clots (1 = 100 %).")]
        [SerializeField, Min(0f)] float clotPerSecond = 0.06f;
        [SerializeField, Min(0f)] float maxBleedRate = 4f;
        [Tooltip("Chance of the death gush (mod: corpseBloodSprayChance).")]
        [SerializeField, Range(0f, 1f)] float deathSprayChance = 0.66f;

        Health _health;
        IHitLocationSource _hitLocation;
        float _checkTimer;
        Vector2 _lastBlow = Vector2.down;

        /// <summary>Total bleed rate, 1 = 100 % (RimWorld BleedRateTotal).</summary>
        public float BleedRate { get; private set; }
        public Color BloodColor { get => bloodColor; set => bloodColor = value; }
        public bool Lying { get; set; }

        void Awake()
        {
            _health = GetComponent<Health>();
            _hitLocation = GetComponent<IHitLocationSource>();
            _health.Damaged += OnDamaged;
            _health.Died += OnDied;
        }

        void OnEnable()
        {
            BleedRate = 0f;
            Lying = false;
            _checkTimer = Random.Range(0f, BloodMath.BleedCheckInterval);
        }

        void OnDamaged(DamageInfo info)
        {
            if (info.Kind == DamageKind.Fire) return;
            Vector2 dir = info.Direction.sqrMagnitude > 1e-6f ? info.Direction : Random.insideUnitCircle.normalized;
            _lastBlow = dir;
            bool head = _hitLocation != null && _hitLocation.LastHitWasHead;
            Vector2 origin = info.Kind == DamageKind.Bullet ? info.Point : (Vector2)transform.position;
            BloodFx.Spray(origin, dir, info.Amount, head, bloodColor);
            if (_health.IsAlive)
                BleedRate = Mathf.Min(maxBleedRate, BleedRate + BloodMath.BleedFromDamage(info.Amount, _health.Max));
        }

        void OnDied()
        {
            BleedRate = 0f;
            if (Random.value < deathSprayChance) BloodFx.DeathSpray(transform.position, _lastBlow, bloodColor);
        }

        void Update()
        {
            if (BleedRate <= 0f || !_health.IsAlive) return;
            float dt = Time.deltaTime;
            BleedRate = Mathf.Max(0f, BleedRate - clotPerSecond * dt);
            _checkTimer -= dt;
            if (_checkTimer > 0f) return;
            _checkTimer += BloodMath.BleedCheckInterval;
            if (Random.value < BleedRate / BloodMath.BleedRateForCertainDrip)
                BloodFx.Drip(transform.position, bodySize, bloodColor, Lying);
        }
    }
}
