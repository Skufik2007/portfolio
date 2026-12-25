using System;

namespace SnowTD.Combat
{
    /// <summary>
    /// Accuracy of a weapon in degrees (half-angle of the cone): base spread widened by movement, sprint and
    /// shot-to-shot bloom, narrowed by aiming and crouching. Also tracks recoil — a drift of the aim that recovers.
    /// </summary>
    public sealed class SpreadModel
    {
        readonly WeaponStats _s;

        public float Bloom { get; private set; }
        public float RecoilAngle { get; private set; }

        public SpreadModel(WeaponStats stats) => _s = stats ?? throw new ArgumentNullException(nameof(stats));

        /// <param name="recoilSide">Random value in [-1, 1] deciding which way this shot kicks.</param>
        public void OnShot(float recoilSide)
        {
            Bloom = Math.Min(_s.bloomMax, Bloom + _s.bloomPerShot);
            float limit = _s.recoilKick * 6f;
            RecoilAngle = Math.Clamp(RecoilAngle + Math.Clamp(recoilSide, -1f, 1f) * _s.recoilKick, -limit, limit);
        }

        public void Tick(float dt)
        {
            Bloom = Math.Max(0f, Bloom - _s.bloomRecoveryPerSecond * dt);
            float recover = _s.recoilRecoveryPerSecond * dt;
            RecoilAngle = Math.Abs(RecoilAngle) <= recover ? 0f : RecoilAngle - Math.Sign(RecoilAngle) * recover;
        }

        /// <param name="moving01">0 = standing, 1 = full walking speed.</param>
        public float Current(float moving01, bool sprinting, bool crouched, bool aiming)
        {
            float spread = _s.baseSpread + _s.moveSpreadAdd * Math.Clamp(moving01, 0f, 1f) + Bloom;
            if (sprinting) spread += _s.sprintSpreadAdd;
            if (aiming) spread *= _s.aimSpreadMultiplier;
            if (crouched) spread *= _s.crouchSpreadMultiplier;
            return spread;
        }
    }

    public static class GrenadeMath
    {
        /// <summary>
        /// Launch speed so an object slowed by linear damping k (v' = -k·v) comes to rest after <paramref name="distance"/>.
        /// Total travel of exponential decay is v0 / k.
        /// </summary>
        public static float LaunchSpeed(float distance, float damping) => Math.Max(0f, distance) * Math.Max(0.01f, damping);

        /// <summary>Time to cover 95% of the throw distance (used for the visual arc).</summary>
        public static float FlightTime(float damping) => (float)Math.Log(20.0) / Math.Max(0.01f, damping);

        /// <summary>Full damage in the inner 30% of the radius, then linear falloff to zero at the edge.</summary>
        public static float Falloff(float damage, float distance, float radius)
        {
            if (radius <= 0f || distance >= radius) return 0f;
            float core = radius * 0.3f;
            if (distance <= core) return damage;
            return damage * (1f - (distance - core) / (radius - core));
        }
    }
}
