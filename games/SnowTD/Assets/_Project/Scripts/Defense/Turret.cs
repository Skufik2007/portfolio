using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Building;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.World;
using UnityEngine;
using UnityEngine.Rendering.Universal;

namespace SnowTD.Defense
{
    /// <summary>
    /// Automatic gun emplacement: picks a zombie from <see cref="ZombieManager"/> by its priority, traverses the gun,
    /// lays it for <see cref="TurretDefinition.warmupSeconds"/> and fires bursts — flat rounds through
    /// <see cref="ProjectileSystem"/> (optionally a shotgun spread with knockback), lobbed <see cref="MortarShell"/>s
    /// or a burning cone. A floodlight variant only lights and dazzles its target.
    /// Every shot draws ammunition from its magazine, which the hero refills from base storage; it never shoots
    /// for free. Its footprint cells are breakable structures, so the horde tears it down like a wall when it blocks
    /// the path. Can be switched off, re-prioritised, upgraded twice, repaired, demolished, and leaves a wreck to salvage.
    /// </summary>
    [RequireComponent(typeof(Health))]
    public sealed class Turret : MonoBehaviour, IBreakableStructure, IRefillable, IRepairable, IEmpTarget
    {
        [SerializeField] TurretDefinition definition;
        [SerializeField] BuildableDefinition buildable;
        [SerializeField] SpriteRenderer baseRenderer;
        [SerializeField] SpriteRenderer gunRenderer;
        [SerializeField] MortarShell shellPrefab;
        [Tooltip("Floodlight beam (spotlight turrets only).")]
        [SerializeField] Light2D beam;
        [Tooltip("Initial gun heading, degrees (0 = east).")]
        [SerializeField] float restAngle = -90f;
        [SerializeField, Min(0.05f)] float retargetInterval = 0.25f;
        [Tooltip("Share of the build cost recovered from the wreck.")]
        [SerializeField, Range(0f, 1f)] float wreckRefund = 0.4f;

        /// <summary>One footprint cell, forwarding zombie blows to the turret's health.</summary>
        sealed class FootprintCell : IBreakable
        {
            readonly Turret _owner;
            public FootprintCell(Turret owner, Vector2Int cell) { _owner = owner; Cell = cell; }
            public Vector2Int Cell { get; }
            public Vector2 Position => _owner.transform.position;
            public float Health => _owner.Health.Current;
            public bool IsIntact => _owner.Health.IsAlive;
            public void TakeStructureDamage(float amount, Vector2 from) =>
                _owner.Health.TakeDamage(new DamageInfo(amount, DamageKind.Melee, _owner.transform.position,
                    ((Vector2)_owner.transform.position - from).normalized, null));
        }

        static readonly List<Turret> AllTurrets = new List<Turret>();
        readonly List<FootprintCell> _cells = new List<FootprintCell>();
        readonly RaycastHit2D[] _hits = new RaycastHit2D[8];
        readonly Collider2D[] _overlap = new Collider2D[32];
        ContactFilter2D _losFilter;
        Collider2D[] _ownColliders;
        LightSource _beamSource;

        Zombie _target;
        float _angle;
        float _retargetTimer;
        float _cooldown;
        float _warmup;
        int _burstLeft;
        float _burstTimer;
        float _recoil;
        bool _started;
        bool _warnedEmpty;

        public static IReadOnlyList<Turret> All => AllTurrets;
        public TurretDefinition Definition => definition;
        public Health Health { get; private set; }
        public Zombie Target => _target;
        public float GunAngle => _angle;
        public int Ammo { get; private set; }
        public int Level { get; private set; } = 1;
        public bool SwitchedOn { get; private set; } = true;
        public TurretTargetPriority Priority { get; private set; }
        public bool NeedsAmmo => definition != null && definition.ammoCapacity > 0 && definition.ammoPerShot > 0;
        public bool OutOfAmmo => NeedsAmmo && Ammo < definition.ammoPerShot;
        /// <summary>Has power and is not shorted out by an electrifier.</summary>
        public bool Powered => !IsJammed && (definition == null || !definition.requiresPower || PowerGrid.IsPowered(transform.position));
        public bool IsJammed => Time.time < _jammedUntil;
        public void Jam(float seconds) => _jammedUntil = Mathf.Max(_jammedUntil, Time.time + seconds);
        float _jammedUntil;
        public bool IsOperational => Health != null && Health.IsAlive && definition != null;
        public bool CanUpgrade => IsOperational && Level < definition.maxLevel;

        float LevelBonus(float perLevel) => 1f + perLevel * (Level - 1);
        public float Range => definition.range * LevelBonus(definition.upgradeRange) * Weather.TurretRangeMultiplier;
        float DamageMultiplier => definition.damageMultiplier * LevelBonus(definition.upgradeDamage);
        float Cooldown => definition.cooldownSeconds / LevelBonus(definition.upgradeCooldown);

        // IRefillable / IRepairable
        public Vector2 Position => transform.position;
        public ResourceType RefillResource => definition.ammoResource;
        public int RefillCapacity => NeedsAmmo && IsOperational ? definition.ammoCapacity : 0;
        public int RefillCurrent => Ammo;
        public string RefillLabel => definition.ammoResource == ResourceType.Fuel ? "топливо" : "патроны";
        public void Refill(int amount) { Ammo = Mathf.Min(definition.ammoCapacity, Ammo + Mathf.Max(0, amount)); _warnedEmpty = false; }
        public float CurrentHealth => Health.Current;
        public float MaxHealth => Health.Max;
        public BuildableDefinition Buildable => buildable;
        public void Repair(float amount) => Health.Heal(amount);

        void Awake()
        {
            Health = GetComponent<Health>();
            _ownColliders = GetComponentsInChildren<Collider2D>(true);
            _losFilter = new ContactFilter2D { useLayerMask = true, layerMask = Layers.ObstaclesMask, useTriggers = false };
            _angle = restAngle;
            if (definition != null)
            {
                Health.Configure(definition.maxHealth, definition.surface);
                Ammo = definition.ammoCapacity;
                Priority = definition.defaultPriority;
                ApplyArt();
            }
            if (beam != null) _beamSource = beam.GetComponent<LightSource>();
            // Carriage artwork faces +Y (north); turn it so the trails sit behind the resting gun.
            if (baseRenderer != null) baseRenderer.transform.localRotation = Quaternion.Euler(0f, 0f, restAngle - 90f);
            Health.Died += OnDied;
            BuildCells();
            ApplyGun();
        }

        void Start()
        {
            _started = true;
            if (Health.IsAlive) RegisterCells();
        }

        void OnEnable()
        {
            AllTurrets.Add(this);
            Upkeep.Add((IRefillable)this);
            Upkeep.Add((IRepairable)this);
            Emp.Add(this);
            if (_started && Health.IsAlive) RegisterCells();
        }

        void OnDisable()
        {
            AllTurrets.Remove(this);
            Emp.Remove(this);
            Upkeep.Remove((IRefillable)this);
            Upkeep.Remove((IRepairable)this);
            foreach (var c in _cells) StructureRegistry.Unregister(c);
        }

        /// <summary>Set by the construction site so repairs and refunds know the price.</summary>
        public void SetBuildable(BuildableDefinition def) => buildable = def;

        void BuildCells()
        {
            _cells.Clear();
            var size = definition != null ? definition.footprint : Vector2Int.one;
            Vector2 min = (Vector2)transform.position - (Vector2)size * 0.5f + new Vector2(0.5f, 0.5f);
            for (int y = 0; y < size.y; y++)
            for (int x = 0; x < size.x; x++)
                _cells.Add(new FootprintCell(this, StructureRegistry.CellOf(min + new Vector2(x, y))));
        }

        void RegisterCells() { foreach (var c in _cells) StructureRegistry.Register(c); }

        /// <summary>Scales the artwork to the definition's world sizes whatever its import resolution.</summary>
        void ApplyArt()
        {
            Fit(baseRenderer, definition.baseSprite, definition.baseSize);
            Fit(gunRenderer, definition.gunSprite, definition.gunSize);
        }

        static void Fit(SpriteRenderer renderer, Sprite sprite, float size)
        {
            if (renderer == null || sprite == null) return;
            renderer.sprite = sprite;
            if (size <= 0f) { renderer.transform.localScale = Vector3.one; return; }
            float native = Mathf.Max(sprite.bounds.size.x, sprite.bounds.size.y);
            renderer.transform.localScale = Vector3.one * (size / Mathf.Max(0.01f, native));
        }

        // ---------- controls (build-mode inspector) ----------

        public void SetSwitchedOn(bool on) { SwitchedOn = on; if (!on) { _target = null; _burstLeft = 0; } }

        public void CyclePriority() => Priority = (TurretTargetPriority)(((int)Priority + 1) % 3);

        public bool TryUpgrade()
        {
            if (!CanUpgrade || BaseStorage.Instance == null || !BaseStorage.Instance.Bank.TrySpend(definition.upgradeCost)) return false;
            Level++;
            Health.SetMax(definition.maxHealth * LevelBonus(definition.upgradeHealth));
            Notifications.Post($"{definition.displayName}: уровень {Level}", NoticeKind.Good);
            return true;
        }

        public SnowTD.Saves.TurretSave Capture() => new SnowTD.Saves.TurretSave
        {
            definition = buildable.name, position = transform.position, rotation = 0, health = Health.Current,
            ammo = Ammo, level = Level, on = SwitchedOn, priority = (int)Priority, angle = _angle,
        };

        /// <summary>A saved turret, or the wreck it was, without the blast.</summary>
        public void Restore(SnowTD.Saves.TurretSave save)
        {
            Level = Mathf.Clamp(save.level, 1, Mathf.Max(1, definition.maxLevel));
            Health.SetMax(definition.maxHealth * LevelBonus(definition.upgradeHealth));
            Health.Restore(save.health);
            Ammo = Mathf.Clamp(save.ammo, 0, definition.ammoCapacity);
            SwitchedOn = save.on;
            Priority = (TurretTargetPriority)Mathf.Clamp(save.priority, 0, 2);
            _angle = save.angle;
            ApplyGun();
            if (!Health.IsAlive) BecomeWreck();
        }

        /// <summary>Takes the turret down, returning part of its cost and unused ammunition.</summary>
        public void Demolish()
        {
            if (BaseStorage.Instance != null)
            {
                var bank = BaseStorage.Instance.Bank;
                if (buildable != null) bank.Add(buildable.cost, buildable.refundFraction * Health.Normalized);
                if (NeedsAmmo) bank.Add(definition.ammoResource, Ammo);
            }
            Destroy(gameObject);
        }

        /// <summary>Clears the wreck of a destroyed turret for scrap.</summary>
        public void Salvage()
        {
            if (buildable != null && BaseStorage.Instance != null) BaseStorage.Instance.Bank.Add(buildable.cost, wreckRefund);
            Destroy(gameObject);
        }

        // ---------- behaviour ----------

        void Update()
        {
            if (!IsOperational) return;
            float dt = Time.deltaTime;
            if (dt <= 0f) return;

            _cooldown -= dt;
            _recoil = Mathf.MoveTowards(_recoil, 0f, dt * 1.5f);
            UpdateStatusTint();

            if (!SwitchedOn || !Powered || (OutOfAmmo && _burstLeft == 0))
            {
                if (OutOfAmmo && !_warnedEmpty)
                {
                    _warnedEmpty = true;
                    Notifications.Post($"{definition.displayName}: нет {(definition.ammoResource == ResourceType.Fuel ? "топлива" : "патронов")}", NoticeKind.Warning);
                }
                _target = null;
                SetBeam(false);
                ApplyGun();
                return;
            }

            _retargetTimer -= dt;
            if (_retargetTimer <= 0f || !Valid(_target))
            {
                _retargetTimer = retargetInterval;
                var previous = _target;
                _target = definition.fireKind == TurretFireKind.Mortar ? PickCrowd() : Pick();
                if (_target != previous && _target != null) _warmup = definition.warmupSeconds;
            }

            if (definition.fireKind == TurretFireKind.Spotlight) Illuminate(dt);
            else if (_burstLeft > 0) ContinueBurst(dt);
            else if (_target != null) Engage(dt);

            ApplyGun();
        }

        void UpdateStatusTint()
        {
            if (gunRenderer == null) return;
            bool warn = OutOfAmmo || !SwitchedOn || !Powered;
            gunRenderer.color = warn ? Color.Lerp(Color.white, new Color(1f, 0.45f, 0.4f), 0.5f + 0.5f * Mathf.Sin(Time.time * 6f)) : Color.white;
        }

        void Engage(float dt)
        {
            Vector2 aim = AimPoint(_target);
            float desired = TurretMath.AngleOf(aim - (Vector2)transform.position);
            _angle = Mathf.MoveTowardsAngle(_angle, desired, definition.turnSpeed * dt);
            bool laid = Mathf.Abs(Mathf.DeltaAngle(_angle, desired)) <= definition.aimTolerance;
            if (!laid) return;

            _warmup -= dt;
            if (_warmup > 0f || _cooldown > 0f) return;
            _burstLeft = definition.burstCount;
            _burstTimer = 0f;
            ContinueBurst(dt);
        }

        void ContinueBurst(float dt)
        {
            if (_target != null)
            {
                float desired = TurretMath.AngleOf(AimPoint(_target) - (Vector2)transform.position);
                _angle = Mathf.MoveTowardsAngle(_angle, desired, definition.turnSpeed * dt);
            }
            _burstTimer -= dt;
            if (_burstTimer > 0f) return;
            if (OutOfAmmo) { _burstLeft = 0; _cooldown = Cooldown; return; }
            FireOnce();
            _burstLeft--;
            _burstTimer = definition.burstInterval;
            if (_burstLeft <= 0) _cooldown = Cooldown;
        }

        Vector2 Muzzle => (Vector2)transform.position + TurretMath.Direction(_angle) * definition.muzzleOffset;

        void FireOnce()
        {
            if (NeedsAmmo) Ammo -= definition.ammoPerShot;
            Vector2 muzzle = Muzzle;
            switch (definition.fireKind)
            {
                case TurretFireKind.Mortar:
                    Vector2 point = _target != null ? AimPoint(_target) : muzzle + TurretMath.Direction(_angle) * Range;
                    point += Random.insideUnitCircle * definition.scatterRadius;
                    if (shellPrefab != null)
                        Instantiate(shellPrefab, muzzle, Quaternion.identity).Launch(definition, muzzle, point, gameObject);
                    break;
                case TurretFireKind.Flame:
                    Flame(muzzle);
                    break;
                default:
                    if (ProjectileSystem.Instance != null && definition.ammo != null)
                        for (int p = 0; p < definition.pelletsPerShot; p++)
                        {
                            float spread = Random.Range(-definition.spreadDegrees, definition.spreadDegrees)
                                           + Random.Range(-definition.pelletSpreadDegrees, definition.pelletSpreadDegrees);
                            ProjectileSystem.Instance.Fire(muzzle, TurretMath.Direction(_angle + spread), definition.ammo,
                                DamageMultiplier, definition.muzzleVelocity, Range + 2f, gameObject);
                        }
                    if (definition.knockback > 0f) Knockback(muzzle);
                    break;
            }

            _recoil = 1f;
            SnowTD.Audio.Sound.Play(definition.fireSound, muzzle);
            if (definition.fireKind != TurretFireKind.Flame)
            {
                FxPool.SpawnGlow(muzzle, definition.muzzleFlashColor, 0.4f, 1.2f, 0.12f);
                FxPool.Spawn(muzzle, new Color(0.78f, 0.8f, 0.82f, 0.7f), 0.5f, 1.8f, 0.9f);
            }
            FxPool.LightBurst(muzzle, definition.muzzleFlashColor, 4f, 1.4f, 0.15f);
            CameraShake.Request(transform.position, definition.cameraShake);
            NoiseEvents.Emit(transform.position, definition.noiseRadius);
        }

        /// <summary>Burns and ignites every zombie in a short cone in front of the nozzle (line of sight required).</summary>
        void Flame(Vector2 muzzle)
        {
            Vector2 dir = TurretMath.Direction(_angle);
            float reach = Range;
            for (int i = 0; i < 6; i++)
            {
                float t = (i + Random.value) / 6f;
                Vector2 p = muzzle + TurretMath.Direction(_angle + Random.Range(-1f, 1f) * definition.flameConeDegrees * 0.5f * t) * (reach * t);
                FxPool.SpawnGlow(p, Random.value < 0.5f ? new Color(1f, 0.55f, 0.15f, 0.9f) : new Color(1f, 0.85f, 0.35f, 0.9f), 0.25f + t * 0.4f, 0.8f + t, 0.35f);
            }
            foreach (var z in InCone(muzzle, dir, reach, definition.flameConeDegrees))
                z.Health.TakeDamage(new DamageInfo(definition.flameDamage * DamageMultiplier, DamageKind.Fire, z.Body.position, dir, gameObject, definition.igniteSeconds));
        }

        void Knockback(Vector2 muzzle)
        {
            Vector2 dir = TurretMath.Direction(_angle);
            foreach (var z in InCone(muzzle, dir, Mathf.Min(Range, 6f), definition.pelletSpreadDegrees * 2f + 10f))
                z.Body.AddForce(((Vector2)z.Body.position - muzzle).normalized * definition.knockback, ForceMode2D.Impulse);
        }

        /// <summary>Floodlight: swings its beam onto the target, lighting it for every turret and slowing zombies caught in it.</summary>
        void Illuminate(float dt)
        {
            bool night = DayNightController.Instance == null || DayNightController.Instance.Phase != DayPhase.Day;
            SetBeam(night);
            if (_target != null)
            {
                float desired = TurretMath.AngleOf((Vector2)_target.Body.position - (Vector2)transform.position);
                _angle = Mathf.MoveTowardsAngle(_angle, desired, definition.turnSpeed * dt);
            }
            if (beam != null) beam.transform.rotation = Quaternion.Euler(0f, 0f, _angle - 90f);
            if (!night) return;
            foreach (var z in InCone(transform.position, TurretMath.Direction(_angle), Range, definition.beamConeDegrees))
                z.Slow(definition.beamSlowFactor, 0.3f);
        }

        void SetBeam(bool on)
        {
            if (_beamSource != null && _beamSource.IsOn != on) _beamSource.SetOn(on);
        }

        readonly List<Zombie> _coneScratch = new List<Zombie>();
        List<Zombie> InCone(Vector2 from, Vector2 dir, float reach, float coneDegrees)
        {
            _coneScratch.Clear();
            var filter = new ContactFilter2D { useLayerMask = true, layerMask = 1 << Layers.Enemies, useTriggers = false };
            int n = Physics2D.OverlapCircle(from, reach, filter, _overlap);
            for (int i = 0; i < n; i++)
            {
                var z = _overlap[i].GetComponentInParent<Zombie>();
                if (z == null || !z.IsAlive || _coneScratch.Contains(z)) continue;
                Vector2 to = z.Body.position - from;
                if (Vector2.Angle(dir, to) > coneDegrees * 0.5f || !HasLineOfSight(z.Body.position)) continue;
                _coneScratch.Add(z);
            }
            return _coneScratch;
        }

        Vector2 AimPoint(Zombie z)
        {
            Vector2 pos = z.Body.position;
            Vector2 vel = z.Body.linearVelocity;
            return definition.fireKind switch
            {
                TurretFireKind.Mortar => TurretMath.Predict(pos, vel, definition.shellFlightSeconds),
                TurretFireKind.Direct => TurretMath.Lead(Muzzle, pos, vel, definition.muzzleVelocity),
                _ => pos,
            };
        }

        /// <summary>Night halves the reach against targets standing in the dark: light the approaches.</summary>
        float RangeAgainst(Vector2 point)
        {
            var dn = DayNightController.Instance;
            if (dn == null || LightField.IsLit(point)) return Range;
            return Range * dn.Config.turretDarkRange;
        }

        bool Valid(Zombie z)
        {
            if (z == null || !z.IsAlive || !z.isActiveAndEnabled) return false;
            Vector2 d = z.Body.position - (Vector2)transform.position;
            if (!TurretMath.InRange(d.sqrMagnitude, definition.minRange, RangeAgainst(z.Body.position))) return false;
            return definition.fireKind == TurretFireKind.Mortar || HasLineOfSight(z.Body.position);
        }

        /// <summary>Best target by priority: nearest; strongest (most health); special infected first, then nearest.</summary>
        Zombie Pick()
        {
            var manager = ZombieManager.Instance;
            if (manager == null) return null;
            Vector2 self = transform.position;
            Zombie best = null;
            float bestScore = float.MaxValue;
            var all = manager.Active;
            for (int i = 0; i < all.Count; i++)
            {
                var z = all[i];
                if (!z.IsAlive) continue;
                float sq = (z.Body.position - self).sqrMagnitude;
                float score = Priority switch
                {
                    TurretTargetPriority.Strongest => -z.Health.Current * 1000f + sq,
                    TurretTargetPriority.Special => (z.Definition.special != ZombieSpecial.None ? 0f : 1e6f) + sq,
                    _ => sq,
                };
                if (score >= bestScore || !TurretMath.InRange(sq, definition.minRange, RangeAgainst(z.Body.position))) continue;
                if (!HasLineOfSight(z.Body.position)) continue;
                best = z;
                bestScore = score;
            }
            return best;
        }

        /// <summary>The zombie with the most others inside the shell's blast radius (ties go to the nearer one).</summary>
        Zombie PickCrowd()
        {
            var manager = ZombieManager.Instance;
            if (manager == null) return null;
            Vector2 self = transform.position;
            var all = manager.Active;
            float r2 = definition.shellRadius * definition.shellRadius;
            Zombie best = null;
            float bestScore = 0f;
            for (int i = 0; i < all.Count; i++)
            {
                var z = all[i];
                if (!z.IsAlive) continue;
                Vector2 p = z.Body.position;
                float sq = (p - self).sqrMagnitude;
                if (!TurretMath.InRange(sq, definition.minRange, RangeAgainst(z.Body.position))) continue;
                int count = 0;
                for (int j = 0; j < all.Count; j++)
                    if (all[j].IsAlive && (all[j].Body.position - p).sqrMagnitude <= r2) count++;
                float score = count - sq * 1e-4f;
                if (score > bestScore) { best = z; bestScore = score; }
            }
            return best;
        }

        bool HasLineOfSight(Vector2 point)
        {
            Vector2 from = transform.position;
            Vector2 d = point - from;
            float len = d.magnitude;
            if (len < 0.01f) return true;
            int n = Physics2D.Raycast(from, d / len, _losFilter, _hits, len);
            for (int i = 0; i < n; i++)
                if (System.Array.IndexOf(_ownColliders, _hits[i].collider) < 0) return false;
            return true;
        }

        void ApplyGun()
        {
            if (gunRenderer == null) return;
            var t = gunRenderer.transform;
            t.localRotation = Quaternion.Euler(0f, 0f, _angle);
            float kick = definition != null ? definition.recoilDistance * _recoil : 0f;
            t.localPosition = -(Vector3)(TurretMath.Direction(_angle) * kick);
        }

        void OnDied()
        {
            BecomeWreck();
            Vector2 p = transform.position;
            AreaDamage.Explode(p, 1.8f, 40f, 1f, gameObject);
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.Explosion, p);
            FxPool.SpawnGlow(p, new Color(1f, 0.6f, 0.25f, 0.95f), 0.6f, 3.6f, 0.3f);
            FxPool.Spawn(p, new Color(0.25f, 0.26f, 0.28f, 0.85f), 1f, 3f, 2.5f);
            FxPool.LightBurst(p, new Color(1f, 0.65f, 0.3f), 5f, 3f, 0.4f);
            CameraShake.Request(p, 0.4f);
            NoiseEvents.Emit(p, 30f);
            Notifications.Post($"{definition.displayName} уничтожена", NoticeKind.Danger);
        }

        void BecomeWreck()
        {
            foreach (var c in _cells) StructureRegistry.Unregister(c);
            Upkeep.Remove((IRefillable)this);
            Upkeep.Remove((IRepairable)this);
            _target = null;
            _burstLeft = 0;
            SetBeam(false);
            var wreck = new Color(0.35f, 0.33f, 0.32f, 1f);
            if (baseRenderer != null) baseRenderer.color = wreck;
            if (gunRenderer != null) gunRenderer.color = wreck;
            foreach (var col in _ownColliders) col.enabled = false;
            gameObject.AddComponent<TurretWreck>().Bind(this, buildable != null ? ResourceNames.Join(Scaled(buildable.cost, wreckRefund)) : string.Empty);
        }

        static ResourceAmount[] Scaled(ResourceAmount[] cost, float fraction)
        {
            var r = new ResourceAmount[cost.Length];
            for (int i = 0; i < cost.Length; i++) r[i] = new ResourceAmount(cost[i].type, Mathf.FloorToInt(cost[i].amount * fraction));
            return r;
        }

#if UNITY_EDITOR
        void OnDrawGizmosSelected()
        {
            if (definition == null) return;
            Gizmos.color = new Color(1f, 0.5f, 0.2f, 0.6f);
            DrawCircle(transform.position, definition.range);
            if (definition.minRange > 0f) DrawCircle(transform.position, definition.minRange);
        }

        static void DrawCircle(Vector3 c, float r)
        {
            Vector3 prev = c + new Vector3(r, 0f);
            for (int i = 1; i <= 48; i++)
            {
                float a = i / 48f * Mathf.PI * 2f;
                Vector3 next = c + new Vector3(Mathf.Cos(a) * r, Mathf.Sin(a) * r);
                Gizmos.DrawLine(prev, next);
                prev = next;
            }
        }
#endif
    }
}
