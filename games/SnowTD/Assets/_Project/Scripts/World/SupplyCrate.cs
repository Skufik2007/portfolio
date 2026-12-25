using SnowTD.Characters;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>Test-range ammo box: tops carried ammo and grenades back up to the loadout amounts.</summary>
    public sealed class SupplyCrate : Interactable
    {
        public override string Prompt => "[F] Пополнить патроны и гранаты";

        public override void Interact(GameObject actor)
        {
            if (actor.TryGetComponent(out PlayerWeapons weapons)) weapons.RefillFromLoadout();
            if (actor.TryGetComponent(out PlayerGrenades grenades)) grenades.RefillFromLoadout();
        }
    }
}
