using UnityEngine;

namespace SnowTD.Characters
{
    [CreateAssetMenu(menuName = "SnowTD/Config/Player", fileName = "PlayerConfig")]
    public sealed class PlayerConfig : ScriptableObject
    {
        [Header("Movement (units/s, 1 unit = 1 tile)")]
        [Min(0f)] public float walkSpeed = 3.2f;
        [Min(1f)] public float sprintMultiplier = 1.65f;
        [Range(0.1f, 1f)] public float crouchMultiplier = 0.5f;
        [Range(0.1f, 1f)] public float aimMultiplier = 0.7f;
        [Tooltip("Units/s² for speeding up and slowing down.")]
        [Min(0.1f)] public float acceleration = 28f;
        [Tooltip("Degrees per second the body turns toward the cursor.")]
        [Min(1f)] public float turnSpeed = 900f;

        [Header("Stamina")]
        [Min(1f)] public float staminaMax = 100f;
        [Min(0f)] public float sprintDrainPerSecond = 22f;
        [Min(0f)] public float staminaRegenPerSecond = 16f;
        [Min(0f)] public float staminaRegenDelay = 0.9f;
        [Min(0f)] public float staminaRestartThreshold = 25f;

        [Header("Lean (Q / E)")]
        [Tooltip("How far the view/shot origin shifts sideways, in tiles.")]
        [Min(0f)] public float leanDistance = 1f;
        [Min(0.1f)] public float leanSpeed = 8f;
        [Tooltip("Fraction of the lean offset applied to the visible sprite.")]
        [Range(0f, 1f)] public float leanVisualFactor = 0.35f;

        [Header("Vision")]
        [Range(30f, 180f)] public float visionFov = 110f;
        [Tooltip("Tiles the vision cone reaches in front of the hero.")]
        [Min(1f)] public float visionRange = 16f;
        [Tooltip("Tiles the hero senses all around (behind and to the sides).")]
        [Min(0f)] public float peripheralRange = 2.5f;
        [Range(32, 720)] public int visionRays = 240;
        [Tooltip("Tint laid over everything the hero cannot see (alpha = strength).")]
        public Color visionFogColor = new Color(0.04f, 0.07f, 0.12f, 0.45f);

        public MovementParams ToMovementParams() =>
            new MovementParams(walkSpeed, sprintMultiplier, crouchMultiplier, aimMultiplier);
    }
}
