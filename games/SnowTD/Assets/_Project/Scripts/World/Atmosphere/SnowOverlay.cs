using System.Collections.Generic;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// The snow in front of the camera, over people and roofs. In fine weather small flakes sink and wander, now fewer,
    /// now more; in a blizzard there is a haze and three sheets of driven snow, as strong as <see cref="Weather"/> says.
    /// The snow takes the light of the place (white by day, dark at night but for the fires), keeps its place in the world
    /// while the camera moves, and does not fall into a house whose roof is open.
    /// </summary>
    [DefaultExecutionOrder(100)] // after the camera has moved
    public sealed class SnowOverlay : MonoBehaviour
    {
        /// <summary>Camera half-height the flake sizes are given for; zoomed out they grow along.</summary>
        const float ReferenceSize = 7.5f;
        /// <summary>The sheets reach a little past the view.</summary>
        const float Overscan = 1.15f;
        /// <summary>Views per second.</summary>
        static readonly Vector2 StormWind = new Vector2(-0.35f, -0.225f), CalmWind = new Vector2(0.008f, -0.075f);
        static readonly Color NightHaze = new Color(0.27f, 0.35f, 0.50f), DayHaze = new Color(0.92f, 0.95f, 1f);
        // Pale flakes of fine weather are unlit: darker than day snow, or it would hide them, and faint at night.
        static readonly Color PaleNight = new Color(0.62f, 0.72f, 0.92f, 0.16f), PaleDay = new Color(0.56f, 0.65f, 0.82f, 0.55f);

        [SerializeField] Sprite hazeSprite;
        [SerializeField] Material unlit;
        [Tooltip("Soft dot that takes the light of the place.")]
        [SerializeField] Material litSnow;
        [Tooltip("Soft dot that does not: pale streaks that show in the dark and against white snow.")]
        [SerializeField] Material paleSnow;
        [SerializeField, Min(1)] int nearFlakes = 260;
        [SerializeField, Min(1)] int farFlakes = 280;
        [SerializeField, Min(1)] int paleFlakes = 140;
        [Tooltip("Flakes of fine weather, lit and pale.")]
        [SerializeField, Min(1)] int calmFlakes = 110;
        [SerializeField, Min(1)] int calmPaleFlakes = 90;

        readonly List<Roof> _open = new List<Roof>();
        SpriteRenderer _haze;
        Sheet[] _storm, _calm;
        Sheet _calmPale;
        Camera _camera;
        Vector2 _lastCentre;
        bool _tracking;

        /// <summary>Flakes of a blizzard in the picture.</summary>
        public int FlakesDrawn => Count(_storm);
        /// <summary>Flakes of fine weather in the picture.</summary>
        public int CalmFlakesDrawn => Count(_calm);
        public Color HazeColor => _haze.enabled ? _haze.color : Color.clear;

        static int Count(Sheet[] sheets)
        {
            int sum = 0;
            foreach (var sheet in sheets) sum += sheet.Drawn;
            return sum;
        }

        void Awake()
        {
            _haze = new GameObject("Haze").AddComponent<SpriteRenderer>();
            _haze.transform.SetParent(transform, false);
            _haze.sprite = hazeSprite;
            _haze.sharedMaterial = unlit;
            _haze.sortingOrder = SortingOrders.StormHaze;
            _haze.enabled = false;

            var rng = new System.Random(11);
            _storm = new[]
            {
                new Sheet(transform, "PaleSnow", paleSnow, SortingOrders.StormFar, paleFlakes, rng, 0.10f, 0.30f, new Vector2(1.9f, 0.36f), StormWind, 0.4f, 0.8f, 0f, new Color(0.62f, 0.72f, 0.92f, 0.34f)),
                new Sheet(transform, "FarSnow", litSnow, SortingOrders.StormFar, farFlakes, rng, 0.10f, 0.30f, new Vector2(1.9f, 0.36f), StormWind, 0.4f, 0.8f, 0f, new Color(1f, 1f, 1f, 0.75f)),
                new Sheet(transform, "NearSnow", litSnow, SortingOrders.StormNear, nearFlakes, rng, 0.35f, 0.85f, new Vector2(0.95f, 0.17f), StormWind, 0.8f, 1.6f, 0f, new Color(1f, 1f, 1f, 0.95f)),
            };
            _calmPale = new Sheet(transform, "LightPaleSnow", paleSnow, SortingOrders.StormFar, calmPaleFlakes, rng, 0.08f, 0.16f, Vector2.one, CalmWind, 0.6f, 1.2f, 0.25f, PaleDay);
            _calm = new[]
            {
                _calmPale,
                new Sheet(transform, "LightSnow", litSnow, SortingOrders.StormFar, calmFlakes, rng, 0.09f, 0.19f, Vector2.one, CalmWind, 0.7f, 1.4f, 0.25f, new Color(1f, 1f, 1f, 0.9f)),
            };
        }

        void LateUpdate()
        {
            if (_camera == null) _camera = Camera.main;
            if (_camera == null) { Hide(); return; }

            float height = _camera.orthographicSize * 2f;
            var view = new View
            {
                Centre = _camera.transform.position, Box = new Vector2(height * _camera.aspect, height) * Overscan,
                Dt = Time.deltaTime, Zoom = _camera.orthographicSize / ReferenceSize,
            };
            if (_tracking) view.Carried = (view.Centre - _lastCentre) / view.Box;
            _lastCentre = view.Centre;
            _tracking = true;
            _open.Clear();
            var roofs = Roof.All;
            for (int i = 0; i < roofs.Count; i++) if (roofs[i].Alpha < 1f) _open.Add(roofs[i]);

            float storm = Weather.Strength;
            if (storm > 0.01f)
            {
                DrawHaze(view);
                foreach (var sheet in _storm) sheet.Draw(view, _open, storm, storm);
            }
            else HideStorm();

            _calmPale.Color = Color.Lerp(PaleNight, PaleDay, Mathf.Sqrt(DayNightController.DaylightNow));
            float light = LightSnow(Time.time, storm);
            foreach (var sheet in _calm) sheet.Draw(view, _open, light, 1f - storm);
        }

        /// <summary>Share of the light snow that is in the air: it comes and goes within a minute or so and gives way to a blizzard.</summary>
        public static float LightSnow(float time, float storm) =>
            Mathf.Lerp(0.35f, 1f, Mathf.InverseLerp(0.25f, 0.75f, Mathf.PerlinNoise(time / 40f, 0.5f))) * (1f - storm);

        void DrawHaze(in View view)
        {
            // Unlit, so it has to follow the hour itself; the eye sees the root of the light.
            var haze = Color.Lerp(NightHaze, DayHaze, Mathf.Sqrt(DayNightController.DaylightNow));
            haze.a = Weather.Whiteout;
            _haze.enabled = true;
            _haze.color = haze;
            _haze.transform.position = view.Centre;
            Vector2 native = hazeSprite.bounds.size;
            _haze.transform.localScale = new Vector3(view.Box.x / native.x, view.Box.y / native.y, 1f);
        }

        void Hide()
        {
            _tracking = false;
            HideStorm();
            foreach (var sheet in _calm) sheet.Clear();
        }

        void HideStorm()
        {
            _haze.enabled = false;
            foreach (var sheet in _storm) sheet.Clear();
        }

        /// <summary>What the camera shows this frame.</summary>
        struct View
        {
            public Vector2 Centre, Box;
            /// <summary>How far the camera has moved since the last frame, in boxes.</summary>
            public Vector2 Carried;
            public float Dt, Zoom;
        }

        /// <summary>Flakes of one depth. The particle system only holds and draws them: it emits and moves nothing itself.</summary>
        sealed class Sheet
        {
            const float Forever = 1000f;
            static readonly Vector2 Middle = new Vector2(0.5f, 0.5f);

            readonly ParticleSystem _system;
            readonly ParticleSystemRenderer _renderer;
            readonly ParticleSystem.Particle[] _flakes;
            readonly Vector2[] _place; // in the box round the view, 0..1
            readonly Vector2[] _size;
            readonly float[] _speed;
            readonly Vector2 _wind;
            readonly float _wander;
            float _time;

            public Color Color { get; set; }
            public int Drawn { get; private set; }

            /// <summary><paramref name="wander"/>: tiles a flake drifts from side to side on its way down.</summary>
            public Sheet(Transform parent, string name, Material material, int order, int count, System.Random rng,
                float minSize, float maxSize, Vector2 stretch, Vector2 wind, float minSpeed, float maxSpeed, float wander, Color color)
            {
                var go = new GameObject(name);
                go.transform.SetParent(parent, false);
                _system = go.AddComponent<ParticleSystem>();
                _system.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
                var main = _system.main;
                main.playOnAwake = false;
                main.simulationSpace = ParticleSystemSimulationSpace.World;
                main.cullingMode = ParticleSystemCullingMode.AlwaysSimulate;
                main.maxParticles = count;
                main.startSize3D = true;
                var emission = _system.emission;
                emission.enabled = false;
                var shape = _system.shape;
                shape.enabled = false;
                _renderer = go.GetComponent<ParticleSystemRenderer>();
                _renderer.sharedMaterial = material;
                _renderer.sortingOrder = order;
                _renderer.enabled = false;

                Color = color;
                _wind = wind;
                _wander = wander;
                _flakes = new ParticleSystem.Particle[count];
                _place = new Vector2[count];
                _size = new Vector2[count];
                _speed = new float[count];
                for (int i = 0; i < count; i++)
                {
                    _place[i] = new Vector2((float)rng.NextDouble(), (float)rng.NextDouble());
                    _size[i] = stretch * Mathf.Lerp(minSize, maxSize, (float)rng.NextDouble());
                    _speed[i] = Mathf.Lerp(minSpeed, maxSpeed, (float)rng.NextDouble());
                }
            }

            /// <summary>Draws a <paramref name="share"/> of the flakes, each as opaque as <paramref name="strength"/> says.</summary>
            public void Draw(in View view, List<Roof> openRoofs, float share, float strength)
            {
                float wanted = _flakes.Length * share;
                Drawn = Mathf.CeilToInt(wanted);
                if (Drawn == 0) { Clear(); return; }
                if (!_renderer.enabled) { _renderer.enabled = true; _system.Play(); }
                _time += view.Dt;
                float angle = Mathf.Atan2(_wind.y * view.Box.y, _wind.x * view.Box.x) * Mathf.Rad2Deg;
                for (int i = 0; i < Drawn; i++)
                {
                    Vector2 at = _place[i] + _wind * (_speed[i] * view.Dt) - view.Carried;
                    _place[i] = at = new Vector2(Mathf.Repeat(at.x, 1f), Mathf.Repeat(at.y, 1f));
                    Vector2 world = view.Centre + (at - Middle) * view.Box;
                    if (_wander > 0f) world.x += Mathf.Sin(_time * _speed[i] * 1.4f + i) * _wander;
                    var color = Color;
                    // The last one fades in and out, so a change of the share does not blink.
                    color.a *= strength * Mathf.Clamp01(wanted - i) * Sky(openRoofs, world);
                    ref var flake = ref _flakes[i];
                    flake.position = world;
                    flake.startSize3D = new Vector3(_size[i].x * view.Zoom, _size[i].y * view.Zoom, 1f);
                    flake.rotation = -angle; // particles turn clockwise
                    flake.startColor = color;
                    flake.startLifetime = Forever;
                    flake.remainingLifetime = Forever;
                }
                _system.SetParticles(_flakes, Drawn);
            }

            /// <summary>1 under the open sky and over a closed roof, 0 in a room that shows because its roof is open.</summary>
            static float Sky(List<Roof> openRoofs, Vector2 at)
            {
                foreach (var roof in openRoofs) if (Roof.Contains(roof.House, at)) return roof.Alpha;
                return 1f;
            }

            public void Clear()
            {
                Drawn = 0;
                if (!_renderer.enabled) return;
                _system.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
                _renderer.enabled = false;
            }
        }
    }
}
