using System.Collections.Generic;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>Blast damage around a point with falloff; needs line of sight from the centre; armor soaks most of it.</summary>
    public static class AreaDamage
    {
        static readonly Collider2D[] Overlap = new Collider2D[128];
        static readonly HashSet<Component> Seen = new HashSet<Component>();

        public static void Explode(Vector2 position, float radius, float damage, float penetration, GameObject source, int mask = Layers.ExplosionTargetMask)
        {
            var filter = new ContactFilter2D { useLayerMask = true, layerMask = mask, useTriggers = false };
            int count = Physics2D.OverlapCircle(position, radius, filter, Overlap);
            Seen.Clear();
            for (int i = 0; i < count; i++)
            {
                var col = Overlap[i];
                var target = col.GetComponentInParent<IDamageable>();
                if (target == null || !(target is Component c) || !Seen.Add(c) || !target.IsAlive) continue;
                if (source != null && c.gameObject == source && mask != Layers.ExplosionTargetMask) continue;

                Vector2 point = col.ClosestPoint(position);
                if (!HasLineOfSight(position, point, col)) continue;
                float amount = GrenadeMath.Falloff(damage, Vector2.Distance(position, point), radius);
                if (penetration < target.GetSurface(point).ArmorClass) amount *= 0.25f;
                if (amount > 0f)
                    target.TakeDamage(new DamageInfo(amount, DamageKind.Explosion, point, (point - position).normalized, source));
            }
        }

        /// <summary>True if no obstacle other than <paramref name="self"/> blocks the segment.</summary>
        public static bool HasLineOfSight(Vector2 from, Vector2 to, Collider2D self)
        {
            var hits = Physics2D.LinecastAll(from, to, Layers.ObstaclesMask);
            foreach (var h in hits)
                if (h.collider != self) return false;
            return true;
        }
    }
}
