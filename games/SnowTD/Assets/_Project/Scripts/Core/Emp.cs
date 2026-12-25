using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.Core
{
    /// <summary>Something electric an electrifier zombie can short out for a while (turret, generator).</summary>
    public interface IEmpTarget
    {
        Vector2 Position { get; }
        bool IsJammed { get; }
        void Jam(float seconds);
    }

    /// <summary>Registry of electric things; <see cref="Pulse"/> jams every one in range.</summary>
    public static class Emp
    {
        static readonly List<IEmpTarget> Targets = new List<IEmpTarget>();

        public static void Add(IEmpTarget t) { if (!Targets.Contains(t)) Targets.Add(t); }
        public static void Remove(IEmpTarget t) => Targets.Remove(t);
        public static IReadOnlyList<IEmpTarget> All => Targets;

        /// <summary>True if anything electric is within <paramref name="radius"/> of a point.</summary>
        public static bool AnyNear(Vector2 point, float radius)
        {
            float r2 = radius * radius;
            foreach (var t in Targets) if ((t.Position - point).sqrMagnitude <= r2) return true;
            return false;
        }

        /// <summary>Jams everything electric in range; returns how many were hit.</summary>
        public static int Pulse(Vector2 point, float radius, float seconds)
        {
            float r2 = radius * radius;
            int hit = 0;
            for (int i = Targets.Count - 1; i >= 0; i--)
            {
                var t = Targets[i];
                if ((t.Position - point).sqrMagnitude > r2) continue;
                t.Jam(seconds);
                hit++;
            }
            return hit;
        }
    }
}
