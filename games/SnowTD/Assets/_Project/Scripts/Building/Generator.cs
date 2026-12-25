using System.Collections.Generic;
using SnowTD.Core;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>
    /// Fuel generator: while it has fuel it powers everything within its radius (lamp posts, floodlights) and hums —
    /// a noise zombies can hear. Refuelled by the hero holding F.
    /// </summary>
    [RequireComponent(typeof(Structure))]
    public sealed class Generator : MonoBehaviour, IRefillable, SnowTD.Core.IEmpTarget
    {
        [SerializeField, Min(1f)] float powerRadius = 9f;
        [SerializeField, Min(1)] int fuelCapacity = 60;
        [Tooltip("Units of fuel burned per minute while running.")]
        [SerializeField, Min(0f)] float fuelPerMinute = 4f;
        [SerializeField, Min(0f)] float noiseRadius = 12f;
        [SerializeField, Min(0.5f)] float noiseInterval = 5f;
        [SerializeField] SpriteRenderer statusLight;

        float _fuel;
        float _noiseTimer;

        public bool Running => _fuel > 0f && isActiveAndEnabled && !IsJammed;
        public bool IsJammed => Time.time < _jammedUntil;
        public void Jam(float seconds) => _jammedUntil = Mathf.Max(_jammedUntil, Time.time + seconds);
        float _jammedUntil;
        public float PowerRadius => powerRadius;

        public Vector2 Position => transform.position;
        public ResourceType RefillResource => ResourceType.Fuel;
        public int RefillCapacity => fuelCapacity;
        public int RefillCurrent => Mathf.FloorToInt(_fuel);
        public string RefillLabel => "топливо";
        public void Refill(int amount) => _fuel = Mathf.Min(fuelCapacity, _fuel + amount);

        public float Fuel => _fuel;
        public void RestoreFuel(float saved) => _fuel = Mathf.Clamp(saved, 0f, fuelCapacity);

        void Awake() => _fuel = fuelCapacity * 0.5f;

        void OnEnable() { PowerGrid.Add(this); Upkeep.Add(this); SnowTD.Core.Emp.Add(this); }
        void OnDisable() { PowerGrid.Remove(this); Upkeep.Remove(this); SnowTD.Core.Emp.Remove(this); }

        void Update()
        {
            if (_fuel > 0f) _fuel = Mathf.Max(0f, _fuel - fuelPerMinute / 60f * Time.deltaTime);
            if (statusLight != null) statusLight.color = Running ? new Color(0.5f, 1f, 0.45f) : new Color(0.9f, 0.25f, 0.2f);
            if (!Running) return;
            _noiseTimer -= Time.deltaTime;
            if (_noiseTimer > 0f) return;
            _noiseTimer = noiseInterval;
            NoiseEvents.Emit(transform.position, noiseRadius);
        }
    }

    /// <summary>Which points have electricity: inside the radius of any running generator.</summary>
    public static class PowerGrid
    {
        static readonly List<Generator> Generators = new List<Generator>();

        public static void Add(Generator g) { if (!Generators.Contains(g)) Generators.Add(g); }
        public static void Remove(Generator g) => Generators.Remove(g);
        public static int Count => Generators.Count;

        public static bool IsPowered(Vector2 point)
        {
            foreach (var g in Generators)
                if (g.Running && ((Vector2)g.transform.position - point).sqrMagnitude <= g.PowerRadius * g.PowerRadius) return true;
            return false;
        }
    }
}
