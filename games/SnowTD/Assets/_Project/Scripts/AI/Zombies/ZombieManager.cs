using System.Collections.Generic;
using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>
    /// Runs every zombie in one loop (no per-zombie Update): perception (sight cone with line of sight, hearing via
    /// <see cref="NoiseEvents"/>), state machine, movement along flow fields with crowd separation from a spatial hash,
    /// melee against the player, the base core and blocking structures, and pooled spawning/despawning.
    /// </summary>
    public sealed partial class ZombieManager : MonoBehaviour
    {
        [SerializeField] Zombie prefab;
        [SerializeField] ToxicCloud toxicCloudPrefab;
        [SerializeField] Transform player;
        [Tooltip("With no target, follow the flow field to the base core instead of wandering.")]
        [SerializeField] bool seekCoreWhenIdle = true;
        [SerializeField, Min(0.05f)] float thinkInterval = 0.2f;
        [SerializeField, Min(0f)] float separationRadius = 0.75f;
        [SerializeField, Min(0f)] float separationStrength = 1.4f;
        [SerializeField, Min(0.1f)] float acceleration = 10f;
        [SerializeField, Min(0f)] float directChaseDistance = 4f;
        [SerializeField, Min(0f)] float corpseSeconds = 10f;

        [Header("Horde (after Zombieland)")]
        [Tooltip("A wandering zombie joins a neighbour that is chasing or raging within this radius.")]
        [SerializeField, Min(0f)] float herdRadius = 3.5f;
        [SerializeField, Range(0f, 1f)] float herdChance = 0.6f;
        [Tooltip("Chance per minute that a zombie flies into a rage, by day and by night.")]
        [SerializeField, Range(0f, 1f)] float rageChanceDay = 0.01f;
        [SerializeField, Range(0f, 1f)] float rageChanceNight = 0.06f;
        [SerializeField, Min(0f)] float rageSeconds = 12f;
        [Tooltip("Speed multiplier on top of the chase speed while raging.")]
        [SerializeField, Min(1f)] float rageSpeed = 1.5f;
        [SerializeField] SpitBall spitPrefab;

        readonly List<Zombie> _active = new List<Zombie>();
        readonly Stack<Zombie> _pool = new Stack<Zombie>();
        Health _playerHealth;
        SnowTD.Characters.PlayerController _playerController;
        Health _coreHealth;
        readonly RaycastHit2D[] _hit = new RaycastHit2D[1];
        ContactFilter2D _sightFilter, _solidFilter;

        // Spatial hash (counting sort into flow-field grid cells) for separation, rebuilt every frame without allocations.
        int[] _cellCount, _cellStart, _sorted;

        public static ZombieManager Instance { get; private set; }
        public IReadOnlyList<Zombie> Active => _active;
        public int AliveCount { get; private set; }
        /// <summary>Raised when a zombie dies (kill counters, night summary, research points).</summary>
        public event System.Action<Zombie> Killed;

        void Awake()
        {
            Instance = this;
            if (player != null) _playerController = player.GetComponent<SnowTD.Characters.PlayerController>();
            _sightFilter = new ContactFilter2D { useLayerMask = true, layerMask = Layers.VisionBlockMask, useTriggers = true };
            _solidFilter = new ContactFilter2D { useLayerMask = true, layerMask = Layers.SolidMask, useTriggers = false };
            if (player != null) _playerHealth = player.GetComponent<Health>();
            ZombieTargets.Add(_playerHealth);
        }

        void OnEnable() => NoiseEvents.Emitted += OnNoise;
        void OnDisable() => NoiseEvents.Emitted -= OnNoise;
        void OnDestroy()
        {
            if (Instance == this) Instance = null;
            ZombieTargets.Remove(_playerHealth);
        }

        public Zombie Spawn(ZombieDefinition def, Vector2 position)
        {
            var z = _pool.Count > 0 ? _pool.Pop() : CreateInstance();
            z.transform.position = position;
            z.Body.position = position;
            z.gameObject.SetActive(true);
            z.Configure(def);
            _active.Add(z);
            return z;
        }

        Zombie CreateInstance()
        {
            var z = Instantiate(prefab, transform);
            z.Health.Died += () => OnDied(z);
            z.Provoked += OnProvoked;
            return z;
        }

        /// <summary>Removes every zombie (alive or corpse) from the map — debug menu, tests, location change.</summary>
        public void DespawnAll()
        {
            foreach (var z in _active) Despawn(z);
            _active.Clear();
            AliveCount = 0;
        }

        /// <summary>Removes every zombie standing outside the area (the night arena closing in); returns how many.</summary>
        public int DespawnOutside(RectInt area)
        {
            int n = 0;
            for (int i = _active.Count - 1; i >= 0; i--)
            {
                var z = _active[i];
                if (area.Contains(Vector2Int.FloorToInt(z.transform.position))) continue;
                Despawn(z);
                _active.RemoveAt(i);
                n++;
            }
            return n; // AliveCount catches up on the next tick
        }

        void Despawn(Zombie z)
        {
            z.gameObject.SetActive(false);
            _pool.Push(z);
        }

        void OnNoise(Vector2 position, float radius)
        {
            for (int i = 0; i < _active.Count; i++)
            {
                var z = _active[i];
                if (!z.IsAlive || z.State == ZombieState.Chase || z.State == ZombieState.Panic) continue;
                float hear = radius * z.Definition.hearing * NightHearing;
                if (((Vector2)z.transform.position - position).sqrMagnitude <= hear * hear) Investigate(z, position);
            }
        }

        void OnProvoked(Zombie z, Vector2 attacker)
        {
            if (!z.IsAlive || z.State == ZombieState.Chase) return;
            Investigate(z, attacker);
        }

        static void Investigate(Zombie z, Vector2 point)
        {
            if (z.State == ZombieState.Stunned || z.State == ZombieState.Screaming) return;
            z.State = ZombieState.Investigate;
            z.TargetPoint = point;
        }

        void OnDied(Zombie z)
        {
            var def = z.Definition;
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.ZombieDeath, z.transform.position, Random.Range(0.85f, 1.1f));
            if (def.special == ZombieSpecial.Exploder)
            {
                AreaDamage.Explode(z.transform.position, def.deathBlastRadius, def.deathBlastDamage, 1f, z.gameObject);
                SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.Explosion, z.transform.position, 1.2f);
                FxPool.Spawn(z.transform.position, new Color(0.62f, 0.7f, 0.3f, 0.9f), 0.5f, def.deathBlastRadius * 2f, 0.4f);
                CameraShake.Request(z.transform.position, 0.3f);
                NoiseEvents.Emit(z.transform.position, 12f);
                if (toxicCloudPrefab != null && def.toxicSeconds > 0f)
                    Instantiate(toxicCloudPrefab, z.transform.position, Quaternion.identity)
                        .Begin(def.deathBlastRadius * 0.8f, def.toxicSeconds, def.toxicDamagePerSecond);
            }
            else if (def.special == ZombieSpecial.Toxic) ToxicBurst(z);
            else if (def.special == ZombieSpecial.Bomber) Detonate(z);
            z.Pawn.SetRage(false);
            FxPool.Spawn(z.transform.position, new Color(0.45f, 0.14f, 0.12f, 0.9f), 0.3f, 0.9f, 0.6f);
            z.MakeCorpse(corpseSeconds);
            Killed?.Invoke(z);
        }

        void Update()
        {
            float dt = Time.deltaTime;
            if (dt <= 0f) return;
            var service = FlowFieldService.Instance;
            if (_coreHealth == null && service != null && service.Core != null) _coreHealth = service.Core.GetComponentInParent<Health>();

            RebuildSpatialHash(service);
            int alive = 0;
            bool anyExpired = false;
            for (int i = 0; i < _active.Count; i++)
            {
                var z = _active[i];
                if (z.State == ZombieState.Dead)
                {
                    z.CorpseTimer -= dt;
                    if (z.CorpseTimer <= 0f) anyExpired = true;
                    else if (z.CorpseTimer < 2f) Fade(z, z.CorpseTimer / 2f);
                    continue;
                }
                alive++;
                Tick(z, i, dt, service);
            }
            AliveCount = alive;

            // Remove expired corpses after the loop so spatial-hash indices stay valid while ticking.
            if (!anyExpired) return;
            for (int i = _active.Count - 1; i >= 0; i--)
            {
                var z = _active[i];
                if (z.State != ZombieState.Dead || z.CorpseTimer > 0f) continue;
                _active.RemoveAt(i);
                Despawn(z);
            }
        }

        void Tick(Zombie z, int index, float dt, FlowFieldService service)
        {
            var def = z.Definition;
            Vector2 pos = z.Body.position;
            var health = z.Health;

            if (health.IsStunned) { z.State = ZombieState.Stunned; Move(z, Vector2.zero, 0f, dt); return; }
            if (z.State == ZombieState.Stunned) z.State = ZombieState.Wander;

            if (health.IsBurning)
            {
                if (z.State != ZombieState.Panic) { z.State = ZombieState.Panic; z.StateTimer = 0f; }
                z.StateTimer -= dt;
                if (z.StateTimer <= 0f) { z.StateTimer = 0.6f; z.TargetPoint = pos + Random.insideUnitCircle.normalized * 3f; }
                Move(z, ((z.TargetPoint - pos).normalized + Separation(z, index, pos)) , def.panicSpeed, dt);
                return;
            }
            if (z.State == ZombieState.Panic) z.State = ZombieState.Wander;

            if (z.ScreamCooldown > 0f) z.ScreamCooldown -= dt;
            if (z.State == ZombieState.Screaming)
            {
                z.StateTimer -= dt;
                Move(z, Vector2.zero, 0f, dt);
                if (z.StateTimer <= 0f) z.State = ZombieState.Chase;
                return;
            }

            if (z.RageTimer > 0f)
            {
                z.RageTimer -= dt;
                if (z.RageTimer <= 0f) z.Pawn.SetRage(false);
            }

            z.ThinkTimer -= dt;
            if (z.ThinkTimer <= 0f) { z.ThinkTimer = thinkInterval; Perceive(z, pos); Think(z, index, pos); }

            // A raging zombie knows where the hero is and runs at him, walls or not.
            bool playerAlive = _playerHealth != null && _playerHealth.IsAlive;
            if (z.IsRaging && playerAlive)
            {
                z.State = ZombieState.Chase;
                z.Target = _playerHealth;
                z.TargetPoint = player.position;
                z.MemoryTimer = Mathf.Max(z.MemoryTimer, 1f);
            }

            Vector2 dir = Vector2.zero;
            float speed = 0f;
            IBreakable blocker = null;

            switch (z.State)
            {
                case ZombieState.Chase:
                    z.MemoryTimer -= dt;
                    var prey = z.Target != null && z.Target.IsAlive ? z.Target : _playerHealth;
                    if (prey == null) { z.State = ZombieState.Wander; break; }
                    Vector2 preyPos = prey.transform.position;
                    Vector2 toPrey = preyPos - pos;
                    if (toPrey.magnitude <= directChaseDistance && Walkable(pos, preyPos, def.radius)) dir = toPrey.normalized;
                    else if (service != null) service.TryStep(prey == _playerHealth ? service.PlayerField : service.FieldTo(preyPos), pos, out dir, out blocker);
                    speed = def.chaseSpeed;
                    if (z.MemoryTimer <= 0f) Investigate(z, z.TargetPoint);
                    break;
                case ZombieState.Investigate:
                    if (service != null) service.TryStep(service.FieldTo(z.TargetPoint), pos, out dir, out blocker);
                    if ((z.TargetPoint - pos).sqrMagnitude < 1.2f || dir == Vector2.zero) z.State = ZombieState.Wander;
                    speed = def.moveSpeed;
                    break;
                default:
                    if (seekCoreWhenIdle && service != null && service.CoreField != null)
                    {
                        service.TryStep(service.CoreField, pos, out dir, out blocker);
                        speed = def.moveSpeed;
                    }
                    else
                    {
                        z.StateTimer -= dt;
                        if (z.StateTimer <= 0f) { z.StateTimer = Random.Range(2f, 5f); z.TargetPoint = pos + Random.insideUnitCircle * 4f; }
                        dir = (z.TargetPoint - pos).sqrMagnitude > 0.25f ? (z.TargetPoint - pos).normalized : Vector2.zero;
                        speed = def.wanderSpeed;
                    }
                    break;
            }

            if (z.IsRaging) speed = def.chaseSpeed * rageSpeed;
            if (TickSpecial(z, pos, dt, ref dir, ref speed, ref blocker)) return;

            z.AttackTimer -= dt;
            if (TryMelee(z, pos, blocker)) { Move(z, Vector2.zero, 0f, dt); return; }

            Move(z, dir + Separation(z, index, pos), speed * z.SpeedMultiplier * NightSpeed * SnowTD.World.GroundSurface.SpeedAt(pos), dt);
        }

        static float NightSpeed => SnowTD.World.DayNightController.Instance is { IsNight: true } dn ? dn.Config.zombieNightSpeed : 1f;
        static float NightHearing => SnowTD.World.DayNightController.Instance is { IsNight: true } dn ? dn.Config.zombieNightHearing : 1f;

        /// <summary>Spots the nearest living target (hero or ally) in the sight cone with a clear line of sight.</summary>
        void Perceive(Zombie z, Vector2 pos)
        {
            var def = z.Definition;
            float baseSight = def.sightRange * SnowTD.World.Weather.ZombieSightMultiplier;
            var dn = SnowTD.World.DayNightController.Instance;
            bool night = dn != null && dn.IsNight;
            float facingRad = (z.Facing + 90f) * Mathf.Deg2Rad;
            var facing = new Vector2(Mathf.Cos(facingRad), Mathf.Sin(facingRad));

            Health seen = null;
            float best = float.MaxValue;
            foreach (var target in ZombieTargets.All)
            {
                if (target == null || !target.IsAlive) continue;
                Vector2 tp = target.transform.position;
                Vector2 to = tp - pos;
                float dist = to.magnitude;
                // At night the unlit are hard to see; a flashlight or a campfire gives them away.
                float sight = night && !SnowTD.World.LightField.IsLit(tp) ? baseSight * dn.Config.zombieDarkSight : baseSight;
                if (dist > sight || dist >= best) continue;
                bool close = dist < 1.5f; // something brushing against you is noticed regardless of facing
                if ((Vector2.Angle(facing, to) > def.sightFov * 0.5f && !close) || !Clear(pos, tp)) continue;
                seen = target;
                best = dist;
            }
            if (seen == null) return;

            bool firstSight = z.State != ZombieState.Chase;
            z.State = ZombieState.Chase;
            z.Target = seen;
            z.TargetPoint = seen.transform.position;
            z.MemoryTimer = def.memorySeconds;

            if (firstSight && def.special == ZombieSpecial.Screamer && z.ScreamCooldown <= 0f)
            {
                z.State = ZombieState.Screaming;
                z.StateTimer = def.screamDuration;
                z.ScreamCooldown = def.screamCooldown;
                NoiseEvents.Emit(pos, def.screamRadius);
                SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.ZombieScream, pos);
                RageAround(pos, def.screamRageRadius, z);
                FxPool.Spawn(pos, new Color(0.96f, 0.91f, 0.78f, 0.6f), 0.5f, 6f, 0.8f);
                CameraShake.Request(pos, 0.15f);
            }
        }

        bool Clear(Vector2 from, Vector2 to)
        {
            Vector2 d = to - from;
            float len = d.magnitude;
            return len < 0.01f || Physics2D.Raycast(from, d / len, _sightFilter, _hit, len) == 0;
        }

        /// <summary>Nothing solid on the straight way: a low storehouse can be seen over, but has to be walked round.</summary>
        bool Walkable(Vector2 from, Vector2 to, float radius)
        {
            Vector2 d = to - from;
            float len = d.magnitude;
            return len < 0.01f || Physics2D.CircleCast(from, radius * 0.9f, d / len, _solidFilter, _hit, len) == 0;
        }

        bool TryMelee(Zombie z, Vector2 pos, IBreakable blocker)
        {
            var def = z.Definition;
            float reach = def.attackRange + def.radius;

            foreach (var target in ZombieTargets.All)
            {
                if (target == null || !target.IsAlive) continue;
                Vector2 tp = target.transform.position;
                if ((tp - pos).sqrMagnitude > reach * reach) continue;
                var victim = target;
                return Strike(z, tp, () => victim.TakeDamage(new DamageInfo(def.attackDamage, DamageKind.Melee, tp, (tp - pos).normalized, z.gameObject)));
            }

            if (_coreHealth != null && _coreHealth.IsAlive)
            {
                Vector2 core = _coreHealth.transform.position;
                if ((core - pos).sqrMagnitude <= (reach + 0.5f) * (reach + 0.5f))
                    return Strike(z, core, () =>
                    {
                        _coreHealth.TakeDamage(new DamageInfo(def.structureDamage, DamageKind.Melee, core, (core - pos).normalized, z.gameObject));
                        SnowTD.Building.StructureImpact.Hit(core, pos, def.structureDamage);
                    });
            }

            if (blocker != null && blocker.IsIntact && (blocker.Position - pos).sqrMagnitude <= (0.7f + def.radius) * (0.7f + def.radius))
            {
                // A door an albino pried open lets everyone through; an albino opens doors instead of smashing them.
                if (SnowTD.Building.Door.TryGetAt(blocker.Cell, out var door))
                {
                    if (door.IsForcedOpen) return false;
                    if (def.special == ZombieSpecial.Albino)
                        return Strike(z, blocker.Position, () =>
                        {
                            SnowTD.Building.StructureImpact.Hit(blocker.Position, pos, 0f);
                            door.ForceOpen(def.doorOpenSeconds);
                            NoiseEvents.Emit(blocker.Position, 6f);
                        });
                }
                float damage = def.special == ZombieSpecial.Miner ? def.structureDamage * def.digDamageMultiplier : def.structureDamage;
                return Strike(z, blocker.Position, () =>
                {
                    SnowTD.Building.StructureImpact.Hit(blocker.Position, pos, damage); // before the blow can bring it down
                    blocker.TakeStructureDamage(damage, pos);
                });
            }

            return false;
        }

        bool Strike(Zombie z, Vector2 target, System.Action hit)
        {
            Vector2 to = target - (Vector2)z.transform.position;
            if (to.sqrMagnitude > 0.0001f) z.Facing = Mathf.MoveTowardsAngle(z.Facing, Mathf.Atan2(to.y, to.x) * Mathf.Rad2Deg - 90f, 720f * Time.deltaTime);
            if (z.AttackTimer > 0f)
            {
                // The wind-up fills the last moments before the timer runs out, so the blow lands when it always did.
                float windup = z.Pawn.MeleeWindupSeconds;
                if (z.AttackTimer <= windup) z.Pawn.MeleeWindup(to, 1f - z.AttackTimer / windup);
                return true;
            }
            z.AttackTimer = z.Definition.attackInterval;
            z.Pawn.MeleeStrike(to);
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.ZombieAttack, z.transform.position, Random.Range(0.9f, 1.1f));
            hit();
            return true;
        }

        void Move(Zombie z, Vector2 direction, float speed, float dt)
        {
            Vector2 desired = direction.sqrMagnitude > 1f ? direction.normalized * speed : direction * speed;
            z.Body.linearVelocity = Vector2.MoveTowards(z.Body.linearVelocity, desired, acceleration * dt);

            Vector2 v = z.Body.linearVelocity;
            if (v.sqrMagnitude > 0.01f)
                z.Facing = Mathf.MoveTowardsAngle(z.Facing, Mathf.Atan2(v.y, v.x) * Mathf.Rad2Deg - 90f, z.Definition.turnSpeed * dt);
            float rad = (z.Facing + 90f) * Mathf.Deg2Rad;
            z.Pawn.SetLookDirection(new Vector2(Mathf.Cos(rad), Mathf.Sin(rad)));
            z.Pawn.SetMotion(Mathf.Clamp01(v.magnitude / Mathf.Max(0.1f, z.Definition.chaseSpeed)));
            z.StepAccum += v.magnitude * dt;
            if (z.StepAccum >= 0.6f)
            {
                z.StepAccum = 0f;
                z.StepLeft = !z.StepLeft;
                SnowTD.World.Footprints.Step(z.Body.position, z.Facing + 90f, z.StepLeft, z.Definition.radius, z.IsCrawling);
            }
        }

        Vector2 Separation(Zombie z, int index, Vector2 pos)
        {
            var service = FlowFieldService.Instance;
            if (service == null || _sorted == null || separationRadius <= 0f) return Vector2.zero;
            var grid = service.Grid;
            int cell = service.IndexOf(pos);
            if (cell < 0) return Vector2.zero;
            int cx = cell % grid.Width, cy = cell / grid.Width;
            Vector2 push = Vector2.zero;
            float r2 = separationRadius * separationRadius;
            for (int oy = -1; oy <= 1; oy++)
            for (int ox = -1; ox <= 1; ox++)
            {
                int x = cx + ox, y = cy + oy;
                if (!grid.InBounds(x, y)) continue;
                int c = grid.Index(x, y);
                for (int k = _cellStart[c], end = _cellStart[c] + _cellCount[c]; k < end; k++)
                {
                    int other = _sorted[k];
                    if (other == index) continue;
                    Vector2 d = pos - _active[other].Body.position;
                    float sq = d.sqrMagnitude;
                    if (sq < 1e-6f || sq > r2) continue;
                    push += d / sq * 0.25f;
                }
            }
            return Vector2.ClampMagnitude(push * separationStrength, 1.5f);
        }

        void RebuildSpatialHash(FlowFieldService service)
        {
            if (service == null) return;
            int cells = service.Grid.Count;
            if (_cellCount == null || _cellCount.Length != cells) { _cellCount = new int[cells]; _cellStart = new int[cells]; }
            if (_sorted == null || _sorted.Length < _active.Count) _sorted = new int[Mathf.Max(64, _active.Count * 2)];
            System.Array.Clear(_cellCount, 0, cells);

            for (int i = 0; i < _active.Count; i++)
            {
                int c = _active[i].State == ZombieState.Dead ? -1 : service.IndexOf(_active[i].Body.position);
                if (c >= 0) _cellCount[c]++;
            }
            int run = 0;
            for (int c = 0; c < cells; c++) { _cellStart[c] = run; run += _cellCount[c]; }
            System.Array.Clear(_cellCount, 0, cells);
            for (int i = 0; i < _active.Count; i++)
            {
                int c = _active[i].State == ZombieState.Dead ? -1 : service.IndexOf(_active[i].Body.position);
                if (c < 0) continue;
                _sorted[_cellStart[c] + _cellCount[c]++] = i;
            }
        }

        static void Fade(Zombie z, float alpha)
        {
            z.Pawn.SetTint(new Color(0.62f, 0.58f, 0.55f, Mathf.Clamp01(alpha)));
        }
    }
}
