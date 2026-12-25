using SnowTD.Building;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.Research;
using SnowTD.World;
using UnityEngine;
using UnityEngine.InputSystem;

namespace SnowTD.Characters
{
    /// <summary>
    /// The hero's hands on the base. Holding F next to something does the most useful job there, in this order:
    /// pick up a downed ally, raise a blueprint, top up ammo/fuel from base storage, repair damage (paying part of the
    /// build cost), work at the workbench (research, crafting), gather resources (chop, strip, drain, search) into the backpack — emptied into base storage at the
    /// storehouse (the campfire on the test map). Pickups and crates (<see cref="PlayerInteractor"/>) take priority when one is in reach.
    /// </summary>
    public sealed class PlayerBuilder : MonoBehaviour
    {
        [SerializeField] InputActionAsset actions;
        [SerializeField, Min(0.5f)] float reach = 2f;
        [SerializeField, Min(0.1f)] float buildSpeed = 1f;
        [SerializeField, Min(1f)] float repairPerSecond = 60f;
        [SerializeField, Min(1f)] float refillPerSecond = 25f;
        [SerializeField, Min(0.1f)] float gatherSpeed = 1f;
        [SerializeField, Min(1f)] float backpackCapacity = 12f;
        [SerializeField, Min(0.5f)] float depositRadius = 3f;

        readonly UpkeepWorker _worker = new UpkeepWorker();
        InputAction _hold;
        PlayerInteractor _interactor;
        IReviveTarget _revive;
        ResourceNode _node;
        Workbench _bench, _benchNear;
        LootCache _cache;
        LockedStore _store;
        PawnRenderer _pawn;

        PlayerWeapons _weapons;
        PlayerGrenades _grenades;
        float _resupplyTimer;

        public Carry Backpack { get; private set; }
        public InputActionAsset Actions => actions;

        /// <summary>Text for the HUD prompt, empty when there is nothing to do here.</summary>
        public string Prompt { get; private set; } = string.Empty;
        public bool Working { get; private set; }

        void Awake()
        {
            _hold = actions.FindActionMap(InputDefinition.PlayerMap, true).FindAction(InputDefinition.Interact, true);
            _interactor = GetComponent<PlayerInteractor>();
            _pawn = GetComponentInChildren<PawnRenderer>();
            _weapons = GetComponent<PlayerWeapons>();
            _grenades = GetComponent<PlayerGrenades>();
            Backpack = new Carry(backpackCapacity);
        }

        // The hero walks through the base's own doors.
        void Start() => Door.RegisterFriendly(GetComponent<Collider2D>());

        void Update()
        {
            float dt = Time.deltaTime;
            Working = false;
            if (dt <= 0f || BuildModeController.Active || (_interactor != null && _interactor.Current != null))
            {
                Prompt = string.Empty;
                return;
            }

            Vector2 p = transform.position;
            Deposit(p);
            Resupply(p, dt);
            _revive = Revive.Nearest(p, reach);
            if (_revive == null) _worker.Find(p, reach);
            bool busy = _revive != null || _worker.Job != UpkeepJob.None;
            _cache = busy ? null : LootCache.Nearest(p, reach);
            _store = busy || _cache != null ? null : LockedStore.Nearest(p, reach);
            if (_store != null) _cache = null;
            busy |= _store != null;
            _benchNear = busy || _cache != null ? null : Workbench.Nearest(p, reach);
            _bench = _benchNear != null && Workshop.Current.HasWork ? _benchNear : null;
            _node = busy || _cache != null || _bench != null ? null : ResourceNode.Nearest(p, reach);
            Prompt = Describe();
            if ((!busy && _cache == null && _bench == null && _node == null) || !_hold.IsPressed()) return;
            if (_store != null)
            {
                Working = true;
                if (_pawn != null) _pawn.SetWork(PawnTool.Crowbar, _store.Position, _store);
                _store.Work(dt, gameObject);
                return;
            }
            Working = true;
            if (_revive != null)
            {
                _revive.AddReviveWork(dt);
                if (_pawn != null) _pawn.SetWork(PawnTool.Hands, _revive.Position);
            }
            else if (_cache != null)
            {
                if (_pawn != null) _pawn.SetWork(_cache.Tool, _cache.Position, _cache);
                _cache.Work(dt, gameObject);
            }
            else if (_bench != null)
            {
                if (_pawn != null) _pawn.SetWork(PawnTool.Hammer, _bench.Position, _bench);
                _bench.AddWork(dt * buildSpeed, "герой");
            }
            else if (_worker.Job != UpkeepJob.None)
            {
                if (_pawn != null) _pawn.SetWork(_worker.Tool, _worker.JobPosition, _worker.Feedback);
                _worker.Work(dt, buildSpeed, refillPerSecond, repairPerSecond);
            }
            else
            {
                var next = _node.Next;
                if (_pawn != null && next.HasValue && Backpack.Room(next.Value) > 0) _pawn.SetWork(_node.Tool, _node.Position, _node);
                _node.Work(dt * gatherSpeed, Backpack);
            }
        }

        /// <summary>
        /// On the journey the hero's pouches are refilled at the camp fire from base storage: cartridges of every
        /// carried calibre, frag grenades and Molotovs crafted at the bench. The test map keeps its supply crate.
        /// </summary>
        void Resupply(Vector2 p, float dt)
        {
            if (!Location.Active || BaseStorage.Instance == null || SnowTD.AI.BaseCore.Current == null) return;
            if ((_resupplyTimer -= dt) > 0f) return;
            _resupplyTimer = 0.5f;
            if (((Vector2)SnowTD.AI.BaseCore.Current.transform.position - p).sqrMagnitude > depositRadius * depositRadius) return;
            var bank = BaseStorage.Instance.Bank;
            int rounds = _weapons != null ? _weapons.RefillFrom(bank) : 0;
            int nades = _grenades != null ? _grenades.RefillFrom(bank) : 0;
            if (rounds >= 10 || nades > 0) // topping up a few shots fired by the fire stays quiet
                Notifications.Post(nades > 0 ? $"У костра: +{rounds} патронов, +{nades} гранат" : $"У костра: +{rounds} патронов", NoticeKind.Good);
        }

        /// <summary>What the bench is busy with, for the prompt.</summary>
        static string WorkbenchJob()
        {
            var shop = Workshop.Current;
            if (shop.Active != null) return $"{shop.Active.Name} — {Mathf.RoundToInt(shop.Progress / shop.Active.Seconds * 100f)}%";
            var job = shop.Queue[0];
            return $"{job.Recipe.Name} — {Mathf.RoundToInt(job.Progress / shop.RecipeSeconds(job.Recipe) * 100f)}% (в очереди {shop.Queue.Count})";
        }

        /// <summary>Empties the backpack into base storage when the hero is at the storehouse (the campfire on the test map).</summary>
        void Deposit(Vector2 p)
        {
            if (Backpack.IsEmpty || BaseStorage.Instance == null) return;
            var drop = Stockpile.NearestDrop(p);
            if (drop == null || ((Vector2)drop.position - p).sqrMagnitude > depositRadius * depositRadius) return;
            string what = Backpack.Describe();
            Backpack.DepositAll(BaseStorage.Instance.Bank);
            Notifications.Post($"На склад: {what}", NoticeKind.Good);
        }

        string Describe()
        {
            if (_revive != null) return $"[F удерж.] Поднять: {_revive.DisplayName} — {Mathf.RoundToInt(_revive.ReviveProgress01 * 100f)}%";
            if (_store != null) return $"[F удерж.] Взломать стальную дверь — {Mathf.RoundToInt(_store.Progress01 * 100f)}% (громко!)";
            if (_cache != null) return $"[F удерж.] Вскрыть {_cache.Label} — {Mathf.RoundToInt(_cache.Progress01 * 100f)}%";
            if (_bench != null) return $"[F удерж.] Верстак: {WorkbenchJob()}";
            if (_benchNear != null && _node == null && _worker.Job == UpkeepJob.None) return "Верстак свободен — [K] исследования и крафт";
            if (_worker.Job == UpkeepJob.None && _node != null)
            {
                var next = _node.Next;
                if (next.HasValue && Backpack.Room(next.Value) <= 0)
                    return !Location.Active ? "Рюкзак полон — отнесите добычу к костру"
                        : Stockpile.All.Count > 0 ? "Рюкзак полон — отнесите добычу на склад"
                        : "Рюкзак полон — постройте склад (X → База)";
                return $"[F удерж.] {_node.Verb} {_node.Label} — осталось {_node.Remaining} · рюкзак {Backpack.Weight:0.#}/{Backpack.Capacity:0}";
            }
            switch (_worker.Job)
            {
                case UpkeepJob.Build:
                    return $"[F удерж.] Строить: {_worker.Site.Definition.displayName} — {Mathf.RoundToInt(_worker.Site.Progress01 * 100f)}%";
                case UpkeepJob.Refill:
                    var r = _worker.Refillable;
                    return $"[F удерж.] Пополнить {r.RefillLabel}: {r.RefillCurrent}/{r.RefillCapacity} ({ResourceNames.Short(r.RefillResource)} на складе: {BaseStorage.Instance.Bank.Get(r.RefillResource)})";
                case UpkeepJob.Repair:
                    var rep = _worker.Repairable;
                    var def = rep.Buildable;
                    string cost = def == null || def.cost.Length == 0 ? string.Empty : $" (тратит {ResourceNames.Short(def.cost[0].type)})";
                    return $"[F удерж.] Чинить: {Mathf.RoundToInt(rep.CurrentHealth)}/{Mathf.RoundToInt(rep.MaxHealth)}{cost}";
                default:
                    return string.Empty;
            }
        }
    }
}
