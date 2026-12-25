namespace SnowTD.Core
{
    /// <summary>Sprite sorting orders for the single top-down sorting layer.</summary>
    public static class SortingOrders
    {
        public const int Ground = 0;
        /// <summary>Soft shadow walls throw onto the ground beside them.</summary>
        public const int WallShadow = 3;
        public const int GroundDecal = 5;
        /// <summary>Porch steps and rubble: on the ground, under pawns.</summary>
        public const int GroundProp = 6;
        public const int Walls = 10;
        public const int TurretBase = 12;
        public const int CharacterBody = 20;
        public const int CharacterHead = 21;
        public const int TurretGun = 24;
        public const int Canopy = 30;
        /// <summary>Steam of breath: above every pawn, hidden by a dark room and a closed roof.</summary>
        public const int Breath = 880;
        /// <summary>Darkness over a room nobody has entered yet: above every pawn (depth-sorted pawns stay &lt; 900), under the roof.</summary>
        public const int RoomFog = 890;
        /// <summary>House roofs: above the pawns and rooms they cover.</summary>
        public const int Roof = 900;
        /// <summary>Campfire smoke: above the people and the roofs.</summary>
        public const int Smoke = 925;
        /// <summary>Campfire sparks: over their own smoke.</summary>
        public const int Sparks = 930;
        /// <summary>White haze of a blizzard.</summary>
        public const int StormHaze = 940;
        /// <summary>Distant sheets of driven snow.</summary>
        public const int StormFar = 944;
        /// <summary>Flakes closest to the camera.</summary>
        public const int StormNear = 945;
        /// <summary>Fog or blizzard closing the night arena: hides everything outside, roofs included.</summary>
        public const int ArenaEdge = 950;
        /// <summary>Outline of the square around the campfire where the base may be built (build mode only).</summary>
        public const int BuildZone = 1005;
        /// <summary>World-space UI (crosshair, order markers): above every sprite, including depth-sorted pawns (&lt; 1000).</summary>
        public const int Overlay = 1010;
    }
}
