using SnowTD.AI;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.World;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.Building
{
    /// <summary>
    /// What a blow against a wall or a building looks like: chips of its material (wood splinters, metal flakes
    /// and sparks) fly off the struck face and the thing shudders. Zombie blows hit hard; a builder's hammer taps.
    /// </summary>
    public static class StructureImpact
    {
        const float FaceOffset = 0.45f;
        static readonly Color Dust = new Color(0.78f, 0.74f, 0.68f, 0.55f);

        /// <summary>A zombie (or anything at <paramref name="from"/>) strikes the structure standing at <paramref name="position"/>.</summary>
        public static void Hit(Vector2 position, Vector2 from, float damage) => Impact(position, from, Mathf.Max(25f, damage), 1f);

        /// <summary>A hammer blow while building or repairing: a puff of dust, a couple of chips, a small shudder.</summary>
        public static void Worked(Vector2 position, Vector2 from)
        {
            Impact(position, from, 12f, 0.5f);
            Vector2 dir = Direction(position, from);
            FxPool.Spawn(position - dir * FaceOffset, Dust, 0.08f, 0.45f, 0.45f);
        }

        static Vector2 Direction(Vector2 position, Vector2 from)
        {
            Vector2 dir = position - from;
            return dir.sqrMagnitude > 1e-6f ? dir.normalized : Vector2.up;
        }

        static void Impact(Vector2 position, Vector2 from, float damage, float shake)
        {
            Vector2 dir = Direction(position, from);
            var col = Physics2D.OverlapPoint(position, Layers.SolidMask);
            var surface = col != null ? col.GetComponentInParent<ISurface>() : null;
            var props = surface != null ? surface.GetSurface(position) : new SurfaceProps(0f, 1f, false);
            ImpactFx.HardHit(position - dir * FaceOffset, dir, damage, props, penetrated: false);
            if (col == null) return;
            if (col is TilemapCollider2D || col is CompositeCollider2D)
            {
                var walls = col.GetComponent<WallHealthMap>();
                if (walls != null) walls.Shake(StructureRegistry.CellOf(position), 0.03f * shake);
                return;
            }
            var art = col.GetComponentInChildren<SpriteRenderer>();
            if (art != null) HitShake.Jolt(art.transform, 0.035f * shake);
        }

        /// <summary>Feedback for a repair job: hammer blows land on whatever stands at the spot.</summary>
        public sealed class Spot : IWorkTarget
        {
            public Vector2 Position;
            public void Struck(Vector2 from) => Worked(Position, from);
        }
    }
}
