using System;
using SnowTD.Allies;
using UnityEngine;
using UnityEngine.Rendering.Universal;
using Random = UnityEngine.Random;

namespace SnowTD.World
{
    /// <summary>
    /// Signs of life in a house, only while someone is in it: the hero, an ally, or the survivor who has called for help.
    /// Smoke from the chimney by day and night; in the dark also light that falls out of the windows onto the snow. An
    /// empty house is dark and cold (<see cref="Hearth"/> holds the timing). While the hero is inside the roof is open:
    /// there is no chimney to smoke, and the room itself shows the light the windows have. A look only, without
    /// <see cref="LightSource"/>: turrets and zombies do not count it.
    /// </summary>
    public sealed class HouseLife : MonoBehaviour
    {
        /// <summary>Light falls out here.</summary>
        [Serializable]
        public struct Window
        {
            [Tooltip("On the snow, at the edge of the eave.")]
            public Vector2 at;
            [Tooltip("Degrees the light is turned by; 0 = it falls to the north.")]
            public float angle;
        }

        // The lamp is lit as it gets dark: shares of daylight between which it comes up.
        const float LampOff = 0.7f, LampFull = 0.3f;
        const float Flicker = 0.07f;
        // By day between the dark roof and the bright snow, so that it shows on both.
        static readonly Color SmokeNight = new Color(0.94f, 0.95f, 1f), SmokeDay = new Color(0.72f, 0.74f, 0.79f);
        const float SmokeOpacity = 0.9f;

        [SerializeField] Roof roof;
        [SerializeField] SurvivorRescue rescue;
        [SerializeField] Vector2 chimney;
        [SerializeField] Window[] windows = Array.Empty<Window>();
        [Header("Made when the house first comes to life")]
        [SerializeField] ParticleSystem smokePrefab;
        [SerializeField] Light2D windowPrefab;
        [Tooltip("One tile across; stretched over the house.")]
        [SerializeField] Light2D roomPrefab;

        Hearth _hearth;
        ParticleSystem _smoke;
        Light2D[] _windowLights;
        Light2D _roomLight;
        float _smokeRate, _seed;

        public RectInt House => roof.House;
        public bool SomeoneInside { get; private set; }

        public void Configure(Roof houseRoof, SurvivorRescue survivors, Vector2 chimneyTop, Window[] houseWindows,
            ParticleSystem smoke, Light2D window, Light2D room)
        {
            roof = houseRoof;
            rescue = survivors;
            chimney = chimneyTop;
            windows = houseWindows;
            smokePrefab = smoke;
            windowPrefab = window;
            roomPrefab = room;
        }

        void Update()
        {
            SomeoneInside = Occupied();
            bool wasCold = _hearth.Cold;
            _hearth.Tick(SomeoneInside, Time.deltaTime);
            if (wasCold && _hearth.Cold) return;
            if (_smoke == null) Furnish();

            float draught = _hearth.Stove * roof.Alpha;
            var emission = _smoke.emission;
            emission.enabled = draught > 0.02f;
            emission.rateOverTimeMultiplier = _smokeRate * Mathf.Lerp(0.5f, 1f, draught);
            CampfireFx.DriveSmoke(_smoke, Color.Lerp(SmokeNight, SmokeDay, DayNightController.DaylightNow), SmokeOpacity * draught);

            float lamp = _hearth.Lamp * Mathf.InverseLerp(LampOff, LampFull, DayNightController.DaylightNow)
                * (1f - Flicker + 2f * Flicker * Mathf.PerlinNoise(_seed, Time.time * 2.5f));
            foreach (var light in _windowLights) Shine(light, windowPrefab, lamp);
            Shine(_roomLight, roomPrefab, lamp * (1f - roof.Alpha));
        }

        bool Occupied()
        {
            if (roof.Open) return true;
            var allies = Ally.All;
            for (int i = 0; i < allies.Count; i++)
                if (!allies[i].IsDead && Roof.Contains(roof.House, allies[i].Position)) return true;
            return rescue != null && rescue.IsActive && Roof.Contains(roof.House, rescue.SurvivorPosition);
        }

        void Furnish()
        {
            _seed = Random.value * 50f;
            _smoke = Instantiate(smokePrefab, chimney, Quaternion.identity, transform);
            _smokeRate = _smoke.emission.rateOverTimeMultiplier;
            _windowLights = new Light2D[windows.Length];
            for (int i = 0; i < windows.Length; i++)
                _windowLights[i] = Instantiate(windowPrefab, windows[i].at, Quaternion.Euler(0f, 0f, windows[i].angle), transform);
            _roomLight = Instantiate(roomPrefab, roof.House.center, Quaternion.identity, transform);
            _roomLight.transform.localScale = new Vector3(roof.House.width, roof.House.height, 1f);
        }

        static void Shine(Light2D light, Light2D full, float share)
        {
            light.enabled = share > 0.01f;
            light.intensity = full.intensity * share;
        }
    }
}
