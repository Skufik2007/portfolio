using System.Collections.Generic;
using SnowTD.Combat;

namespace SnowTD.AI
{
    /// <summary>
    /// The living that zombies hunt: the hero and every ally (survivors, radio squads). Zombies see, chase and bite
    /// whichever of them is nearest and visible.
    /// </summary>
    public static class ZombieTargets
    {
        static readonly List<Health> Targets = new List<Health>();

        public static IReadOnlyList<Health> All => Targets;

        public static void Add(Health h) { if (h != null && !Targets.Contains(h)) Targets.Add(h); }
        public static void Remove(Health h) => Targets.Remove(h);
    }
}
