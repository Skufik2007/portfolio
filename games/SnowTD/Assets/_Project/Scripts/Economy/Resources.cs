using System;
using System.Collections.Generic;

namespace SnowTD.Economy
{
    public enum ResourceType { Wood, Scrap, Fuel, Components, Ammo, Powder, Medicine, Food, Grenades, Molotovs }

    [Serializable]
    public struct ResourceAmount
    {
        public ResourceType type;
        public int amount;

        public ResourceAmount(ResourceType type, int amount)
        {
            this.type = type;
            this.amount = amount;
        }

        public override string ToString() => $"{ResourceNames.Short(type)} {amount}";
    }

    public static class ResourceNames
    {
        public static string Short(ResourceType t) => t switch
        {
            ResourceType.Wood => "Дерево",
            ResourceType.Scrap => "Металл",
            ResourceType.Fuel => "Топливо",
            ResourceType.Components => "Компон.",
            ResourceType.Ammo => "Патроны",
            ResourceType.Powder => "Порох",
            ResourceType.Medicine => "Медиц.",
            ResourceType.Grenades => "Гранаты",
            ResourceType.Molotovs => "Коктейли",
            _ => "Еда",
        };

        public static string Join(IReadOnlyList<ResourceAmount> costs)
        {
            if (costs == null || costs.Count == 0) return "бесплатно";
            var parts = new string[costs.Count];
            for (int i = 0; i < costs.Count; i++) parts[i] = costs[i].ToString();
            return string.Join(" · ", parts);
        }
    }

    /// <summary>
    /// The base's shared stock. Pure C#: <see cref="BaseStorage"/> wraps it for the scene.
    /// Spending is all-or-nothing so a half-paid building never happens.
    /// </summary>
    public sealed class ResourceBank
    {
        readonly int[] _amounts = new int[Enum.GetValues(typeof(ResourceType)).Length];

        public event Action Changed;

        public int Get(ResourceType t) => _amounts[(int)t];

        public void Add(ResourceType t, int amount)
        {
            if (amount <= 0) return;
            _amounts[(int)t] += amount;
            Changed?.Invoke();
        }

        /// <summary>Sets the stock outright (loading a saved run).</summary>
        public void Set(ResourceType t, int amount)
        {
            _amounts[(int)t] = Math.Max(0, amount);
            Changed?.Invoke();
        }

        public void Add(IReadOnlyList<ResourceAmount> amounts, float fraction = 1f)
        {
            bool any = false;
            foreach (var a in amounts)
            {
                int n = (int)Math.Floor(a.amount * Math.Clamp(fraction, 0f, 1f));
                if (n <= 0) continue;
                _amounts[(int)a.type] += n;
                any = true;
            }
            if (any) Changed?.Invoke();
        }

        public bool CanAfford(IReadOnlyList<ResourceAmount> costs)
        {
            if (costs == null) return true;
            // Sum per type first so a list naming the same resource twice is checked correctly.
            var need = new int[_amounts.Length];
            foreach (var c in costs) need[(int)c.type] += Math.Max(0, c.amount);
            for (int i = 0; i < need.Length; i++) if (need[i] > _amounts[i]) return false;
            return true;
        }

        public bool TrySpend(IReadOnlyList<ResourceAmount> costs)
        {
            if (!CanAfford(costs)) return false;
            if (costs == null || costs.Count == 0) return true;
            foreach (var c in costs) _amounts[(int)c.type] -= Math.Max(0, c.amount);
            Changed?.Invoke();
            return true;
        }

        /// <summary>Takes up to <paramref name="amount"/>; returns how much was taken.</summary>
        public int Take(ResourceType t, int amount)
        {
            int taken = Math.Min(Math.Max(0, amount), _amounts[(int)t]);
            if (taken == 0) return 0;
            _amounts[(int)t] -= taken;
            Changed?.Invoke();
            return taken;
        }
    }
}
