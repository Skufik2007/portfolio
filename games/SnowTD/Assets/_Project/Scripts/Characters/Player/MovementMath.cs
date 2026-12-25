using UnityEngine;

namespace SnowTD.Characters
{
    /// <summary>Speed multipliers that shape hero movement. Filled from <see cref="PlayerConfig"/>.</summary>
    public readonly struct MovementParams
    {
        public readonly float WalkSpeed;
        public readonly float SprintMultiplier;
        public readonly float CrouchMultiplier;
        public readonly float AimMultiplier;

        public MovementParams(float walkSpeed, float sprintMultiplier, float crouchMultiplier, float aimMultiplier)
        {
            WalkSpeed = walkSpeed;
            SprintMultiplier = sprintMultiplier;
            CrouchMultiplier = crouchMultiplier;
            AimMultiplier = aimMultiplier;
        }
    }

    public static class MovementMath
    {
        /// <summary>Movement speed in units/second. Crouching cancels sprint.</summary>
        public static float ComputeSpeed(in MovementParams p, bool sprinting, bool crouched, bool aiming)
        {
            float speed = p.WalkSpeed;
            if (crouched) speed *= p.CrouchMultiplier;
            else if (sprinting) speed *= p.SprintMultiplier;
            if (aiming) speed *= p.AimMultiplier;
            return Mathf.Max(0f, speed);
        }

        /// <summary>Clamps raw stick/keyboard input so diagonals are not faster than straight lines.</summary>
        public static Vector2 ClampInput(Vector2 raw) => raw.sqrMagnitude > 1f ? raw.normalized : raw;

        /// <summary>Z-rotation (degrees) that turns an up-facing sprite toward <paramref name="direction"/>.</summary>
        public static float FacingAngle(Vector2 direction) =>
            direction.sqrMagnitude < 1e-8f ? 0f : Mathf.Atan2(direction.y, direction.x) * Mathf.Rad2Deg - 90f;

        /// <summary>World-space side offset for leaning (Q = -1 left, E = +1 right) relative to facing.</summary>
        public static Vector2 LeanOffset(float facingAngleDeg, float lean, float distance)
        {
            float rad = (facingAngleDeg + 90f) * Mathf.Deg2Rad;
            var forward = new Vector2(Mathf.Cos(rad), Mathf.Sin(rad));
            var right = new Vector2(forward.y, -forward.x);
            return right * (Mathf.Clamp(lean, -1f, 1f) * distance);
        }
    }
}
