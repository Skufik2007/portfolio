using SnowTD.AI;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.World;
using UnityEngine;
using UnityEngine.InputSystem;

namespace SnowTD.Survival
{
    /// <summary>
    /// The hero's survival (spec §6) in the game: feeds <see cref="SurvivalState"/> with heat, night and weather, turns
    /// zombie blows into wounds, applies cold and limp penalties to movement and aim, uses a medkit on [5] (one medkit
    /// treats everything), restocks medkits and eats from base storage at the campfire, and kills the hero when the
    /// infection runs its course.
    /// </summary>
    [RequireComponent(typeof(Health), typeof(PlayerController))]
    public sealed class Survivor : MonoBehaviour
    {
        [SerializeField] SurvivalConfig config;
        [SerializeField] InputActionAsset actions;

        readonly System.Random _rng = new System.Random();
        InputAction _medkitKey;
        Health _health;
        PlayerController _player;
        float _damageCarry;
        bool _wasDead;
        ColdStage _lastStage;

        public SurvivalState State { get; private set; }
        public SurvivalConfig Config => config;
        public float Heat01 { get; private set; }

        void Awake()
        {
            _health = GetComponent<Health>();
            _player = GetComponent<PlayerController>();
            State = new SurvivalState(config);
            var map = actions.FindActionMap(InputDefinition.PlayerMap, true);
            _medkitKey = map.FindAction(InputDefinition.QuickSlots[0], true);
            _health.Damaged += OnDamaged;
        }

        void OnDestroy() { if (_health != null) _health.Damaged -= OnDamaged; }

        void OnDamaged(DamageInfo info)
        {
            if (info.Kind != DamageKind.Status && _health.IsAlive) SnowTD.Audio.Sound.Play(SnowTD.Audio.SoundId.Hurt, transform.position);
            if (info.Kind != DamageKind.Melee || info.Source == null || info.Source.GetComponent<Zombie>() == null || !_health.IsAlive) return;
            var wounds = State.OnZombieHit(info.Amount, _rng);
            if ((wounds & WoundResult.Bleeding) != 0) Notifications.Post("Кровотечение — [5] аптечка", NoticeKind.Warning);
            if ((wounds & WoundResult.Fracture) != 0) Notifications.Post("Перелом — [5] аптечка", NoticeKind.Warning);
            if ((wounds & WoundResult.Infected) != 0) Notifications.Post($"Укус: заражение {Mathf.RoundToInt(State.Infection)}% — [5] аптечка", NoticeKind.Warning);
        }

        /// <summary>Uses a medkit (also from tests); returns true if it was used.</summary>
        public bool UseMedkit()
        {
            if (State.UseMedkit(_health.Normalized)) { Notifications.Post("Аптечка применена", NoticeKind.Good); return true; }
            Notifications.Post(State.Medkits <= 0 ? "Нет аптечек — пополните у костра" : "Аптечка сейчас не нужна");
            return false;
        }

        /// <summary>Sudden chill (fell through ice).</summary>
        public void Shock(float degrees) => State.Temperature.Shock(degrees);

        void Update()
        {
            float dt = Time.deltaTime;
            if (dt <= 0f) return;

            if (!_health.IsAlive) { _wasDead = true; ApplyModifiers(1f, 1f, true); return; }
            if (_wasDead) { _wasDead = false; State.Revive(); }

            if (!BuildModeController.Active && _medkitKey.WasPressedThisFrame()) UseMedkit();

            Heat01 = HeatSource.WarmthAt(transform.position);
            bool night = DayNightController.Instance != null && DayNightController.Instance.IsNight;
            float damage = State.Tick(dt, Heat01, night, Weather.ColdMultiplier, out float heal);
            if (heal > 0f) _health.Heal(heal);

            _damageCarry += damage;
            if (_damageCarry >= 1f)
            {
                float whole = Mathf.Floor(_damageCarry);
                _damageCarry -= whole;
                _health.TakeDamage(new DamageInfo(whole, DamageKind.Status, transform.position, Vector2.zero, null));
            }
            if (State.InfectionFatal && _health.IsAlive)
            {
                Notifications.Post("Заражение победило…", NoticeKind.Danger);
                _health.TakeDamage(new DamageInfo(_health.Max * 10f, DamageKind.Status, transform.position, Vector2.zero, null));
            }

            AtCampfire();
            AnnounceCold();
            ApplyModifiers(State.SpeedMultiplier, State.SpreadMultiplier, State.CanSprint);
        }

        void ApplyModifiers(float speed, float spread, bool canSprint)
        {
            _player.SpeedModifier = speed;
            _player.SpreadModifier = spread;
            _player.CanSprint = canSprint;
        }

        /// <summary>At the campfire: restock medkits from base medicine, eat when hungry.</summary>
        void AtCampfire()
        {
            if (BaseStorage.Instance == null) return;
            var core = BaseCore.Current; // no per-frame scene search before the camp is lit
            if (core == null || ((Vector2)core.transform.position - (Vector2)transform.position).sqrMagnitude > config.eatRadius * config.eatRadius) return;
            var bank = BaseStorage.Instance.Bank;
            if (State.MedkitsMissing > 0)
            {
                int got = bank.Take(ResourceType.Medicine, State.MedkitsMissing);
                if (got > 0) { State.AddMedkits(got); Notifications.Post($"Взял аптечки: {got}", NoticeKind.Good); }
            }
            if (!config.hungerEnabled || State.Hunger >= config.eatBelow || bank.Take(ResourceType.Food, 1) < 1) return;
            State.Eat(config.foodPerMeal);
            Notifications.Post("Поел у костра", NoticeKind.Good);
        }

        void AnnounceCold()
        {
            var stage = State.Temperature.Stage;
            if (stage == _lastStage) return;
            if (stage > _lastStage)
                Notifications.Post(stage == ColdStage.Frostbitten ? "Обморожение! Срочно к огню" : "Герой замерзает — нужен костёр", NoticeKind.Warning);
            _lastStage = stage;
        }
    }
}
