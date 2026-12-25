using SnowTD.Core;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// Rolls blizzards at phase changes, warns ahead, ramps the storm up and down and publishes the strength to
    /// <see cref="Weather"/>.
    /// </summary>
    public sealed class WeatherController : MonoBehaviour
    {
        [SerializeField] WeatherConfig config;

        readonly System.Random _rng = new System.Random();
        float _warning = -1f, _remaining, _strength;

        public static WeatherController Instance { get; private set; }
        public bool Warned => _warning >= 0f;

        void Awake()
        {
            Instance = this;
            Weather.Set(config, 0f);
        }

        void Start()
        {
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged += OnPhase;
        }

        void OnDestroy()
        {
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged -= OnPhase;
            if (Instance == this) Instance = null;
            Weather.Reset();
        }

        void OnPhase(DayPhase phase, int day)
        {
            if (_warning >= 0f || _remaining > 0f) return;
            float chance = phase == DayPhase.Evening && day >= 2 ? config.nightChance : phase == DayPhase.Day ? config.dayChance : 0f;
            if (_rng.NextDouble() < chance) Forecast();
        }

        /// <summary>Announces a blizzard that hits after the warning (debug menu, tests, events).</summary>
        public void Forecast(float? seconds = null)
        {
            _warning = config.warningSeconds;
            _remaining = seconds ?? Mathf.Lerp(config.durationSeconds.x, config.durationSeconds.y, (float)_rng.NextDouble());
            Notifications.Post(_warning > 0f ? $"Надвигается метель — через {Mathf.RoundToInt(_warning)} с. Держитесь у огня" : "Метель!", NoticeKind.Warning);
        }

        /// <summary>Blizzard at full strength right now, no warning or ramp (debug menu, screenshots).</summary>
        public void StartNow(float seconds)
        {
            _warning = -1f;
            _remaining = seconds;
            _strength = 1f;
            Weather.Set(config, 1f);
        }

        public SnowTD.Saves.WeatherSave Capture() => new SnowTD.Saves.WeatherSave { warning = _warning, remaining = _remaining, strength = _strength };

        public void Restore(SnowTD.Saves.WeatherSave save)
        {
            _warning = save.warning;
            _remaining = save.remaining;
            _strength = Mathf.Clamp01(save.strength);
            Weather.Set(config, _strength);
        }

        void Update()
        {
            float dt = Time.deltaTime;
            if (_warning >= 0f)
            {
                _warning -= dt;
                if (_warning < 0f) Notifications.Post("Метель! Холод усилился, видимость упала", NoticeKind.Danger);
            }
            bool storming = _warning < 0f && _remaining > 0f;
            if (storming)
            {
                _remaining -= dt;
                if (_remaining <= 0f) Notifications.Post("Метель стихла", NoticeKind.Good);
            }
            _strength = Mathf.MoveTowards(_strength, storming ? 1f : 0f, dt / config.rampSeconds);
            Weather.Set(config, _strength);
        }
    }
}
