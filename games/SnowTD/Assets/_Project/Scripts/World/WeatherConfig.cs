using UnityEngine;

namespace SnowTD.World
{
    /// <summary>Blizzard balance (spec §6: "метель усиливает холод").</summary>
    [CreateAssetMenu(menuName = "SnowTD/World/Weather Config", fileName = "WeatherConfig")]
    public sealed class WeatherConfig : ScriptableObject
    {
        [Tooltip("Chance that a night (from the second one) brings a blizzard.")]
        [Range(0f, 1f)] public float nightChance = 0.4f;
        [Tooltip("Chance of a daytime blizzard at the start of each day phase.")]
        [Range(0f, 1f)] public float dayChance = 0.1f;
        public Vector2 durationSeconds = new Vector2(80f, 150f);
        [Tooltip("Blizzard warning before it hits.")]
        [Min(0f)] public float warningSeconds = 15f;
        [Tooltip("Strength ramps up and down over this many seconds.")]
        [Min(0.1f)] public float rampSeconds = 8f;

        [Header("At full strength")]
        [Min(1f)] public float coldMultiplier = 2.5f;
        [Range(0.1f, 1f)] public float zombieSight = 0.6f;
        [Range(0.1f, 1f)] public float turretRange = 0.8f;
        [Min(1f)] public float footprintFade = 5f;
        [Range(0f, 1f)] public float whiteout = 0.35f;
    }
}
