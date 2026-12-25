using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Allies
{
    /// <summary>
    /// Calls reinforcements by radio for resources: a squad walks in from the map edge (assault group, marksman, medic,
    /// engineer) or a sentry drone lifts off at the base. Cooldown between calls, a limit per night.
    /// </summary>
    public sealed class RadioController : MonoBehaviour
    {
        [SerializeField] RadioConfig config;
        [SerializeField] Drone dronePrefab;

        float _cooldown;
        int _usedThisNight;
        /// <summary>Squads on their way: call index and arrival time.</summary>
        readonly List<(int call, float at)> _incoming = new List<(int, float)>();

        public static RadioController Instance { get; private set; }
        public RadioConfig Config => config;
        public float Cooldown => _cooldown;
        public int CallsLeft => config.callsPerNight - _usedThisNight;

        void Awake() => Instance = this;
        void OnDestroy()
        {
            if (Instance == this) Instance = null;
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged -= OnPhase;
        }

        void Start()
        {
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged += OnPhase;
        }

        void OnPhase(DayPhase phase, int day) { if (phase == DayPhase.Morning) _usedThisNight = 0; }

        void Update() { if (_cooldown > 0f) _cooldown -= Time.deltaTime; }

        /// <summary>Why a call cannot be made right now, or null if it can.</summary>
        public string Blocker(int index)
        {
            if (index < 0 || index >= config.calls.Length) return "нет такой связи";
            if (_cooldown > 0f) return $"рация остывает: {Mathf.CeilToInt(_cooldown)} с";
            if (CallsLeft <= 0) return "лимит вызовов на эту ночь";
            var bank = BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;
            if (bank == null || !bank.CanAfford(config.calls[index].cost)) return "не хватает ресурсов";
            if (config.calls[index].members.Length > 0 && AllyRoster.Instance == null) return "некому прийти";
            return null;
        }

        public bool TryCall(int index)
        {
            string why = Blocker(index);
            if (why != null) { Notifications.Post($"Рация: {why}", NoticeKind.Warning); return false; }
            var call = config.calls[index];
            BaseStorage.Instance.Bank.TrySpend(call.cost);
            _cooldown = config.cooldown;
            _usedThisNight++;
            Notifications.Post($"Рация: «{call.displayName}» — {(call.drone ? "дрон взлетает" : $"прибудут через {Mathf.RoundToInt(config.arrivalDelay)} с")}", NoticeKind.Good);
            if (call.drone) LaunchDrone(call);
            else StartCoroutine(Arrive(index, config.arrivalDelay));
            return true;
        }

        void LaunchDrone(RadioConfig.Call call)
        {
            var core = FlowFieldService.Instance != null ? FlowFieldService.Instance.Core : null;
            if (dronePrefab == null || core == null) return;
            Instantiate(dronePrefab).Launch(core.position, call.seconds);
        }

        public SnowTD.Saves.RadioSave Capture()
        {
            var save = new SnowTD.Saves.RadioSave { cooldown = Mathf.Max(0f, _cooldown) };
            foreach (var (call, at) in _incoming) save.incoming.Add(new SnowTD.Saves.IncomingSave { call = call, seconds = Mathf.Max(0f, at - Time.time) });
            foreach (var d in FindObjectsByType<Drone>(FindObjectsSortMode.None)) if (d.SecondsLeft > 0f) save.drones.Add(d.SecondsLeft);
            return save;
        }

        public void Restore(SnowTD.Saves.RadioSave save, Vector2 camp)
        {
            _cooldown = save.cooldown;
            foreach (var squad in save.incoming)
                if (squad.call >= 0 && squad.call < config.calls.Length) StartCoroutine(Arrive(squad.call, squad.seconds));
            foreach (float seconds in save.drones) if (dronePrefab != null) Instantiate(dronePrefab).Launch(camp, seconds);
        }

        System.Collections.IEnumerator Arrive(int index, float seconds)
        {
            var call = config.calls[index];
            var entryInList = (index, Time.time + seconds);
            _incoming.Add(entryInList);
            yield return new WaitForSeconds(seconds);
            _incoming.Remove(entryInList);
            Vector2 entry = EntryPoint();
            for (int i = 0; i < call.members.Length; i++)
            {
                var ally = AllyRoster.Instance.SpawnTemporary(call.members[i], entry + new Vector2(i * 0.8f - call.members.Length * 0.4f, 0f), call.seconds, entry);
                if (ally != null && ally.Definition.defaultOrder == AllyOrder.Hold)
                {
                    var core = FlowFieldService.Instance != null ? FlowFieldService.Instance.Core : null;
                    if (core != null) ally.Command(AllyOrder.Hold, (Vector2)core.position + new Vector2(0f, 3f));
                }
            }
            Notifications.Post($"«{call.displayName}» на месте", NoticeKind.Good);
        }

        /// <summary>An open cell on the map edge that friendlies can walk from to the core (the road in).</summary>
        Vector2 EntryPoint()
        {
            var service = FlowFieldService.Instance;
            Vector2 core = service != null && service.Core != null ? (Vector2)service.Core.position : Vector2.zero;
            if (service == null) return core;
            var field = service.FriendlyFieldTo(core);
            var grid = service.Grid;
            Vector2 best = core;
            float bestScore = float.MaxValue;
            for (int x = 0; x < grid.Width; x++)
            for (int y = 0; y < grid.Height; y++)
            {
                bool edge = x <= 1 || y <= 1 || x >= grid.Width - 2 || y >= grid.Height - 2;
                if (!edge) continue;
                int i = grid.Index(x, y);
                if (grid.IsBlocked(i) || field == null || !field.IsReachable(i)) continue;
                float score = field.Integration(i); // shortest walk in
                if (score < bestScore) { bestScore = score; best = service.CenterOf(i); }
            }
            return best;
        }
    }
}
