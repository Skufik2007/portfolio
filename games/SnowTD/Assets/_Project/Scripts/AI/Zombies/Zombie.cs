using System;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.AI
{
    public enum ZombieState { Wander, Investigate, Chase, Panic, Stunned, Screaming, Dead }

    /// <summary>
    /// One infected. Holds per-instance state for <see cref="ZombieManager"/> (which runs all AI in one loop),
    /// resolves bullet hits into head / torso / legs, falls into a crawl when its legs are shot off,
    /// and leaves a fading corpse. Pooled: <see cref="Configure"/> turns the shared prefab into any type.
    /// </summary>
    [RequireComponent(typeof(Rigidbody2D), typeof(CircleCollider2D), typeof(Health))]
    public sealed class Zombie : MonoBehaviour, IDamageModifier, IHitLocationSource
    {
        [SerializeField] PawnRenderer pawn;
        [SerializeField] PawnSpriteSet pawnSprites;
        [Tooltip("Zombieland art; when set, zombies are drawn with its bodies, heads and gear.")]
        [SerializeField] ZombielandSprites zombieArt;
        [Tooltip("Spitter blob (shown instead of the pawn for spitters).")]
        [SerializeField] GameObject spitterView;
        [Tooltip("Head lamp of miners, eerie glow of electrifiers.")]
        [SerializeField] UnityEngine.Rendering.Universal.Light2D specialLight;

        static readonly System.Random Rng = new System.Random();

        public ZombieDefinition Definition { get; private set; }
        public Health Health { get; private set; }
        public Rigidbody2D Body { get; private set; }
        public CircleCollider2D Collider { get; private set; }
        public PawnRenderer Pawn => pawn;

        // AI state, owned by ZombieManager.
        public ZombieState State;
        public float Facing;
        public Vector2 TargetPoint;
        /// <summary>Who it is chasing (hero or an ally).</summary>
        public Health Target;
        public float MemoryTimer;
        public float AttackTimer;
        public float ThinkTimer;
        public float StateTimer;
        public float ScreamCooldown;
        public float CorpseTimer;
        // Zombieland behaviour (ZombieManager).
        public float RageTimer;
        public float SpecialTimer;   // EMP, spit, retch cooldowns
        public float FuseTimer = -1f; // bomber: seconds to detonation, -1 = not lit
        public float StuckTimer;
        public Vector2 LastPosition;
        public float StepAccum;
        public bool StepLeft;
        public bool IsRaging => RageTimer > 0f;
        public TankyArmor Armor { get; } = new TankyArmor();
        public ZombielandSprites Art => zombieArt;

        public bool IsCrawling { get; private set; }
        public float LegDamage { get; private set; }
        public BodyPart LastHitPart { get; private set; }
        /// <summary>Who hit it last (kill credit for allies).</summary>
        public GameObject LastAttacker { get; private set; }
        public bool IsAlive => Health != null && Health.IsAlive;
        /// <summary>True when the hit being applied right now struck the head (blood doubles, as in Blood Animations).</summary>
        public bool LastHitWasHead { get; private set; }
        Bleeder _bleeder;
        float _slowFactor = 1f;
        float _slowUntil;

        /// <summary>Slows the zombie for a while (barbed wire, floodlight glare). The strongest slow wins.</summary>
        public void Slow(float factor, float seconds)
        {
            if (Time.time >= _slowUntil || factor < _slowFactor) _slowFactor = Mathf.Clamp(factor, 0.05f, 1f);
            _slowUntil = Mathf.Max(_slowUntil, Time.time + seconds);
        }

        public float SpeedMultiplier => (IsCrawling ? Definition.crawlSpeedMultiplier : 1f) * (Time.time < _slowUntil ? _slowFactor : 1f);

        /// <summary>Raised when a bullet or blast hits; argument is the attacker's position if known.</summary>
        public event Action<Zombie, Vector2> Provoked;

        void Awake()
        {
            Health = GetComponent<Health>();
            Body = GetComponent<Rigidbody2D>();
            Collider = GetComponent<CircleCollider2D>();
            SnowTD.Core.SlipperyBody.Apply(Collider);
            _bleeder = GetComponent<Bleeder>();
            Body.gravityScale = 0f;
            Body.freezeRotation = true;
        }

        public void Configure(ZombieDefinition def)
        {
            Definition = def;
            Health.Configure(def.maxHealth, def.surface);
            Collider.radius = def.radius;
            Collider.enabled = true;
            Body.mass = def.mass;
            Body.simulated = true;
            Body.linearVelocity = Vector2.zero;
            IsCrawling = def.startsCrawling;
            if (_bleeder != null) { _bleeder.BloodColor = def.bloodColor; _bleeder.Lying = IsCrawling; }
            LegDamage = 0f;
            bool spitter = def.special == ZombieSpecial.Spitter && spitterView != null;
            pawn.gameObject.SetActive(!spitter);
            if (spitterView != null) spitterView.SetActive(spitter);
            TintSpitter(Color.white);
            if (zombieArt != null) pawn.ConfigureZombie(zombieArt, def.zombieLook.Roll(Rng, zombieArt));
            else pawn.Configure(pawnSprites, def.look.Roll(Rng));
            Armor.Reset(def.special == ZombieSpecial.Tanky ? def.suitHealth : 0f, def.special == ZombieSpecial.Tanky ? def.helmetHealth : 0f,
                def.special == ZombieSpecial.Tanky ? def.shieldHealth : 0f);
            if (specialLight != null)
            {
                specialLight.enabled = def.special == ZombieSpecial.Miner || def.special == ZombieSpecial.Electrifier;
                specialLight.color = def.special == ZombieSpecial.Miner ? new Color(1f, 0.92f, 0.7f) : new Color(0.45f, 0.75f, 1f);
                specialLight.pointLightOuterRadius = def.special == ZombieSpecial.Miner ? 3.5f : 2.2f;
            }
            RageTimer = 0f;
            Target = null;
            LastAttacker = null;
            SpecialTimer = UnityEngine.Random.Range(0.5f, 2f);
            FuseTimer = -1f;
            StuckTimer = 0f;
            LastPosition = transform.position;
            pawn.transform.localScale = Vector3.one * def.figureScale;
            pawn.SetPose(IsCrawling ? PawnPose.Lying : PawnPose.Standing, instant: true);
            pawn.SetWeapon(null);
            State = ZombieState.Wander;
            Facing = UnityEngine.Random.Range(0f, 360f);
            ThinkTimer = UnityEngine.Random.Range(0f, 0.25f);
            AttackTimer = 0f;
            MemoryTimer = 0f;
            ScreamCooldown = 0f;
            CorpseTimer = 0f;
        }

        public float ModifyIncomingDamage(in DamageInfo info, float amount, out bool kill)
        {
            kill = false;
            LastHitWasHead = false;
            if (info.Source != null) LastAttacker = info.Source;
            if (info.Source != null) Provoked?.Invoke(this, info.Source.transform.position);
            if (Definition != null && Definition.special == ZombieSpecial.Tanky && info.Kind == DamageKind.Explosion)
            {
                amount = Armor.AbsorbBlast(amount);
                UpdateArmorArt();
            }
            if (info.Kind != DamageKind.Bullet || Definition == null) return amount;

            Vector2 center = transform.position;
            Vector2 dir = info.Direction.sqrMagnitude > 0f ? info.Direction.normalized : Vector2.right;
            Vector2 toCenter = center - info.Point;
            float lateral = Mathf.Abs(dir.x * toCenter.y - dir.y * toCenter.x) / Mathf.Max(0.05f, Definition.radius);
            float facingRad = (Facing + 90f) * Mathf.Deg2Rad;
            float facingDot = Vector2.Dot(new Vector2(Mathf.Cos(facingRad), Mathf.Sin(facingRad)), -dir);

            var weights = Definition.hitWeights;
            if (IsCrawling) weights.legs = 0f; // nothing left to cripple
            LastHitPart = BodyPartModel.Pick(weights, lateral, facingDot, (float)Rng.NextDouble());

            if (Definition.special == ZombieSpecial.Tanky)
            {
                bool fromFront = facingDot >= Mathf.Cos(Definition.shieldArc * 0.5f * Mathf.Deg2Rad);
                bool helmeted = LastHitPart == BodyPart.Head && Armor.Helmet > 0f;
                amount = Armor.Absorb(LastHitPart, fromFront, amount, Definition.suitAbsorb);
                UpdateArmorArt();
                if (amount <= 0.01f)
                {
                    FxPool.SpawnGlow(info.Point, new Color(1f, 0.85f, 0.5f, 0.9f), 0.08f, 0.35f, 0.12f); // ricochet off the plating
                    return 0f;
                }
                if (helmeted) return amount; // a helmet takes the headshot's punch: no instant kill, no head multiplier
            }

            switch (LastHitPart)
            {
                case BodyPart.Head:
                    LastHitWasHead = true;
                    kill = Definition.headshotKillDamage > 0f && amount >= Definition.headshotKillDamage;
                    return amount * Definition.headMultiplier;
                case BodyPart.Legs:
                    float legs = amount * Definition.legMultiplier;
                    LegDamage += amount;
                    if (!IsCrawling && Definition.legCrippleDamage > 0f && LegDamage >= Definition.legCrippleDamage) BecomeCrawler();
                    return legs;
                default:
                    return amount;
            }
        }

        /// <summary>Spitter blob swelling before a shot (0 = resting, 1 = about to spit).</summary>
        public void SpitterPulse(float charge01)
        {
            if (spitterView == null || !spitterView.activeSelf) return;
            float s = 1f + Mathf.Clamp01(charge01) * 0.12f + Mathf.Sin(Time.time * 3f) * 0.02f;
            spitterView.transform.localScale = new Vector3(s, 2f - s, 1f);
        }

        void TintSpitter(Color color)
        {
            if (spitterView == null) return;
            foreach (var sr in spitterView.GetComponentsInChildren<SpriteRenderer>(true)) sr.color = color;
        }

        void UpdateArmorArt() => pawn.SetArmorWear(Armor.SuitWear, Armor.HelmetWear, Armor.ShieldWear);

        public SnowTD.Saves.ZombieSave Capture() => new SnowTD.Saves.ZombieSave
        {
            definition = Definition.name, position = transform.position, health = Health.Current, crawling = IsCrawling, legDamage = LegDamage,
            suit = Armor.Suit, helmet = Armor.Helmet, shield = Armor.Shield,
            hunting = State == ZombieState.Chase || State == ZombieState.Investigate, target = TargetPoint,
        };

        /// <summary>Back to a saved state, right after spawning; a hunter heads for where it last knew its prey to be.</summary>
        public void Restore(SnowTD.Saves.ZombieSave save)
        {
            Health.Restore(save.health);
            LegDamage = save.legDamage;
            Armor.Restore(save.suit, save.helmet, save.shield);
            if (Definition.special == ZombieSpecial.Tanky) UpdateArmorArt();
            if (save.crawling && !IsCrawling)
            {
                IsCrawling = true;
                if (_bleeder != null) _bleeder.Lying = true;
                pawn.SetPose(PawnPose.Lying, instant: true, slide: false);
            }
            if (!save.hunting) return;
            State = ZombieState.Investigate;
            TargetPoint = save.target;
        }

        public void BecomeCrawler()
        {
            if (IsCrawling) return;
            IsCrawling = true;
            if (_bleeder != null) _bleeder.Lying = true;
            pawn.SetPose(PawnPose.Lying, slide: false); // it keeps crawling from where it stands
            FxPool.Spawn(transform.position, new Color(0.45f, 0.15f, 0.12f, 0.9f), 0.2f, 0.8f, 0.5f);
        }

        /// <summary>Turns the zombie into a non-colliding corpse decal.</summary>
        public void MakeCorpse(float seconds)
        {
            State = ZombieState.Dead;
            CorpseTimer = seconds;
            Collider.enabled = false;
            Body.linearVelocity = Vector2.zero;
            Body.simulated = false;
            pawn.SetPose(PawnPose.Lying);
            pawn.SetMotion(0f);
            pawn.SetTint(new Color(0.62f, 0.58f, 0.55f, 1f));
            TintSpitter(new Color(0.55f, 0.55f, 0.5f, 1f));
        }
    }
}
