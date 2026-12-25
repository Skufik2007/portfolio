using System.Collections.Generic;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>
    /// A door in the wall: the hero and allies walk through it (their colliders ignore its blocker), zombies have to
    /// break it like any wall. Swings open while a friendly stands next to it.
    /// </summary>
    [RequireComponent(typeof(Structure))]
    public sealed class Door : MonoBehaviour
    {
        static readonly List<Door> AllDoors = new List<Door>();
        static readonly List<Collider2D> Friendlies = new List<Collider2D>();

        [SerializeField] Collider2D blocker;
        [SerializeField] SpriteRenderer leaf;
        [SerializeField, Min(0.1f)] float openDistance = 1.3f;

        readonly Collider2D[] _near = new Collider2D[4];
        readonly System.Collections.Generic.List<Vector2Int> _cells = new System.Collections.Generic.List<Vector2Int>();
        float _forcedUntil;
        bool _open;

        /// <summary>Pried open by an albino zombie: anyone walks through until it swings shut again.</summary>
        public bool IsForcedOpen => Time.time < _forcedUntil;

        public void ForceOpen(float seconds)
        {
            _forcedUntil = Mathf.Max(_forcedUntil, Time.time + seconds);
            blocker.enabled = false;
        }

        /// <summary>The door covering a grid cell, if any.</summary>
        public static bool TryGetAt(Vector2Int cell, out Door door)
        {
            foreach (var d in AllDoors)
            {
                d.GetComponent<Structure>().CoveredCells(d._cells);
                if (d._cells.Contains(cell)) { door = d; return true; }
            }
            door = null;
            return false;
        }

        /// <summary>Lets a friendly character (hero, ally) pass every existing and future door.</summary>
        public static void RegisterFriendly(Collider2D c)
        {
            if (c == null || Friendlies.Contains(c)) return;
            Friendlies.Add(c);
            foreach (var d in AllDoors) Physics2D.IgnoreCollision(d.blocker, c, true);
        }

        void OnEnable()
        {
            AllDoors.Add(this);
            Friendlies.RemoveAll(f => f == null);
            foreach (var f in Friendlies) Physics2D.IgnoreCollision(blocker, f, true);
        }

        void OnDisable() => AllDoors.Remove(this);

        void Update()
        {
            var filter = new ContactFilter2D { useLayerMask = true, layerMask = 1 << Layers.Player, useTriggers = false };
            bool forced = IsForcedOpen;
            if (!forced && !blocker.enabled) blocker.enabled = true;
            bool open = forced || Physics2D.OverlapCircle(transform.position, openDistance, filter, _near) > 0;
            if (open != _open)
            {
                _open = open;
                SnowTD.Audio.Sound.Play(open ? SnowTD.Audio.SoundId.DoorOpen : SnowTD.Audio.SoundId.DoorClose, transform.position);
            }
            if (leaf != null)
            {
                var s = leaf.transform.localScale;
                float target = open ? 0.25f : 1f;
                s.x = Mathf.MoveTowards(s.x, target, Time.deltaTime * 6f);
                leaf.transform.localScale = s;
            }
        }
    }
}
