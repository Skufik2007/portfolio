using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Defense;
using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>
    /// Horde instincts and special infected, after the Zombieland mod: herding, rage, and the miner, electrifier,
    /// albino, bomber and spitter behaviours. (Tanky armour lives in <see cref="Zombie"/>; toxic and bomber deaths
    /// are handled when a zombie dies.)
    /// </summary>
    public sealed partial class ZombieManager
    {
        const float StuckSpeed = 0.15f;
        const float StuckSeconds = 1.5f;
        const float FallbackSeconds = 3f;

        /// <summary>Slow decisions, run on the think tick: rage rolls, herding, special targeting.</summary>
        void Think(Zombie z, int index, Vector2 pos)
        {
            var def = z.Definition;
            if (!z.IsRaging && def.special != ZombieSpecial.Spitter)
            {
                bool night = SnowTD.World.DayNightController.Instance is { IsNight: true };
                float perMinute = night ? rageChanceNight : rageChanceDay;
                if (Random.value < perMinute * thinkInterval / 60f) Enrage(z);
            }

            if (z.State == ZombieState.Wander) Herd(z, index, pos);

            // Electrifiers are drawn to anything electric they can sense.
            if (def.special == ZombieSpecial.Electrifier && z.State == ZombieState.Wander && Emp.AnyNear(pos, def.sightRange))
                foreach (var t in Emp.All)
                    if ((t.Position - pos).sqrMagnitude <= def.sightRange * def.sightRange && !t.IsJammed) { Investigate(z, t.Position); break; }
        }

        void Enrage(Zombie z)
        {
            if (!z.IsAlive || z.Definition.special == ZombieSpecial.Spitter) return;
            z.RageTimer = rageSeconds;
            z.Pawn.SetRage(true);
        }

        /// <summary>Sends every zombie around a point into a rage (a screamer's howl).</summary>
        void RageAround(Vector2 point, float radius, Zombie except)
        {
            float r2 = radius * radius;
            foreach (var other in _active)
                if (other != except && other.IsAlive && ((Vector2)other.transform.position - point).sqrMagnitude <= r2) Enrage(other);
        }

        /// <summary>Zombies follow each other: a wanderer next to one that is chasing or raging joins it.</summary>
        void Herd(Zombie z, int index, Vector2 pos)
        {
            var service = FlowFieldService.Instance;
            if (service == null || _sorted == null || herdRadius <= 0f || Random.value > herdChance) return;
            var grid = service.Grid;
            int cell = service.IndexOf(pos);
            if (cell < 0) return;
            int cx = cell % grid.Width, cy = cell / grid.Width, reach = Mathf.CeilToInt(herdRadius);
            float r2 = herdRadius * herdRadius;
            for (int oy = -reach; oy <= reach; oy++)
            for (int ox = -reach; ox <= reach; ox++)
            {
                int x = cx + ox, y = cy + oy;
                if (!grid.InBounds(x, y)) continue;
                int c = grid.Index(x, y);
                for (int k = _cellStart[c], end = _cellStart[c] + _cellCount[c]; k < end; k++)
                {
                    int other = _sorted[k];
                    if (other == index || other >= _active.Count) continue;
                    var leader = _active[other];
                    bool hunting = leader.State == ZombieState.Chase || leader.IsRaging;
                    if (!hunting || (leader.Body.position - pos).sqrMagnitude > r2) continue;
                    Investigate(z, leader.TargetPoint);
                    return;
                }
            }
        }

        /// <summary>
        /// Per-frame special behaviour. May change where the zombie walks (<paramref name="dir"/>, <paramref name="speed"/>,
        /// <paramref name="blocker"/>); returns true when it has fully handled this frame (moved or stood still itself).
        /// </summary>
        bool TickSpecial(Zombie z, Vector2 pos, float dt, ref Vector2 dir, ref float speed, ref IBreakable blocker)
        {
            var def = z.Definition;
            switch (def.special)
            {
                case ZombieSpecial.Miner: Dig(z, pos, dt, ref dir, ref blocker); return false;
                case ZombieSpecial.Electrifier: Electrify(z, pos, dt); return false;
                case ZombieSpecial.Albino: Retch(z, pos, dt); return false;
                case ZombieSpecial.Bomber: return Fuse(z, pos, dt, blocker);
                case ZombieSpecial.Spitter: return Spit(z, pos, dt, ref dir, ref speed);
                default: return false;
            }
        }

        /// <summary>
        /// Miner: heads straight for the hero (if hunting him) or the core and digs through whatever wall is in the way.
        /// Natural obstacles it cannot dig stop it; then it follows the flow field for a while.
        /// </summary>
        void Dig(Zombie z, Vector2 pos, float dt, ref Vector2 dir, ref IBreakable blocker)
        {
            float moved = (pos - z.LastPosition).magnitude / Mathf.Max(dt, 1e-4f);
            z.LastPosition = pos;
            if (z.StuckTimer < 0f) { z.StuckTimer += dt; return; } // following the flow field for now
            if (blocker == null && moved < StuckSpeed && dir != Vector2.zero) z.StuckTimer += dt;
            else z.StuckTimer = 0f;
            if (z.StuckTimer > StuckSeconds) { z.StuckTimer = -FallbackSeconds; return; }

            Vector2 goal;
            if (z.State == ZombieState.Chase && player != null) goal = player.position;
            else if (z.State == ZombieState.Investigate) goal = z.TargetPoint;
            else if (_coreHealth != null) goal = _coreHealth.transform.position;
            else return;
            Vector2 to = goal - pos;
            if (to.sqrMagnitude < 0.04f) return;
            dir = to.normalized;
            var ahead = StructureRegistry.CellOf(pos + dir * (z.Definition.radius + 0.45f));
            if (StructureRegistry.TryGet(ahead, out var wall) && wall.IsIntact) blocker = wall;
        }

        /// <summary>Electrifier: every few seconds shorts out turrets, generators (and so lamps) around it.</summary>
        void Electrify(Zombie z, Vector2 pos, float dt)
        {
            var def = z.Definition;
            z.SpecialTimer -= dt;
            if (z.SpecialTimer > 0f) return;
            z.SpecialTimer = def.empInterval;
            if (!Emp.AnyNear(pos, def.empRadius)) return;
            int hit = Emp.Pulse(pos, def.empRadius, def.empSeconds);
            FxPool.SpawnGlow(pos, new Color(0.5f, 0.8f, 1f, 0.9f), 0.25f, def.empRadius * 2f, 0.35f);
            foreach (var t in Emp.All)
                if ((t.Position - pos).sqrMagnitude <= def.empRadius * def.empRadius)
                    FxPool.SpawnGlow(t.Position, new Color(0.6f, 0.9f, 1f, 1f), 0.15f, 1.2f, 0.25f);
            if (hit > 0) NoiseEvents.Emit(pos, 8f);
        }

        /// <summary>Albino: a shriek up close makes the hero retch and lose control for a moment.</summary>
        void Retch(Zombie z, Vector2 pos, float dt)
        {
            var def = z.Definition;
            z.SpecialTimer -= dt;
            if (z.SpecialTimer > 0f || z.State != ZombieState.Chase || _playerController == null || !_playerHealth.IsAlive) return;
            if (((Vector2)player.position - pos).sqrMagnitude > def.retchRadius * def.retchRadius) return;
            z.SpecialTimer = def.retchCooldown;
            _playerController.Daze(def.retchSeconds);
            FxPool.Spawn(pos, new Color(0.96f, 0.95f, 0.88f, 0.6f), 0.4f, def.retchRadius * 2f, 0.6f);
            FxPool.Spawn(player.position, new Color(0.55f, 0.62f, 0.25f, 0.8f), 0.15f, 0.6f, 0.4f);
            NoiseEvents.Emit(pos, 10f);
            Notifications.Post("Альбинос завизжал — герою дурно", NoticeKind.Warning);
        }

        /// <summary>
        /// Bomber: lights the fuse when it reaches the hero, the core or a wall in its way, stands blinking, then goes off.
        /// Shooting it sets the vest off too (handled on death).
        /// </summary>
        bool Fuse(Zombie z, Vector2 pos, float dt, IBreakable blocker)
        {
            var def = z.Definition;
            if (z.FuseTimer < 0f)
            {
                float reach = def.fuseDistance + def.radius;
                bool nearLiving = false;
                foreach (var t in ZombieTargets.All)
                    if (t != null && t.IsAlive && ((Vector2)t.transform.position - pos).sqrMagnitude <= reach * reach) { nearLiving = true; break; }
                bool nearCore = _coreHealth != null && _coreHealth.IsAlive && ((Vector2)_coreHealth.transform.position - pos).sqrMagnitude <= (reach + 0.5f) * (reach + 0.5f);
                bool nearWall = blocker != null && blocker.IsIntact && (blocker.Position - pos).sqrMagnitude <= (reach + 0.3f) * (reach + 0.3f);
                if (!nearLiving && !nearCore && !nearWall) return false;
                z.FuseTimer = def.fuseSeconds;
                NoiseEvents.Emit(pos, 8f);
            }
            z.FuseTimer -= dt;
            bool blink = Mathf.Repeat(z.FuseTimer * 8f, 1f) < 0.5f;
            z.Pawn.SetTint(blink ? new Color(1f, 0.45f, 0.4f) : Color.white);
            Move(z, Vector2.zero, 0f, dt);
            if (z.FuseTimer <= 0f)
                z.Health.TakeDamage(new DamageInfo(z.Health.Max * 10f, DamageKind.Explosion, pos, Vector2.zero, z.gameObject));
            return true;
        }

        void Detonate(Zombie z)
        {
            var def = z.Definition;
            Vector2 pos = z.transform.position;
            AreaDamage.Explode(pos, def.deathBlastRadius, def.deathBlastDamage, 3f, z.gameObject);
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.Explosion, pos);
            if (WallHealthMap.Main != null) WallHealthMap.Main.DamageAround(pos, def.deathBlastRadius, def.deathBlastDamage * 3f);
            FxPool.SpawnGlow(pos, new Color(1f, 0.6f, 0.25f, 0.95f), 0.5f, def.deathBlastRadius * 2.2f, 0.45f);
            CameraShake.Request(pos, 0.45f);
            NoiseEvents.Emit(pos, 25f);
        }

        void ToxicBurst(Zombie z)
        {
            var def = z.Definition;
            Vector2 pos = z.transform.position;
            FxPool.Spawn(pos, new Color(0.5f, 0.75f, 0.25f, 0.9f), 0.45f, def.deathBlastRadius * 2f, 0.5f);
            NoiseEvents.Emit(pos, 8f);
            if (toxicCloudPrefab != null && def.toxicSeconds > 0f)
                Instantiate(toxicCloudPrefab, pos, Quaternion.identity).Begin(def.deathBlastRadius, def.toxicSeconds, def.toxicDamagePerSecond);
        }

        /// <summary>
        /// Spitter: keeps its distance and lobs goo at the hero when it can see him, otherwise at the nearest turret
        /// or the core within range; with nothing in range it creeps toward the base.
        /// </summary>
        bool Spit(Zombie z, Vector2 pos, float dt, ref Vector2 dir, ref float speed)
        {
            var def = z.Definition;
            z.SpecialTimer -= dt;
            if (!TrySpitTarget(z, pos, out Vector2 target)) return false;

            Move(z, Vector2.zero, 0f, dt);
            Vector2 to = target - pos;
            if (to.sqrMagnitude > 1e-4f) z.Facing = Mathf.Atan2(to.y, to.x) * Mathf.Rad2Deg - 90f;
            z.SpitterPulse(Mathf.Clamp01(1f - z.SpecialTimer / 0.6f));
            if (z.SpecialTimer > 0f) return true;
            z.SpecialTimer = def.spitInterval;
            if (spitPrefab != null)
            {
                var scatter = Random.insideUnitCircle * Mathf.Min(1.2f, to.magnitude * 0.06f);
                Instantiate(spitPrefab, pos, Quaternion.identity).Launch(def, pos + Vector2.up * 0.4f, target + scatter);
            }
            NoiseEvents.Emit(pos, 6f);
            return true;
        }

        bool TrySpitTarget(Zombie z, Vector2 pos, out Vector2 target)
        {
            var def = z.Definition;
            float max2 = def.spitRange * def.spitRange, min2 = def.spitMinRange * def.spitMinRange;
            target = default;
            float best = max2;
            bool found = false;
            foreach (var t in ZombieTargets.All)
            {
                if (t == null || !t.IsAlive) continue;
                Vector2 tp = t.transform.position;
                float d2 = (tp - pos).sqrMagnitude;
                if (d2 < best && d2 >= min2 * 0.25f && Clear(pos, tp)) { best = d2; target = tp; found = true; }
            }
            if (found) return true;
            best = max2;
            foreach (var t in Turret.All)
            {
                if (t == null || !t.IsOperational) continue;
                float d2 = ((Vector2)t.transform.position - pos).sqrMagnitude;
                if (d2 < best) { best = d2; target = t.transform.position; found = true; }
            }
            if (found) return true;
            if (_coreHealth != null && _coreHealth.IsAlive && ((Vector2)_coreHealth.transform.position - pos).sqrMagnitude <= max2)
            {
                target = _coreHealth.transform.position;
                return true;
            }
            return false;
        }
    }
}
