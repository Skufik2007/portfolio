using System;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>Square areas around the base campfire: the build zone (grows with the fire) and the night arena.</summary>
    public static class BaseArea
    {
        /// <summary>
        /// size×size cells around <paramref name="center"/>. With an odd size the centre cell is exactly in the middle:
        /// size/2 cells on every side of it.
        /// </summary>
        public static RectInt Square(Vector2Int center, int size) =>
            new RectInt(center.x - size / 2, center.y - size / 2, size, size);

        /// <summary>
        /// The night arena: a square with the fire cell in its middle, <paramref name="size"/>/2 cells on every side
        /// (so the side is odd: 64 gives 65). Near the map edge it shrinks instead of shifting, so the fire stays centred.
        /// </summary>
        public static RectInt Arena(Vector2Int center, int size, RectInt map)
        {
            int half = Math.Max(0, Math.Min(size / 2, EdgeDistance(center, map)));
            return new RectInt(center.x - half, center.y - half, half * 2 + 1, half * 2 + 1);
        }

        /// <summary>Whole cells between <paramref name="cell"/> and the nearest map edge (0 on the border row, negative outside).</summary>
        public static int EdgeDistance(Vector2Int cell, RectInt map) =>
            Math.Min(Math.Min(cell.x - map.xMin, map.xMax - 1 - cell.x), Math.Min(cell.y - map.yMin, map.yMax - 1 - cell.y));

        /// <summary>Nearest point inside the area, <paramref name="margin"/> cells away from its edge.</summary>
        public static Vector2 ClampInside(Vector2 p, RectInt area, float margin) => new Vector2(
            Mathf.Clamp(p.x, area.xMin + margin, area.xMax - margin),
            Mathf.Clamp(p.y, area.yMin + margin, area.yMax - margin));
    }
}
