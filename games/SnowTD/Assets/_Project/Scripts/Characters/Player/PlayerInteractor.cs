using SnowTD.Core;
using SnowTD.World;
using UnityEngine;
using UnityEngine.InputSystem;

namespace SnowTD.Characters
{
    /// <summary>Finds the nearest <see cref="Interactable"/> in reach and uses it on F.</summary>
    public sealed class PlayerInteractor : MonoBehaviour
    {
        [SerializeField] InputActionAsset actions;

        InputAction _interact;

        public Interactable Current { get; private set; }

        void Awake() => _interact = actions.FindActionMap(InputDefinition.PlayerMap, true).FindAction(InputDefinition.Interact, true);

        void Update()
        {
            if (Time.deltaTime <= 0f) return;
            Current = null;
            float best = float.MaxValue;
            Vector2 p = transform.position;
            var all = Interactable.All;
            for (int i = 0; i < all.Count; i++)
            {
                float d = Vector2.Distance(p, all[i].transform.position);
                if (d <= all[i].Reach && d < best) { best = d; Current = all[i]; }
            }
            if (Current != null && _interact.WasPressedThisFrame()) Current.Interact(gameObject);
        }
    }
}
