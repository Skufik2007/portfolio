using UnityEngine;

namespace SnowTD.Characters
{
    public enum ZombieBody { Thin, Male, Female, Fat, Hulk }

    /// <summary>
    /// Zombie art from the Zombieland RimWorld mod (Andreas Pardeike, MIT — see Art/Sprites/Zombieland/LICENSE.txt):
    /// naked bodies and heads tinted by skin colour, wound stains, and the special zombies' gear in five wear states.
    /// Arrays are indexed by facing (South, East, North; West mirrors East). Filled by the editor setup.
    /// </summary>
    [CreateAssetMenu(menuName = "SnowTD/Characters/Zombieland Sprites", fileName = "ZombielandSprites")]
    public sealed class ZombielandSprites : ScriptableObject
    {
        public const int Facings = 3;
        public const int WearStates = 5;
        public const int HeadCount = 12; // gender × width × shape

        [Tooltip("[body * 3 + facing]")] public Sprite[] bodies = new Sprite[5 * Facings];
        [Tooltip("[head * 3 + facing]; head = gender * 6 + width * 3 + shape")] public Sprite[] heads = new Sprite[HeadCount * Facings];
        [Tooltip("Electrifier glow per body (Hulk uses Male): [body * 3 + facing]")] public Sprite[] glows = new Sprite[5 * Facings];
        public Sprite[] stains = System.Array.Empty<Sprite>();
        [Tooltip("Skin palette rolled for every zombie.")] public Color[] skins = System.Array.Empty<Color>();

        [Tooltip("[wear * 3 + facing]; wear 0 = intact … 4 = nearly destroyed")] public Sprite[] tankySuit = new Sprite[WearStates * Facings];
        [Tooltip("[wear * 3 + facing]")] public Sprite[] tankyHelmet = new Sprite[WearStates * Facings];
        [Tooltip("[wear * 2 + facing] (S, E; carried on the far side when facing north)")] public Sprite[] tankyShield = new Sprite[WearStates * 2];
        [Tooltip("[facing]")] public Sprite[] minerHelmet = new Sprite[Facings];
        [Tooltip("[facing]")] public Sprite[] bombVest = new Sprite[Facings];
        public Sprite[] bumps = System.Array.Empty<Sprite>();
        public Sprite rageEye, bombLight, toxicAura, shine, spitBall, blood;
        public Sprite[] arcs = System.Array.Empty<Sprite>();
        public Sprite[] confused = System.Array.Empty<Sprite>();
        public Sprite[] stickyGoo = System.Array.Empty<Sprite>();
        [Tooltip("Spitter blob layers: back, middle, front.")] public Sprite[] spitter = new Sprite[3];

        public static int FacingIndex(PawnFacing f) => f == PawnFacing.North ? 2 : f == PawnFacing.South ? 0 : 1;

        public Sprite Body(ZombieBody b, PawnFacing f) => bodies[(int)b * Facings + FacingIndex(f)];
        public Sprite Head(int head, PawnFacing f) => heads[Mathf.Clamp(head, 0, HeadCount - 1) * Facings + FacingIndex(f)];
        public Sprite Glow(ZombieBody b, PawnFacing f) => glows[(int)b * Facings + FacingIndex(f)];
        public Sprite Suit(int wear, PawnFacing f) => tankySuit[Wear(wear) * Facings + FacingIndex(f)];
        public Sprite Helmet(int wear, PawnFacing f) => tankyHelmet[Wear(wear) * Facings + FacingIndex(f)];
        public Sprite Shield(int wear, PawnFacing f) => tankyShield[Wear(wear) * 2 + (f == PawnFacing.North ? 0 : FacingIndex(f))];
        public Sprite Miner(PawnFacing f) => minerHelmet[FacingIndex(f)];
        public Sprite Vest(PawnFacing f) => bombVest[FacingIndex(f)];

        static int Wear(int w) => Mathf.Clamp(w, 0, WearStates - 1);
    }
}
