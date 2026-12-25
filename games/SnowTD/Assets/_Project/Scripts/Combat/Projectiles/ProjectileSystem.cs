using System.Collections.Generic;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>
    /// Simulates every bullet as a real projectile (no hitscan). Each frame a bullet is swept along the segment it
    /// travels with a raycast, so fast rounds never tunnel; every collider on that segment is resolved in order
    /// through <see cref="PenetrationMath"/>, letting rounds pass thin cover and several bodies while losing damage.
    /// </summary>
    public sealed class ProjectileSystem : MonoBehaviour
    {
        [SerializeField, Min(16)] int capacity = 384;
        [SerializeField] Material tracerMaterial;
        [SerializeField, Min(0.05f)] float tracerLength = 0.9f;
        [SerializeField, Min(0.005f)] float tracerWidth = 0.05f;

        struct Projectile
        {
            public bool Alive;
            public Vector2 Position;
            public Vector2 Direction;
            public float Speed;
            public float RangeLeft;
            public BulletState Bullet;
            public AmmoType Ammo;
            public GameObject Owner;
        }

        Projectile[] _projectiles;
        LineRenderer[] _tracers;
        readonly RaycastHit2D[] _hits = new RaycastHit2D[16];
        readonly Dictionary<Collider2D, ISurface> _surfaceCache = new Dictionary<Collider2D, ISurface>();
        ContactFilter2D _filter;
        int _searchStart;

        public static ProjectileSystem Instance { get; private set; }
        public int ActiveCount { get; private set; }

        void Awake()
        {
            Instance = this;
            _projectiles = new Projectile[capacity];
            _tracers = new LineRenderer[capacity];
            _filter = new ContactFilter2D { useTriggers = false, useLayerMask = true, layerMask = Layers.BulletMask };
        }

        void OnDestroy() { if (Instance == this) Instance = null; }

        /// <summary>Launches one round. Damage = ammo damage × weapon multiplier.</summary>
        public void Fire(Vector2 origin, Vector2 direction, AmmoType ammo, float damageMultiplier, float speed, float range, GameObject owner)
        {
            int slot = FindFreeSlot();
            if (slot < 0 || ammo == null) return;
            _projectiles[slot] = new Projectile
            {
                Alive = true,
                Position = origin,
                Direction = direction.normalized,
                Speed = speed,
                RangeLeft = range,
                Bullet = new BulletState(ammo.damage * damageMultiplier, ammo.penetration),
                Ammo = ammo,
                Owner = owner,
            };
            var tracer = Tracer(slot);
            tracer.startColor = ammo.tracerColor;
            tracer.endColor = new Color(ammo.tracerColor.r, ammo.tracerColor.g, ammo.tracerColor.b, 0f);
            tracer.SetPosition(0, origin);
            tracer.SetPosition(1, origin);
            tracer.enabled = true;
            ActiveCount++;
        }

        int FindFreeSlot()
        {
            for (int n = 0; n < _projectiles.Length; n++)
            {
                int i = (_searchStart + n) % _projectiles.Length;
                if (!_projectiles[i].Alive) { _searchStart = (i + 1) % _projectiles.Length; return i; }
            }
            return -1;
        }

        LineRenderer Tracer(int slot)
        {
            var lr = _tracers[slot];
            if (lr != null) return lr;
            var go = new GameObject("Tracer");
            go.transform.SetParent(transform, false);
            lr = go.AddComponent<LineRenderer>();
            lr.sharedMaterial = tracerMaterial;
            lr.positionCount = 2;
            lr.useWorldSpace = true;
            lr.startWidth = tracerWidth;
            lr.endWidth = tracerWidth * 0.4f;
            lr.numCapVertices = 2;
            lr.sortingOrder = SortingOrders.Canopy + 4;
            _tracers[slot] = lr;
            return lr;
        }

        void Update()
        {
            float dt = Time.deltaTime;
            if (dt <= 0f) return;
            for (int i = 0; i < _projectiles.Length; i++)
            {
                if (!_projectiles[i].Alive) continue;
                Step(ref _projectiles[i], dt);
                var lr = _tracers[i];
                if (!_projectiles[i].Alive) { lr.enabled = false; ActiveCount--; continue; }
                var p = _projectiles[i];
                lr.SetPosition(0, p.Position);
                lr.SetPosition(1, p.Position - p.Direction * tracerLength);
            }
        }

        void Step(ref Projectile p, float dt)
        {
            float travel = Mathf.Min(p.Speed * dt, p.RangeLeft);
            int count = Physics2D.Raycast(p.Position, p.Direction, _filter, _hits, travel);
            for (int h = 0; h < count; h++)
            {
                var hit = _hits[h];
                var col = hit.collider;
                if (p.Owner != null && col.attachedRigidbody != null && col.attachedRigidbody.gameObject == p.Owner) continue;

                var surface = SurfaceOf(col);
                if (surface == null)
                {
                    FxPool.Impact(hit.point, false);
                    p.Alive = false;
                    return;
                }

                // Sample tiles slightly inside the hit face so the right wall tile is used.
                var props = surface.GetSurface(hit.point - hit.normal * 0.05f);
                float incoming = p.Bullet.Damage;
                var result = PenetrationMath.Resolve(ref p.Bullet, props, p.Ammo.damageRetainedPerPenetration,
                    p.Ammo.fleshMultiplier, p.Ammo.bluntFraction);

                if (surface is IDamageable target && target.IsAlive && result.DamageDealt > 0f)
                {
                    float ignite = p.Ammo.incendiary && result.Penetrated ? p.Ammo.igniteSeconds : 0f;
                    target.TakeDamage(new DamageInfo(result.DamageDealt, DamageKind.Bullet, hit.point, p.Direction, p.Owner, ignite));
                }
                FxPool.Impact(hit.point, props.IsFlesh);
                if (!props.IsFlesh) ImpactFx.HardHit(hit.point, p.Direction, incoming, props, result.Penetrated);
                else if (!result.Penetrated) ImpactFx.Deflected(hit.point, p.Direction, incoming);

                if (!result.PassedThrough)
                {
                    p.Position = hit.point;
                    p.Alive = false;
                    return;
                }
            }

            p.Position += p.Direction * travel;
            p.RangeLeft -= travel;
            if (p.RangeLeft <= 0f) p.Alive = false;
        }

        ISurface SurfaceOf(Collider2D col)
        {
            if (_surfaceCache.TryGetValue(col, out var s) && (s as Object) != null) return s;
            s = col.GetComponentInParent<ISurface>();
            _surfaceCache[col] = s;
            return s;
        }
    }
}
