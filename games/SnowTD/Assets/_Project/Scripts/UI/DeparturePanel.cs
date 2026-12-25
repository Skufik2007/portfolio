using System;
using System.Collections.Generic;
using SnowTD.Core;
using SnowTD.Economy;
using SnowTD.World;
using UnityEngine;
using UnityEngine.UIElements;

namespace SnowTD.UI
{
    /// <summary>
    /// Departure screen at the road on: who goes, how much the caravan lifts, what is packed and what stays behind.
    /// The game waits while it is open.
    /// </summary>
    [RequireComponent(typeof(UIDocument))]
    public sealed class DeparturePanel : MonoBehaviour
    {
        VisualElement _overlay;
        Label _people, _capacity, _take, _leave;
        LeavePoint _point;

        public bool IsOpen { get; private set; }

        void OnEnable()
        {
            var root = GetComponent<UIDocument>().rootVisualElement;
            _overlay = root.Q("departure-overlay");
            _people = root.Q<Label>("dep-people");
            _capacity = root.Q<Label>("dep-capacity");
            _take = root.Q<Label>("dep-take");
            _leave = root.Q<Label>("dep-leave");
            root.Q<Button>("dep-go")?.RegisterCallback<ClickEvent>(_ => Depart());
            root.Q<Button>("dep-stay")?.RegisterCallback<ClickEvent>(_ => Close());
            _overlay.style.display = DisplayStyle.None;
        }

        void Start()
        {
            _point = LeavePoint.Instance;
            if (_point != null) _point.Requested += Open;
        }

        void OnDestroy()
        {
            if (_point != null) _point.Requested -= Open;
            InputFocus.Set(this, false);
        }

        public void Open()
        {
            if (IsOpen) return;
            var party = LeavePoint.Party();
            var cargo = LeavePoint.PlanCargo(party.Count, out float capacity);
            _people.text = $"Идут: {string.Join(", ", party)}";
            _capacity.text = $"Караван поднимет {capacity:0} (по {Location.Instance.Config.caravanLoadPerPerson:0} на человека)";
            _take.text = $"Берём: {LeavePoint.Describe(cargo)}";
            _leave.text = $"Остаётся в лагере: {LeavePoint.Describe(Leftover(cargo))}";
            IsOpen = true;
            _overlay.style.display = DisplayStyle.Flex;
            InputFocus.Set(this, true);
            Time.timeScale = 0f;
            UnityEngine.Cursor.visible = true;
        }

        public void Close()
        {
            if (!IsOpen) return;
            IsOpen = false;
            _overlay.style.display = DisplayStyle.None;
            InputFocus.Set(this, false);
            Time.timeScale = 1f;
        }

        /// <summary>Leaves with the caravan (the button; public for tests).</summary>
        public void Depart()
        {
            Close();
            if (_point != null) _point.Depart();
        }

        static Dictionary<ResourceType, int> Leftover(IReadOnlyDictionary<ResourceType, int> taken)
        {
            var left = new Dictionary<ResourceType, int>();
            var bank = BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;
            if (bank == null) return left;
            foreach (ResourceType t in Enum.GetValues(typeof(ResourceType)))
            {
                int rest = bank.Get(t) - (taken.TryGetValue(t, out int n) ? n : 0);
                if (rest > 0) left[t] = rest;
            }
            return left;
        }
    }
}
