using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.Characters
{
    /// <summary>How hard a zombie of this build throws itself at its target.</summary>
    public readonly struct MeleeStyle
    {
        /// <summary>Seconds of leaning back before the blow lands.</summary>
        public readonly float Windup;
        /// <summary>Seconds from the lean to the end of the lunge (the blow lands at its end).</summary>
        public readonly float Lunge;
        /// <summary>How far the body leans back, world units.</summary>
        public readonly float Back;
        /// <summary>How far the lunge carries the body toward the target, world units.</summary>
        public readonly float Reach;
        /// <summary>Seconds to settle back after the blow.</summary>
        public readonly float Return;

        public MeleeStyle(float windup, float lunge, float back, float reach, float settle)
        {
            Windup = windup; Lunge = lunge; Back = back; Reach = reach; Return = settle;
        }
    }

    /// <summary>
    /// Curves and timings of the procedural pawn animations of stage 10: zombie strikes, hit knock and falls,
    /// getting up, and work swings with a tool. Pure functions, driven by <see cref="PawnRenderer"/>.
    /// Angles follow the sample page: a positive swing angle turns the tool down onto the target.
    /// </summary>
    public static class PawnMotion
    {
        public const float HitFlashSeconds = 0.08f;
        public const float FallSeconds = 0.36f, BounceSeconds = 0.2f, BounceDegrees = 7f, SlideSeconds = 0.48f;
        public const float RiseSeconds = 0.5f;
        public const float WorkKickDecay = 6f;

        static readonly MeleeStyle Normal = new MeleeStyle(0.2f, 0.08f, 0.05f, 0.15f, 0.25f);
        static readonly MeleeStyle Fat = new MeleeStyle(0.24f, 0.09f, 0.06f, 0.17f, 0.3f);
        static readonly MeleeStyle Hulk = new MeleeStyle(0.3f, 0.11f, 0.08f, 0.26f, 0.35f);

        public static MeleeStyle Melee(ZombieBody body) => body switch
        {
            ZombieBody.Hulk => Hulk,
            ZombieBody.Fat => Fat,
            _ => Normal,
        };

        public static float EaseOut(float x) { x = Mathf.Clamp01(x); return 1f - (1f - x) * (1f - x); }
        public static float EaseIn(float x) { x = Mathf.Clamp01(x); return x * x; }
        public static float Smooth(float x) { x = Mathf.Clamp01(x); return x * x * (3f - 2f * x); }

        /// <summary>
        /// Body offset along the strike direction (world units, + = toward the target) and forward lean in degrees.
        /// <paramref name="windup01"/> is how far the current wind-up has gone; <paramref name="sinceStrike"/> counts
        /// from the moment the blow landed, <paramref name="leanAtStrike"/> is the wind-up reached by then (0 for a
        /// blow struck the moment the zombie arrived).
        /// </summary>
        public static float MeleeOffset(in MeleeStyle s, float windup01, float sinceStrike, float leanAtStrike, out float leanDegrees)
        {
            if (sinceStrike < s.Lunge)
            {
                float k = EaseIn(sinceStrike / s.Lunge);
                leanDegrees = Mathf.Lerp(-4f * leanAtStrike, 7f, k);
                return Mathf.Lerp(-s.Back * leanAtStrike, s.Reach, k);
            }
            if (sinceStrike < s.Lunge + s.Return)
            {
                float k = EaseOut((sinceStrike - s.Lunge) / s.Return);
                leanDegrees = 7f * (1f - k);
                return s.Reach * (1f - k);
            }
            float w = EaseOut(windup01);
            leanDegrees = -4f * w;
            return -s.Back * w;
        }

        /// <summary>How far one hit shoves the body: rifles a little, a bolt-action round or a blast a lot.</summary>
        public static float KnockDistance(float damage, DamageKind kind) =>
            kind == DamageKind.Explosion ? 0.14f : Mathf.Lerp(0.04f, 0.12f, Mathf.InverseLerp(20f, 95f, damage));

        /// <summary>How far a falling body slides along the killing blow.</summary>
        public static float FallSlide(float recentDamage, bool explosion) =>
            explosion ? 0.8f : recentDamage >= 80f ? 0.55f : 0.25f;

        /// <summary>0..1 share of the 90° fall at <paramref name="t"/> seconds: accelerating, then a small bounce back.</summary>
        public static float FallShare(float t)
        {
            if (t < 0f) return 0f;
            if (t < FallSeconds) { float k = t / FallSeconds; return k * k; }
            if (t < FallSeconds + BounceSeconds) return 1f - BounceDegrees / 90f * Mathf.Sin(Mathf.PI * (t - FallSeconds) / BounceSeconds);
            return 1f;
        }

        /// <summary>0..1 share still lying while getting up, <paramref name="t"/> seconds into it.</summary>
        public static float RiseShare(float t) => 1f - Smooth(t / RiseSeconds);

        // Work swings: keys are (time, tool angle, easing into this key: 0 linear, 1 out, 2 in, 3 smooth).
        static readonly Vector3[] AxeKeys = { new Vector3(0f, -20f, 0f), new Vector3(0.36f, -115f, 1f), new Vector3(0.43f, 8f, 2f), new Vector3(0.5f, 8f, 0f), new Vector3(0.75f, -20f, 3f) };
        static readonly Vector3[] HammerKeys = { new Vector3(0f, -20f, 0f), new Vector3(0.22f, -85f, 1f), new Vector3(0.27f, 5f, 2f), new Vector3(0.31f, 5f, 0f), new Vector3(0.5f, -20f, 3f) };
        static readonly Vector3[] CrowbarKeys = { new Vector3(0f, -15f, 0f), new Vector3(0.3f, -55f, 1f), new Vector3(0.38f, 12f, 2f), new Vector3(0.68f, -4f, 3f), new Vector3(1f, -15f, 3f) };
        static readonly Vector3[] WrenchKeys = { new Vector3(0f, -35f, 0f), new Vector3(0.55f, 25f, 3f), new Vector3(0.62f, 25f, 0f), new Vector3(0.9f, -35f, 3f) };

        static Vector3[] Keys(PawnTool tool) => tool switch
        {
            PawnTool.Axe => AxeKeys,
            PawnTool.Hammer => HammerKeys,
            PawnTool.Crowbar => CrowbarKeys,
            PawnTool.Wrench => WrenchKeys,
            _ => null,
        };

        /// <summary>Seconds per work cycle (one blow, one turn of the wrench, one rummage).</summary>
        public static float SwingPeriod(PawnTool tool)
        {
            var keys = Keys(tool);
            return keys != null ? keys[keys.Length - 1].x : 0.9f;
        }

        /// <summary>When in the cycle the tool meets the target.</summary>
        public static float SwingImpact(PawnTool tool) => tool switch
        {
            PawnTool.Axe => 0.43f,
            PawnTool.Hammer => 0.27f,
            PawnTool.Crowbar => 0.38f,
            PawnTool.Wrench => 0.55f,
            _ => 0.5f,
        };

        /// <summary>Tool angle at the start of the cycle (rest); the body leans back as the tool rises above it.</summary>
        public static float SwingRest(PawnTool tool)
        {
            var keys = Keys(tool);
            return keys != null ? keys[0].y : 0f;
        }

        /// <summary>Tool angle <paramref name="phase"/> seconds into the cycle (0 for bare hands).</summary>
        public static float SwingAngle(PawnTool tool, float phase)
        {
            var keys = Keys(tool);
            if (keys == null) return 0f;
            phase = Mathf.Repeat(phase, keys[keys.Length - 1].x);
            for (int i = 1; i < keys.Length; i++)
            {
                var a = keys[i - 1];
                var b = keys[i];
                if (phase > b.x) continue;
                float k = b.x > a.x ? (phase - a.x) / (b.x - a.x) : 1f;
                k = (int)b.z switch { 1 => EaseOut(k), 2 => EaseIn(k), 3 => Smooth(k), _ => k };
                return Mathf.Lerp(a.y, b.y, k);
            }
            return keys[keys.Length - 1].y;
        }

        /// <summary>Forward lean in degrees while working: back as the tool rises, forward on the blow; rummaging bobs.</summary>
        public static float WorkLean(PawnTool tool, float phase, float kick)
        {
            if (tool == PawnTool.Hands) return 6f + 3f * Mathf.Sin(phase / SwingPeriod(tool) * Mathf.PI * 2f);
            return 0.03f * (SwingAngle(tool, phase) - SwingRest(tool)) + 4f * kick;
        }

        /// <summary>Body shift toward the work (world units).</summary>
        public static float WorkReach(PawnTool tool, float phase, float kick)
        {
            if (tool == PawnTool.Hands) return 0.05f + 0.02f * Mathf.Sin(phase / SwingPeriod(tool) * Mathf.PI * 2f);
            return 0.04f * kick;
        }
    }
}
