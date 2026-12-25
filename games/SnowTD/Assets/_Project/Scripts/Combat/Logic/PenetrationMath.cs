using System;

namespace SnowTD.Combat
{
    /// <summary>What a bullet hits: armor class decides whether it gets through, thickness how much power that costs.</summary>
    public readonly struct SurfaceProps
    {
        public readonly float ArmorClass;
        public readonly float Thickness;
        public readonly bool IsFlesh;

        public SurfaceProps(float armorClass, float thickness, bool isFlesh)
        {
            ArmorClass = armorClass;
            Thickness = thickness;
            IsFlesh = isFlesh;
        }
    }

    /// <summary>State of a bullet in flight that changes as it passes through things.</summary>
    public struct BulletState
    {
        public float Damage;
        public float Power;

        public BulletState(float damage, float power)
        {
            Damage = damage;
            Power = power;
        }
    }

    public readonly struct PenetrationResult
    {
        public readonly float DamageDealt;
        public readonly bool PassedThrough;
        public readonly bool Penetrated;

        public PenetrationResult(float damageDealt, bool penetrated, bool passedThrough)
        {
            DamageDealt = damageDealt;
            Penetrated = penetrated;
            PassedThrough = passedThrough;
        }
    }

    public static class PenetrationMath
    {
        /// <summary>
        /// Resolves one hit. If power &lt; armor class the round stops and only deals its blunt fraction.
        /// Otherwise it deals full damage (flesh multiplier on unarmored flesh), spends thickness from its power
        /// and keeps <paramref name="retainedPerPenetration"/> of its damage if it still has power left to continue.
        /// </summary>
        public static PenetrationResult Resolve(ref BulletState bullet, in SurfaceProps surface,
            float retainedPerPenetration, float fleshMultiplier, float bluntFraction)
        {
            if (bullet.Power < surface.ArmorClass || bullet.Damage <= 0f)
            {
                float blunt = bullet.Damage * Math.Clamp(bluntFraction, 0f, 1f);
                bullet.Power = 0f;
                bullet.Damage = 0f;
                return new PenetrationResult(blunt, false, false);
            }

            bool softFlesh = surface.IsFlesh && surface.ArmorClass <= 0f;
            float dealt = bullet.Damage * (softFlesh ? fleshMultiplier : 1f);

            bullet.Power -= Math.Max(0f, surface.Thickness);
            bool continues = bullet.Power > 0f;
            bullet.Damage = continues ? bullet.Damage * Math.Clamp(retainedPerPenetration, 0f, 1f) : 0f;
            if (!continues) bullet.Power = 0f;
            return new PenetrationResult(dealt, true, continues);
        }
    }
}
