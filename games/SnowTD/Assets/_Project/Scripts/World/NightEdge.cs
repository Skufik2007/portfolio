namespace SnowTD.World
{
    public enum NightEdgeKind { Fog, Blizzard }

    /// <summary>Which wall closes in around the camp tonight; stable for a given night so replays and tests agree.</summary>
    public static class NightEdge
    {
        public static NightEdgeKind Pick(int night) =>
            new System.Random(night * 7919 + 17).Next(2) == 0 ? NightEdgeKind.Fog : NightEdgeKind.Blizzard;
    }
}
