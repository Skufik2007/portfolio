namespace SnowTD.AI
{
    /// <summary>Daytime trouble: packs of 1–10 zombies, mostly 1–3, now and then a bigger one.</summary>
    public static class DayPackPlanner
    {
        public static int GroupSize(System.Random rng)
        {
            int roll = rng.Next(100);
            if (roll < 55) return 1 + rng.Next(3);
            if (roll < 85) return 4 + rng.Next(3);
            return 7 + rng.Next(4);
        }

        public static float NextDelay(System.Random rng, float min, float max) => min + (float)rng.NextDouble() * (max - min);
    }
}
