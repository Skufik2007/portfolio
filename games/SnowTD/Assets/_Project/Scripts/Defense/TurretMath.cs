using UnityEngine;

namespace SnowTD.Defense
{
    /// <summary>Pure aiming maths for turrets, kept separate so it can be unit-tested.</summary>
    public static class TurretMath
    {
        /// <summary>
        /// Point to aim at so a round of <paramref name="projectileSpeed"/> meets a target moving at constant velocity.
        /// Falls back to the current position when no intercept exists (target outruns the round).
        /// </summary>
        public static Vector2 Lead(Vector2 shooter, Vector2 target, Vector2 velocity, float projectileSpeed)
        {
            Vector2 d = target - shooter;
            float a = Vector2.Dot(velocity, velocity) - projectileSpeed * projectileSpeed;
            float b = 2f * Vector2.Dot(d, velocity);
            float c = Vector2.Dot(d, d);
            float t;
            if (Mathf.Abs(a) < 1e-5f) t = Mathf.Abs(b) < 1e-5f ? 0f : -c / b;
            else
            {
                float disc = b * b - 4f * a * c;
                if (disc < 0f) return target;
                float sq = Mathf.Sqrt(disc);
                float t1 = (-b - sq) / (2f * a), t2 = (-b + sq) / (2f * a);
                t = t1 > 0f && (t1 < t2 || t2 <= 0f) ? t1 : t2;
            }
            return t > 0f ? target + velocity * t : target;
        }

        /// <summary>Where a target will be after a fixed flight time (mortar shells).</summary>
        public static Vector2 Predict(Vector2 target, Vector2 velocity, float seconds) => target + velocity * seconds;

        /// <summary>Angle in degrees of a direction, 0 = +X, counter-clockwise.</summary>
        public static float AngleOf(Vector2 direction) => Mathf.Atan2(direction.y, direction.x) * Mathf.Rad2Deg;

        public static Vector2 Direction(float degrees)
        {
            float r = degrees * Mathf.Deg2Rad;
            return new Vector2(Mathf.Cos(r), Mathf.Sin(r));
        }

        public static bool InRange(float sqrDistance, float minRange, float maxRange) =>
            sqrDistance >= minRange * minRange && sqrDistance <= maxRange * maxRange;
    }
}
