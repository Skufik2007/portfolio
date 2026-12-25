using System.Collections.Generic;
using SnowTD.Economy;

namespace SnowTD.Core
{
    /// <summary>
    /// What the squad carries from one location to the next: who walked out and what the caravan holds. Kept across
    /// scene loads; reset when a new journey starts from the main menu. The next location reads it (stage 11).
    /// </summary>
    public static class JourneyState
    {
        public static readonly List<string> Survivors = new List<string>();
        public static readonly Dictionary<ResourceType, int> Cargo = new Dictionary<ResourceType, int>();
        public static int LocationsCleared { get; private set; }

        public static void Record(IEnumerable<string> survivors, IReadOnlyDictionary<ResourceType, int> cargo)
        {
            Survivors.Clear();
            Survivors.AddRange(survivors);
            Cargo.Clear();
            foreach (var kv in cargo) Cargo[kv.Key] = kv.Value;
            LocationsCleared++;
        }

        /// <summary>Back to a saved journey.</summary>
        public static void Restore(IEnumerable<string> survivors, IReadOnlyDictionary<ResourceType, int> cargo, int locationsCleared)
        {
            Record(survivors, cargo);
            LocationsCleared = locationsCleared;
        }

        public static void Reset()
        {
            Survivors.Clear();
            Cargo.Clear();
            LocationsCleared = 0;
        }
    }
}
