using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>Base for things the hero uses with F (pick up, open, refill). Registered for cheap proximity search.</summary>
    public abstract class Interactable : MonoBehaviour
    {
        static readonly List<Interactable> Registry = new List<Interactable>();
        public static IReadOnlyList<Interactable> All => Registry;

        [SerializeField, Min(0.2f)] float reach = 1.3f;

        public float Reach => reach;
        public abstract string Prompt { get; }
        public abstract void Interact(GameObject actor);

        protected virtual void OnEnable() => Registry.Add(this);
        protected virtual void OnDisable() => Registry.Remove(this);
    }
}
