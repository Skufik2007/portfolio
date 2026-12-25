using System;
using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>
    /// Numbers and motion rules of the blood/debris particles, adapted from the Blood Animations RimWorld mod
    /// (FleckMaker, FleckThrownBlood, DamageWorker_AddInjury_ApplyToPawn — © 2024 Daniel Yeung "FuuChan", MIT licence,
    /// see LICENSE-BloodAnimations.txt next to this file). RimWorld cells = world units, seconds unchanged.
    /// </summary>
    public static class BloodMath
    {
        /// <summary>One particle per this much damage (FleckMaker.DamagePerBloodParticle).</summary>
        public const float DamagePerParticle = 5f;
        /// <summary>Damage at which sprays travel their full distance (FleckMaker.DamageForMaxTravelDistance).</summary>
        public const float DamageForMaxTravel = 30f;
        /// <summary>Damage above this adds no more blood.</summary>
        public const float MaxDamage = 100f;

        public const float DirectionalSpeed = 15f;
        public const float DirectionalHalfAngle = 5f;
        public const float DirectionalMaxAir = 0.3f;
        public const float ConeSpeed = 10f;
        public const float ConeHalfAngle = 70f;
        public const float ConeMaxAir = 0.15f;

        /// <summary>Skid keep-factor per 1/60 s tick after landing: flesh 0.6, everything else 0.8.</summary>
        public const float SkidFlesh = 0.6f;
        public const float SkidHard = 0.8f;
        public const float MinSpeed = 0.02f;

        public const float DebrisMinSpeed = 2f;
        public const float DebrisMaxSpeed = 5f;
        public const float DebrisAirTime = 0.87f;
        public const float DebrisArcHeight = 0.5f;
        public const float DebrisArcDuration = 0.5f;
        public const float DebrisDeceleration = 5f;
        public const float SparkSpeed = 22f;

        /// <summary>Bleed drops: chance per check = bleed rate / 4 (400 % bleeding drips every check).</summary>
        public const float BleedRateForCertainDrip = 4f;
        public const float BleedCheckInterval = 0.5f;
        public const float DripSpeed = 4f;
        public const float DripAirTime = 0.15f;
        public const float DripStartHeight = 0.15f;

        /// <summary>Damage that counts for blood: doubled for headshots, capped. Below one particle's worth: none.</summary>
        public static float EffectiveDamage(float damage, bool headshot)
        {
            float d = Mathf.Min(damage * (headshot ? 2f : 1f), MaxDamage);
            return d <= DamagePerParticle ? 0f : d;
        }

        /// <summary>How many directional particles a hit throws (each second one also gets a 140° companion).</summary>
        public static int ParticleCount(float effectiveDamage, float multiplier = 1f) =>
            effectiveDamage <= 0f ? 0 : Mathf.CeilToInt(effectiveDamage * multiplier / DamagePerParticle);

        /// <summary>Fraction of the full flight the spray gets, by damage (min(dmg / 30, 1)).</summary>
        public static float TravelFactor(float effectiveDamage) => Mathf.Clamp01(effectiveDamage / DamageForMaxTravel);

        /// <summary>Speed multiplier for one frame of skidding, frame-rate independent.</summary>
        public static float SkidFactor(float keepPerTick, float deltaTime) => Mathf.Pow(keepPerTick, deltaTime * 60f);

        /// <summary>Inverse parabola 0 → 1 → 0 used for the fake height of flying pieces (GenMath.InverseParabola).</summary>
        public static float Arc(float t) { t = Mathf.Clamp01(t); return 4f * t * (1f - t); }

        public static Vector2 Rotate(Vector2 v, float degrees)
        {
            float r = degrees * Mathf.Deg2Rad, c = Mathf.Cos(r), s = Mathf.Sin(r);
            return new Vector2(v.x * c - v.y * s, v.x * s + v.y * c);
        }

        /// <summary>Bleed rate added by a wound: a hit for the full max health opens a 200 % bleed.</summary>
        public static float BleedFromDamage(float damage, float maxHealth) => Math.Max(0f, damage) / Math.Max(1f, maxHealth) * 2f;
    }
}
