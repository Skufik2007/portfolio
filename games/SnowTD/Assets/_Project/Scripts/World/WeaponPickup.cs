using SnowTD.Characters;
using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>A weapon lying on a rack. F takes it into an empty slot, or swaps it with the weapon in hand.</summary>
    public sealed class WeaponPickup : Interactable
    {
        [SerializeField] WeaponDefinition weapon;
        [SerializeField] AmmoType bonusAmmo;
        [SerializeField, Min(0)] int bonusCount;

        public override string Prompt => weapon != null ? $"[F] Взять: {weapon.displayName}" : string.Empty;

        public override void Interact(GameObject actor)
        {
            if (weapon == null || !actor.TryGetComponent(out PlayerWeapons arsenal)) return;
            var previous = arsenal.TakeWeapon(weapon, bonusAmmo, bonusCount);
            bonusCount = 0;
            weapon = previous;
            if (weapon == null) gameObject.SetActive(false);
        }
    }
}
