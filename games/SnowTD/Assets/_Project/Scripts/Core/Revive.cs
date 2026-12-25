using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.Core
{
    /// <summary>A downed character someone can pick up again by holding F next to them.</summary>
    public interface IReviveTarget
    {
        Vector2 Position { get; }
        string DisplayName { get; }
        float ReviveProgress01 { get; }
        /// <summary>Adds seconds of first aid; returns true when the character is back on their feet.</summary>
        bool AddReviveWork(float seconds);
    }

    /// <summary>Everyone currently down and waiting for help.</summary>
    public static class Revive
    {
        static readonly List<IReviveTarget> Downed = new List<IReviveTarget>();

        public static IReadOnlyList<IReviveTarget> All => Downed;
        public static void Add(IReviveTarget t) { if (!Downed.Contains(t)) Downed.Add(t); }
        public static void Remove(IReviveTarget t) => Downed.Remove(t);

        /// <summary>Nearest downed character within <paramref name="reach"/> of a point, excluding <paramref name="self"/>.</summary>
        public static IReviveTarget Nearest(Vector2 from, float reach, object self = null)
        {
            IReviveTarget best = null;
            float bestD = reach * reach;
            foreach (var t in Downed)
            {
                if (ReferenceEquals(t, self)) continue;
                float d = (t.Position - from).sqrMagnitude;
                if (d < bestD) { bestD = d; best = t; }
            }
            return best;
        }
    }
}
