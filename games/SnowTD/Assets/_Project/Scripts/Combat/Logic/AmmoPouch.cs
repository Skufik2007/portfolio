using System;
using System.Collections.Generic;

namespace SnowTD.Combat
{
    /// <summary>Counts of carried rounds per ammo type. Ammo is a resource: weapons draw from here on reload.</summary>
    public sealed class AmmoPouch
    {
        readonly Dictionary<AmmoType, int> _counts = new Dictionary<AmmoType, int>();

        public event Action Changed;

        public int Count(AmmoType type) => type != null && _counts.TryGetValue(type, out int n) ? n : 0;

        public void Add(AmmoType type, int amount)
        {
            if (type == null || amount <= 0) return;
            _counts[type] = Count(type) + amount;
            Changed?.Invoke();
        }

        /// <summary>Takes up to <paramref name="amount"/> rounds; returns how many were actually taken.</summary>
        public int Take(AmmoType type, int amount)
        {
            if (type == null || amount <= 0) return 0;
            int have = Count(type);
            int taken = Math.Min(have, amount);
            if (taken == 0) return 0;
            _counts[type] = have - taken;
            Changed?.Invoke();
            return taken;
        }

        /// <summary>Everything carried, in insertion order.</summary>
        public IEnumerable<KeyValuePair<AmmoType, int>> All => _counts;

        public void Clear()
        {
            _counts.Clear();
            Changed?.Invoke();
        }

        /// <summary>All carried ammo types matching a caliber, in insertion order.</summary>
        public void TypesFor(Caliber caliber, List<AmmoType> into)
        {
            into.Clear();
            foreach (var kv in _counts)
                if (kv.Key.caliber == caliber) into.Add(kv.Key);
        }
    }
}
