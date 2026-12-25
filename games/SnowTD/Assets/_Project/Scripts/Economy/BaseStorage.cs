using System;
using UnityEngine;

namespace SnowTD.Economy
{
    /// <summary>The base's shared stockpile in the scene: building, turret ammo, repairs and crafting all draw from it.</summary>
    public sealed class BaseStorage : MonoBehaviour
    {
        [SerializeField] ResourceAmount[] startingStock = Array.Empty<ResourceAmount>();

        public static BaseStorage Instance { get; private set; }
        public ResourceBank Bank { get; } = new ResourceBank();

        void Awake()
        {
            Instance = this;
            foreach (var r in startingStock) Bank.Add(r.type, r.amount);
        }

        void OnDestroy() { if (Instance == this) Instance = null; }
    }
}
