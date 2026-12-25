using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace SnowTD.World
{
    /// <summary>
    /// Paints the hour over the whole picture: glow, vignette, exposure and colour balance through a global
    /// <see cref="Volume"/>, and a low warm sun that hangs beside the view at dawn and dusk. A blizzard fades its own look
    /// in. Only a look: how lit a place is for the game stays with <see cref="DayNightController"/> and <see cref="LightField"/>.
    /// </summary>
    [DefaultExecutionOrder(100)] // after the camera has moved
    [RequireComponent(typeof(Volume))]
    public sealed class AtmosphereController : MonoBehaviour
    {
        /// <summary>Camera half-height the sun's place and reach are given for.</summary>
        const float ReferenceSize = 7.5f;
        const float VignetteSmoothness = 0.6f;

        [SerializeField] AtmosphereConfig config;
        [SerializeField] Light2D sun;

        VolumeProfile _profile;
        Bloom _bloom;
        Vignette _vignette;
        ColorAdjustments _colours;
        SplitToning _tint;
        DayNightController _clock;
        Camera _camera;
        AtmosphereLook _calm;
        float _sunInner, _sunOuter;

        public Light2D Sun => sun;

        void Awake()
        {
            // Made here rather than kept as an asset: every value comes from the config.
            _profile = ScriptableObject.CreateInstance<VolumeProfile>();
            _bloom = _profile.Add<Bloom>();
            _vignette = _profile.Add<Vignette>();
            _colours = _profile.Add<ColorAdjustments>();
            _tint = _profile.Add<SplitToning>();
            _vignette.smoothness.Override(VignetteSmoothness);
            GetComponent<Volume>().profile = _profile;
            _sunInner = sun.pointLightInnerRadius;
            _sunOuter = sun.pointLightOuterRadius;
        }

        void Start()
        {
            _clock = DayNightController.Instance;
            if (_clock != null) _clock.LightSnapped += Snap;
            Snap();
        }

        void OnDestroy()
        {
            if (_clock != null) _clock.LightSnapped -= Snap;
            foreach (var part in _profile.components) Destroy(part);
            Destroy(_profile);
        }

        void LateUpdate()
        {
            if (_clock != null) _calm = AtmosphereLook.Lerp(_calm, Hour(), _clock.BlendStep(Time.deltaTime));
            Show();
        }

        /// <summary>The hour jumped: the picture is there at once, like the light.</summary>
        void Snap()
        {
            _calm = Hour();
            Show();
        }

        AtmosphereLook Hour() =>
            _clock != null ? config.Calm(_clock.Phase, _clock.Cycle.Phase01, _clock.Config.dawnLinger) : config.day;

        void Show()
        {
            var look = _calm;
            if (Weather.Strength > 0f) look = AtmosphereLook.Lerp(look, config.Storm(DayNightController.DaylightNow), Weather.Strength);
            _bloom.threshold.Override(look.bloomThreshold);
            _bloom.intensity.Override(look.bloomIntensity);
            _bloom.scatter.Override(look.bloomScatter);
            _bloom.tint.Override(look.bloomTint);
            _vignette.color.Override(look.vignetteColor);
            _vignette.intensity.Override(look.vignetteIntensity);
            _colours.postExposure.Override(look.exposure);
            _colours.contrast.Override(look.contrast);
            _colours.saturation.Override(look.saturation);
            _tint.shadows.Override(look.shadowTint);
            _tint.highlights.Override(look.highlightTint);
            PlaceSun(look);
        }

        void PlaceSun(in AtmosphereLook look)
        {
            sun.enabled = look.sunIntensity > 0.005f;
            if (_camera == null) _camera = Camera.main;
            if (!sun.enabled || _camera == null) return;
            float zoom = _camera.orthographicSize / ReferenceSize;
            sun.transform.position = (Vector2)_camera.transform.position + look.sunOffset * zoom;
            sun.pointLightInnerRadius = _sunInner * zoom;
            sun.pointLightOuterRadius = _sunOuter * zoom;
            sun.color = look.sunColor;
            sun.intensity = look.sunIntensity;
        }
    }
}
