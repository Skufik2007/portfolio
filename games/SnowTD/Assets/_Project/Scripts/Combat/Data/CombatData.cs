using System;
using UnityEngine;

namespace SnowTD.Combat
{
    public enum Caliber { Pistol9, Revolver357, Gauge12, Rifle545, Rifle762, Bolt, Cannon57 }

    [Flags]
    public enum FireMode { None = 0, Semi = 1, Burst = 2, Auto = 4 }

    public enum ReloadKind { Tactical, Fast }

    public enum GrenadeKind { Frag, Incendiary, Flash, Smoke }

    /// <summary>Weapon numbers kept as a plain serializable class so logic and tests do not need a ScriptableObject.</summary>
    [Serializable]
    public sealed class WeaponStats
    {
        public Caliber caliber = Caliber.Pistol9;
        public FireMode fireModes = FireMode.Semi;
        [Min(1)] public int burstCount = 3;
        [Min(1f)] public float roundsPerMinute = 400f;
        [Min(1)] public int magazineSize = 15;
        [Min(1)] public int pelletsPerShot = 1;

        [Header("Reload")]
        [Min(0.05f)] public float tacticalReloadSeconds = 1.8f;
        [Min(0.05f)] public float fastReloadSeconds = 1.2f;
        [Tooltip("Loads one round per cycle (pump shotgun, revolver, bolt rifle). Fast reload is unavailable.")]
        public bool singleRoundReload;
        [Min(0.05f)] public float perRoundSeconds = 0.5f;

        [Header("Accuracy (degrees, half-angle)")]
        [Min(0f)] public float baseSpread = 2.5f;
        [Min(0f)] public float moveSpreadAdd = 3f;
        [Min(0f)] public float sprintSpreadAdd = 9f;
        [Range(0.05f, 1f)] public float aimSpreadMultiplier = 0.45f;
        [Range(0.05f, 1f)] public float crouchSpreadMultiplier = 0.75f;
        [Min(0f)] public float bloomPerShot = 1.2f;
        [Min(0f)] public float bloomMax = 8f;
        [Min(0f)] public float bloomRecoveryPerSecond = 10f;
        [Tooltip("Extra half-angle for each pellet relative to the shot direction (shotguns).")]
        [Min(0f)] public float pelletSpread;

        [Header("Recoil")]
        [Min(0f)] public float recoilKick = 1.5f;
        [Min(0f)] public float recoilRecoveryPerSecond = 12f;
        [Range(0f, 1f)] public float cameraShake = 0.12f;

        [Header("Ballistics")]
        [Min(1f)] public float muzzleVelocity = 60f;
        [Min(1f)] public float range = 28f;
        [Min(0f)] public float damageMultiplier = 1f;
        [Min(0f)] public float noiseRadius = 22f;

        public float SecondsPerShot => 60f / roundsPerMinute;
    }

    [Serializable]
    public struct AmmoStack
    {
        public AmmoType type;
        [Min(0)] public int count;
    }

    [Serializable]
    public struct GrenadeStack
    {
        public GrenadeDefinition type;
        [Min(0)] public int count;
    }
}
