using SnowTD.World;
using UnityEngine;

namespace SnowTD.Defense
{
    /// <summary>What is left of a destroyed turret: F salvages part of its cost.</summary>
    public sealed class TurretWreck : Interactable
    {
        Turret _turret;
        string _refund = string.Empty;

        public void Bind(Turret turret, string refund)
        {
            _turret = turret;
            _refund = refund;
        }

        public override string Prompt => string.IsNullOrEmpty(_refund) ? "[F] Разобрать обломки" : $"[F] Разобрать обломки (+{_refund})";
        public override void Interact(GameObject actor) { if (_turret != null) _turret.Salvage(); }
    }
}
