using System;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.Core
{
    /// <summary>Rules of one journey location: no ready base, how long to hold before leaving, what the caravan brings.</summary>
    [CreateAssetMenu(menuName = "SnowTD/Location Config", fileName = "LocationConfig")]
    public sealed class LocationConfig : ScriptableObject
    {
        public string displayName = "Лесной хутор";
        [Tooltip("Nights to survive before the road on is open. Real per-location values come with the gameplay pass.")]
        [Min(0)] public int minNightsBeforeLeave = 3;
        [Tooltip("What the squad arrives with (base storage starts with this).")]
        public ResourceAmount[] startingCargo = Array.Empty<ResourceAmount>();
        [Tooltip("Caravan load per person, weight units (see Carry.UnitWeight).")]
        [Min(1f)] public float caravanLoadPerPerson = 30f;
        [Tooltip("Hordes grow toward Seversk: night wave budget multiplier here.")]
        [Min(0.1f)] public float hordeMultiplier = 1f;
        [Tooltip("Night arena: arenaSize/2 cells on every side of the campfire (64 gives 65×65), smaller near the map edge.")]
        [Min(8)] public int arenaSize = 64;
        [Tooltip("The campfire-HQ may not be lit closer than this to the map edge: the night arena needs room around it.")]
        [Min(0)] public int campEdgeMargin = 24;
        public string nextStop = "Дорога на Северск";
    }
}
