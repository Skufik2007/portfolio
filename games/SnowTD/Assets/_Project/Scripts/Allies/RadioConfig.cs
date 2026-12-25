using System;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.Allies
{
    /// <summary>Radio reinforcements (spec §8.2): what can be called, for what price, for how long.</summary>
    [CreateAssetMenu(menuName = "SnowTD/Allies/Radio Config", fileName = "RadioConfig")]
    public sealed class RadioConfig : ScriptableObject
    {
        [Serializable]
        public sealed class Call
        {
            public string displayName = "Подкрепление";
            [TextArea] public string description = "";
            public ResourceAmount[] cost = Array.Empty<ResourceAmount>();
            [Tooltip("Who arrives (temporary allies). Empty for a drone call.")]
            public AllyDefinition[] members = Array.Empty<AllyDefinition>();
            public bool drone;
            [Min(5f)] public float seconds = 120f;
        }

        public Call[] calls = Array.Empty<Call>();
        [Tooltip("Seconds between radio calls.")]
        [Min(0f)] public float cooldown = 90f;
        [Tooltip("Calls allowed per day-night cycle.")]
        [Min(1)] public int callsPerNight = 2;
        [Tooltip("Squads arrive this many seconds after the call.")]
        [Min(0f)] public float arrivalDelay = 6f;
    }
}
