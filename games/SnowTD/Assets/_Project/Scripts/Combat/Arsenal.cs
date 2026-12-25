using System;
using System.Collections.Generic;

namespace SnowTD.Combat
{
    /// <summary>
    /// Spare guns the squad carries on the journey: finds the hero has no slot for, weapons handed back by allies.
    /// From here any gun can go to the hero or to an ally (squad panel). Also remembers what the hero carried out of
    /// the last location. Reset when a new journey starts from the main menu.
    /// </summary>
    public static class Arsenal
    {
        static readonly List<WeaponDefinition> Stored = new List<WeaponDefinition>();

        public static IReadOnlyList<WeaponDefinition> Weapons => Stored;

        /// <summary>The hero's guns when the squad left the last location; null at the start of a journey.</summary>
        public static List<WeaponDefinition> HeroCarried { get; set; }

        /// <summary>Each ally's gun when the squad left the last location, by ally definition asset name.</summary>
        public static readonly Dictionary<string, WeaponDefinition> AllyCarried = new Dictionary<string, WeaponDefinition>();

        public static event Action Changed;

        public static void Store(WeaponDefinition weapon)
        {
            if (weapon == null) return;
            Stored.Add(weapon);
            Changed?.Invoke();
        }

        /// <summary>Takes one copy out; false when there is none.</summary>
        public static bool Take(WeaponDefinition weapon)
        {
            if (!Stored.Remove(weapon)) return false;
            Changed?.Invoke();
            return true;
        }

        public static void Reset()
        {
            Stored.Clear();
            HeroCarried = null;
            AllyCarried.Clear();
            Changed?.Invoke();
        }
    }
}
