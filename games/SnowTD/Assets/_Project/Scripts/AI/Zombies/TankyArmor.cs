using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>
    /// A tanky zombie's armour (after Zombieland): a shield that stops everything from the front arc, a helmet over the
    /// head and a suit over the torso. Each piece soaks damage until its own pool runs out, and its art wears through
    /// five states on the way. Legs are bare. Pure logic, owned by <see cref="Zombie"/>.
    /// </summary>
    public sealed class TankyArmor
    {
        float _suit, _helmet, _shield, _maxSuit, _maxHelmet, _maxShield;

        public float Suit => _suit;
        public float Helmet => _helmet;
        public float Shield => _shield;
        public int SuitWear => Wear(_suit, _maxSuit);
        public int HelmetWear => Wear(_helmet, _maxHelmet);
        public int ShieldWear => Wear(_shield, _maxShield);

        public void Reset(float suit, float helmet, float shield)
        {
            _suit = _maxSuit = suit;
            _helmet = _maxHelmet = helmet;
            _shield = _maxShield = shield;
        }

        /// <summary>Wears the armour down to saved pools (after <see cref="Reset"/> set the full ones).</summary>
        public void Restore(float suit, float helmet, float shield)
        {
            _suit = Mathf.Clamp(suit, 0f, _maxSuit);
            _helmet = Mathf.Clamp(helmet, 0f, _maxHelmet);
            _shield = Mathf.Clamp(shield, 0f, _maxShield);
        }

        /// <summary>Art state for a piece: -1 = gone, 0 = intact … 4 = barely holding.</summary>
        public static int Wear(float health, float max)
        {
            if (health <= 0f || max <= 0f) return -1;
            return Mathf.Clamp(Mathf.FloorToInt((1f - health / max) * 5f), 0, 4);
        }

        /// <summary>Damage left after the armour that covers <paramref name="part"/> takes its share.</summary>
        public float Absorb(BodyPart part, bool fromFront, float amount, float suitAbsorb)
        {
            if (fromFront && _shield > 0f) return Soak(ref _shield, amount, 1f);
            if (part == BodyPart.Head && _helmet > 0f) return Soak(ref _helmet, amount, 1f);
            if (part == BodyPart.Torso && _suit > 0f) return Soak(ref _suit, amount, suitAbsorb);
            return amount;
        }

        /// <summary>Blasts batter every piece at once; returns what reaches the body.</summary>
        public float AbsorbBlast(float amount)
        {
            float share = amount * 0.5f;
            _shield = Mathf.Max(0f, _shield - share);
            _helmet = Mathf.Max(0f, _helmet - share * 0.5f);
            return Soak(ref _suit, amount, 0.5f);
        }

        static float Soak(ref float pool, float amount, float fraction)
        {
            float absorbed = Mathf.Min(pool, amount * fraction);
            pool -= absorbed;
            return amount - absorbed;
        }
    }
}
