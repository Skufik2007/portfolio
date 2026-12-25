using UnityEngine;

namespace SnowTD.Audio
{
    /// <summary>
    /// How a sound in the world is heard from the screen: full volume near the view centre, fading to silence at
    /// <c>far</c> cells, panned toward the side of the screen it comes from. No Unity 3D audio: top-down 2D reads
    /// better with a predictable falloff.
    /// </summary>
    public static class SoundMath
    {
        /// <summary>Strongest pan at the screen edge (1 would put an edge sound in one ear only).</summary>
        public const float MaxPan = 0.7f;

        /// <summary>1 within <paramref name="near"/>, eased down to 0 at <paramref name="far"/>.</summary>
        public static float Attenuation(float distance, float near, float far)
        {
            if (distance <= near) return 1f;
            if (distance >= far) return 0f;
            float t = (distance - near) / Mathf.Max(0.001f, far - near);
            return (1f - t) * (1f - t);
        }

        /// <summary>Stereo pan for a sound <paramref name="dx"/> cells right of the view centre.</summary>
        public static float Pan(float dx, float halfWidth) => Mathf.Clamp(dx / Mathf.Max(0.5f, halfWidth), -1f, 1f) * MaxPan;
    }
}
