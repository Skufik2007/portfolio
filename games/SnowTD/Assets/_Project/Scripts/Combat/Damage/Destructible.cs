using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>Breakable obstacle (fence, crate): when its health runs out it stops blocking and leaves dim debris.</summary>
    [RequireComponent(typeof(Health))]
    public sealed class Destructible : MonoBehaviour
    {
        [SerializeField] SpriteRenderer sprite;
        [SerializeField] Color debrisTint = new Color(0.55f, 0.5f, 0.45f, 0.6f);

        void Awake()
        {
            GetComponent<Health>().Died += () =>
            {
                foreach (var c in GetComponentsInChildren<Collider2D>()) c.enabled = false;
                if (sprite != null)
                {
                    sprite.color = debrisTint;
                    sprite.transform.localScale = new Vector3(1f, 0.5f, 1f);
                }
                FxPool.Spawn(transform.position, new Color(0.55f, 0.4f, 0.25f, 0.9f), 0.3f, 1.2f, 0.4f);
            };
        }
    }
}
