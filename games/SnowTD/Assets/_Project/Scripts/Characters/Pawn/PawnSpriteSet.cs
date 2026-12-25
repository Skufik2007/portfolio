using UnityEngine;

namespace SnowTD.Characters
{
    /// <summary>
    /// Every layer sprite a pawn can use, indexed by part and facing (South, East, North; West mirrors East).
    /// Filled by the editor setup from Art/Sprites/Pawn; swap sprites here to re-skin all pawns.
    /// </summary>
    [CreateAssetMenu(menuName = "SnowTD/Characters/Pawn Sprite Set", fileName = "PawnSprites")]
    public sealed class PawnSpriteSet : ScriptableObject
    {
        public const int Facings = 3; // S, E, N

        [Tooltip("[body * 3 + facing]")] public Sprite[] bodies = new Sprite[3 * Facings];
        [Tooltip("[body * 2 + facing] (S, E only)")] public Sprite[] buckles = new Sprite[3 * 2];
        [Tooltip("[body * 3 + facing]")] public Sprite[] blood = new Sprite[3 * Facings];
        [Tooltip("[body * 2 + facing] (S, E only; never mirrored)")] public Sprite[] shadows = new Sprite[3 * 2];
        [Tooltip("[head * 3 + facing]")] public Sprite[] heads = new Sprite[3 * Facings];
        [Tooltip("[(hair - 1) * 3 + facing]")] public Sprite[] hairs = new Sprite[4 * Facings];
        [Tooltip("[(beard - 1) * 2 + facing] (S, E only)")] public Sprite[] beards = new Sprite[2 * 2];
        [Tooltip("[facing]")] public Sprite[] beanies = new Sprite[Facings];

        [Tooltip("Soft contact shadow drawn right under the feet (replaces the projected silhouettes when set).")]
        public Sprite contactShadow;

        [Tooltip("Drawn muzzle flashes (barrel along +X); a shot picks one at random.")]
        public Sprite[] muzzleFlashes = new Sprite[0];

        [Tooltip("Brighter than white, so a muzzle flash glows.")]
        public Material flashMaterial;

        [Tooltip("Work tools in the weapon frame, grip at the centre: [tool - 1] = axe, crowbar, wrench, hammer.")]
        public Sprite[] tools = new Sprite[4];

        [Tooltip("Pixels-per-unit scale: frame units → world (64-unit frame = 1.28 tiles at PPU 100).")]
        public float frameUnitsToWorld = 0.02f;

        public static int FacingIndex(PawnFacing f) => f == PawnFacing.North ? 2 : f == PawnFacing.South ? 0 : 1;

        public Sprite Body(PawnBody b, PawnFacing f) => bodies[(int)b * Facings + FacingIndex(f)];
        public Sprite Blood(PawnBody b, PawnFacing f) => blood[(int)b * Facings + FacingIndex(f)];
        public Sprite Head(PawnHead h, PawnFacing f) => heads[(int)h * Facings + FacingIndex(f)];
        public Sprite Beanie(PawnFacing f) => beanies[FacingIndex(f)];
        public Sprite Tool(PawnTool t) => t == PawnTool.Hands || tools == null || (int)t > tools.Length ? null : tools[(int)t - 1];

        public Sprite Buckle(PawnBody b, PawnFacing f) => f == PawnFacing.North ? null : buckles[(int)b * 2 + FacingIndex(f)];
        public Sprite Shadow(PawnBody b, PawnFacing f) => shadows[(int)b * 2 + (f == PawnFacing.North ? 0 : FacingIndex(f))];

        public Sprite Hair(PawnHair h, PawnFacing f) => h == PawnHair.None ? null : hairs[((int)h - 1) * Facings + FacingIndex(f)];
        public Sprite Beard(PawnBeard b, PawnFacing f) =>
            b == PawnBeard.None || f == PawnFacing.North ? null : beards[((int)b - 1) * 2 + FacingIndex(f)];
    }
}
