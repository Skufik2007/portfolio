using System.Collections.Generic;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Defense;
using SnowTD.Economy;
using UnityEngine;
using UnityEngine.UIElements;

namespace SnowTD.UI
{
    /// <summary>
    /// Base-building HUD: the stockpile strip, the hero's hold-F prompt, the build menu (categories, items with costs,
    /// demolish) and the turret inspector (priority, on/off, upgrade). Tells the build controller when the pointer is
    /// over a panel so menu clicks never land in the world.
    /// </summary>
    [RequireComponent(typeof(UIDocument))]
    public sealed class BuildHudController : MonoBehaviour
    {
        static readonly ResourceType[] Shown =
            { ResourceType.Wood, ResourceType.Scrap, ResourceType.Fuel, ResourceType.Components, ResourceType.Powder, ResourceType.Ammo,
              ResourceType.Grenades, ResourceType.Molotovs, ResourceType.Medicine, ResourceType.Food };

        [SerializeField] PlayerBuilder builder;

        VisualElement _root, _resources, _panel, _tabs, _items, _inspector;
        Label _prompt, _info, _inspTitle, _inspHealth, _inspAmmo, _inspState;
        Button _inspPriority, _inspPower, _inspUpgrade;
        readonly Dictionary<ResourceType, Label> _resLabels = new Dictionary<ResourceType, Label>();
        readonly Dictionary<BuildableDefinition, Button> _itemButtons = new Dictionary<BuildableDefinition, Button>();
        BuildCategory _category = BuildCategory.Walls;
        BuildModeController _build;
        string _lastPrompt;

        void OnEnable()
        {
            _root = GetComponent<UIDocument>().rootVisualElement;
            _resources = _root.Q("resources");
            _prompt = _root.Q<Label>("builder-prompt");
            _panel = _root.Q("build-panel");
            _tabs = _root.Q("tabs");
            _items = _root.Q("items");
            _info = _root.Q<Label>("build-info");
            _inspector = _root.Q("inspector");
            _inspTitle = _root.Q<Label>("insp-title");
            _inspHealth = _root.Q<Label>("insp-health");
            _inspAmmo = _root.Q<Label>("insp-ammo");
            _inspState = _root.Q<Label>("insp-state");
            _inspPriority = _root.Q<Button>("insp-priority");
            _inspPower = _root.Q<Button>("insp-power");
            _inspUpgrade = _root.Q<Button>("insp-upgrade");
            _root.Q<Button>("demolish").RegisterCallback<ClickEvent>(_ => _build?.SetDemolish());
            _root.Q<Button>("close").RegisterCallback<ClickEvent>(_ => _build?.Close());
            _inspPriority.RegisterCallback<ClickEvent>(_ => { _build?.InspectedTurret?.CyclePriority(); RefreshInspector(); });
            _inspPower.RegisterCallback<ClickEvent>(_ => { var t = _build?.InspectedTurret; if (t != null) t.SetSwitchedOn(!t.SwitchedOn); RefreshInspector(); });
            _inspUpgrade.RegisterCallback<ClickEvent>(_ =>
            {
                if (_build?.InspectedCore != null) _build.InspectedCore.TryUpgrade();
                else _build?.InspectedTurret?.TryUpgrade();
                RefreshInspector();
            });

            foreach (var t in Shown)
            {
                var l = new Label();
                l.AddToClassList("res");
                l.AddToClassList($"res-{t.ToString().ToLowerInvariant()}");
                _resources.Add(l);
                _resLabels[t] = l;
            }
        }

        void Start()
        {
            _build = BuildModeController.Instance;
            if (_build != null)
            {
                _build.PointerOverUi = IsPointerOverPanel;
                _build.Changed += Refresh;
                BuildTabs();
            }
            if (BaseStorage.Instance != null) BaseStorage.Instance.Bank.Changed += RefreshResources;
            SnowTD.AI.BaseCore.Founded += OnCoreFounded;
            RefreshResources();
            Refresh();
        }

        void OnDisable()
        {
            if (_build != null) _build.Changed -= Refresh;
            if (BaseStorage.Instance != null) BaseStorage.Instance.Bank.Changed -= RefreshResources;
            SnowTD.AI.BaseCore.Founded -= OnCoreFounded;
        }

        // The campfire is lit: the menu switches from "campfire only" to the whole base.
        void OnCoreFounded(SnowTD.AI.BaseCore core)
        {
            if (_build == null) return;
            BuildTabs();
            Refresh();
        }

        bool IsPointerOverPanel(Vector2 screen)
        {
            var panel = _root?.panel;
            if (panel == null) return false;
            var picked = panel.Pick(RuntimePanelUtils.ScreenToPanel(panel, new Vector2(screen.x, Screen.height - screen.y)));
            for (var e = picked; e != null; e = e.parent)
                if (e == _panel || e == _inspector) return e.resolvedStyle.display == DisplayStyle.Flex;
            return false;
        }

        void BuildTabs()
        {
            _tabs.Clear();
            var seen = new HashSet<BuildCategory>();
            foreach (var item in _build.Catalog.items)
            {
                if (!BuildPlacement.Offered(item) || !seen.Add(item.category)) continue;
                if (seen.Count == 1 && !OffersCategory(_category)) _category = item.category;
                var cat = item.category;
                var tab = new Button(() => { _category = cat; BuildItems(); Refresh(); }) { text = BuildCatalog.CategoryName(cat), name = $"tab-{cat}" };
                tab.AddToClassList("tab");
                _tabs.Add(tab);
            }
            BuildItems();
        }

        void BuildItems()
        {
            _items.Clear();
            _itemButtons.Clear();
            foreach (var item in _build.Catalog.items)
            {
                if (!BuildPlacement.Offered(item) || item.category != _category) continue;
                var def = item;
                var button = new Button(() => _build.Select(_build.Selected == def ? null : def)) { name = $"item-{def.name}" };
                button.AddToClassList("item");
                var title = new Label(def.displayName);
                title.AddToClassList("item-name");
                var node = BuildPlacement.Unlocked(def) ? null : SnowTD.Research.TechTree.NodeFor(def.name);
                var cost = new Label(node == null ? ResourceNames.Join(def.cost) : $"Исследовать: «{node.Name}»");
                cost.AddToClassList("item-cost");
                if (node != null) button.AddToClassList("item-locked");
                button.Add(title);
                button.Add(cost);
                _items.Add(button);
                _itemButtons[def] = button;
            }
        }

        bool OffersCategory(BuildCategory category)
        {
            foreach (var item in _build.Catalog.items)
                if (item != null && item.category == category && BuildPlacement.Offered(item)) return true;
            return false;
        }

        void Refresh()
        {
            bool open = _build != null && _build.IsOpen;
            _panel.style.display = open ? DisplayStyle.Flex : DisplayStyle.None;
            if (!open) { _inspector.style.display = DisplayStyle.None; return; }

            foreach (var child in _tabs.Children()) child.EnableInClassList("tab-on", child.name == $"tab-{_category}");
            var bank = BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;
            foreach (var kv in _itemButtons)
            {
                kv.Value.EnableInClassList("item-on", _build.Selected == kv.Key);
                kv.Value.EnableInClassList("item-poor", bank != null && !bank.CanAfford(kv.Key.cost));
                bool locked = !BuildPlacement.Unlocked(kv.Key);
                kv.Value.EnableInClassList("item-locked", locked);
                kv.Value.Q<Label>(className: "item-cost").text = locked
                    ? $"Исследовать: «{SnowTD.Research.TechTree.NodeFor(kv.Key.name).Name}»"
                    : ResourceNames.Join(kv.Key.cost);
            }

            var sel = _build.Selected;
            if (_build.Tool == BuildTool.Demolish)
                SetInfo("Снос: ЛКМ по постройке, стене или чертежу — часть ресурсов вернётся. ПКМ — назад.", false);
            else if (sel != null)
            {
                string reason = string.IsNullOrEmpty(_build.PlacementReason) ? string.Empty : $"   ✕ {_build.PlacementReason}";
                string rotate = sel.rotatable ? " · R — повернуть" : string.Empty;
                SetInfo($"{sel.displayName}: {sel.description}  Цена: {ResourceNames.Join(sel.cost)} · стройка {sel.buildSeconds:0.#} с{rotate} · ПКМ — назад{reason}", reason.Length > 0);
            }
            else if (SnowTD.Core.Location.Active && SnowTD.AI.BaseCore.Current == null)
                SetInfo("Сначала костёр-штаб: выберите его и поставьте там, где будет лагерь. База строится только вокруг него.", false);
            else
                SetInfo("Выберите постройку. ЛКМ по турели или костру — настройки, по верстаку — исследования и крафт [K]. Чертёж строит герой: подойти и держать F.", false);

            RefreshInspector();
        }

        void SetInfo(string text, bool problem)
        {
            _info.text = text;
            _info.EnableInClassList("build-reason", problem);
        }

        void RefreshInspector()
        {
            var t = _build != null ? _build.InspectedTurret : null;
            var core = _build != null ? _build.InspectedCore : null;
            _inspector.style.display = t != null || core != null ? DisplayStyle.Flex : DisplayStyle.None;
            _inspPriority.style.display = core != null ? DisplayStyle.None : DisplayStyle.Flex;
            _inspPower.style.display = core != null ? DisplayStyle.None : DisplayStyle.Flex;
            if (core != null) { RefreshCoreInspector(core); return; }
            if (t == null) return;
            var def = t.Definition;
            _inspTitle.text = $"{def.displayName} · ур. {t.Level}";
            _inspHealth.text = $"Прочность {Mathf.RoundToInt(t.Health.Current)}/{Mathf.RoundToInt(t.Health.Max)} · дальность {t.Range:0}";
            _inspAmmo.text = t.NeedsAmmo ? $"{(def.ammoResource == ResourceType.Fuel ? "Топливо" : "Патроны")}: {t.Ammo}/{def.ammoCapacity} — пополнить: подойти и держать F" : "Боеприпасы не нужны";
            _inspState.text = !t.SwitchedOn ? "Выключена" : t.IsJammed ? "Закорочена электриком" : !t.Powered ? "Нет питания — нужен генератор рядом" : t.OutOfAmmo ? "Нет боеприпасов!" : "Работает";
            _inspPriority.text = "Цель: " + t.Priority switch
            {
                TurretTargetPriority.Strongest => "самая сильная",
                TurretTargetPriority.Special => "особые зомби",
                _ => "ближайшая",
            };
            _inspPower.text = t.SwitchedOn ? "Выключить" : "Включить";
            _inspUpgrade.text = t.CanUpgrade ? $"Улучшить до ур. {t.Level + 1} ({ResourceNames.Join(def.upgradeCost)})" : "Максимальный уровень";
            _inspUpgrade.SetEnabled(t.CanUpgrade);
        }

        void RefreshCoreInspector(SnowTD.AI.BaseCore core)
        {
            int size = BaseLevels.ZoneSize(core.Level);
            _inspTitle.text = $"Костёр-штаб · ур. {core.Level}";
            _inspHealth.text = $"Прочность {Mathf.RoundToInt(core.Health.Current)}/{Mathf.RoundToInt(core.Health.Max)}";
            _inspAmmo.text = $"Зона стройки {size}×{size}";
            _inspState.text = "У костра греются, едят и пополняют патроны";
            if (core.CanUpgrade)
            {
                int next = BaseLevels.ZoneSize(core.Level + 1);
                _inspUpgrade.text = $"Улучшить до ур. {core.Level + 1}, зона {next}×{next} ({ResourceNames.Join(BaseLevels.UpgradeCost(core.Level))})";
            }
            else _inspUpgrade.text = "Максимальный уровень";
            _inspUpgrade.SetEnabled(core.CanUpgrade);
        }

        void RefreshResources()
        {
            var bank = BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;
            foreach (var kv in _resLabels) kv.Value.text = $"{ResourceNames.Short(kv.Key)} {(bank != null ? bank.Get(kv.Key) : 0)}";
            if (_build != null && _build.IsOpen) Refresh();
        }

        void Update()
        {
            string prompt = builder != null ? builder.Prompt : string.Empty;
            if (prompt != _lastPrompt)
            {
                _lastPrompt = prompt;
                _prompt.text = prompt;
                _prompt.style.display = string.IsNullOrEmpty(prompt) ? DisplayStyle.None : DisplayStyle.Flex;
            }
            if (_build != null && (_build.InspectedTurret != null || _build.InspectedCore != null) && Time.frameCount % 15 == 0) RefreshInspector();
        }
    }
}
