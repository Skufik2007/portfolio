using System;
using UnityEngine;

namespace SnowTD.Characters
{
    public enum ZombieGear { None, Tanky, Miner, BombVest }

    /// <summary>What one Zombieland-style zombie looks like: body, head, skin, wounds and gear.</summary>
    [Serializable]
    public struct ZombieLook
    {
        public ZombieBody body;
        public int head;
        public Color skin;
        [Tooltip("Up to three wound stains on the torso (index into ZombielandSprites.stains, -1 = none).")]
        public int stainA, stainB, stainC;
        public ZombieGear gear;
        public bool glowing;   // electrifier
        public bool bumps;     // toxic splasher
        public bool albino;

        public static ZombieLook Default => new ZombieLook
        {
            body = ZombieBody.Male, skin = new Color(0.62f, 0.7f, 0.55f), stainA = -1, stainB = -1, stainC = -1,
        };
    }

    /// <summary>Ranges a <see cref="ZombieLook"/> is rolled from, so one zombie type still makes a varied horde.</summary>
    [Serializable]
    public sealed class ZombieLookPalette
    {
        public ZombieBody[] bodies = { ZombieBody.Male, ZombieBody.Female, ZombieBody.Thin };
        [Range(0f, 1f)] public float femaleHeadChance = 0.4f;
        public ZombieGear gear;
        public bool glowing, bumps, albino;
        [Range(0, 3)] public int maxStains = 2;

        public ZombieLook Roll(System.Random rng, ZombielandSprites art)
        {
            var body = bodies != null && bodies.Length > 0 ? bodies[rng.Next(bodies.Length)] : ZombieBody.Male;
            bool female = body == ZombieBody.Female || (body == ZombieBody.Thin && rng.NextDouble() < femaleHeadChance);
            int head = (female ? 6 : 0) + rng.Next(6);
            Color skin = albino ? new Color(0.93f, 0.92f, 0.9f)
                : art != null && art.skins.Length > 0 ? art.skins[rng.Next(art.skins.Length)] : new Color(0.62f, 0.7f, 0.55f);
            int stains = art != null ? art.stains.Length : 0;
            int Stain(int i) => stains > 0 && i < maxStains && rng.NextDouble() < 0.7 ? rng.Next(stains) : -1;
            return new ZombieLook
            {
                body = body, head = head, skin = skin,
                stainA = Stain(0), stainB = Stain(1), stainC = Stain(2),
                gear = gear, glowing = glowing, bumps = bumps, albino = albino,
            };
        }
    }
}
