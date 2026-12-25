using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>
    /// Bullet impacts on things that do not bleed (Blood Animations: impact debris and ricochets). Splinters off wood,
    /// grey chips off metal and concrete; rounds that fail to penetrate armor spark off it.
    /// </summary>
    public static class ImpactFx
    {
        public static readonly Color Wood = new Color(0.45f, 0.32f, 0.2f, 1f);
        public static readonly Color Metal = new Color(0.55f, 0.57f, 0.6f, 1f);

        /// <summary>Armor class from which a surface counts as metal/concrete (sheet metal is 4).</summary>
        public const float MetalArmorClass = 3.5f;

        public static void HardHit(Vector2 point, Vector2 direction, float damage, SurfaceProps surface, bool penetrated)
        {
            bool metal = surface.ArmorClass >= MetalArmorClass;
            BloodFx.Debris(point, direction, damage, metal ? Metal : Wood);
            float magnitude = damage / BloodMath.DamageForMaxTravel;
            if (!penetrated && metal) BloodFx.Ricochet(point, direction, magnitude);
            else if (metal && Random.value < magnitude * 0.5f) BloodFx.Ricochet(point, direction, magnitude);
        }

        /// <summary>A round stopped by body armor: it bleeds a little (blunt damage, via Bleeder) and sparks.</summary>
        public static void Deflected(Vector2 point, Vector2 direction, float damage) =>
            BloodFx.Ricochet(point, direction, damage / BloodMath.DamageForMaxTravel);
    }
}
