using SnowTD.Core;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// Footprints in the snow (spec §6): a pooled ring of decals that fade over time — faster in a blizzard, which
    /// buries them. Only snow takes prints (<see cref="GroundSurface.TakesFootprints"/>). Purely visual.
    /// </summary>
    public sealed class Footprints : MonoBehaviour
    {
        [SerializeField] Sprite sprite;
        [SerializeField, Min(16)] int capacity = 600;
        [SerializeField, Min(1f)] float lifetime = 40f;
        [SerializeField] Color color = new Color(0.55f, 0.62f, 0.72f, 0.45f);

        SpriteRenderer[] _pool;
        float[] _age;
        int _next;

        public static Footprints Instance { get; private set; }

        void Awake()
        {
            Instance = this;
            _pool = new SpriteRenderer[capacity];
            _age = new float[capacity];
            for (int i = 0; i < capacity; i++)
            {
                var go = new GameObject("Print");
                go.transform.SetParent(transform, false);
                var sr = go.AddComponent<SpriteRenderer>();
                sr.sprite = sprite;
                sr.sortingOrder = SortingOrders.GroundDecal;
                sr.enabled = false;
                _pool[i] = sr;
                _age[i] = float.MaxValue;
            }
        }

        void OnDestroy() { if (Instance == this) Instance = null; }

        /// <summary>Leaves one print. <paramref name="headingDeg"/>: walking direction (0 = east).</summary>
        public static void Step(Vector2 position, float headingDeg, bool left, float bodyRadius, bool dragging = false)
        {
            var f = Instance;
            if (f == null || !GroundSurface.TakesFootprints(position)) return;
            float rad = headingDeg * Mathf.Deg2Rad;
            Vector2 side = new Vector2(-Mathf.Sin(rad), Mathf.Cos(rad)) * (dragging ? 0f : bodyRadius * 0.35f * (left ? 1f : -1f));
            var sr = f._pool[f._next];
            f._age[f._next] = 0f;
            f._next = (f._next + 1) % f._pool.Length;
            sr.enabled = true;
            sr.transform.SetPositionAndRotation(position + side, Quaternion.Euler(0f, 0f, headingDeg - 90f));
            float s = dragging ? bodyRadius * 2.2f : Mathf.Max(0.5f, bodyRadius * 1.6f);
            sr.transform.localScale = new Vector3(dragging ? s : s * 0.8f, s, 1f);
            sr.color = f.color;
        }

        void Update()
        {
            float dt = Time.deltaTime * Weather.FootprintFadeMultiplier;
            for (int i = 0; i < _pool.Length; i++)
            {
                if (_age[i] >= lifetime) continue;
                _age[i] += dt;
                var sr = _pool[i];
                if (_age[i] >= lifetime) { sr.enabled = false; continue; }
                var c = color;
                c.a *= 1f - _age[i] / lifetime;
                sr.color = c;
            }
        }
    }
}
