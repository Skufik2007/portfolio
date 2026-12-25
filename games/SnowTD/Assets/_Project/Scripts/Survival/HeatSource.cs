using System.Collections.Generic;
using SnowTD.Building;
using UnityEngine;

namespace SnowTD.Survival
{
    /// <summary>
    /// Warms characters within its radius (campfire, the base-core fire, a heater). A fuel-burning source warms only
    /// while it burns; an electric one only with power.
    /// </summary>
    public sealed class HeatSource : MonoBehaviour
    {
        static readonly List<HeatSource> Sources = new List<HeatSource>();

        [SerializeField, Min(0.5f)] float radius = 3f;
        [Tooltip("Optional fuel: no heat once it burns out.")]
        [SerializeField] FuelBurner fuel;
        [SerializeField] bool requiresPower;

        public float Radius => radius;
        public bool IsWarming => isActiveAndEnabled && (fuel == null || fuel.Burning) && (!requiresPower || PowerGrid.IsPowered(transform.position));

        void OnEnable() => Sources.Add(this);
        void OnDisable() => Sources.Remove(this);

        /// <summary>Warmth at a point: 1 at a source, fading to 0 at the edge of its radius; the strongest source wins.</summary>
        public static float WarmthAt(Vector2 point)
        {
            float best = 0f;
            foreach (var s in Sources)
            {
                if (!s.IsWarming) continue;
                float d = Vector2.Distance(point, s.transform.position);
                if (d >= s.radius) continue;
                best = Mathf.Max(best, Mathf.Clamp01(1.25f - d / s.radius)); // full strength in the inner fifth
            }
            return best;
        }
    }
}
