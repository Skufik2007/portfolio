using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// Places on the map the player is pointed to (a survivor under siege, a locked store): the world HUD draws a
    /// mark over each one and, when it is off screen, an arrow at the screen edge with the distance.
    /// </summary>
    public static class EventMarkers
    {
        public sealed class Marker
        {
            public Vector2 Position;
            public string Label;
            public bool Urgent;
        }

        static readonly List<Marker> Markers = new List<Marker>();

        public static IReadOnlyList<Marker> All => Markers;

        public static Marker Add(Vector2 position, string label, bool urgent)
        {
            var m = new Marker { Position = position, Label = label, Urgent = urgent };
            Markers.Add(m);
            return m;
        }

        public static void Remove(Marker marker) => Markers.Remove(marker);

        /// <summary>Drops every marker (scene change).</summary>
        public static void Clear() => Markers.Clear();
    }
}
