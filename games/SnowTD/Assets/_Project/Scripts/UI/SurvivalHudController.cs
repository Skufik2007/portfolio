using SnowTD.Survival;
using UnityEngine;
using UnityEngine.UIElements;

namespace SnowTD.UI
{
    /// <summary>
    /// Survival panel under the vitals: body temperature, hunger, infection (shown once bitten), status chips
    /// (bleeding, fracture, cold, warming) and the medkits carried ([5] to use).
    /// </summary>
    [RequireComponent(typeof(UIDocument))]
    public sealed class SurvivalHudController : MonoBehaviour
    {
        [SerializeField] Survivor survivor;

        VisualElement _tempFill, _hungerFill, _infectionFill, _hungerRow, _infectionRow, _statuses;
        Label _tempLabel, _infectionLabel, _kit;
        string _lastStatuses, _lastKit;
        SnowTD.Characters.PlayerBuilder _builder;

        void OnEnable()
        {
            var root = GetComponent<UIDocument>().rootVisualElement;
            _tempFill = root.Q("temp-fill");
            _hungerFill = root.Q("hunger-fill");
            _infectionFill = root.Q("infection-fill");
            _hungerRow = root.Q("hunger-row");
            _infectionRow = root.Q("infection-row");
            _statuses = root.Q("statuses");
            _tempLabel = root.Q<Label>("temp-label");
            _infectionLabel = root.Q<Label>("infection-label");
            _kit = root.Q<Label>("kit");
            _panel = root.Q("survival");
        }

        /// <summary>Lower edge of the panel: it grows with wounds, and the squad panel below gives way.</summary>
        public static float PanelBottom => _panel != null && _panel.panel != null && _panel.layout.yMax > 0f ? _panel.layout.yMax : 0f;
        static VisualElement _panel;

        static void Width(VisualElement e, float v01) => e.style.width = Length.Percent(Mathf.Clamp01(v01) * 100f);

        void Update()
        {
            if (survivor == null || survivor.State == null) return;
            var s = survivor.State;
            var c = survivor.Config;

            float t = s.Temperature.Celsius;
            Width(_tempFill, Mathf.InverseLerp(c.minTemperature, c.normalTemperature, t));
            _tempFill.EnableInClassList("cold", s.Temperature.Stage == ColdStage.Chilled);
            _tempFill.EnableInClassList("frost", s.Temperature.Stage == ColdStage.Frostbitten);
            _tempLabel.text = $"Тепло {t:0.0}°";

            _hungerRow.style.display = c.hungerEnabled ? DisplayStyle.Flex : DisplayStyle.None;
            Width(_hungerFill, s.Hunger / 100f);

            _infectionRow.style.display = s.Infection > 0f ? DisplayStyle.Flex : DisplayStyle.None;
            Width(_infectionFill, s.Infection / 100f);
            _infectionLabel.text = $"Заражение {Mathf.RoundToInt(s.Infection)}%";

            string statuses = $"{s.Bleeding}{s.Fracture}{s.Temperature.Stage}{survivor.Heat01 > 0.01f}{s.Hunger <= 0f}";
            if (statuses != _lastStatuses)
            {
                _lastStatuses = statuses;
                _statuses.Clear();
                if (s.Bleeding) Chip("Кровотечение", null);
                if (s.Fracture) Chip("Перелом", null);
                if (s.Temperature.Stage == ColdStage.Frostbitten) Chip("Обморожение", "status-cold");
                else if (s.Temperature.Stage == ColdStage.Chilled) Chip("Озноб", "status-cold");
                if (c.hungerEnabled && s.Hunger <= 0f) Chip("Голод", null);
                if (survivor.Heat01 > 0.01f) Chip("Греется", "status-good");
            }

            if (_builder == null) _builder = survivor.GetComponent<SnowTD.Characters.PlayerBuilder>();
            var pack = _builder != null ? _builder.Backpack : null;
            string load = pack == null || pack.IsEmpty ? "пусто" : pack.Describe();
            string kit = $"[5] аптечка {s.Medkits}/{s.MaxMedkits} — лечит всё, пополнение у костра\nРюкзак {(pack != null ? pack.Weight : 0f):0.#}/{(pack != null ? pack.Capacity : 0f):0}: {load}";
            if (kit != _lastKit) { _lastKit = kit; _kit.text = kit; }
        }

        void Chip(string text, string extraClass)
        {
            var l = new Label(text);
            l.AddToClassList("status");
            if (extraClass != null) l.AddToClassList(extraClass);
            l.pickingMode = PickingMode.Ignore;
            _statuses.Add(l);
        }
    }
}
