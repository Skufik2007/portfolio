using System;
using UnityEngine;

namespace SnowTD.Core
{
    /// <summary>Global bus for sounds that AI can hear (shots, explosions, generators). Radius is in tiles.</summary>
    public static class NoiseEvents
    {
        public static event Action<Vector2, float> Emitted;

        public static void Emit(Vector2 position, float radius)
        {
            if (radius > 0f) Emitted?.Invoke(position, radius);
        }
    }
}
