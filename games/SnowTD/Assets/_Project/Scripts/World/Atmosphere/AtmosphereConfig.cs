using UnityEngine;

namespace SnowTD.World
{
    /// <summary>The looks of the day and of a blizzard, and how they follow one another.</summary>
    [CreateAssetMenu(menuName = "SnowTD/World/Atmosphere Config", fileName = "AtmosphereConfig")]
    public sealed class AtmosphereConfig : ScriptableObject
    {
        [Tooltip("Low warm sun on the left; stays into the first part of the day.")]
        public AtmosphereLook dawn = new AtmosphereLook
        {
            bloomThreshold = 0.95f, bloomIntensity = 0.35f, bloomScatter = 0.75f, bloomTint = Color.white,
            vignetteColor = new Color(0.10f, 0.12f, 0.24f), vignetteIntensity = 0.26f,
            exposure = 0f, contrast = 9f, saturation = 12f,
            shadowTint = new Color(0.42f, 0.47f, 0.62f), highlightTint = new Color(0.58f, 0.52f, 0.44f),
            sunColor = new Color(1f, 0.72f, 0.38f), sunIntensity = 0.78f, sunOffset = new Vector2(-13f, 9f),
        };

        public AtmosphereLook day = new AtmosphereLook
        {
            bloomThreshold = 1.2f, bloomIntensity = 0.3f, bloomScatter = 0.7f, bloomTint = new Color(1f, 0.9f, 0.78f),
            vignetteColor = new Color(0.10f, 0.13f, 0.22f), vignetteIntensity = 0.14f,
            exposure = 0f, contrast = 4f, saturation = 5f,
            shadowTint = new Color(0.47f, 0.49f, 0.54f), highlightTint = new Color(0.52f, 0.505f, 0.48f),
        };

        [Tooltip("Sunset on the right, redder than the dawn.")]
        public AtmosphereLook dusk = new AtmosphereLook
        {
            bloomThreshold = 1f, bloomIntensity = 0.45f, bloomScatter = 0.75f, bloomTint = new Color(1f, 0.82f, 0.62f),
            vignetteColor = new Color(0.12f, 0.08f, 0.16f), vignetteIntensity = 0.26f,
            exposure = 0.1f, contrast = 8f, saturation = 8f,
            shadowTint = new Color(0.46f, 0.45f, 0.60f), highlightTint = new Color(0.58f, 0.51f, 0.44f),
            sunColor = new Color(1f, 0.5f, 0.24f), sunIntensity = 0.55f, sunOffset = new Vector2(13f, 7f),
        };

        [Tooltip("Dark blue, only fires and lamps glow.")]
        public AtmosphereLook night = new AtmosphereLook
        {
            bloomThreshold = 1f, bloomIntensity = 0.65f, bloomScatter = 0.72f, bloomTint = new Color(1f, 0.76f, 0.52f),
            vignetteColor = new Color(0.03f, 0.05f, 0.12f), vignetteIntensity = 0.24f,
            exposure = 0.42f, contrast = 6f, saturation = 4f,
            shadowTint = new Color(0.44f, 0.48f, 0.60f), highlightTint = new Color(0.56f, 0.51f, 0.45f),
        };

        [Header("Blizzard (no sun)")]
        public AtmosphereLook stormDay = new AtmosphereLook
        {
            bloomThreshold = 1.1f, bloomIntensity = 0.4f, bloomScatter = 0.8f, bloomTint = new Color(1f, 0.88f, 0.76f),
            vignetteColor = new Color(0.40f, 0.47f, 0.60f), vignetteIntensity = 0.30f,
            exposure = -0.08f, contrast = -3f, saturation = -12f,
            shadowTint = new Color(0.47f, 0.50f, 0.56f), highlightTint = new Color(0.50f, 0.50f, 0.52f),
        };

        public AtmosphereLook stormNight = new AtmosphereLook
        {
            bloomThreshold = 1f, bloomIntensity = 0.75f, bloomScatter = 0.78f, bloomTint = new Color(1f, 0.76f, 0.52f),
            vignetteColor = new Color(0.04f, 0.06f, 0.14f), vignetteIntensity = 0.28f,
            exposure = 0.42f, contrast = 7f, saturation = 2f,
            shadowTint = new Color(0.44f, 0.48f, 0.60f), highlightTint = new Color(0.56f, 0.51f, 0.45f),
        };

        /// <summary>The look of a calm hour. <paramref name="dawnLinger"/> is the share of the day the morning light still fades over.</summary>
        public AtmosphereLook Calm(DayPhase phase, float phase01, float dawnLinger)
        {
            switch (phase)
            {
                case DayPhase.Morning:
                    return dawn;
                case DayPhase.Day:
                    if (phase01 < dawnLinger) return AtmosphereLook.Lerp(dawn, day, phase01 / dawnLinger);
                    return AtmosphereLook.Lerp(day, dusk, Mathf.InverseLerp(DayNightConfig.LateAfternoon, 1f, phase01));
                case DayPhase.Evening:
                    return AtmosphereLook.Lerp(dusk, night, phase01);
                default:
                    return night;
            }
        }

        /// <summary>The look of a full blizzard, from the darkest hour (0) to noon (1).</summary>
        public AtmosphereLook Storm(float daylight) => AtmosphereLook.Lerp(stormNight, stormDay, daylight);
    }
}
