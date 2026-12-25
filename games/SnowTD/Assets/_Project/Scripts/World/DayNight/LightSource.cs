using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering.Universal;

namespace SnowTD.World
{
    /// <summary>
    /// A gameplay light (campfire, lamp post, flashlight, fire). Drives its <see cref="Light2D"/> and registers with
    /// <see cref="LightField"/> so AI and turrets can ask how lit a point is. Lamps can switch on only after dusk.
    /// </summary>
    [RequireComponent(typeof(Light2D))]
    public sealed class LightSource : MonoBehaviour
    {
        [SerializeField, Range(0f, 2f)] float gameplayStrength = 1f;
        [Tooltip("Only on during evening and night (lamp posts, floodlights).")]
        [SerializeField] bool nightOnly;
        [Tooltip("Needs a running generator nearby (lamp posts, floodlights).")]
        [SerializeField] bool requiresPower;
        [SerializeField, Min(0f)] float flicker;
        [Tooltip("How far the light counts for turrets and zombies; 0 = as far as it is drawn.")]
        [SerializeField, Min(0f)] float gameplayRadius;
        [Tooltip("Brightness at noon as a share of the night one, so a fire by day is a glow, not a white circle on the snow.")]
        [SerializeField, Range(0f, 1f)] float daylightShare = 1f;
        [Tooltip("Other lights of the same source: switched, flickered and dimmed with this one.")]
        [SerializeField] Light2D[] companions = new Light2D[0];
        [Tooltip("The part of the drawing that glows while the light is on (a bulb, a flame).")]
        [SerializeField] SpriteRenderer litSprite;

        Light2D _light;
        float _baseIntensity;
        float[] _companionIntensity;
        float _seed;
        bool _on = true;

        public bool IsOn => _on && isActiveAndEnabled;
        public float Radius => gameplayRadius > 0f ? gameplayRadius : _light != null ? _light.pointLightOuterRadius : 0f;
        public float Strength => gameplayStrength;
        /// <summary>The part of the drawing that glows while the light is on (a bulb, a flame).</summary>
        public SpriteRenderer LitSprite => litSprite;

        void Awake()
        {
            _light = GetComponent<Light2D>();
            _baseIntensity = _light.intensity;
            _companionIntensity = new float[companions.Length];
            for (int i = 0; i < companions.Length; i++) _companionIntensity[i] = companions[i].intensity;
            _seed = Random.value * 50f;
        }

        void OnEnable() => LightField.Register(this);
        void OnDisable() => LightField.Unregister(this);

        public void SetOn(bool on)
        {
            _on = on;
            _light.enabled = on;
            foreach (var companion in companions) companion.enabled = on;
            if (litSprite != null) litSprite.enabled = on;
        }

        void Update()
        {
            if (nightOnly || requiresPower)
            {
                var dn = DayNightController.Instance;
                bool want = !nightOnly || dn == null || dn.Phase == DayPhase.Evening || dn.Phase == DayPhase.Night;
                if (requiresPower) want &= SnowTD.Building.PowerGrid.IsPowered(transform.position);
                if (want != _on) SetOn(want);
            }
            // A steady light that keeps its strength by day is left alone: other code drives it (a burning pool).
            if (_on && (flicker > 0f || daylightShare < 1f))
            {
                float k = Mathf.Lerp(1f, daylightShare, DayNightController.DaylightNow)
                    * (1f - flicker + flicker * 2f * Mathf.PerlinNoise(_seed, Time.time * 6f));
                _light.intensity = _baseIntensity * k;
                for (int i = 0; i < companions.Length; i++) companions[i].intensity = _companionIntensity[i] * k;
            }
        }

        /// <summary>Contribution to a point: linear falloff to the outer radius, inside the cone for spot lights.</summary>
        public float LevelAt(Vector2 point)
        {
            if (!IsOn) return 0f;
            Vector2 to = point - (Vector2)transform.position;
            float r = Radius;
            float d = to.magnitude;
            if (d >= r) return 0f;
            float outerAngle = _light.pointLightOuterAngle;
            if (outerAngle < 359f && d > 0.01f)
            {
                Vector2 forward = transform.up;
                if (Vector2.Angle(forward, to) > outerAngle * 0.5f) return 0f;
            }
            return gameplayStrength * (1f - d / r);
        }
    }

    /// <summary>Registry answering "how lit is this point" = ambient daylight + every nearby light source.</summary>
    public static class LightField
    {
        static readonly List<LightSource> Sources = new List<LightSource>();

        public static IReadOnlyList<LightSource> All => Sources;
        public static void Register(LightSource s) { if (!Sources.Contains(s)) Sources.Add(s); }
        public static void Unregister(LightSource s) => Sources.Remove(s);

        /// <summary>0 = pitch dark, 1 = daylight or standing in a strong light.</summary>
        public static float LevelAt(Vector2 point)
        {
            float level = DayNightController.Instance != null ? DayNightController.Instance.AmbientLevel : 1f;
            for (int i = 0; i < Sources.Count && level < 1f; i++) level += Sources[i].LevelAt(point);
            return Mathf.Clamp01(level);
        }

        /// <summary>True in daylight, or at night when the point is lit above the config threshold.</summary>
        public static bool IsLit(Vector2 point)
        {
            var dn = DayNightController.Instance;
            return dn == null || LevelAt(point) >= dn.Config.litThreshold;
        }
    }
}
