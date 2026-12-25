using UnityEngine;

namespace SnowTD.World
{
    [CreateAssetMenu(menuName = "SnowTD/World/Day Night Config", fileName = "DayNightConfig")]
    public sealed class DayNightConfig : ScriptableObject
    {
        /// <summary>Share of the day from which the light leans toward sunset.</summary>
        public const float LateAfternoon = 0.75f;

        [Header("Durations (seconds)")]
        [Min(0f)] public float morningSeconds = 10f;
        [Min(1f)] public float daySeconds = 360f;
        [Tooltip("Dusk: the 'dark in N seconds' warning window before the night.")]
        [Min(0f)] public float eveningSeconds = 60f;
        [Min(1f)] public float nightSeconds = 300f;
        [Tooltip("0 = endless: the location is left by its own rules, not by the clock.")]
        [Min(0)] public int daysPerLocation = 3;

        [Header("Global light")]
        public Color dayColor = new Color(1f, 1f, 1f);
        [Min(0f)] public float dayIntensity = 1f;
        public Color duskColor = new Color(1f, 0.72f, 0.55f);
        [Min(0f)] public float duskIntensity = 0.55f;
        public Color nightColor = new Color(0.5f, 0.62f, 0.9f);
        [Tooltip("Moonlight: low enough that only lit areas read clearly.")]
        [Min(0f)] public float nightIntensity = 0.12f;
        public Color dawnColor = new Color(0.90f, 0.90f, 1f);
        [Min(0f)] public float dawnIntensity = 0.68f;
        [Tooltip("Share of the day over which the low morning light still fades into full daylight.")]
        [Range(0f, 0.5f)] public float dawnLinger = 0.18f;
        [Tooltip("Seconds over which the light blends into a new phase.")]
        [Min(0.1f)] public float lightBlendSeconds = 20f;

        [Header("Night horde")]
        [Min(1f)] public float zombieNightSpeed = 1.15f;
        [Min(1f)] public float zombieNightHearing = 1.3f;
        [Tooltip("Zombie sight range multiplier on an unlit target at night (lit targets are seen normally).")]
        [Range(0.1f, 1f)] public float zombieDarkSight = 0.55f;

        [Header("Darkness and visibility")]
        [Tooltip("Light level at or above which a point counts as lit (0..1).")]
        [Range(0f, 1f)] public float litThreshold = 0.35f;
        [Tooltip("Turret range multiplier against unlit targets at night.")]
        [Range(0.1f, 1f)] public float turretDarkRange = 0.5f;

        /// <summary>The global light at a moment of the clock.</summary>
        public void LightAt(DayPhase phase, float phase01, out Color color, out float intensity)
        {
            switch (phase)
            {
                case DayPhase.Morning:
                    color = dawnColor; intensity = dawnIntensity; break;
                case DayPhase.Day:
                    if (phase01 < dawnLinger)
                    {
                        float m = phase01 / dawnLinger;
                        color = Color.Lerp(dawnColor, dayColor, m);
                        intensity = Mathf.Lerp(dawnIntensity, dayIntensity, m);
                        break;
                    }
                    // Late afternoon starts to warm up toward dusk.
                    float t = Mathf.InverseLerp(LateAfternoon, 1f, phase01);
                    color = Color.Lerp(dayColor, duskColor, t * 0.5f);
                    intensity = Mathf.Lerp(dayIntensity, duskIntensity, t * 0.4f);
                    break;
                case DayPhase.Evening:
                    color = Color.Lerp(duskColor, nightColor, phase01);
                    intensity = Mathf.Lerp(duskIntensity, nightIntensity, phase01 * phase01);
                    break;
                default:
                    color = nightColor; intensity = nightIntensity; break;
            }
        }

        public DayCycleTimings Timings => new DayCycleTimings(morningSeconds, daySeconds, eveningSeconds, nightSeconds, daysPerLocation);
    }
}
