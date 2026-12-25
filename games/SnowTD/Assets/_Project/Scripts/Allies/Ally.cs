using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.Research;
using SnowTD.Survival;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Allies
{
    /// <summary>
    /// A friendly survivor (spec §8): walks the base on friendly paths (through its own doors, never through walls),
    /// carries out its order, shoots the nearest visible zombie with its weapon (magazine, reload, reserve topped up
    /// at the campfire), does its skill's work (build/repair, refill turrets, treat the wounded), feels the cold and
    /// takes wounds like the hero, falls when beaten and can be picked up within the revive window, otherwise dies for
    /// good. Speaks up ("Перезаряжаюсь", "Меня укусили"), gains levels from kills. Radio squad members are temporary.
    /// </summary>
    [RequireComponent(typeof(Rigidbody2D), typeof(CircleCollider2D), typeof(Health))]
    public sealed class Ally : MonoBehaviour, IReviveTarget
    {
        [SerializeField] AllyDefinition definition;
        [SerializeField] PawnRenderer pawn;
        [SerializeField] PawnSpriteSet pawnSprites;
        [SerializeField] SurvivalConfig survival;
        [SerializeField, Min(1f)] float reviveWindow = 30f;
        [SerializeField, Min(0.5f)] float reviveSeconds = 3f;
        [SerializeField, Min(0.5f)] float workReach = 1.6f;
        [SerializeField, Min(1f)] float workRadius = 22f;
        [SerializeField, Min(1f)] float followDistance = 2.2f;

        static readonly List<Ally> AllAllies = new List<Ally>();
        public static IReadOnlyList<Ally> All => AllAllies;
        static readonly int[] LevelKills = { 0, 5, 15, 30, 50 };

        readonly System.Random _rng = new System.Random();
        readonly UpkeepWorker _worker = new UpkeepWorker();
        WeaponDefinition _weapon;
        readonly RaycastHit2D[] _hit = new RaycastHit2D[1];
        Rigidbody2D _body;
        CircleCollider2D _collider;
        Health _health;
        Transform _hero;
        Health _heroHealth;
        Survivor _heroSurvivor;
        Zombie _target;
        Zombie _focus; // ordered target
        ResourceNode _gatherNode;
        ResourceNodeKind? _gatherKind;
        public Carry Carry { get; } = new Carry(10f);
        ContactFilter2D _losFilter;
        float _retarget, _fireTimer, _reloadTimer, _reloadTotal, _downTimer, _reviveWork, _resupplyCarry, _healCarry, _damageCarry, _lookAngle;
        float _sayUntil, _ammoWarnedAt = -100f, _leaveAt = float.MaxValue;
        int _magazine, _reserve;
        bool _leaving, _retreatingInFear;
        Vector2 _exit;

        public AllyDefinition Definition => definition;
        public string DisplayName => definition != null ? definition.displayName : name;
        public Health Health => _health;
        public SurvivalState Survival { get; private set; }
        public AllyOrder Order { get; private set; }
        public Vector2 HoldPoint { get; private set; }
        public Transform GuardTarget { get; private set; }
        public bool IsDowned { get; private set; }
        public bool IsDead { get; private set; }
        public bool IsTemporary => definition != null && definition.temporary;
        public int Kills { get; private set; }
        public int Level { get; private set; } = 1;
        public int Magazine => _magazine;
        public int Reserve => _reserve;
        public string Speech { get; private set; } = string.Empty;
        public bool Speaking => Time.time < _sayUntil;
        public float SecondsLeft => _leaveAt == float.MaxValue ? -1f : Mathf.Max(0f, _leaveAt - Time.time);
        public Vector2 Position => transform.position;
        public float ReviveProgress01 => Mathf.Clamp01(_reviveWork / reviveSeconds);
        public float DownSecondsLeft => IsDowned ? _downTimer : 0f;
        public PawnLook Look => definition != null ? definition.look : PawnLook.Default;

        void Awake()
        {
            _body = GetComponent<Rigidbody2D>();
            _collider = GetComponent<CircleCollider2D>();
            SlipperyBody.Apply(_collider);
            _health = GetComponent<Health>();
            _body.gravityScale = 0f;
            _body.freezeRotation = true;
            _losFilter = new ContactFilter2D { useLayerMask = true, layerMask = Layers.ObstaclesMask, useTriggers = false };
            _health.Died += OnDied;
            _health.Damaged += OnDamaged;
            if (definition != null) Init(definition);
        }

        /// <summary>Sets who this is (spawned survivors and radio squads).</summary>
        public void Init(AllyDefinition def, float temporarySeconds = -1f, Vector2? exit = null)
        {
            definition = def;
            name = def.displayName;
            _health.Configure(def.maxHealth, new SurfaceSpec(0f, 1f, true));
            Survival = new SurvivalState(survival);
            pawn.Configure(pawnSprites, def.look);
            Arm(def.weapon);
            _reserve = def.reserveRounds;
            Order = def.defaultOrder;
            HoldPoint = transform.position;
            if (temporarySeconds > 0f) _leaveAt = Time.time + temporarySeconds;
            _exit = exit ?? (Vector2)transform.position;
        }

        void OnEnable()
        {
            AllAllies.Add(this);
            if (!IsDowned && !IsDead) ZombieTargets.Add(_health);
        }

        void OnDisable()
        {
            AllAllies.Remove(this);
            ZombieTargets.Remove(_health);
            Revive.Remove(this);
        }

        void Start()
        {
            Door.RegisterFriendly(_collider);
            var hero = FindFirstObjectByType<PlayerController>();
            if (hero != null)
            {
                _hero = hero.transform;
                _heroHealth = hero.GetComponent<Health>();
                _heroSurvivor = hero.GetComponent<Survivor>();
            }
        }

        // ---------- orders ----------

        public void Command(AllyOrder order, Vector2? point = null, Transform guard = null)
        {
            if (IsDead || _leaving) return;
            Order = order;
            if (point.HasValue) HoldPoint = point.Value;
            GuardTarget = guard;
            _focus = null;
            if (order != AllyOrder.Gather) { _gatherNode = null; _gatherKind = null; }
            _retreatingInFear = false;
            Say(order switch
            {
                AllyOrder.Follow => "Иду за тобой",
                AllyOrder.Hold => "Держу позицию",
                AllyOrder.Guard => "Охраняю",
                AllyOrder.Work => "Займусь стройкой",
                AllyOrder.Refill => "Пополню турели",
                AllyOrder.Heal => "Займусь ранеными",
                AllyOrder.Gather => "Пойду добывать",
                AllyOrder.Craft => "Иду в мастерскую",
                _ => "Отхожу на базу",
            });
        }

        /// <summary>The gun this ally fights with.</summary>
        public WeaponDefinition Weapon => _weapon;

        /// <summary>Hands this ally another gun (from the arsenal) with a full magazine; returns the one given back.</summary>
        public WeaponDefinition Arm(WeaponDefinition weapon)
        {
            var old = _weapon;
            _weapon = weapon;
            pawn.SetWeapon(weapon != null ? weapon.heldSprite : null, weapon != null ? weapon.motion : null);
            _magazine = weapon != null ? weapon.stats.magazineSize : 0;
            _reloadTimer = 0f;
            return old;
        }

        /// <summary>Attack this zombie: close to firing range with a clear shot and keep shooting it until it falls.</summary>
        public void OrderAttack(Zombie zombie)
        {
            if (IsDead || _leaving || zombie == null) return;
            Order = AllyOrder.Hold;
            GuardTarget = null;
            HoldPoint = transform.position;
            _focus = zombie;
            _target = zombie;
            Say("Вижу цель");
        }

        public Zombie Focus => _focus;

        /// <summary>Gather from this node, then from the nearest of the same kind, hauling to base storage.</summary>
        public void OrderGather(ResourceNode node)
        {
            if (IsDead || _leaving || node == null) return;
            Command(AllyOrder.Gather, node.Position);
            _gatherNode = node;
            _gatherKind = node.Kind;
        }

        public void Say(string text, float seconds = 2.5f)
        {
            Speech = text;
            _sayUntil = Time.time + seconds;
        }

        // ---------- damage, downed, death ----------

        void OnDamaged(DamageInfo info)
        {
            if (info.Kind != DamageKind.Status && _health.IsAlive) SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.Hurt, transform.position, 1.08f);
            if (info.Kind != DamageKind.Melee || info.Source == null || info.Source.GetComponent<Zombie>() == null || !_health.IsAlive) return;
            var wounds = Survival.OnZombieHit(info.Amount, _rng);
            if ((wounds & WoundResult.Infected) != 0) Say("Меня укусили!");
            else if ((wounds & WoundResult.Bleeding) != 0) Say("Кровь идёт!");
        }

        void OnDied()
        {
            ZombieTargets.Remove(_health);
            _target = null;
            _body.linearVelocity = Vector2.zero;
            pawn.SetPose(PawnPose.Lying);
            pawn.SetMotion(0f);
            if (IsTemporary) { Die(); return; }
            SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.Hurt, transform.position, 0.8f);
            IsDowned = true;
            _downTimer = reviveWindow;
            _reviveWork = 0f;
            _collider.enabled = false;
            Revive.Add(this);
            Say("Я ранен! Помогите!", 4f);
            Notifications.Post($"{DisplayName} ранен — поднимите (F) за {Mathf.RoundToInt(reviveWindow)} с", NoticeKind.Danger);
        }

        public bool AddReviveWork(float seconds)
        {
            if (!IsDowned) return false;
            _reviveWork += seconds;
            if (_reviveWork < reviveSeconds) return false;
            IsDowned = false;
            Revive.Remove(this);
            _collider.enabled = true;
            _health.Revive(0.35f);
            Survival.TreatWounds();
            pawn.SetPose(PawnPose.Standing);
            ZombieTargets.Add(_health);
            Say("Спасибо, я в строю");
            Notifications.Post($"{DisplayName} снова в строю", NoticeKind.Good);
            return true;
        }

        void Die()
        {
            IsDowned = false;
            IsDead = true;
            Revive.Remove(this);
            _collider.enabled = false;
            pawn.SetTint(new Color(0.6f, 0.58f, 0.56f, 1f));
            if (!IsTemporary) Notifications.Post($"{DisplayName} погиб", NoticeKind.Danger);
            Destroy(gameObject, IsTemporary ? 3f : 20f);
        }

        // ---------- saves ----------

        public SnowTD.Saves.AllySave Capture() => new SnowTD.Saves.AllySave
        {
            definition = definition.name, position = transform.position, health = _health.Current, kills = Kills, level = Level,
            body = Survival.Capture(), weapon = SnowTD.Saves.SaveCatalog.Id(_weapon), magazine = _magazine, reserve = _reserve,
            order = (int)Order, holdPoint = HoldPoint, guards = GuardTarget != null,
            guardPoint = GuardTarget != null ? (Vector2)GuardTarget.position : Vector2.zero,
            gather = _gatherKind.HasValue ? (int)_gatherKind.Value : -1, carry = SnowTD.Saves.RunSaver.Counts(Carry.Get),
            downed = IsDowned, downSeconds = _downTimer, secondsLeft = _leaving ? 0f : SecondsLeft, exit = _exit,
        };

        /// <summary>Back to a saved state, right after spawning; a downed ally lies where they fell and the clock runs on.</summary>
        public void Restore(SnowTD.Saves.AllySave save, WeaponDefinition weapon, Transform guard)
        {
            Kills = save.kills;
            Level = Mathf.Clamp(save.level, 1, LevelKills.Length);
            _health.SetMax(definition.maxHealth * (1f + 0.1f * (Level - 1)));
            _health.Restore(save.health);
            Survival.Restore(save.body);
            Arm(weapon);
            _magazine = weapon != null ? Mathf.Clamp(save.magazine, 0, weapon.stats.magazineSize) : 0;
            _reserve = Mathf.Max(0, save.reserve);
            Order = (AllyOrder)save.order;
            HoldPoint = save.holdPoint;
            GuardTarget = guard;
            _gatherKind = save.gather >= 0 ? (ResourceNodeKind)save.gather : (ResourceNodeKind?)null;
            SnowTD.Saves.RunSaver.Fill(Carry, save.carry);
            if (!save.downed) return;
            IsDowned = true;
            _downTimer = save.downSeconds;
            _collider.enabled = false;
            ZombieTargets.Remove(_health);
            pawn.SetPose(PawnPose.Lying, instant: true);
            Revive.Add(this);
        }

        // ---------- per frame ----------

        void Update()
        {
            float dt = Time.deltaTime;
            if (dt <= 0f || IsDead || definition == null) return;
            if (IsDowned)
            {
                _downTimer -= dt;
                if (_downTimer <= 0f) Die();
                return;
            }

            TickSurvival(dt);
            if (!_health.IsAlive) return;
            if (!_leaving && Time.time >= _leaveAt) BeginLeaving();
            CheckCourage();
            SelfCare();
            Resupply(dt);
            Combat(dt);
            ShowReload();

            Vector2 move = _leaving ? Leave() : Movement(dt);
            float speed = definition.moveSpeed * Survival.SpeedMultiplier * GroundSurface.SpeedAt(transform.position);
            _body.linearVelocity = Vector2.MoveTowards(_body.linearVelocity, move * speed, 20f * dt);
            Vector2 look = _target != null ? (Vector2)_target.transform.position - (Vector2)transform.position : _body.linearVelocity;
            if (look.sqrMagnitude > 0.01f) { pawn.SetLookDirection(look); _lookAngle = Mathf.Atan2(look.y, look.x) * Mathf.Rad2Deg; }
            pawn.SetMotion(Mathf.Clamp01(_body.linearVelocity.magnitude / Mathf.Max(0.1f, definition.moveSpeed)));
        }

        void TickSurvival(float dt)
        {
            float cold = Weather.ColdMultiplier * (definition.trait == AllyTrait.Walrus ? 0.5f : 1f);
            bool night = DayNightController.Instance != null && DayNightController.Instance.IsNight;
            float damage = Survival.Tick(dt, HeatSource.WarmthAt(transform.position), night, cold, out float heal);
            if (heal > 0f) _health.Heal(heal);
            _damageCarry += damage;
            if (_damageCarry >= 1f)
            {
                float whole = Mathf.Floor(_damageCarry);
                _damageCarry -= whole;
                _health.TakeDamage(new DamageInfo(whole, DamageKind.Status, transform.position, Vector2.zero, null));
            }
            if (Survival.InfectionFatal && _health.IsAlive)
                _health.TakeDamage(new DamageInfo(_health.Max * 10f, DamageKind.Status, transform.position, Vector2.zero, null));
        }

        /// <summary>Uses one of their medkits on bleeding, a broken bone, a bad bite, or bad wounds once out of the fight.</summary>
        void SelfCare()
        {
            bool urgent = Survival.Bleeding || Survival.Fracture || Survival.Infection > 40f;
            bool hurt = _health.Normalized < 0.4f && _target == null;
            if ((urgent || hurt) && Survival.UseMedkit(_health.Normalized)) Say("Лечусь аптечкой");
        }

        /// <summary>The coward falls back to base when hurt and returns to duty once patched up.</summary>
        void CheckCourage()
        {
            if (definition.trait != AllyTrait.Coward) return;
            if (!_retreatingInFear && _health.Normalized < 0.5f && Order != AllyOrder.Retreat)
            {
                _retreatingInFear = true;
                Say("Я туда не пойду!");
            }
            else if (_retreatingInFear && _health.Normalized > 0.8f) _retreatingInFear = false;
        }

        /// <summary>Empties the carry at the storehouse (the campfire on maps without journey rules).</summary>
        void Unload()
        {
            if (Carry.IsEmpty) return;
            var drop = Stockpile.NearestDrop(transform.position);
            if (drop == null || ((Vector2)drop.position - (Vector2)transform.position).sqrMagnitude > 9f) return;
            Carry.DepositAll(BaseStorage.Instance.Bank);
            Say("Добыча на складе", 1.5f);
        }

        /// <summary>Tops up rounds and medkits from base storage near the campfire.</summary>
        void Resupply(float dt)
        {
            if (BaseStorage.Instance == null) return;
            Unload();
            var core = FlowFieldService.Instance != null ? FlowFieldService.Instance.Core : null;
            if (core == null || ((Vector2)core.position - (Vector2)transform.position).sqrMagnitude > 9f) return;
            if (Survival.MedkitsMissing > 0) Survival.AddMedkits(BaseStorage.Instance.Bank.Take(ResourceType.Medicine, Survival.MedkitsMissing));
            if (_reserve >= definition.reserveRounds) return;
            _resupplyCarry += 40f * dt;
            int want = Mathf.Min(Mathf.FloorToInt(_resupplyCarry), definition.reserveRounds - _reserve);
            if (want <= 0) return;
            _resupplyCarry -= want;
            _reserve += BaseStorage.Instance.Bank.Take(ResourceType.Ammo, want);
        }

        // ---------- combat ----------

        float Spread
        {
            get
            {
                if (_weapon == null) return 0f;
                float s = _weapon.stats.baseSpread * Survival.SpreadMultiplier * (1f - 0.08f * (Level - 1));
                if (definition.trait == AllyTrait.Marksman) s *= 0.6f;
                if (_body.linearVelocity.sqrMagnitude > 0.2f) s += _weapon.stats.moveSpreadAdd * 0.5f;
                return s;
            }
        }

        float Range => _weapon == null ? 0f : Mathf.Min(definition.sightRange, _weapon.stats.range) * (definition.trait == AllyTrait.Marksman ? 1.2f : 1f);

        void Combat(float dt)
        {
            var weapon = _weapon;
            if (weapon == null || definition.ammo == null) return;
            _fireTimer -= dt;
            if (_reloadTimer > 0f)
            {
                _reloadTimer -= dt;
                if (_reloadTimer <= 0f)
                {
                    int load = Mathf.Min(weapon.stats.magazineSize - _magazine, _reserve);
                    _magazine += load;
                    _reserve -= load;
                }
                return;
            }

            _retarget -= dt;
            if (_retarget <= 0f || _target == null || !_target.IsAlive) { _retarget = 0.3f; _target = PickTarget(); }
            if (_target == null) return;

            if (_magazine <= 0)
            {
                if (_reserve <= 0) { if (Time.time - _ammoWarnedAt > 15f) { _ammoWarnedAt = Time.time; Say("Патроны кончились!"); } return; }
                _reloadTimer = _reloadTotal = weapon.stats.singleRoundReload ? weapon.stats.perRoundSeconds * weapon.stats.magazineSize : weapon.stats.tacticalReloadSeconds;
                Say("Перезаряжаюсь!", 1.5f);
                if (_reserve < weapon.stats.magazineSize * 2 && Time.time - _ammoWarnedAt > 20f) { _ammoWarnedAt = Time.time; Say("Патроны кончаются"); }
                return;
            }
            if (_fireTimer > 0f) return;

            Vector2 from = transform.position;
            Vector2 to = (Vector2)_target.transform.position - from;
            if (BlocksFriend(from, _target.transform.position)) return; // never fires through the hero or a friend
            _fireTimer = weapon.stats.SecondsPerShot * (weapon.stats.fireModes.HasFlag(FireMode.Auto) ? 1.6f : 1.4f);
            float baseAngle = Mathf.Atan2(to.y, to.x) * Mathf.Rad2Deg;
            float angle = baseAngle + Gaussian() * Spread;
            Vector2 muzzle = from + Dir(baseAngle) * 0.45f;
            for (int p = 0; p < weapon.stats.pelletsPerShot; p++)
            {
                float a = angle + (weapon.stats.pelletsPerShot > 1 ? Gaussian() * weapon.stats.pelletSpread : 0f);
                ProjectileSystem.Instance?.Fire(muzzle, Dir(a), definition.ammo, weapon.stats.damageMultiplier, weapon.stats.muzzleVelocity, weapon.stats.range, gameObject);
            }
            _magazine--;
            pawn.Fire();
            NoiseEvents.Emit(from, weapon.stats.noiseRadius * 0.8f);
        }

        void ShowReload()
        {
            var weapon = _weapon;
            bool active = weapon != null && _reloadTimer > 0f && _reloadTotal > 0f;
            float elapsed = _reloadTotal - _reloadTimer, progress = 0f;
            if (active)
                progress = weapon.stats.singleRoundReload
                    ? Mathf.Repeat(elapsed / Mathf.Max(0.05f, weapon.stats.perRoundSeconds), 1f)
                    : elapsed / _reloadTotal;
            pawn.SetReload(active, progress, active && weapon.stats.singleRoundReload);
        }

        Zombie PickTarget()
        {
            var manager = ZombieManager.Instance;
            if (manager == null) return null;
            Vector2 from = transform.position;
            if (_focus != null && _focus.IsAlive && ((Vector2)_focus.transform.position - from).sqrMagnitude <= Range * Range && Clear(from, _focus.transform.position))
                return _focus;
            float best = Range * Range;
            Zombie pick = null;
            foreach (var z in manager.Active)
            {
                if (!z.IsAlive) continue;
                float d = ((Vector2)z.transform.position - from).sqrMagnitude;
                if (d >= best || !Clear(from, z.transform.position)) continue;
                best = d;
                pick = z;
            }
            return pick;
        }

        bool Clear(Vector2 from, Vector2 to)
        {
            Vector2 d = to - from;
            float len = d.magnitude;
            return len < 0.01f || Physics2D.Raycast(from, d / len, _losFilter, _hit, len) == 0;
        }

        bool BlocksFriend(Vector2 from, Vector2 to)
        {
            if (_hero != null && _heroHealth != null && _heroHealth.IsAlive && NearSegment(_hero.position, from, to, 0.5f)) return true;
            foreach (var a in AllAllies)
                if (a != this && !a.IsDowned && !a.IsDead && NearSegment(a.transform.position, from, to, 0.45f)) return true;
            return false;
        }

        static bool NearSegment(Vector2 p, Vector2 a, Vector2 b, float radius)
        {
            Vector2 ab = b - a;
            float t = Mathf.Clamp01(Vector2.Dot(p - a, ab) / Mathf.Max(1e-4f, ab.sqrMagnitude));
            return t > 0.02f && t < 0.98f && (a + ab * t - p).sqrMagnitude < radius * radius;
        }

        float Gaussian() => (float)((_rng.NextDouble() + _rng.NextDouble() + _rng.NextDouble()) / 1.5 - 1.0);
        static Vector2 Dir(float deg) => new Vector2(Mathf.Cos(deg * Mathf.Deg2Rad), Mathf.Sin(deg * Mathf.Deg2Rad));

        /// <summary>Kill credit from the roster; levels up at 5, 15, 30 and 50 kills (+10% health, steadier aim).</summary>
        public void AddKill()
        {
            Kills++;
            if (Level >= LevelKills.Length || Kills < LevelKills[Level]) return;
            Level++;
            _health.SetMax(definition.maxHealth * (1f + 0.1f * (Level - 1)));
            Say($"Уровень {Level}!");
            Notifications.Post($"{DisplayName}: уровень {Level}", NoticeKind.Good);
        }

        // ---------- movement and work ----------

        Vector2 Movement(float dt)
        {
            Vector2 pos = transform.position;
            var core = FlowFieldService.Instance != null ? FlowFieldService.Instance.Core : null;
            var order = _retreatingInFear ? AllyOrder.Retreat : Order;

            if (_focus != null)
            {
                if (!_focus.IsAlive) { _focus = null; HoldPoint = pos; }
                else if (!_retreatingInFear)
                {
                    Vector2 fp = _focus.transform.position;
                    bool inRange = (fp - pos).sqrMagnitude <= Range * Range * 0.7f && Clear(pos, fp);
                    if (!inRange) return Toward(fp, Range * 0.6f);
                    HoldPoint = pos;
                    return Vector2.zero;
                }
            }

            // A medic tends anyone wounded nearby whatever the order, unless zombies are right there.
            if ((order == AllyOrder.Heal || definition.skill == AllySkill.Medic) && order != AllyOrder.Retreat && !ZombieClose(pos, 5f))
            {
                var patient = FindPatient(pos, order == AllyOrder.Heal ? workRadius : 7f);
                if (patient.health != null) return Treat(patient, pos, dt);
            }

            switch (order)
            {
                case AllyOrder.Follow:
                    if (_hero == null) return Vector2.zero;
                    return Toward(_hero.position, followDistance);
                case AllyOrder.Hold:
                    return Toward(HoldPoint, 0.4f);
                case AllyOrder.Guard:
                    if (GuardTarget == null) { Order = AllyOrder.Hold; return Vector2.zero; }
                    return Toward(GuardTarget.position, 1.8f);
                case AllyOrder.Work:
                case AllyOrder.Refill:
                    return Work(pos, core, order, dt);
                case AllyOrder.Retreat:
                    return core != null ? Toward(core.position, 1.6f) : Vector2.zero;
                case AllyOrder.Gather:
                    return Gather(pos, dt);
                case AllyOrder.Craft:
                    return Craft(pos, core, dt);
                default:
                    return core != null ? Toward(core.position, 2.5f) : Vector2.zero; // heal order with nobody hurt: wait at the fire
            }
        }

        Vector2 Work(Vector2 pos, Transform core, AllyOrder order, float dt)
        {
            Vector2 center = core != null ? (Vector2)core.position : pos;
            bool building = order == AllyOrder.Work;
            if (_worker.Job == UpkeepJob.None || Time.frameCount % 15 == 0)
                _worker.Find(center, workRadius, build: building, refill: !building, repair: building);
            if (_worker.Job == UpkeepJob.None) return Toward(center, 2.5f);
            Vector2 job = _worker.JobPosition;
            if ((job - pos).sqrMagnitude > workReach * workReach) return Toward(job, workReach * 0.8f);
            pawn.SetWork(_worker.Tool, job, _worker.Feedback);
            float bonus = definition.skill == (building ? AllySkill.Builder : AllySkill.Mechanic) ? 1.5f : 1f;
            if (!_worker.Work(dt, definition.buildSpeed * bonus, definition.refillPerSecond * bonus, definition.repairPerSecond * bonus))
                _worker.Find(center, workRadius, build: building, refill: !building, repair: building);
            return Vector2.zero;
        }

        /// <summary>Works at the nearest workbench (research, then the crafting queue); a mechanic works half again as fast.</summary>
        Vector2 Craft(Vector2 pos, Transform core, float dt)
        {
            var bench = Workbench.Nearest(pos, 200f);
            if (bench == null)
            {
                if (Time.frameCount % 600 == 0) Say("Нужен верстак");
                return core != null ? Toward(core.position, 2.5f) : Vector2.zero;
            }
            if ((bench.Position - pos).sqrMagnitude > 1.5f * 1.5f) return Toward(bench.Position, 1.2f);
            if (!Workshop.Current.HasWork)
            {
                if (Time.frameCount % 900 == 0) Say("На верстаке нечего делать");
                return Vector2.zero;
            }
            pawn.SetWork(PawnTool.Hammer, bench.Position, bench);
            bool mechanic = definition.skill == AllySkill.Mechanic;
            bench.AddWork(dt * (mechanic ? 1.5f : 1f), mechanic ? $"{DisplayName}, механик ×1,5" : DisplayName);
            return Vector2.zero;
        }

        /// <summary>Gathers into the carry until full, hauls it to the storehouse, comes back for more.</summary>
        Vector2 Gather(Vector2 pos, float dt)
        {
            if (_gatherNode != null && _gatherNode.IsDepleted) _gatherNode = null;
            if (_gatherNode == null) _gatherNode = ResourceNode.Nearest(HoldPoint, workRadius, _gatherKind);
            var next = _gatherNode != null ? _gatherNode.Next : null;
            bool full = Carry.IsFull || (next.HasValue && Carry.Room(next.Value) <= 0);
            if (full || (_gatherNode == null && !Carry.IsEmpty))
            {
                var drop = Stockpile.NearestDrop(pos);
                if (drop != null) return Toward(drop.position, 1.5f); // unloaded in Unload
                if (Time.frameCount % 600 == 0) Say("Некуда нести — нужен склад");
                return Vector2.zero;
            }
            if (_gatherNode == null)
            {
                if (Time.frameCount % 400 == 0) Say("Тут больше нечего брать");
                return Toward(HoldPoint, 0.5f);
            }
            if ((_gatherNode.Position - pos).sqrMagnitude > 1.3f * 1.3f) return Toward(_gatherNode.Position, 1.1f);
            bool trees = _gatherNode.Kind == ResourceNodeKind.Tree;
            float bonus = (trees && definition.skill == AllySkill.Builder) || (!trees && definition.skill == AllySkill.Mechanic) ? 1.5f : 1f;
            pawn.SetWork(_gatherNode.Tool, _gatherNode.Position, _gatherNode);
            _gatherNode.Work(dt * bonus, Carry);
            return Vector2.zero;
        }

        (Health health, SurvivalState state, Vector2 position) FindPatient(Vector2 from, float radius)
        {
            (Health, SurvivalState, Vector2) best = (null, null, default);
            float bestD = radius * radius;
            void Consider(Health h, SurvivalState s, Vector2 p)
            {
                if (h == null || !h.IsAlive) return;
                bool hurt = h.Normalized < 0.85f || (s != null && (s.Bleeding || s.Fracture));
                float d = (p - from).sqrMagnitude;
                if (hurt && d < bestD) { bestD = d; best = (h, s, p); }
            }
            if (_heroHealth != null) Consider(_heroHealth, _heroSurvivor != null ? _heroSurvivor.State : null, _hero.position);
            foreach (var a in AllAllies)
                if (!a.IsDowned && !a.IsDead) Consider(a._health, a.Survival, a.transform.position);
            return best;
        }

        /// <summary>Treats a patient: dresses wounds and restores health, paying base medicine (1 per dressing, 1 per 30 HP).</summary>
        Vector2 Treat((Health health, SurvivalState state, Vector2 position) patient, Vector2 pos, float dt)
        {
            if ((patient.position - pos).sqrMagnitude > workReach * workReach) return Toward(patient.position, workReach * 0.8f);
            var bank = BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;
            if (bank == null || bank.Get(ResourceType.Medicine) <= 0)
            {
                if (Time.frameCount % 300 == 0) Say("Нет медикаментов");
                return Vector2.zero;
            }
            if (patient.state != null && (patient.state.Bleeding || patient.state.Fracture) && bank.Take(ResourceType.Medicine, 1) == 1)
            {
                patient.state.TreatWounds();
                Say("Перевязал");
            }
            pawn.SetWork(PawnTool.Hands, patient.position);
            float bonus = definition.skill == AllySkill.Medic ? 1.5f : 1f;
            float heal = definition.healPerSecond * bonus * dt;
            _healCarry += heal;
            if (_healCarry >= 30f)
            {
                if (bank.Take(ResourceType.Medicine, 1) < 1) return Vector2.zero;
                _healCarry -= 30f;
            }
            patient.health.Heal(heal);
            return Vector2.zero;
        }

        bool ZombieClose(Vector2 pos, float radius)
        {
            var manager = ZombieManager.Instance;
            if (manager == null) return false;
            foreach (var z in manager.Active)
                if (z.IsAlive && ((Vector2)z.transform.position - pos).sqrMagnitude < radius * radius) return true;
            return false;
        }

        /// <summary>Walks toward a point on friendly paths, stopping within <paramref name="stop"/>.</summary>
        Vector2 Toward(Vector2 goal, float stop)
        {
            Vector2 pos = transform.position;
            Vector2 to = goal - pos;
            float dist = to.magnitude;
            if (dist <= stop) return Vector2.zero;
            if (dist < 4f && Clear(pos, goal)) return to / dist;
            var service = FlowFieldService.Instance;
            if (service != null && service.TryStep(service.FriendlyFieldTo(goal), pos, out var dir, out _) && dir != Vector2.zero) return dir;
            return to / dist;
        }

        void BeginLeaving()
        {
            _leaving = true;
            Say("Наше время вышло, уходим", 3f);
        }

        Vector2 Leave()
        {
            if (((Vector2)transform.position - _exit).sqrMagnitude < 1f) { Destroy(gameObject); return Vector2.zero; }
            return Toward(_exit, 0.5f);
        }
    }
}
