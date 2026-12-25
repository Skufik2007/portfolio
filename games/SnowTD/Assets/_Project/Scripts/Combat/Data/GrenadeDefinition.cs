using UnityEngine;

namespace SnowTD.Combat
{
    [CreateAssetMenu(menuName = "SnowTD/Combat/Grenade", fileName = "Grenade")]
    public sealed class GrenadeDefinition : ScriptableObject
    {
        public string displayName = "Осколочная";
        public GrenadeKind kind;
        public Color tint = Color.gray;
        [Min(0.1f)] public float fuseSeconds = 2.5f;
        public bool detonateOnImpact;
        [Min(1f)] public float maxThrowDistance = 11f;
        [Min(0.1f)] public float flightDamping = 2.2f;
        [Range(0f, 1f)] public float bounciness = 0.45f;
        [Min(0.1f)] public float radius = 4f;
        [Min(0f)] public float damage = 120f;
        [Min(0f)] public float penetration = 1.5f;
        [Min(0f)] public float stunSeconds = 4f;
        [Min(0f)] public float areaSeconds = 8f;
        [Min(0f)] public float areaDamagePerSecond = 18f;
        [Min(0f)] public float igniteSeconds = 4f;
        [Range(0f, 1f)] public float cameraShake = 0.6f;
        [Min(0f)] public float noiseRadius = 35f;
    }
}
