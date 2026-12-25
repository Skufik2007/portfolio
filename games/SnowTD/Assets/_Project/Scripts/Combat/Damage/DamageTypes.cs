using System;
using UnityEngine;

namespace SnowTD.Combat
{
    public enum DamageKind { Bullet, Explosion, Fire, Melee, Status } // Status: bleeding, cold, hunger, infection

    public readonly struct DamageInfo
    {
        public readonly float Amount;
        public readonly DamageKind Kind;
        public readonly Vector2 Point;
        public readonly Vector2 Direction;
        public readonly GameObject Source;
        public readonly float IgniteSeconds;

        public DamageInfo(float amount, DamageKind kind, Vector2 point, Vector2 direction, GameObject source, float igniteSeconds = 0f)
        {
            Amount = amount;
            Kind = kind;
            Point = point;
            Direction = direction;
            Source = source;
            IgniteSeconds = igniteSeconds;
        }
    }

    /// <summary>Anything a bullet can hit: tells it the armor class and thickness at the hit point.</summary>
    public interface ISurface
    {
        SurfaceProps GetSurface(Vector2 point);
    }

    public interface IDamageable : ISurface
    {
        bool IsAlive { get; }
        void TakeDamage(in DamageInfo info);
    }

    /// <summary>Lets a component on the same object reshape incoming damage (body parts, armor plates).</summary>
    public interface IDamageModifier
    {
        /// <returns>Final damage; set <paramref name="kill"/> to finish the target regardless of health.</returns>
        float ModifyIncomingDamage(in DamageInfo info, float amount, out bool kill);
    }

    public interface IStatusReceiver
    {
        void Ignite(float seconds);
        void Stun(float seconds);
    }

    [Serializable]
    public struct SurfaceSpec
    {
        [Tooltip("0 flesh · 1 thin wood/fence · 2 log wall · 4 sheet metal · 6 concrete")]
        [Min(0f)] public float armorClass;
        [Tooltip("Penetration power spent getting through.")]
        [Min(0f)] public float thickness;
        public bool isFlesh;

        public SurfaceSpec(float armorClass, float thickness, bool isFlesh)
        {
            this.armorClass = armorClass;
            this.thickness = thickness;
            this.isFlesh = isFlesh;
        }

        public SurfaceProps ToProps() => new SurfaceProps(armorClass, thickness, isFlesh);
    }
}
