using UnityEngine;

namespace SnowTD.Core
{
    /// <summary>
    /// People and zombies slide along walls and round corners. With the default friction a walker pressed against the
    /// corner of a breach stands there forever: its sideways pull is weaker than the friction of the push.
    /// </summary>
    public static class SlipperyBody
    {
        static PhysicsMaterial2D _slippery;

        public static void Apply(Collider2D collider)
        {
            if (collider == null) return;
            if (_slippery == null) _slippery = new PhysicsMaterial2D("Pawn") { friction = 0f, bounciness = 0f, hideFlags = HideFlags.HideAndDontSave };
            collider.sharedMaterial = _slippery;
        }
    }
}
