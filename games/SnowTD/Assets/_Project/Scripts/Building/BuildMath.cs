using System;
using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>Pure grid maths for placing buildings: rotated footprints, centres, repair and refill costs.</summary>
    public static class BuildMath
    {
        /// <summary>Footprint size after a quarter-turn rotation (0..3): odd turns swap width and height.</summary>
        public static Vector2Int RotatedSize(Vector2Int size, int rotation) =>
            (rotation & 1) == 1 ? new Vector2Int(size.y, size.x) : size;

        /// <summary>Cells covered by a footprint whose lower-left cell is <paramref name="origin"/>.</summary>
        public static void Cells(Vector2Int origin, Vector2Int size, int rotation, List<Vector2Int> into)
        {
            into.Clear();
            var s = RotatedSize(size, rotation);
            for (int y = 0; y < Math.Max(1, s.y); y++)
            for (int x = 0; x < Math.Max(1, s.x); x++)
                into.Add(new Vector2Int(origin.x + x, origin.y + y));
        }

        /// <summary>World centre of a footprint placed at <paramref name="origin"/>.</summary>
        public static Vector2 Center(Vector2Int origin, Vector2Int size, int rotation)
        {
            var s = RotatedSize(size, rotation);
            return new Vector2(origin.x + Math.Max(1, s.x) * 0.5f, origin.y + Math.Max(1, s.y) * 0.5f);
        }

        /// <summary>
        /// Lower-left cell that centres a footprint on the cursor (odd sizes snap to the cursor cell,
        /// even sizes to the nearest grid corner).
        /// </summary>
        public static Vector2Int OriginForCursor(Vector2 cursor, Vector2Int size, int rotation)
        {
            var s = RotatedSize(size, rotation);
            float ox = cursor.x - Math.Max(1, s.x) * 0.5f;
            float oy = cursor.y - Math.Max(1, s.y) * 0.5f;
            return new Vector2Int(Mathf.RoundToInt(ox), Mathf.RoundToInt(oy));
        }

        /// <summary>
        /// Resources needed to repair <paramref name="missingHealth"/>: a share of the build cost proportional to the damage,
        /// at least 1 of each resource while anything is missing.
        /// </summary>
        public static int RepairCost(int buildCost, float missingHealth, float maxHealth, float costFraction)
        {
            if (missingHealth <= 0f || maxHealth <= 0f || buildCost <= 0) return 0;
            return Math.Max(1, (int)Math.Ceiling(buildCost * costFraction * Math.Clamp(missingHealth / maxHealth, 0f, 1f)));
        }

        /// <summary>Rounds of resource drawn to top up a magazine: whole rounds only, limited by stock.</summary>
        public static int RefillAmount(int capacity, int current, int available) =>
            Math.Max(0, Math.Min(capacity - current, available));
    }
}
