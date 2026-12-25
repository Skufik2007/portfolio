using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// A house roof (a baked sprite with its own shadow on the snow). It covers the rooms and whoever is in them, and
    /// fades away while the hero is inside the house, so the rooms show; it comes back once they step out.
    /// </summary>
    public sealed class Roof : MonoBehaviour
    {
        [SerializeField] SpriteRenderer sprite;
        [Tooltip("The house cells under the roof, walls included.")]
        [SerializeField] RectInt house;
        [SerializeField] Transform hero;
        [SerializeField, Min(0.01f)] float fadeSeconds = 0.25f;

        static readonly List<Roof> AllRoofs = new List<Roof>();
        public static IReadOnlyList<Roof> All => AllRoofs;

        float _alpha = 1f;

        public RectInt House => house;
        /// <summary>The hero is inside, the roof is (fading) out of the way.</summary>
        public bool Open { get; private set; }
        public float Alpha => _alpha;

        public void Configure(SpriteRenderer roofSprite, RectInt houseCells, Transform heroTransform)
        {
            sprite = roofSprite;
            house = houseCells;
            hero = heroTransform;
        }

        void OnEnable() => AllRoofs.Add(this);
        void OnDisable() => AllRoofs.Remove(this);

        void Update()
        {
            Open = hero != null && hero.gameObject.activeInHierarchy && Contains(house, hero.position);
            float target = Open ? 0f : 1f;
            if (Mathf.Approximately(_alpha, target)) return;
            _alpha = Mathf.MoveTowards(_alpha, target, Time.deltaTime / fadeSeconds);
            if (sprite != null)
            {
                var c = sprite.color;
                sprite.color = new Color(c.r, c.g, c.b, _alpha);
            }
        }

        public static bool Contains(RectInt cells, Vector2 point) =>
            point.x >= cells.xMin && point.x < cells.xMax && point.y >= cells.yMin && point.y < cells.yMax;
    }
}
