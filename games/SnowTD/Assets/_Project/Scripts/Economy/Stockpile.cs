using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.Economy
{
    /// <summary>
    /// The base storehouse: backpacks are emptied here. On a map without journey rules (the test map) the campfire
    /// itself still takes deliveries, as before stage 9.
    /// </summary>
    public sealed class Stockpile : MonoBehaviour
    {
        static readonly List<Stockpile> AllList = new List<Stockpile>();
        public static IReadOnlyList<Stockpile> All => AllList;

        void Awake() => SnowTD.Core.Layers.MakeLow(gameObject);
        void OnEnable() => AllList.Add(this);
        void OnDisable() => AllList.Remove(this);

        /// <summary>Nearest place to unload at, or null: storehouses, plus the campfire where there are no journey rules.</summary>
        public static Transform NearestDrop(Vector2 from)
        {
            Transform best = null;
            float bestD = float.MaxValue;
            foreach (var s in AllList)
            {
                float d = ((Vector2)s.transform.position - from).sqrMagnitude;
                if (d < bestD) { bestD = d; best = s.transform; }
            }
            if (best == null && !SnowTD.Core.Location.Active && SnowTD.AI.FlowFieldService.Instance != null)
                best = SnowTD.AI.FlowFieldService.Instance.Core;
            return best;
        }
    }
}
