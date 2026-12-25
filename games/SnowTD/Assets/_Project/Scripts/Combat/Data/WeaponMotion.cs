using System;
using SnowTD.Audio;
using UnityEngine;

namespace SnowTD.Combat
{
    public enum CasingKind { None, Brass, Shell }

    /// <summary>What leaves the weapon when a reload starts.</summary>
    public enum ReloadDrop { None, Magazine, SpentCasings }

    /// <summary>
    /// How a held weapon moves, sounds and what it throws out: recoil, muzzle flash, casings, the reload drop.
    /// Muzzle and ejection port are in held-sprite units from its pivot (the hand), barrel along +X.
    /// </summary>
    [Serializable]
    public sealed class WeaponMotion
    {
        [Header("Recoil")]
        [Tooltip("How far the weapon jumps back along the barrel (world units).")]
        [Min(0f)] public float kickBack = 0.05f;
        [Tooltip("How far the muzzle climbs (degrees).")]
        [Min(0f)] public float kickDegrees = 6f;

        [Header("Muzzle flash")]
        [Min(0f)] public float flashSize = 1f;
        [Tooltip("Stretch along the barrel (rifles are long, shotguns short).")]
        [Min(0.1f)] public float flashLength = 1f;
        [Tooltip("Stretch across the barrel (shotguns are wide).")]
        [Min(0.1f)] public float flashWidth = 1f;

        [Header("Casings")]
        public CasingKind casing = CasingKind.Brass;
        [Tooltip("Seconds after the shot the casing leaves (pump or bolt cycle); 0 = at once.")]
        [Min(0f)] public float casingDelay;
        public ReloadDrop reloadDrop = ReloadDrop.Magazine;

        [Header("Sound (filled by the editor setup)")]
        public SoundId shot;
        public SoundId reload;

        [Header("Held sprite points (filled by the editor setup)")]
        public Vector2 muzzle = new Vector2(0.5f, 0f);
        public Vector2 ejectPort = new Vector2(0.12f, 0.03f);
    }
}
