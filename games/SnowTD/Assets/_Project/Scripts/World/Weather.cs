using System;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// Current weather for gameplay code: multipliers at 1 in calm weather, blended toward the blizzard values by
    /// <see cref="Strength"/>. Set by <see cref="WeatherController"/>.
    /// </summary>
    public static class Weather
    {
        static WeatherConfig _config;

        /// <summary>0 = calm, 1 = full blizzard.</summary>
        public static float Strength { get; private set; }
        public static bool IsBlizzard => Strength > 0.01f;

        public static float ColdMultiplier => Blend(c => c.coldMultiplier);
        public static float ZombieSightMultiplier => Blend(c => c.zombieSight);
        public static float TurretRangeMultiplier => Blend(c => c.turretRange);
        public static float FootprintFadeMultiplier => Blend(c => c.footprintFade);
        /// <summary>Opacity of the white haze right now.</summary>
        public static float Whiteout => _config == null ? 0f : _config.whiteout * Strength;

        static float Blend(Func<WeatherConfig, float> pick) => _config == null ? 1f : Mathf.Lerp(1f, pick(_config), Strength);

        public static void Set(WeatherConfig config, float strength)
        {
            _config = config;
            Strength = Mathf.Clamp01(strength);
        }

        public static void Reset() => Set(null, 0f);
    }
}
