using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>A spent casing or dropped magazine: a spot on the ground plane plus a height above it (top-down pseudo-3D).</summary>
    public struct CasingBody
    {
        public Vector2 Ground;
        public float Height;
        public Vector2 Velocity;
        public float VerticalSpeed;
        public float Angle;
        public float Spin;
        public int Bounces;
        public bool Resting;
    }

    /// <summary>Flight of casings: gravity on the height, two damped bounces on the snow, then lying still.</summary>
    public static class CasingMath
    {
        public const float Gravity = 3.2f;
        public const float Bounce = 0.35f;
        public const int MaxBounces = 2;
        const float SettleSpeed = 0.15f;

        public static void Step(ref CasingBody b, float dt)
        {
            if (b.Resting || dt <= 0f) return;
            b.VerticalSpeed -= Gravity * dt;
            b.Height += b.VerticalSpeed * dt;
            b.Ground += b.Velocity * dt;
            b.Angle += b.Spin * dt;
            if (b.Height > 0f) return;

            b.Height = 0f;
            if (b.Bounces < MaxBounces && -b.VerticalSpeed > SettleSpeed)
            {
                b.VerticalSpeed = -b.VerticalSpeed * Bounce;
                b.Velocity *= 0.5f;
                b.Spin *= 0.4f;
                b.Bounces++;
                return;
            }
            b.VerticalSpeed = 0f;
            b.Velocity = Vector2.zero;
            b.Spin = 0f;
            b.Resting = true;
        }
    }
}
