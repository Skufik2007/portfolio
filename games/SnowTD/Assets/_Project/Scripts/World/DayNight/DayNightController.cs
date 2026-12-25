using System;
using UnityEngine;
using UnityEngine.Rendering.Universal;

namespace SnowTD.World
{
    /// <summary>
    /// Runs the location clock (<see cref="DayCycle"/>) and paints it with the global 2D light: dawn → day → dusk → a
    /// dark blue night where only lit areas read clearly. Other systems read <see cref="Phase"/>, <see cref="IsNight"/>
    /// and <see cref="AmbientLevel"/>, or subscribe to <see cref="PhaseChanged"/>.
    /// </summary>
    public sealed class DayNightController : MonoBehaviour
    {
        [SerializeField] DayNightConfig config;
        [SerializeField] Light2D globalLight;

        DayCycle _cycle;
        Color _color;
        float _intensity;

        public static DayNightController Instance { get; private set; }
        public DayNightConfig Config => config;
        public DayCycle Cycle => _cycle;
        public DayPhase Phase => _cycle.Phase;
        public int Day => _cycle.Day;
        public bool IsNight => _cycle.Phase == DayPhase.Night;
        /// <summary>Daylight on the ground, 0 (moonless) .. 1 (noon).</summary>
        public float AmbientLevel => config.dayIntensity > 0f ? Mathf.Clamp01(_intensity / config.dayIntensity) : 1f;
        /// <summary>How much daylight the eye sees, 0 (darkest hour) .. 1 (noon). Looks only; gameplay uses <see cref="AmbientLevel"/>.</summary>
        public float Daylight => Mathf.InverseLerp(config.nightIntensity, config.dayIntensity, _intensity);
        /// <summary><see cref="Daylight"/> of the running clock; noon without one.</summary>
        public static float DaylightNow => Instance != null ? Instance.Daylight : 1f;

        /// <summary>Clock stopped (a journey location waiting for its camp). The light keeps blending.</summary>
        public bool Paused { get; set; }

        public event Action<DayPhase, int> PhaseChanged;
        public event Action LocationCompleted;
        /// <summary>The light jumped (a skipped phase, a load) instead of blending over.</summary>
        public event Action LightSnapped;

        void Awake()
        {
            Instance = this;
            _cycle = new DayCycle(config.Timings);
            _cycle.PhaseChanged += (p, d) => PhaseChanged?.Invoke(p, d);
            _cycle.Completed += () => LocationCompleted?.Invoke();
            Target(out _color, out _intensity);
            Apply();
        }

        void OnDestroy() { if (Instance == this) Instance = null; }

        void Update()
        {
            if (!Paused) _cycle.Tick(Time.deltaTime);
            Target(out var c, out var i);
            float k = BlendStep(Time.deltaTime);
            _color = Color.Lerp(_color, c, k);
            _intensity = Mathf.Lerp(_intensity, i, k);
            Apply();
        }

        /// <summary>Share of the way to the new light covered in <paramref name="dt"/> seconds.</summary>
        public float BlendStep(float dt) => 1f - Mathf.Exp(-dt * 4f / config.lightBlendSeconds);

        /// <summary>Skips to the next phase (debug menu, tests). The light snaps so the new phase reads at once.</summary>
        public void SkipPhase()
        {
            _cycle.Skip();
            Snap();
        }

        /// <summary>Back to a saved morning; the light is there at once.</summary>
        public void Restore(int day, float elapsed)
        {
            _cycle.RestoreMorning(day, elapsed);
            Snap();
        }

        void Snap()
        {
            Target(out _color, out _intensity);
            Apply();
            LightSnapped?.Invoke();
        }

        void Target(out Color color, out float intensity) => config.LightAt(_cycle.Phase, _cycle.Phase01, out color, out intensity);

        void Apply()
        {
            if (globalLight == null) return;
            globalLight.color = _color;
            globalLight.intensity = _intensity;
        }
    }
}
