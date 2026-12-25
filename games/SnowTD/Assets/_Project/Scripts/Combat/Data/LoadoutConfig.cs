using UnityEngine;
using System;

namespace SnowTD.Combat
{
    [CreateAssetMenu(menuName = "SnowTD/Combat/Loadout", fileName = "Loadout")]
    public sealed class LoadoutConfig : ScriptableObject
    {
        [Tooltip("Slots 1–4.")]
        public WeaponDefinition[] weapons = new WeaponDefinition[4];
        public AmmoStack[] ammo = Array.Empty<AmmoStack>();
        public GrenadeStack[] grenades = Array.Empty<GrenadeStack>();
    }
}
