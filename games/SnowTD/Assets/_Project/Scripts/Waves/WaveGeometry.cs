using UnityEngine;
using Compass = SnowTD.Waves.Compass;

namespace SnowTD.Waves
{
    /// <summary>Where on the edge of the battle area a wave forms (the whole map by default, the night arena on journeys).</summary>
    public static class WaveGeometry
    {
        /// <summary>Point <paramref name="band"/> cells inside the area's side, <paramref name="along01"/> of the way along it.</summary>
        public static Vector2 Anchor(RectInt area, Compass dir, float along01, float band) => dir switch
        {
            Compass.North => new Vector2(area.xMin + along01 * area.width, area.yMax - band),
            Compass.South => new Vector2(area.xMin + along01 * area.width, area.yMin + band),
            Compass.East => new Vector2(area.xMax - band, area.yMin + along01 * area.height),
            _ => new Vector2(area.xMin + band, area.yMin + along01 * area.height),
        };

        public static int SideLength(RectInt area, Compass dir) =>
            dir == Compass.North || dir == Compass.South ? area.width : area.height;
    }
}
