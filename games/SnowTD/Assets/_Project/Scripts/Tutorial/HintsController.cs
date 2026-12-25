using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Defense;
using SnowTD.Economy;
using SnowTD.Survival;
using SnowTD.UI;
using SnowTD.World;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.UIElements;

namespace SnowTD.Tutorial
{
    /// <summary>
    /// First-day hints on a journey map (added by <see cref="Location"/>): watches what is going on, shows one card
    /// under the clock and ticks it off when the player does the thing. Never pauses the game and takes no clicks;
    /// one key hides the card, the switch is in the settings. What is finished goes into the save.
    /// </summary>
    public sealed class HintsController : MonoBehaviour
    {
        const float StepSeconds = 0.2f;

        readonly HashSet<string> _built = new HashSet<string>();
        InputActionAsset _actions;
        InputAction _hide;
        PlayerController _hero;
        PlayerWeapons _weapons;
        PlayerGrenades _grenades;
        PlayerBuilder _builder;
        Survivor _survivor;
        Health _health;
        DeparturePanel _departure;
        VisualElement _card;
        Label _topic, _text, _hideLabel;
        BuildableDefinition _turretDef;

        Vector2 _lastPosition;
        float _walked, _step, _lastLoad, _lastHunger;
        int _directShots, _lastShots, _thrown;
        bool _reloaded, _usedMedkit, _gathered, _delivered, _ate, _refilled;
        int _lastTurretAmmo = -1;
        Turret _lowTurret;

        public static HintsController Instance { get; private set; }
        public HintBook Book { get; private set; }
        /// <summary>The card is on screen.</summary>
        public bool Visible { get; private set; }

        void Awake()
        {
            Instance = this;
            Book = new HintBook(Hints());
            ConstructionSite.Completed += OnBuilt;
        }

        void OnDestroy()
        {
            if (Instance == this) Instance = null;
            ConstructionSite.Completed -= OnBuilt;
        }

        void Start()
        {
            _hero = FindFirstObjectByType<PlayerController>();
            _weapons = _hero.GetComponent<PlayerWeapons>();
            _grenades = _hero.GetComponent<PlayerGrenades>();
            _builder = _hero.GetComponent<PlayerBuilder>();
            _survivor = _hero.GetComponent<Survivor>();
            _health = _hero.GetComponent<Health>();
            _actions = _builder.Actions;
            _hide = _actions.FindActionMap(InputDefinition.PlayerMap, true).FindAction(InputDefinition.HideHint, true);
            _departure = FindFirstObjectByType<DeparturePanel>();
            foreach (var d in BuildModeController.Instance.Catalog.items)
                if (_turretDef == null && d != null && d.prefab != null && d.prefab.GetComponent<Turret>() != null) _turretDef = d;

            var hud = FindFirstObjectByType<WorldHudController>();
            var root = hud != null ? hud.GetComponent<UIDocument>().rootVisualElement : null;
            _card = root?.Q("hint-card");
            _topic = root?.Q<Label>("hint-topic");
            _text = root?.Q<Label>("hint-text");
            _hideLabel = root?.Q<Label>("hint-hide");
            if (_hideLabel != null) _hideLabel.text = $"[{KeyNames.Of(_actions, InputDefinition.HideHint)}] скрыть";
            Remember();
        }

        void OnBuilt(BuildableDefinition def)
        {
            if (def.IsWall) _built.Add("wall");
            if (def.prefab == null) return;
            if (def.prefab.GetComponent<Stockpile>() != null) _built.Add("stockpile");
            if (def.prefab.GetComponent<Turret>() != null) _built.Add("turret");
        }

        // ---------- the list, most pressing first ----------

        IEnumerable<Hint> Hints()
        {
            yield return new Hint
            {
                Id = "shoot", Topic = "Бой", Limit = 25f,
                Text = () => Direct
                    ? "{Aim} — прицелиться, {Fire} — стрелять. Бейте в голову: из прицела разброс меньше"
                    : "Герой и бойцы стреляют сами. {Order} по зомби — атаковать его. {ToggleControl} — взять героя в руки и стрелять самому",
                When = () => ZombiesWithin(14f) > 0, Done = () => _directShots > 0,
            };
            yield return new Hint
            {
                Id = "reload", Topic = "Бой",
                Text = () => "Магазин пустеет. {Reload} — перезарядить. Держать {Reload} — быстрее, но остаток магазина пропадёт",
                When = () => Low(_weapons.CurrentState), Done = () => _reloaded,
            };
            yield return new Hint
            {
                Id = "grenade", Topic = "Бой", Limit = 25f,
                Text = () => "Зомби сбились в толпу. {Grenade} — бросить гранату туда, где курсор",
                When = () => _grenades.Count(_grenades.Selected) > 0 && ZombiesWithin(12f) >= 4, Done = () => _thrown > 0,
            };
            yield return new Hint
            {
                Id = "medkit", Topic = "Выживание",
                Text = () => $"{{{InputDefinition.QuickSlots[0]}}} — аптечка: остановит кровь, вправит перелом, снимет заражение и вылечит. Новые берутся у костра из медикаментов",
                When = () => _survivor.State.Medkits > 0 && (_survivor.State.Bleeding || _survivor.State.Fracture || _survivor.State.Infection > 0f || _health.Normalized < 0.5f),
                Done = () => _usedMedkit,
            };
            yield return new Hint
            {
                Id = "warmth", Topic = "Выживание", OnlyAfterShown = true,
                Text = () => BaseCore.Current != null
                    ? "Герой мёрзнет: шаг медленнее, руки дрожат. Погрейтесь у костра"
                    : "Герой мёрзнет: шаг медленнее, руки дрожат. Разведите костёр и погрейтесь",
                When = () => _survivor.State.Temperature.Stage != ColdStage.Warm, Done = () => _survivor.State.Temperature.Stage == ColdStage.Warm,
            };
            yield return new Hint
            {
                Id = "refill", Topic = "Стройка",
                Text = () => "У турели кончаются патроны. Подойдите и держите {Interact}: патроны берутся со склада",
                When = () => _lowTurret != null, Done = () => _refilled,
            };
            yield return new Hint
            {
                Id = "night", Topic = "Ночь близко",
                Text = () => "В темноте орда пойдёт к Северску мимо лагеря. Держитесь внутри квадрата вокруг костра: за его краем ночью не пройти. Пополните турели и патроны",
                When = () => Clock.Day == 1 && Clock.Phase == DayPhase.Evening, Done = () => Clock.IsNight || Clock.Day > 1,
            };
            yield return new Hint
            {
                Id = "food", Topic = "Выживание",
                Text = () => "Герой голоден. У костра он сам поест, если на складе есть еда. Еду ищите в ящиках и шкафах",
                When = () => _survivor.Config.hungerEnabled && _survivor.State.Hunger < _survivor.Config.eatBelow + 10f, Done = () => _ate,
            };

            // First day, one after another. The clock stands still until the camp is lit.
            yield return new Hint
            {
                Id = "move", Topic = "Начало",
                Text = () => Direct
                    ? "{Move} — идти, {Sprint} — бежать, {Crouch} — присесть. {ToggleControl} — вернуться к командованию"
                    : "{ToggleControl} — взять героя в руки и идти на {Move}. Или командуйте сверху: {Fire} по бойцу, затем {Order} по земле",
                When = () => FirstDay, Done = () => _walked > 6f,
            };
            yield return new Hint
            {
                Id = "camp", Topic = "Лагерь",
                Text = () => "Найдите место для лагеря: не в доме и не у края карты. {BuildMode} — стройка, вкладка «База», «Костёр-штаб». Часы пока стоят",
                When = () => FirstDay && BaseCore.Current == null, Done = () => BaseCore.Current != null || CampLaid,
            };
            yield return new Hint
            {
                Id = "raise", Topic = "Лагерь",
                Text = () => "Подойдите к чертежу и держите {Interact}, пока костёр не загорится. Так строится всё остальное",
                When = () => FirstDay && BaseCore.Current == null && CampLaid, Done = () => BaseCore.Current != null,
            };
            yield return new Hint
            {
                Id = "stockpile", Topic = "Стройка",
                Text = () => "Теперь склад: {BuildMode}, вкладка «База». Без него добычу некуда нести",
                When = () => FirstDay && BaseCore.Current != null, Done = () => _built.Contains("stockpile"),
            };
            yield return new Hint
            {
                Id = "gather", Topic = "Добыча",
                Text = () => "Подойдите к дереву и держите {Interact}: дерево нужно для стен. Машины и свалки дают металл",
                When = () => FirstDay && _built.Contains("stockpile"), Done = () => _gathered,
            };
            yield return new Hint
            {
                Id = "deliver", Topic = "Добыча",
                Text = () => "Отнесите добычу к складу: рюкзак разгрузится сам",
                When = () => FirstDay && _gathered && !_builder.Backpack.IsEmpty, Done = () => _delivered,
            };
            yield return new Hint
            {
                Id = "wall", Topic = "Стройка",
                Text = () => "Поставьте стены вокруг костра: {BuildMode}, вкладка «Стены». Зомби их ломают, повреждённые чинятся на {Interact}",
                When = () => FirstDay && _delivered, Done = () => _built.Contains("wall"),
            };
            yield return new Hint
            {
                Id = "turret", Topic = "Стройка",
                Text = () => "Металла хватает на турель: {BuildMode}, вкладка «Оборона». Она стреляет сама и тратит свои патроны",
                When = () => FirstDay && BaseCore.Current != null && _turretDef != null && BaseStorage.Instance.Bank.CanAfford(_turretDef.cost),
                Done = () => _built.Contains("turret"),
            };
        }

        static DayNightController Clock => DayNightController.Instance;
        static bool FirstDay => Clock.Day == 1 && !Clock.IsNight;
        bool Direct => _hero.DirectControl;

        static bool CampLaid
        {
            get
            {
                foreach (var s in ConstructionSite.All) if (s.Definition != null && s.Definition.foundsBase) return true;
                return false;
            }
        }

        static bool Low(WeaponState gun) => gun != null && gun.Magazine * 3 <= gun.Stats.magazineSize && !gun.IsReloading;

        int ZombiesWithin(float radius)
        {
            if (ZombieManager.Instance == null) return 0;
            int n = 0;
            Vector2 p = _hero.transform.position;
            foreach (var z in ZombieManager.Instance.Active)
                if (z.IsAlive && ((Vector2)z.transform.position - p).sqrMagnitude < radius * radius) n++;
            return n;
        }

        // ---------- watching ----------

        void Update()
        {
            float dt = Time.deltaTime;
            if (_hide != null && Visible && _hide.WasPressedThisFrame()) Book.Hide();
            if (dt > 0f) Watch(dt);
            bool show = HintSettings.Enabled && Book.Current != null && !Covered;
            if (show) ShowCard(Book.Current);
            if (show != Visible || _card == null) SetVisible(show);
        }

        /// <summary>Another screen owns the middle of the view (the build menu does not: hints explain it).</summary>
        bool Covered => (GameSession.Instance != null && GameSession.Instance.Result != SessionResult.Playing)
                        || (_departure != null && _departure.IsOpen) || (InputFocus.WorldBlocked && !BuildModeController.Active);

        void Watch(float dt)
        {
            Vector2 p = _hero.transform.position;
            _walked += Mathf.Min(1f, (p - _lastPosition).magnitude);
            _lastPosition = p;
            if (_weapons.CurrentState != null && _weapons.CurrentState.IsReloading) _reloaded = true;
            if (Direct) _directShots += _weapons.ShotsFired - _lastShots;
            _lastShots = _weapons.ShotsFired;
            _thrown = _grenades.Thrown;
            _usedMedkit = _survivor.State.MedkitsUsed > 0;
            if (_survivor.State.Hunger > _lastHunger + 1f) _ate = true;
            _lastHunger = _survivor.State.Hunger;
            float load = _builder.Backpack.Weight;
            if (load > _lastLoad) _gathered = true;
            if (_lastLoad > 0f && load <= 0f) _delivered = true;
            _lastLoad = load;
            WatchTurrets();

            if ((_step -= dt) > 0f) return;
            _step = StepSeconds;
            if (HintSettings.Enabled) Book.Tick(StepSeconds);
        }

        void WatchTurrets()
        {
            if (_lowTurret != null && _lowTurret.Ammo > _lastTurretAmmo && _lastTurretAmmo >= 0) _refilled = true;
            if (_lowTurret == null || !_lowTurret.IsOperational || _lowTurret.Ammo * 2 >= _lowTurret.RefillCapacity)
            {
                _lowTurret = null;
                foreach (var t in Turret.All)
                    if (t.RefillCapacity > 0 && t.Ammo * 2 < t.RefillCapacity) { _lowTurret = t; break; }
            }
            _lastTurretAmmo = _lowTurret != null ? _lowTurret.Ammo : -1;
        }

        void Remember()
        {
            _lastPosition = _hero.transform.position;
            _lastShots = _weapons.ShotsFired;
            _lastHunger = _survivor.State.Hunger;
            _lastLoad = _builder.Backpack.Weight;
        }

        /// <summary>Carries on a saved run: what was learned stays learned.</summary>
        public void Restore(IEnumerable<string> finished)
        {
            Book.Restore(finished);
            Remember();
        }

        // ---------- the card ----------

        void ShowCard(Hint hint)
        {
            if (_card == null) return;
            string text = KeyNames.Fill(hint.Text(), _actions);
            if (_text.text != text) _text.text = text;
            if (_topic.text != hint.Topic) _topic.text = hint.Topic;
        }

        void SetVisible(bool visible)
        {
            Visible = visible;
            if (_card != null) _card.style.display = visible ? DisplayStyle.Flex : DisplayStyle.None;
        }
    }
}
