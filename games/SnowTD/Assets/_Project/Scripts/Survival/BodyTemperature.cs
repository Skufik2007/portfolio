using UnityEngine;

namespace SnowTD.Survival
{
    public enum ColdStage { Warm, Chilled, Frostbitten }

    /// <summary>
    /// Body temperature: falls away from heat (faster at night and in a blizzard, slower in warm clothes), rises next
    /// to a fire or heater up to normal. Pure logic, ticked by <see cref="SurvivalState"/>.
    /// </summary>
    public sealed class BodyTemperature
    {
        readonly SurvivalConfig _c;

        public float Celsius { get; private set; }

        public BodyTemperature(SurvivalConfig config)
        {
            _c = config;
            Celsius = config.normalTemperature;
        }

        public ColdStage Stage => Celsius < _c.frostbiteTemperature ? ColdStage.Frostbitten
            : Celsius < _c.chillTemperature ? ColdStage.Chilled : ColdStage.Warm;

        /// <param name="heat01">Warmth from nearby heat sources (0 = none, 1 = right at the fire).</param>
        /// <param name="coldMultiplier">Weather (blizzard) multiplier on cooling.</param>
        public void Tick(float dt, float heat01, bool night, float coldMultiplier)
        {
            if (heat01 > 0.01f)
            {
                if (Celsius < _c.normalTemperature) Celsius = Mathf.Min(_c.normalTemperature, Celsius + _c.warming * heat01 * dt);
                return;
            }
            float cooling = (night ? _c.coolingNight : _c.coolingDay) * coldMultiplier * (1f - _c.clothingInsulation);
            Celsius = Mathf.Max(_c.minTemperature, Celsius - cooling * dt);
        }

        /// <summary>A sudden chill (falling through ice).</summary>
        public void Shock(float degrees) => Celsius = Mathf.Max(_c.minTemperature, Celsius - degrees);

        public void Set(float celsius) => Celsius = Mathf.Clamp(celsius, _c.minTemperature, _c.normalTemperature);
    }
}
