using System;

namespace SnowTD.Combat
{
    /// <summary>
    /// Visual recoil of a held weapon: a shot kicks the value up to about 1, a stiff, slightly underdamped spring
    /// brings it back in ~0.15 s. Pure C#; the renderer scales the value into kick-back and muzzle climb.
    /// </summary>
    public struct RecoilSpring
    {
        public const float Stiffness = 900f;
        public const float Damping = 48f;
        public const float Impulse = 75f;
        public const float Max = 1.4f;
        const float StepSeconds = 0.008f;

        public float Value;
        public float Velocity;
        /// <summary>Highest value reached during the last <see cref="Step"/> (a slow frame can step past the kick's peak).</summary>
        public float Peak;

        public bool AtRest => Value == 0f && Velocity == 0f;

        public void Kick(float strength = 1f) => Velocity += Impulse * strength;

        public void Step(float dt)
        {
            Peak = Value;
            if (dt <= 0f || AtRest) return;
            int steps = Math.Max(1, (int)MathF.Ceiling(dt / StepSeconds)); // stable at low frame rates
            float h = dt / steps;
            for (int i = 0; i < steps; i++)
            {
                Velocity += (-Stiffness * Value - Damping * Velocity) * h;
                Value = Math.Min(Max, Value + Velocity * h);
                Peak = Math.Max(Peak, Value);
            }
            if (MathF.Abs(Value) < 1e-4f && MathF.Abs(Velocity) < 1e-3f) { Value = 0f; Velocity = 0f; }
        }
    }
}
