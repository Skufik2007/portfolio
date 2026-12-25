using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.Economy
{
    /// <summary>What the squad takes on the road: everyone carries a share, the most precious goods are packed first.</summary>
    public static class CaravanPacker
    {
        public static readonly ResourceType[] Priority =
        {
            ResourceType.Medicine, ResourceType.Ammo, ResourceType.Grenades, ResourceType.Molotovs, ResourceType.Food, ResourceType.Fuel,
            ResourceType.Components, ResourceType.Powder, ResourceType.Scrap, ResourceType.Wood,
        };

        public static float Capacity(int people, float loadPerPerson) => Mathf.Max(0, people) * loadPerPerson;

        /// <summary>Units of each resource that fit into <paramref name="capacity"/> weight, by priority.</summary>
        public static Dictionary<ResourceType, int> Pack(IReadOnlyDictionary<ResourceType, int> stock, float capacity)
        {
            var taken = new Dictionary<ResourceType, int>();
            float room = capacity;
            foreach (var t in Priority)
            {
                if (!stock.TryGetValue(t, out int have) || have <= 0) continue;
                int fit = Mathf.Min(have, Mathf.FloorToInt(room / Carry.UnitWeight(t) + 1e-4f));
                if (fit <= 0) continue;
                taken[t] = fit;
                room -= fit * Carry.UnitWeight(t);
            }
            return taken;
        }
    }
}
