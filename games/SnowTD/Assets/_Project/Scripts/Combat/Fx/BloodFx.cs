using SnowTD.Core;
using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>
    /// Blood sprays, bleeding drips, impact debris and ricochet sparks — a port of the Blood Animations RimWorld mod
    /// (© 2024 Daniel Yeung "FuuChan", MIT, see <see cref="BloodMath"/>) to SnowTD's top-down view:
    /// a hit throws particles along the bullet (±5°) plus a ±70° cone, they fly for an air time scaled by damage,
    /// then skid to a stop (shorter on flesh), stop against walls, stay a while and fade; some soak into the snow as
    /// long-lived stains. Hard targets throw arcing chips instead, and deflected rounds spark.
    /// One per scene, pooled, no allocations per hit; everything else calls the static helpers.
    /// </summary>
    public sealed class BloodFx : MonoBehaviour
    {
        [SerializeField] Sprite[] spatterSprites;
        [SerializeField] Sprite dripSprite;
        [SerializeField] Sprite[] chipSprites;
        [SerializeField] Sprite sparkSprite;
        [Tooltip("Ricochet sparks only; everything else takes the light of the place.")]
        [SerializeField] Material sparkMaterial;
        [SerializeField, Min(16)] int particleCapacity = 900;
        [SerializeField, Min(0)] int stainCapacity = 400;

        [Header("Mod settings")]
        [Tooltip("Amount of blood/debris particles per hit (mod: bloodMultiplier).")]
        [Min(0f)] public float bloodMultiplier = 1f;
        [Tooltip("Longest time a landed particle stays before fading (mod: bloodTime).")]
        [Min(1f)] public float bloodSeconds = 10f;
        [Min(0.1f)] public float fadeSeconds = 6f;
        [Tooltip("Share of landed blood that soaks in as a long-lived stain (mod: filthMultiplier).")]
        [Range(0f, 1f)] public float stainChance = 0.15f;
        [Min(1f)] public float stainSeconds = 240f;

        enum Kind : byte { Blood, Drip, Puddle, Chip, Spark }

        struct Particle
        {
            public SpriteRenderer Renderer;
            public Kind Kind;
            public bool Active;
            public Vector2 Position, Velocity;
            public float AirLeft, Age, SolidTime, Rotation, RotationRate, Skid, Scale;
            public Color Color;
            public bool Collide;
            /// <summary>Soaks into the ground as a long-lived stain once it stops.</summary>
            public bool Soak;
        }

        struct Stain
        {
            public SpriteRenderer Renderer;
            public float Age;
            public Color Color;
            public bool Active;
        }

        Particle[] _particles;
        Stain[] _stains;
        int _nextParticle, _nextStain;
        Material _litMaterial;

        public static BloodFx Instance { get; private set; }
        public int ActiveCount { get; private set; }
        public int StainCount { get; private set; }

        void Awake()
        {
            Instance = this;
            _particles = new Particle[particleCapacity];
            for (int i = 0; i < _particles.Length; i++) _particles[i].Renderer = MakeRenderer("Blood");
            _litMaterial = _particles.Length > 0 ? _particles[0].Renderer.sharedMaterial : null; // URP 2D default sprite material
            _stains = new Stain[stainCapacity];
            for (int i = 0; i < _stains.Length; i++)
            {
                _stains[i].Renderer = MakeRenderer("Stain");
                _stains[i].Renderer.sortingOrder = SortingOrders.GroundDecal;
            }
        }

        void OnDestroy() { if (Instance == this) Instance = null; }

        SpriteRenderer MakeRenderer(string name)
        {
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            var sr = go.AddComponent<SpriteRenderer>();
            go.SetActive(false);
            return sr;
        }

        // ---------- public API ----------

        /// <summary>Wound spray along <paramref name="direction"/> (DamageWorker_AddInjury_ApplyToPawn).</summary>
        public static void Spray(Vector2 origin, Vector2 direction, float damage, bool headshot, Color blood)
        {
            var self = Instance;
            if (self == null || self.bloodMultiplier <= 0f) return;
            float eff = BloodMath.EffectiveDamage(damage, headshot);
            int n = BloodMath.ParticleCount(eff, self.bloodMultiplier);
            if (n == 0) return;
            float travel = BloodMath.TravelFactor(eff);
            Vector2 dir = direction.sqrMagnitude > 1e-6f ? direction.normalized : Random.insideUnitCircle.normalized;
            for (int i = 0; i < n; i++)
            {
                self.ThrowBlood(origin, dir, BloodMath.DirectionalHalfAngle, BloodMath.DirectionalSpeed,
                    Random.Range(0f, BloodMath.DirectionalMaxAir) * travel, blood);
                if (i % 2 == 0)
                    self.ThrowBlood(origin, dir, BloodMath.ConeHalfAngle, BloodMath.ConeSpeed,
                        Random.Range(0f, BloodMath.ConeMaxAir) * travel, blood);
            }
        }

        /// <summary>Death gush: a fan of ten drops along the fall direction with growing reach (Pawn_Kill).</summary>
        public static void DeathSpray(Vector2 origin, Vector2 direction, Color blood)
        {
            var self = Instance;
            if (self == null || self.bloodMultiplier <= 0f) return;
            Vector2 dir = direction.sqrMagnitude > 1e-6f ? direction.normalized : Random.insideUnitCircle.normalized;
            float sweep = Random.value < 0.5f ? 12f : -12f;
            float distance = 0f, angle = 0f;
            int count = Mathf.RoundToInt(10 * self.bloodMultiplier);
            for (int i = 0; i < count; i++)
            {
                distance += 0.02f / self.bloodMultiplier;
                angle += sweep / self.bloodMultiplier;
                self.ThrowBlood(origin, BloodMath.Rotate(dir, angle), 0f, BloodMath.ConeSpeed, distance, blood);
            }
        }

        /// <summary>One bleeding drop falling from the body to a small puddle (Pawn_HealthTracker_HealthTick).</summary>
        public static void Drip(Vector2 body, float bodySize, Color blood, bool lying)
        {
            var self = Instance;
            if (self == null) return;
            float size = Mathf.Clamp(bodySize, 0f, 1.5f);
            float speed = lying ? 2.5f : BloodMath.DripSpeed;
            float air = (lying ? 0.075f : BloodMath.DripAirTime) * size;
            Vector2 start = body + new Vector2(Random.Range(-0.2f, 0.2f) * size, BloodMath.DripStartHeight * size + (lying ? 0.1f : 0f));
            ref var p = ref self.Allocate(Kind.Drip, self.dripSprite, blood, start, SortingOrders.CharacterHead + 1);
            p.Velocity = Vector2.down * speed;
            p.AirLeft = air;
            p.Scale = 0.6f;
            p.SolidTime = 0f;
            p.Rotation = 0f;
            Apply(ref p);
        }

        /// <summary>Chips off a hard surface: arcing pieces back toward the shooter (CreateMoteImpactFlyingPiece).</summary>
        public static void Debris(Vector2 point, Vector2 bulletDirection, float damage, Color color)
        {
            var self = Instance;
            if (self == null || self.bloodMultiplier <= 0f || self.chipSprites == null || self.chipSprites.Length == 0) return;
            float eff = BloodMath.EffectiveDamage(damage, false);
            int n = Mathf.CeilToInt(BloodMath.ParticleCount(eff, self.bloodMultiplier) * 0.5f);
            Vector2 back = bulletDirection.sqrMagnitude > 1e-6f ? -bulletDirection.normalized : Vector2.up;
            Vector2 start = point + back * 0.06f; // just outside the struck face
            for (int i = 0; i < n; i++)
            {
                var sprite = self.chipSprites[Random.Range(0, self.chipSprites.Length)];
                ref var p = ref self.Allocate(Kind.Chip, sprite, color, start + Random.insideUnitCircle * 0.1f, SortingOrders.CharacterBody + 2);
                p.Velocity = BloodMath.Rotate(back, Random.Range(-80f, 80f)) * Random.Range(BloodMath.DebrisMinSpeed, BloodMath.DebrisMaxSpeed);
                p.AirLeft = BloodMath.DebrisAirTime;
                p.Scale = Random.Range(0.6f, 0.8f);
                p.Rotation = Random.Range(-180f, 180f);
                p.RotationRate = Random.Range(-720f, 720f);
                p.Skid = BloodMath.SkidHard;
                p.SolidTime = 0f;
                p.Collide = true;
                Apply(ref p);
            }
        }

        /// <summary>Spark streak from a deflected round; brighter and longer for heavier rounds (CreateFleckRicochet).</summary>
        public static void Ricochet(Vector2 point, Vector2 bulletDirection, float magnitude)
        {
            var self = Instance;
            if (self == null || self.sparkSprite == null) return;
            Vector2 back = bulletDirection.sqrMagnitude > 1e-6f ? -bulletDirection.normalized : Random.insideUnitCircle.normalized;
            ref var p = ref self.Allocate(Kind.Spark, self.sparkSprite, new Color(1f, 0.86f, 0.55f, 1f), point, SortingOrders.Canopy + 4);
            p.Renderer.sharedMaterial = self.sparkMaterial;
            p.Velocity = BloodMath.Rotate(back, Random.Range(-75f, 75f)) * BloodMath.SparkSpeed;
            p.AirLeft = 1f;
            p.SolidTime = 0.05f + 0.15f * Mathf.Clamp(magnitude, 0.2f, 3f);
            p.Scale = 0.6f;
            p.Rotation = Mathf.Atan2(p.Velocity.y, p.Velocity.x) * Mathf.Rad2Deg;
            Apply(ref p);
        }

        /// <summary>Active particles lying ahead of <paramref name="origin"/> along <paramref name="direction"/> (tests, debug).</summary>
        public int CountAhead(Vector2 origin, Vector2 direction)
        {
            int n = 0;
            for (int i = 0; i < _particles.Length; i++)
                if (_particles[i].Active && Vector2.Dot(_particles[i].Position - origin, direction) > 0f) n++;
            return n;
        }

        /// <summary>Removes every particle and stain (map change, tests).</summary>
        public void Clear()
        {
            for (int i = 0; i < _particles.Length; i++) Release(ref _particles[i]);
            for (int i = 0; i < _stains.Length; i++) { _stains[i].Active = false; _stains[i].Renderer.gameObject.SetActive(false); }
            StainCount = 0;
        }

        // ---------- simulation ----------

        void ThrowBlood(Vector2 origin, Vector2 dir, float halfAngle, float speed, float airTime, Color blood)
        {
            if (spatterSprites == null || spatterSprites.Length == 0) return;
            var sprite = spatterSprites[Random.Range(0, spatterSprites.Length)];
            Vector2 start = origin + new Vector2(Random.Range(-0.1f, 0.1f), 0f);
            ref var p = ref Allocate(Kind.Blood, sprite, blood, start, SortingOrders.GroundDecal + 1);
            p.Velocity = BloodMath.Rotate(dir, Random.Range(-halfAngle, halfAngle)) * speed;
            p.AirLeft = airTime;
            p.Scale = Random.Range(0.6f, 0.8f);
            p.Rotation = Random.Range(-180f, 180f);
            p.SolidTime = Random.Range(1f, bloodSeconds);
            p.Skid = BloodMath.SkidFlesh;
            p.Collide = true;
            p.Soak = Random.value < stainChance;
            Apply(ref p);
        }

        ref Particle Allocate(Kind kind, Sprite sprite, Color color, Vector2 position, int order)
        {
            // Prefer a free slot near the ring head; when the pool is saturated the oldest-allocated slot is reused.
            int slot = _nextParticle;
            for (int n = 0; n < 32; n++)
            {
                int i = (_nextParticle + n) % _particles.Length;
                if (!_particles[i].Active) { slot = i; break; }
            }
            _nextParticle = (slot + 1) % _particles.Length;
            ref var p = ref _particles[slot];
            if (!p.Active) ActiveCount++;
            var r = p.Renderer;
            p = new Particle
            {
                Renderer = r, Kind = kind, Active = true, Position = position, Color = color,
                Skid = BloodMath.SkidHard, Scale = 1f,
            };
            r.sprite = sprite;
            r.sharedMaterial = _litMaterial;
            r.sortingOrder = order;
            r.color = color;
            r.gameObject.SetActive(true);
            return ref p;
        }

        static void Apply(ref Particle p)
        {
            var t = p.Renderer.transform;
            t.SetPositionAndRotation(p.Position, Quaternion.Euler(0f, 0f, p.Rotation));
            t.localScale = Vector3.one * p.Scale;
        }

        void Release(ref Particle p)
        {
            if (!p.Active) return;
            p.Active = false;
            p.Renderer.gameObject.SetActive(false);
            ActiveCount--;
        }

        void Update()
        {
            float dt = Time.deltaTime;
            if (dt <= 0f) return;
            for (int i = 0; i < _particles.Length; i++)
            {
                if (_particles[i].Active) Step(ref _particles[i], dt);
            }
            for (int i = 0; i < _stains.Length; i++)
            {
                ref var s = ref _stains[i];
                if (!s.Active) continue;
                s.Age += dt;
                float fade = s.Age - (stainSeconds - fadeSeconds);
                if (fade >= fadeSeconds) { s.Active = false; s.Renderer.gameObject.SetActive(false); StainCount--; continue; }
                if (fade > 0f) { var c = s.Color; c.a *= 1f - fade / fadeSeconds; s.Renderer.color = c; }
            }
        }

        void Step(ref Particle p, float dt)
        {
            p.Age += dt;
            bool flying = p.AirLeft > 0f;
            bool moving = flying || p.Velocity.sqrMagnitude > BloodMath.MinSpeed * BloodMath.MinSpeed;

            if (moving)
            {
                if (flying)
                {
                    p.AirLeft -= dt;
                    if (p.Kind == Kind.Chip) // flying pieces slow down in the air (speedPerTime -5)
                    {
                        float speed = p.Velocity.magnitude;
                        if (speed > 0f) p.Velocity *= Mathf.Max(0f, speed - BloodMath.DebrisDeceleration * dt) / speed;
                    }
                    if (p.AirLeft <= 0f) { p.AirLeft = 0f; if (Land(ref p)) return; }
                }
                else
                {
                    float k = BloodMath.SkidFactor(p.Skid, dt);
                    p.Velocity *= k;
                    p.RotationRate *= k;
                    if (p.Velocity.sqrMagnitude < BloodMath.MinSpeed * BloodMath.MinSpeed) p.Velocity = Vector2.zero;
                }

                Vector2 next = p.Position + p.Velocity * dt;
                if (p.Collide)
                {
                    var hit = Physics2D.Linecast(p.Position, next, Layers.ObstaclesMask);
                    if (hit.collider != null) { next = hit.point - p.Velocity.normalized * 0.04f; p.Velocity = Vector2.zero; p.AirLeft = 0f; p.RotationRate = 0f; }
                }
                p.Position = next;
                p.Rotation += p.RotationRate * dt;
                if (p.Kind == Kind.Spark) p.Rotation = Mathf.Atan2(p.Velocity.y, p.Velocity.x) * Mathf.Rad2Deg;
            }

            if (p.Soak && p.AirLeft <= 0f && p.Velocity == Vector2.zero) { ToStain(ref p); Release(ref p); return; }

            // Lifetime: solid while flying and for SolidTime after, then fade (chips/sparks fade right after flight).
            float life = p.Kind switch
            {
                Kind.Chip => BloodMath.DebrisAirTime + 0.5f,
                Kind.Drip => float.MaxValue,
                _ => p.SolidTime,
            };
            float over = p.Age - life;
            bool arcing = p.Kind == Kind.Chip && p.Age < BloodMath.DebrisArcDuration;
            if (!moving && !arcing && over <= 0f) return; // resting and solid: nothing to redraw

            var t = p.Renderer.transform;
            Vector3 pos = p.Position;
            if (arcing)
                pos.y += BloodMath.DebrisArcHeight * BloodMath.Arc(p.Age / BloodMath.DebrisArcDuration);
            t.SetPositionAndRotation(pos, Quaternion.Euler(0f, 0f, p.Rotation));
            if (p.Kind == Kind.Spark) t.localScale = new Vector3(p.Scale, p.Scale * 0.5f, 1f);

            float fadeLen = p.Kind == Kind.Spark ? 0.15f : p.Kind == Kind.Chip ? 0.5f : fadeSeconds;
            if (over > 0f)
            {
                if (over >= fadeLen) { Release(ref p); return; }
                var c = p.Color; c.a *= 1f - over / fadeLen; p.Renderer.color = c;
            }
        }

        /// <summary>End of flight. Returns true when the particle was consumed.</summary>
        bool Land(ref Particle p)
        {
            if (p.Kind != Kind.Drip) return false;
            if (spatterSprites == null || spatterSprites.Length == 0) { Release(ref p); return true; }
            // The drop becomes a small puddle where it hit the ground (CreateFleckBleedPuddle).
            p.Kind = Kind.Puddle;
            p.Renderer.sprite = spatterSprites[Random.Range(0, spatterSprites.Length)];
            p.Renderer.sortingOrder = SortingOrders.GroundDecal + 1;
            p.Velocity = Vector2.zero;
            p.Scale = 0.45f;
            p.Rotation = Random.Range(-180f, 180f);
            p.Age = 0f;
            p.SolidTime = Random.Range(1f, bloodSeconds);
            p.Soak = Random.value < stainChance;
            p.Renderer.transform.localScale = Vector3.one * p.Scale;
            return false;
        }

        void ToStain(ref Particle p)
        {
            if (_stains.Length == 0) return;
            ref var s = ref _stains[_nextStain];
            _nextStain = (_nextStain + 1) % _stains.Length;
            if (!s.Active) StainCount++;
            s.Active = true;
            s.Age = 0f;
            s.Color = p.Color;
            var r = s.Renderer;
            r.sprite = p.Renderer.sprite;
            r.color = p.Color;
            r.transform.SetPositionAndRotation(p.Position, Quaternion.Euler(0f, 0f, p.Rotation));
            r.transform.localScale = Vector3.one * p.Scale;
            r.gameObject.SetActive(true);
        }
    }
}
