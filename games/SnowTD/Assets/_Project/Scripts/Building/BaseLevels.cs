using System;
using SnowTD.Economy;

namespace SnowTD.Building
{
    /// <summary>Campfire levels: each one widens the square where the base may be built.</summary>
    public static class BaseLevels
    {
        public const int Max = 4;
        static readonly int[] Sizes = { 9, 17, 25, 33 }; // odd: the fire cell sits exactly in the middle

        public static int ZoneSize(int level) => Sizes[Math.Clamp(level, 1, Max) - 1];

        /// <summary>Price of going from <paramref name="level"/> to the next one; empty at the top.</summary>
        public static ResourceAmount[] UpgradeCost(int level) => level switch
        {
            1 => new[] { new ResourceAmount(ResourceType.Wood, 40), new ResourceAmount(ResourceType.Scrap, 10) },
            2 => new[] { new ResourceAmount(ResourceType.Wood, 80), new ResourceAmount(ResourceType.Scrap, 30), new ResourceAmount(ResourceType.Components, 5) },
            3 => new[] { new ResourceAmount(ResourceType.Wood, 120), new ResourceAmount(ResourceType.Scrap, 60), new ResourceAmount(ResourceType.Components, 15) },
            _ => Array.Empty<ResourceAmount>(),
        };
    }
}
