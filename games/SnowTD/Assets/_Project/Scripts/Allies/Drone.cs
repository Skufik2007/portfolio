using SnowTD.AI;
using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.Allies
{
    /// <summary>
    /// A home-made sentry drone called in by radio (spec §8.2): circles the base core, fires short bursts at the nearest
    /// zombie it can see, and flies off when its battery runs out. Flies over walls; zombies cannot reach it.
    /// </summary>
    public sealed class Drone : MonoBehaviour
    {
        [SerializeField] SpriteRenderer body;
        [SerializeField] SpriteRenderer rotor;
        [SerializeField] SpriteRenderer shadow;
        [SerializeField] AmmoType ammo;
        [SerializeField, Min(1f)] float patrolRadius = 5f;
        [SerializeField, Min(0.1f)] float speed = 2.5f;
        [SerializeField, Min(1f)] float range = 9f;
        [SerializeField, Min(0.05f)] float fireInterval = 0.25f;
        [SerializeField, Min(0f)] float spread = 3f;
        [SerializeField, Min(0f)] float hoverHeight = 0.8f;

        readonly RaycastHit2D[] _hit = new RaycastHit2D[1];
        ContactFilter2D _los;
        Vector2 _center;
        float _angle, _fireTimer, _leaveAt;
        bool _leaving;
        Zombie _target;

        public float SecondsLeft => Mathf.Max(0f, _leaveAt - Time.time);

        public void Launch(Vector2 center, float seconds)
        {
            _center = center;
            _leaveAt = Time.time + seconds;
            _angle = Random.Range(0f, 360f);
            transform.position = center + Vector2.down * patrolRadius;
            _los = new ContactFilter2D { useLayerMask = true, layerMask = Layers.ObstaclesMask, useTriggers = false };
        }

        void Update()
        {
            float dt = Time.deltaTime;
            if (dt <= 0f) return;
            if (rotor != null) rotor.transform.Rotate(0f, 0f, 1500f * dt);
            if (body != null) body.transform.localPosition = new Vector3(0f, hoverHeight + Mathf.Sin(Time.time * 3f) * 0.05f, 0f);

            if (!_leaving && Time.time >= _leaveAt)
            {
                _leaving = true;
                Notifications.Post("Дрон разрядился и улетел");
            }
            if (_leaving)
            {
                transform.position += new Vector3(0.6f, 1f, 0f) * (speed * 2f * dt);
                if (body != null) body.color = new Color(1f, 1f, 1f, Mathf.Max(0f, body.color.a - dt * 0.4f));
                if (body != null && body.color.a <= 0f) Destroy(gameObject);
                return;
            }

            _angle += speed / patrolRadius * Mathf.Rad2Deg * dt;
            Vector2 goal = _center + new Vector2(Mathf.Cos(_angle * Mathf.Deg2Rad), Mathf.Sin(_angle * Mathf.Deg2Rad)) * patrolRadius;
            transform.position = Vector2.MoveTowards(transform.position, goal, speed * dt);

            _fireTimer -= dt;
            if (_target == null || !_target.IsAlive || Time.frameCount % 10 == 0) _target = PickTarget();
            if (_target == null || _fireTimer > 0f || ammo == null) return;
            _fireTimer = fireInterval;
            Vector2 from = transform.position;
            Vector2 to = (Vector2)_target.transform.position - from;
            float a = Mathf.Atan2(to.y, to.x) * Mathf.Rad2Deg + Random.Range(-spread, spread);
            ProjectileSystem.Instance?.Fire(from, new Vector2(Mathf.Cos(a * Mathf.Deg2Rad), Mathf.Sin(a * Mathf.Deg2Rad)), ammo, 0.8f, 70f, range + 2f, gameObject);
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.ShotSmg, from);
            FxPool.SpawnGlow(from, new Color(1f, 0.85f, 0.5f, 0.9f), 0.04f, 0.25f, 0.04f);
        }

        Zombie PickTarget()
        {
            var manager = ZombieManager.Instance;
            if (manager == null) return null;
            Vector2 from = transform.position;
            float best = range * range;
            Zombie pick = null;
            foreach (var z in manager.Active)
            {
                if (!z.IsAlive) continue;
                Vector2 d = (Vector2)z.transform.position - from;
                if (d.sqrMagnitude >= best) continue;
                if (Physics2D.Raycast(from, d.normalized, _los, _hit, d.magnitude) > 0) continue;
                best = d.sqrMagnitude;
                pick = z;
            }
            return pick;
        }
    }
}
