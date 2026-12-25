using System;
using UnityEngine;

namespace SnowTD.Characters
{
    public enum PawnBody { Thin, Average, Fat }
    public enum PawnHead { Human, Zombie, Screamer }
    public enum PawnHair { None, Short, Long, Bun, Curly }
    public enum PawnBeard { None, Full, Mustache }
    public enum PawnFacing { South, East, North, West }
    public enum PawnPose { Standing, Crouched, Lying }
    /// <summary>What a pawn holds while working; Hands = searching, treating, picking someone up.</summary>
    public enum PawnTool { Hands, Axe, Crowbar, Wrench, Hammer }

    /// <summary>Something a pawn works on; told the moment each blow lands so it can shake, chip or drip.</summary>
    public interface IWorkTarget
    {
        void Struck(Vector2 from);
    }

    /// <summary>A work target that sounds different from what the tool alone suggests (a crowbar on a wreck rings like metal).</summary>
    public interface IWorkSound
    {
        SnowTD.Audio.SoundId WorkSound { get; }
    }

    /// <summary>What one pawn looks like: which layers to stack and how to tint them.</summary>
    [Serializable]
    public struct PawnLook
    {
        public PawnBody body;
        public PawnHead head;
        public PawnHair hair;
        public PawnBeard beard;
        public bool beanie;
        public bool bloody;
        public Color cloth;
        public Color skin;
        public Color hairColor;
        public Color hatColor;

        public static PawnLook Default => new PawnLook
        {
            body = PawnBody.Average, head = PawnHead.Human, hair = PawnHair.Short,
            cloth = new Color32(0x3e, 0x5f, 0x7a, 0xff), skin = new Color32(0xe2, 0xb4, 0x8c, 0xff),
            hairColor = new Color32(0x3b, 0x2c, 0x22, 0xff), hatColor = new Color32(0xb8, 0x43, 0x2e, 0xff),
        };
    }

    /// <summary>
    /// Ranges a <see cref="PawnLook"/> is rolled from, so a horde of one zombie type still looks varied.
    /// </summary>
    [Serializable]
    public sealed class PawnLookPalette
    {
        public PawnBody body = PawnBody.Average;
        public PawnHead head = PawnHead.Zombie;
        public PawnHair[] hairs = { PawnHair.Short, PawnHair.Long, PawnHair.Curly, PawnHair.None };
        [Range(0f, 1f)] public float beardChance = 0.25f;
        [Range(0f, 1f)] public float beanieChance = 0f;
        public bool bloody = true;
        public Color[] cloths = { new Color32(0x5f, 0x5a, 0x4e, 0xff) };
        public Color[] skins = { new Color32(0xa9, 0xb5, 0x9a, 0xff) };
        public Color[] hairColors = { new Color32(0x3b, 0x3a, 0x30, 0xff) };
        public Color[] hatColors = { new Color32(0x6b, 0x2e, 0x26, 0xff) };

        public PawnLook Roll(System.Random rng)
        {
            T Pick<T>(T[] options, T fallback) => options != null && options.Length > 0 ? options[rng.Next(options.Length)] : fallback;
            return new PawnLook
            {
                body = body,
                head = head,
                hair = Pick(hairs, PawnHair.None),
                beard = rng.NextDouble() < beardChance ? (rng.Next(2) == 0 ? PawnBeard.Full : PawnBeard.Mustache) : PawnBeard.None,
                beanie = rng.NextDouble() < beanieChance,
                bloody = bloody,
                cloth = Pick(cloths, Color.gray),
                skin = Pick(skins, Color.white),
                hairColor = Pick(hairColors, Color.black),
                hatColor = Pick(hatColors, Color.red),
            };
        }
    }
}
