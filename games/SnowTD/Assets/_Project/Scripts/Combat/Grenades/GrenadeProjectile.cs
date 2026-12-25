using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>
    /// A thrown grenade: slides toward the target with linear damping, bounces off walls, fakes an arc
    /// by lifting and scaling its sprite, and detonates when the fuse runs out (or on landing for molotovs).
    /// </summary>
    [RequireComponent(typeof(Rigidbody2D), typeof(CircleCollider2D))]
    public sealed class GrenadeProjectile : MonoBehaviour
    {
        [SerializeField] Transform visual;
        [SerializeField] SpriteRenderer body;
        [SerializeField, Min(0f)] float arcHeight = 0.8f;

        Rigidbody2D _rb;
        GrenadeDefinition _def;
        GameObject _thrower;
        float _age, _flightTime;
        bool _detonated;

        public void Launch(GrenadeDefinition def, Vector2 direction, float distance, GameObject thrower)
        {
            _rb = GetComponent<Rigidbody2D>();
            _def = def;
            _thrower = thrower;
            _flightTime = GrenadeMath.FlightTime(def.flightDamping);

            var material = new PhysicsMaterial2D("GrenadeBounce") { bounciness = def.bounciness, friction = 0.2f };
            GetComponent<CircleCollider2D>().sharedMaterial = material;
            _rb.gravityScale = 0f;
            _rb.linearDamping = def.flightDamping;
            _rb.angularDamping = 1f;
            _rb.linearVelocity = direction.normalized * GrenadeMath.LaunchSpeed(Mathf.Min(distance, def.maxThrowDistance), def.flightDamping);
            _rb.angularVelocity = Random.Range(-540f, 540f);
            if (body != null) body.color = def.tint;
        }

        void Update()
        {
            if (_def == null || _detonated) return;
            _age += Time.deltaTime;

            float t = Mathf.Clamp01(_age / _flightTime);
            float h = Mathf.Sin(t * Mathf.PI) * arcHeight;
            if (visual != null)
            {
                visual.localPosition = new Vector3(0f, h * 0.5f, 0f);
                visual.localScale = Vector3.one * (1f + h * 0.6f);
            }

            bool landed = _age >= _flightTime;
            if (_age >= _def.fuseSeconds || (_def.detonateOnImpact && landed)) Detonate();
        }

        void OnCollisionEnter2D(Collision2D collision)
        {
            if (_def != null && _def.detonateOnImpact && _age > 0.08f) Detonate();
        }

        void Detonate()
        {
            if (_detonated) return;
            _detonated = true;
            GrenadeEffects.Detonate(_def, _rb.position, _thrower);
            Destroy(gameObject);
        }
    }
}
