using SnowTD.Characters;
using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// Shooting-range target: flashes when hit, tints while burning (orange) or stunned (yellow),
    /// shows a health bar, collapses at zero and stands back up after a delay.
    /// </summary>
    [RequireComponent(typeof(Health))]
    public sealed class TrainingDummy : MonoBehaviour
    {
        [SerializeField] PawnRenderer pawn;
        [SerializeField] Transform healthFill;
        [SerializeField, Min(0.1f)] float respawnSeconds = 3f;

        static readonly Color HitColor = new Color(1f, 0.45f, 0.4f);
        static readonly Color BurnColor = new Color(1f, 0.6f, 0.25f);
        static readonly Color StunColor = new Color(1f, 0.95f, 0.45f);

        Health _health;
        Collider2D[] _colliders;
        float _hitFlash, _respawnTimer;

        void Awake()
        {
            _health = GetComponent<Health>();
            _colliders = GetComponentsInChildren<Collider2D>();
            _health.Damaged += _ => _hitFlash = 0.12f;
            _health.Died += OnDied;
        }

        void Start() => pawn.SetLookDirection(Vector2.left); // dummies face the base (west)

        void OnDied()
        {
            _respawnTimer = respawnSeconds;
            foreach (var c in _colliders) c.enabled = false;
            pawn.SetPose(PawnPose.Lying);
        }

        void Update()
        {
            if (!_health.IsAlive)
            {
                _respawnTimer -= Time.deltaTime;
                if (_respawnTimer > 0f) return;
                _health.Revive();
                foreach (var c in _colliders) c.enabled = true;
                pawn.SetPose(PawnPose.Standing);
            }

            if (_hitFlash > 0f) _hitFlash -= Time.deltaTime;
            Color tint = _hitFlash > 0f ? HitColor : _health.IsBurning ? BurnColor : _health.IsStunned ? StunColor : Color.white;
            pawn.SetTint(tint);

            if (healthFill != null) healthFill.localScale = new Vector3(_health.Normalized, 1f, 1f);
        }
    }
}
