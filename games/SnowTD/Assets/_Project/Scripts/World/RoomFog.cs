using System.Collections.Generic;
using SnowTD.Allies;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// RimWorld-style darkness over one room of a house that has inner doors: nothing in it shows (not even under an open
    /// roof) until the hero or an ally walks in; then it lifts for good. One-room houses get none, they open whole.
    /// </summary>
    public sealed class RoomFog : MonoBehaviour
    {
        [SerializeField] SpriteRenderer sprite;
        [Tooltip("The room's floor cells (inside the walls).")]
        [SerializeField] RectInt room;
        [SerializeField] Transform hero;
        [SerializeField, Min(0.01f)] float fadeSeconds = 0.4f;

        static readonly List<RoomFog> AllFog = new List<RoomFog>();
        public static IReadOnlyList<RoomFog> All => AllFog;

        public RectInt Room => room;
        public bool Revealed { get; private set; }

        public void Configure(SpriteRenderer fogSprite, RectInt roomCells, Transform heroTransform)
        {
            sprite = fogSprite;
            room = roomCells;
            hero = heroTransform;
        }

        void OnEnable() => AllFog.Add(this);
        void OnDisable() => AllFog.Remove(this);

        /// <summary>Lifted earlier in a saved run.</summary>
        public void RestoreRevealed()
        {
            Revealed = true;
            gameObject.SetActive(false);
        }

        void Update()
        {
            if (!Revealed)
            {
                if (!SomeoneInside()) return;
                Revealed = true;
            }
            var c = sprite.color;
            float a = c.a - Time.deltaTime / fadeSeconds;
            sprite.color = new Color(c.r, c.g, c.b, Mathf.Max(0f, a));
            if (a <= 0f) gameObject.SetActive(false);
        }

        bool SomeoneInside()
        {
            if (hero != null && hero.gameObject.activeInHierarchy && Roof.Contains(room, hero.position)) return true;
            foreach (var ally in Ally.All)
                if (ally != null && Roof.Contains(room, ally.transform.position)) return true;
            return false;
        }
    }
}
