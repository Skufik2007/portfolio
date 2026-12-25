using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.AI
{
    public enum ZombieSpecial { None, Exploder, Screamer, Tanky, Miner, Electrifier, Albino, Toxic, Bomber, Spitter }

    [CreateAssetMenu(menuName = "SnowTD/AI/Zombie", fileName = "Zombie")]
    public sealed class ZombieDefinition : ScriptableObject
    {
        public string displayName = "Ходок";
        [Tooltip("Body, head, hair and colour ranges each spawned zombie of this type is rolled from.")]
        public SnowTD.Characters.PawnLookPalette look = new SnowTD.Characters.PawnLookPalette();
        [Tooltip("Uniform scale of the pawn figure (bloaters, brutes).")]
        [Min(0.5f)] public float figureScale = 1f;
        [Tooltip("Zombieland look (body, head, skin palette, wounds, gear); used when the prefab has Zombieland art.")]
        public SnowTD.Characters.ZombieLookPalette zombieLook = new SnowTD.Characters.ZombieLookPalette();

        [Header("Body")]
        [Min(1f)] public float maxHealth = 100f;
        public SurfaceSpec surface = new SurfaceSpec(0f, 1.2f, true);
        [Min(0.1f)] public float radius = 0.32f;
        [Min(0.1f)] public float mass = 0.8f;
        [Tooltip("Blood sprays, drips and stains (Bleeder). Rotten zombie blood is darker than the hero's.")]
        public Color bloodColor = new Color(0.38f, 0.07f, 0.05f, 0.85f);

        [Header("Movement (tiles/s)")]
        [Min(0f)] public float wanderSpeed = 0.6f;
        [Min(0f)] public float moveSpeed = 1.1f;
        [Min(0f)] public float chaseSpeed = 1.6f;
        [Min(0f)] public float panicSpeed = 2.4f;
        [Min(1f)] public float turnSpeed = 240f;
        [Tooltip("Speed multiplier once legs are shot off (crawling).")]
        [Range(0.1f, 1f)] public float crawlSpeedMultiplier = 0.45f;

        [Header("Senses")]
        [Min(0f)] public float sightRange = 9f;
        [Range(10f, 360f)] public float sightFov = 140f;
        [Tooltip("Multiplies the radius of every noise this zombie can hear.")]
        [Min(0f)] public float hearing = 1f;
        [Tooltip("How long a zombie keeps chasing the last seen position, seconds.")]
        [Min(0f)] public float memorySeconds = 6f;

        [Header("Attack")]
        [Min(0f)] public float attackDamage = 12f;
        [Min(0.1f)] public float attackInterval = 1.2f;
        [Min(0.1f)] public float attackRange = 0.75f;
        [Min(0f)] public float structureDamage = 15f;

        [Header("Body parts")]
        public BodyPartWeights hitWeights = new BodyPartWeights(0.18f, 0.57f, 0.25f);
        [Min(1f)] public float headMultiplier = 3f;
        [Tooltip("A headshot of at least this much damage kills outright (0 = never).")]
        [Min(0f)] public float headshotKillDamage = 20f;
        [Min(0f)] public float legMultiplier = 0.6f;
        [Tooltip("Leg damage after which the zombie falls and crawls (0 = never).")]
        [Min(0f)] public float legCrippleDamage = 45f;
        public bool startsCrawling;

        [Header("Special")]
        public ZombieSpecial special;
        [Min(0f)] public float deathBlastRadius = 2.2f;
        [Min(0f)] public float deathBlastDamage = 35f;
        [Min(0f)] public float toxicSeconds = 5f;
        [Min(0f)] public float toxicDamagePerSecond = 6f;
        [Min(0f)] public float screamRadius = 30f;
        [Min(0f)] public float screamCooldown = 15f;
        [Min(0f)] public float screamDuration = 1.2f;
        [Tooltip("Screams send nearby zombies into a rage (radius, tiles).")]
        [Min(0f)] public float screamRageRadius = 8f;

        [Header("Tanky: armour that soaks hits until it breaks")]
        [Min(0f)] public float suitHealth = 320f;
        [Min(0f)] public float helmetHealth = 160f;
        [Min(0f)] public float shieldHealth = 420f;
        [Tooltip("Front arc the shield covers, degrees.")]
        [Range(0f, 360f)] public float shieldArc = 110f;
        [Tooltip("Share of a torso hit the suit absorbs while intact.")]
        [Range(0f, 1f)] public float suitAbsorb = 0.85f;

        [Header("Miner: digs straight through walls")]
        [Min(1f)] public float digDamageMultiplier = 4f;

        [Header("Electrifier: shorts out turrets, lights and generators")]
        [Min(0f)] public float empRadius = 4f;
        [Min(0f)] public float empSeconds = 6f;
        [Min(0.1f)] public float empInterval = 3f;

        [Header("Albino: retching scream, pries doors open")]
        [Min(0f)] public float retchRadius = 3f;
        [Min(0f)] public float retchSeconds = 1.6f;
        [Min(0f)] public float retchCooldown = 12f;
        [Min(0f)] public float doorOpenSeconds = 8f;

        [Header("Bomber: runs in and blows up")]
        [Min(0f)] public float fuseDistance = 1.3f;
        [Min(0f)] public float fuseSeconds = 0.9f;

        [Header("Spitter: stays back and lobs goo")]
        [Min(0f)] public float spitRange = 14f;
        [Min(0f)] public float spitMinRange = 3f;
        [Min(0.1f)] public float spitInterval = 4f;
        [Min(0f)] public float spitDamage = 16f;
        [Min(0f)] public float spitRadius = 1.2f;
        [Min(0.1f)] public float spitFlightSeconds = 1.3f;
        [Min(0f)] public float gooSeconds = 6f;
        [Range(0.05f, 1f)] public float gooSlow = 0.45f;
    }
}
