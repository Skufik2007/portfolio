namespace SnowTD.Core
{
    /// <summary>Physics layers (configured by the editor setup tool) and the masks built from them.</summary>
    public static class Layers
    {
        public const int Obstacles = 6;
        public const int Player = 7;
        public const int Enemies = 8;
        public const int Smoke = 9;
        public const int Thrown = 10;
        /// <summary>Knee-high things of the camp: they stop feet, not eyes and bullets.</summary>
        public const int Low = 11;

        public static readonly string[] Names = { "Obstacles", "Player", "Enemies", "Smoke", "Thrown", "Low" };

        /// <summary>What closes the line of sight and stops bullets.</summary>
        public const int ObstaclesMask = 1 << Obstacles;
        /// <summary>Everything one cannot walk through.</summary>
        public const int SolidMask = (1 << Obstacles) | (1 << Low);
        public const int BulletMask = (1 << Obstacles) | (1 << Enemies);
        public const int VisionBlockMask = (1 << Obstacles) | (1 << Smoke);
        public const int ExplosionTargetMask = (1 << Player) | (1 << Enemies) | SolidMask;

        /// <summary>Puts the solid colliders of a low building on their own layer, so nobody can hide behind it.</summary>
        public static void MakeLow(UnityEngine.GameObject building)
        {
            foreach (var c in building.GetComponentsInChildren<UnityEngine.Collider2D>(true))
                if (c.gameObject.layer == Obstacles) c.gameObject.layer = Low;
        }
    }
}
