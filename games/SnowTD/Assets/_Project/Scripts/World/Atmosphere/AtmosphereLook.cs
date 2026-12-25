using System;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>One moment's look of the whole picture: glow, vignette, exposure, colour balance and the low sun.</summary>
    [Serializable]
    public struct AtmosphereLook
    {
        [Header("Glow")]
        [Tooltip("Brightness from which things start to glow; day snow is about 0.9, so by day it stays above 1.")]
        [Min(0f)] public float bloomThreshold;
        [Min(0f)] public float bloomIntensity;
        [Range(0f, 1f)] public float bloomScatter;
        public Color bloomTint;

        [Header("Vignette")]
        public Color vignetteColor;
        [Range(0f, 1f)] public float vignetteIntensity;

        [Header("Colour")]
        [Tooltip("Exposure in stops.")]
        public float exposure;
        [Range(-100f, 100f)] public float contrast;
        [Range(-100f, 100f)] public float saturation;
        [Tooltip("Tint of the dark half of the picture (grey = none).")]
        public Color shadowTint;
        [Tooltip("Tint of the bright half of the picture (grey = none).")]
        public Color highlightTint;

        [Header("Low sun")]
        public Color sunColor;
        [Min(0f)] public float sunIntensity;
        [Tooltip("Where it hangs from the centre of the view, tiles at the default zoom.")]
        public Vector2 sunOffset;

        public static AtmosphereLook Lerp(in AtmosphereLook a, in AtmosphereLook b, float t)
        {
            t = Mathf.Clamp01(t);
            // Only a sun that shines has a place and a colour: one that sets or rises keeps to its own side of the sky.
            float from = a.sunIntensity * (1f - t), to = b.sunIntensity * t;
            float side = from + to > 0f ? to / (from + to) : t;
            return new AtmosphereLook
            {
                bloomThreshold = Mathf.Lerp(a.bloomThreshold, b.bloomThreshold, t),
                bloomIntensity = Mathf.Lerp(a.bloomIntensity, b.bloomIntensity, t),
                bloomScatter = Mathf.Lerp(a.bloomScatter, b.bloomScatter, t),
                bloomTint = Color.Lerp(a.bloomTint, b.bloomTint, t),
                vignetteColor = Color.Lerp(a.vignetteColor, b.vignetteColor, t),
                vignetteIntensity = Mathf.Lerp(a.vignetteIntensity, b.vignetteIntensity, t),
                exposure = Mathf.Lerp(a.exposure, b.exposure, t),
                contrast = Mathf.Lerp(a.contrast, b.contrast, t),
                saturation = Mathf.Lerp(a.saturation, b.saturation, t),
                shadowTint = Color.Lerp(a.shadowTint, b.shadowTint, t),
                highlightTint = Color.Lerp(a.highlightTint, b.highlightTint, t),
                sunIntensity = from + to,
                sunColor = Color.Lerp(a.sunColor, b.sunColor, side),
                sunOffset = Vector2.Lerp(a.sunOffset, b.sunOffset, side),
            };
        }
    }
}
