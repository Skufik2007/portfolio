using UnityEngine;
using UnityEngine.Rendering.Universal;

namespace SnowTD.World
{
    /// <summary>
    /// The living part of a campfire: a flame that licks and leans with the wind, sparks, smoke, and the glow of its light
    /// in the air, thicker in a blizzard. All of it lasts as long as the <see cref="LightSource"/> on the same object is on.
    /// </summary>
    [RequireComponent(typeof(LightSource))]
    public sealed class CampfireFx : MonoBehaviour
    {
        // How the wind bends what rises from the fire, tiles per second squared.
        static readonly Vector2 SparksCalm = new Vector2(0.28f, 0f), SparksStorm = new Vector2(-1.2f, -0.25f);
        static readonly Vector2 SmokeCalm = new Vector2(0.11f, 0f), SmokeStorm = new Vector2(-0.55f, -0.05f);
        // Lit by the place, so pale smoke shows at night; against day snow it has to be darker than the snow.
        static readonly Color SmokeNight = new Color(0.92f, 0.93f, 0.97f), SmokeDay = new Color(0.52f, 0.54f, 0.59f);
        const float AirCalm = 0.10f, AirStorm = 0.22f;
        const float StormLean = 24f;

        [SerializeField] SpriteRenderer flame;
        [Tooltip("The flame grows and leans from here.")]
        [SerializeField] Transform flameFoot;
        [SerializeField] ParticleSystem sparks;
        [SerializeField] ParticleSystem smoke;
        [Tooltip("The small bright light in the fire; its glow in the air is twice that of the main light.")]
        [SerializeField] Light2D heart;
        [SerializeField, Range(0f, 1f)] float smokeOpacity = 0.3f;

        LightSource _source;
        Light2D _light;
        float _seed;

        public SpriteRenderer Flame => flame;
        public ParticleSystem Sparks => sparks;
        public ParticleSystem Smoke => smoke;

        void Awake()
        {
            _source = GetComponent<LightSource>();
            _light = GetComponent<Light2D>();
            _seed = Random.value * 50f;
        }

        void Update()
        {
            bool burning = _source.IsOn;
            Feed(sparks, burning);
            Feed(smoke, burning);
            if (!burning) return;

            float storm = Weather.Strength;
            float lick = Mathf.PerlinNoise(_seed, Time.time * 7f) * 2f - 1f;
            float sway = Mathf.PerlinNoise(_seed + 9f, Time.time * 2.5f) * 2f - 1f;
            flameFoot.localScale = new Vector3(1f - lick * 0.07f, 1f + lick * 0.16f, 1f);
            flameFoot.localRotation = Quaternion.Euler(0f, 0f, sway * 6f + storm * StormLean);

            float air = Mathf.Lerp(AirCalm, AirStorm, storm);
            _light.volumeIntensity = air * 0.5f;
            heart.volumeIntensity = air;

            Push(sparks, Vector2.Lerp(SparksCalm, SparksStorm, storm));
            DriveSmoke(smoke, Color.Lerp(SmokeNight, SmokeDay, DayNightController.DaylightNow), smokeOpacity);
        }

        /// <summary>Bends smoke with the wind of now and paints its new puffs; chimneys and breath use it too.</summary>
        public static void DriveSmoke(ParticleSystem smoke, Color puff, float opacity)
        {
            Push(smoke, Vector2.Lerp(SmokeCalm, SmokeStorm, Weather.Strength));
            puff.a = opacity;
            var main = smoke.main;
            main.startColor = puff;
        }

        static void Feed(ParticleSystem system, bool on)
        {
            var emission = system.emission;
            if (emission.enabled != on) emission.enabled = on;
        }

        static void Push(ParticleSystem system, Vector2 wind)
        {
            var force = system.forceOverLifetime;
            force.x = wind.x;
            force.y = wind.y;
        }
    }
}
