using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.Defense
{
    public enum TurretTargetPriority { Nearest, Strongest, Special }

    public enum TurretFireKind
    {
        /// <summary>Flat trajectory through <see cref="ProjectileSystem"/>; needs line of sight.</summary>
        Direct,
        /// <summary>Lobbed shell that ignores walls and explodes on landing; aims at the densest crowd.</summary>
        Mortar,
        /// <summary>Short cone of fire that burns and ignites; uses fuel.</summary>
        Flame,
        /// <summary>Floodlight: does not shoot; lights its target for other turrets and dazzles zombies in the beam.</summary>
        Spotlight,
    }

    /// <summary>
    /// Static defence numbers and art. Balance follows the Fortifications - Industrial defs
    /// (RimWorld cells = world units, 60 ticks = 1 s), scaled down to SnowTD's hordes.
    /// </summary>
    [CreateAssetMenu(menuName = "SnowTD/Defense/Turret", fileName = "Turret")]
    public sealed class TurretDefinition : ScriptableObject
    {
        public string displayName = "Турель";
        public Sprite icon;
        [Tooltip("Static carriage; drawn unrotated.")]
        public Sprite baseSprite;
        [Tooltip("Rotating gun; artwork points along +X with the pivot at the rotation centre.")]
        public Sprite gunSprite;
        [Tooltip("Longest side in world units; 0 keeps the sprite's import size.")]
        [Min(0f)] public float baseSize;
        [Tooltip("Longest side in world units; 0 keeps the sprite's import size.")]
        [Min(0f)] public float gunSize;

        [Header("Structure")]
        [Tooltip("Cells the turret occupies; zombies path through them as a breakable structure.")]
        public Vector2Int footprint = new Vector2Int(2, 2);
        [Min(0.05f)] public float colliderRadius = 0.8f;
        [Min(1f)] public float maxHealth = 750f;
        public SurfaceSpec surface = new SurfaceSpec(4f, 6f, false);

        [Tooltip("Shot or flame sound (filled by the editor setup).")]
        public SnowTD.Audio.SoundId fireSound;

        [Header("Aiming")]
        public TurretFireKind fireKind = TurretFireKind.Direct;
        [Min(0f)] public float minRange = 2f;
        [Min(1f)] public float range = 20f;
        [Tooltip("Gun traverse, degrees per second.")]
        [Min(1f)] public float turnSpeed = 90f;
        [Tooltip("Fires once the gun is within this many degrees of the aim point.")]
        [Min(0.1f)] public float aimTolerance = 3f;
        [Tooltip("Lay time after acquiring a new target (RimWorld warmup).")]
        [Min(0f)] public float warmupSeconds = 1f;
        [Min(1)] public int burstCount = 1;
        [Min(0f)] public float burstInterval = 0.15f;
        [Tooltip("Reload between bursts (RimWorld turretBurstCooldownTime).")]
        [Min(0.05f)] public float cooldownSeconds = 3f;
        [Tooltip("Random half-angle added to every direct shot, degrees.")]
        [Min(0f)] public float spreadDegrees = 0.5f;

        [Header("Direct fire")]
        public AmmoType ammo;
        [Min(1f)] public float muzzleVelocity = 90f;
        [Min(0f)] public float damageMultiplier = 1f;
        [Tooltip("Muzzle distance from the rotation centre along the barrel.")]
        [Min(0f)] public float muzzleOffset = 1.2f;

        [Header("Mortar")]
        public Sprite shellSprite;
        [Min(0f)] public float shellDamage = 120f;
        [Min(0.1f)] public float shellRadius = 2.5f;
        [Min(0f)] public float shellPenetration = 2f;
        [Min(0.1f)] public float shellFlightSeconds = 2.2f;
        [Tooltip("Landing scatter around the aim point, world units (RimWorld forcedMissRadius).")]
        [Min(0f)] public float scatterRadius = 1.5f;

        [Header("Shotgun")]
        [Min(1)] public int pelletsPerShot = 1;
        [Min(0f)] public float pelletSpreadDegrees = 0f;
        [Tooltip("Impulse pushing zombies hit inside the cone back (shotgun turret).")]
        [Min(0f)] public float knockback = 0f;

        [Header("Flame")]
        [Min(1f)] public float flameConeDegrees = 40f;
        [Min(0f)] public float flameDamage = 14f;
        [Min(0f)] public float igniteSeconds = 4f;

        [Header("Spotlight")]
        [Min(1f)] public float beamConeDegrees = 22f;
        [Range(0.05f, 1f)] public float beamSlowFactor = 0.6f;
        public bool requiresPower;

        [Header("Ammunition (from base storage)")]
        public SnowTD.Economy.ResourceType ammoResource = SnowTD.Economy.ResourceType.Ammo;
        [Tooltip("0 = needs no ammunition (floodlight).")]
        [Min(0)] public int ammoCapacity = 100;
        [Tooltip("Units of the resource each shot (bullet, shell, flame puff) consumes.")]
        [Min(0)] public int ammoPerShot = 1;

        [Header("Targeting and upgrades")]
        public TurretTargetPriority defaultPriority = TurretTargetPriority.Nearest;
        [Range(1, 3)] public int maxLevel = 3;
        [Tooltip("Cost of each upgrade step (level 2, level 3).")]
        public SnowTD.Economy.ResourceAmount[] upgradeCost = System.Array.Empty<SnowTD.Economy.ResourceAmount>();
        [Tooltip("Per level above 1: damage, range and health grow by these fractions; cooldown shrinks.")]
        [Range(0f, 1f)] public float upgradeDamage = 0.25f;
        [Range(0f, 0.5f)] public float upgradeRange = 0.1f;
        [Range(0f, 1f)] public float upgradeHealth = 0.3f;
        [Range(0f, 0.5f)] public float upgradeCooldown = 0.12f;

        [Header("Feedback")]
        [Min(0f)] public float noiseRadius = 35f;
        [Range(0f, 1f)] public float cameraShake = 0.25f;
        [Tooltip("How far the gun slides back along the barrel on each shot.")]
        [Min(0f)] public float recoilDistance = 0.18f;
        public Color muzzleFlashColor = new Color(1f, 0.75f, 0.4f, 0.95f);
    }
}
