using UnityEngine;

namespace SnowTD.Combat
{
    [CreateAssetMenu(menuName = "SnowTD/Combat/Weapon", fileName = "Weapon")]
    public sealed class WeaponDefinition : ScriptableObject
    {
        public string displayName = "Оружие";
        public Sprite icon;
        [Tooltip("Side-view sprite held by the pawn; grip at the sprite pivot.")]
        public Sprite heldSprite;
        public WeaponStats stats = new WeaponStats();
        public WeaponMotion motion = new WeaponMotion();
    }
}
