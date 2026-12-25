using UnityEngine;

namespace SnowTD.Combat
{
    [CreateAssetMenu(menuName = "SnowTD/Combat/Ammo Type", fileName = "Ammo")]
    public sealed class AmmoType : ScriptableObject
    {
        public string displayName = "обычн.";
        public Caliber caliber;
        [Min(0f)] public float damage = 30f;
        [Tooltip("Penetration power compared with a target's armor class; spent by thickness on the way through.")]
        [Min(0f)] public float penetration = 2f;
        [Tooltip("Fraction of damage kept after each penetrated body or obstacle.")]
        [Range(0f, 1f)] public float damageRetainedPerPenetration = 0.6f;
        [Tooltip("Damage multiplier against unarmored flesh (expansive rounds > 1).")]
        [Min(0f)] public float fleshMultiplier = 1f;
        [Tooltip("Damage fraction still dealt when the round fails to penetrate armor.")]
        [Range(0f, 1f)] public float bluntFraction = 0.15f;
        public bool incendiary;
        [Min(0f)] public float igniteSeconds = 3f;
        public Color tracerColor = new Color(1f, 0.83f, 0.48f, 1f);
    }
}
