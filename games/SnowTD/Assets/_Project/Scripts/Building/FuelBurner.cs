using SnowTD.Economy;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>A built campfire or stove: burns wood for light (and warmth later); dark and cold once it runs out.</summary>
    [RequireComponent(typeof(Structure))]
    public sealed class FuelBurner : MonoBehaviour, IRefillable
    {
        [SerializeField] LightSource lightSource;
        [SerializeField] ResourceType fuel = ResourceType.Wood;
        [SerializeField, Min(1)] int capacity = 10;
        [SerializeField, Min(0f)] float unitsPerMinute = 1.5f;

        float _fuel;

        public bool Burning => _fuel > 0f;
        public Vector2 Position => transform.position;
        public ResourceType RefillResource => fuel;
        public int RefillCapacity => capacity;
        public int RefillCurrent => Mathf.FloorToInt(_fuel);
        public string RefillLabel => "дрова";
        public void Refill(int amount) => _fuel = Mathf.Min(capacity, _fuel + amount);

        public float Fuel => _fuel;
        public void RestoreFuel(float saved) => _fuel = Mathf.Clamp(saved, 0f, capacity);

        void Awake() => _fuel = capacity;
        void OnEnable() => Upkeep.Add(this);
        void OnDisable() => Upkeep.Remove(this);

        void Update()
        {
            if (_fuel > 0f) _fuel = Mathf.Max(0f, _fuel - unitsPerMinute / 60f * Time.deltaTime);
            if (lightSource != null && lightSource.IsOn != Burning) lightSource.SetOn(Burning);
        }
    }
}
