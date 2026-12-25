using System;
using System.Collections.Generic;
using SnowTD.Allies;
using SnowTD.Core;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// The road on («Дорога на Северск»). Locked until the location's nights are survived; then F opens the departure
    /// screen: who goes, how much the caravan lifts, what is packed. Leaving ends the location with a victory.
    /// </summary>
    public sealed class LeavePoint : Interactable
    {
        public const string HeroName = "Герой";

        public static LeavePoint Instance { get; private set; }
        /// <summary>The hero asked to leave and may: the departure screen should open.</summary>
        public event Action Requested;

        void Awake() => Instance = this;
        void OnDestroy() { if (Instance == this) Instance = null; }

        public override string Prompt
        {
            get
            {
                var loc = Location.Instance;
                if (loc == null) return string.Empty;
                return loc.CanLeave
                    ? $"[F] Отправиться: {loc.Config.nextStop}"
                    : $"{loc.Config.nextStop} — уйти можно после {loc.Config.minNightsBeforeLeave}-й ночи (пережито {loc.NightsSurvived})";
            }
        }

        public override void Interact(GameObject actor)
        {
            var loc = Location.Instance;
            if (loc == null) return;
            if (loc.CanLeave) Requested?.Invoke();
            else Notifications.Post(Prompt, NoticeKind.Warning);
        }

        /// <summary>The hero and every standing permanent ally.</summary>
        public static List<string> Party()
        {
            var party = new List<string> { HeroName };
            foreach (var a in Ally.All)
                if (!a.IsTemporary && !a.IsDowned && a.isActiveAndEnabled) party.Add(a.DisplayName);
            return party;
        }

        /// <summary>What the caravan would take from base storage right now.</summary>
        public static Dictionary<ResourceType, int> PlanCargo(int people, out float capacity)
        {
            var loc = Location.Instance;
            capacity = CaravanPacker.Capacity(people, loc != null ? loc.Config.caravanLoadPerPerson : 30f) * SnowTD.Research.Workshop.Current.CaravanMultiplier;
            var stock = new Dictionary<ResourceType, int>();
            var bank = BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;
            if (bank != null)
                foreach (ResourceType t in Enum.GetValues(typeof(ResourceType))) stock[t] = bank.Get(t);
            return CaravanPacker.Pack(stock, capacity);
        }

        /// <summary>Packs the caravan and walks out: records the journey and ends the location as a victory.</summary>
        public void Depart()
        {
            var loc = Location.Instance;
            if (loc == null || !loc.CanLeave || GameSession.Instance == null) return;
            var party = Party();
            var cargo = PlanCargo(party.Count, out _);
            JourneyState.Record(party, cargo);
            var hero = FindFirstObjectByType<SnowTD.Characters.PlayerWeapons>();
            if (hero != null) SnowTD.Combat.Arsenal.HeroCarried = hero.Carried();
            SnowTD.Combat.Arsenal.AllyCarried.Clear();
            foreach (var a in Ally.All)
                if (!a.IsTemporary && !a.IsDowned && a.isActiveAndEnabled && a.Definition != null && a.Weapon != null)
                    SnowTD.Combat.Arsenal.AllyCarried[a.Definition.name] = a.Weapon;
            GameSession.Instance.End(SessionResult.Victory, $"Отряд ушёл: {loc.Config.nextStop}. Людей: {party.Count}. Взяли: {Describe(cargo)}");
        }

        public static string Describe(IReadOnlyDictionary<ResourceType, int> cargo)
        {
            var parts = new List<ResourceAmount>();
            foreach (var t in CaravanPacker.Priority)
                if (cargo.TryGetValue(t, out int n) && n > 0) parts.Add(new ResourceAmount(t, n));
            return parts.Count > 0 ? ResourceNames.Join(parts) : "ничего";
        }
    }
}
