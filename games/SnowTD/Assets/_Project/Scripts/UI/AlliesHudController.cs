using System.Collections.Generic;
using SnowTD.Allies;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Defense;
using SnowTD.Economy;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.UIElements;

namespace SnowTD.UI
{
    /// <summary>
    /// The squad panel: a compact list of allies (health, skill, current order) always on screen; [V] opens orders
    /// (follow, hold a point, guard an object, build, refill, heal, back to base — for the selected allies, or all)
    /// and the radio. "Hold" and "Guard" wait for a click in the world. Speech bubbles float over allies' heads.
    /// </summary>
    [RequireComponent(typeof(UIDocument))]
    public sealed class AlliesHudController : MonoBehaviour
    {
        enum Pick { None, Hold, Guard }

        static readonly (AllyOrder order, string label)[] Orders =
        {
            (AllyOrder.Follow, "Следовать"), (AllyOrder.Hold, "Держать…"), (AllyOrder.Guard, "Охранять…"),
            (AllyOrder.Work, "Строить"), (AllyOrder.Gather, "Добывать"), (AllyOrder.Refill, "Пополнять"), (AllyOrder.Heal, "Лечить"), (AllyOrder.Craft, "Мастерская"), (AllyOrder.Retreat, "На базу"),
        };

        [SerializeField] InputActionAsset actions;
        [SerializeField] Camera viewCamera;

        VisualElement _root, _panel, _members, _orders, _radio, _bubbles, _arsenal;
        PlayerWeapons _hero;
        Label _title, _hint, _pickHint;
        InputAction _toggle, _click, _cancel;
        readonly List<Ally> _shown = new List<Ally>();
        readonly List<Label> _bubblePool = new List<Label>();
        readonly List<Button> _radioButtons = new List<Button>();
        Pick _pick;
        bool _open;

        public static AlliesHudController Instance { get; private set; }
        public bool IsOpen => _open;

        /// <summary>Opens or closes the orders panel (also from debug tools).</summary>
        public void Show(bool open) => SetOpen(open);

        float _top;

        void OnEnable()
        {
            _top = 0f;
            Instance = this;
            _root = GetComponent<UIDocument>().rootVisualElement;
            _panel = _root.Q("squad");
            _members = _root.Q("members");
            _orders = _root.Q("orders");
            _radio = _root.Q("radio");
            _arsenal = _root.Q("arsenal");
            _bubbles = _root.Q("bubbles");
            _title = _root.Q<Label>("squad-title");
            _hint = _root.Q<Label>("squad-hint");
            _pickHint = _root.Q<Label>("pick-hint");
            var map = actions.FindActionMap(InputDefinition.PlayerMap, true);
            _toggle = map.FindAction(InputDefinition.AlliesMenu, true);
            _click = map.FindAction(InputDefinition.Fire, true);
            _cancel = map.FindAction(InputDefinition.Aim, true);
            if (viewCamera == null) viewCamera = Camera.main;

            foreach (var (order, label) in Orders)
            {
                var o = order;
                var b = new Button(() => OnOrder(o)) { text = label };
                b.AddToClassList("order");
                _orders.Add(b);
            }
            SetOpen(false);
        }

        void OnDisable()
        {
            Arsenal.Changed -= BuildArsenal;
            InputFocus.Set(this, false);
            if (Instance == this) Instance = null;
        }

        void Start()
        {
            BuildRadio();
            _hero = FindFirstObjectByType<PlayerWeapons>();
            Arsenal.Changed += BuildArsenal;
            BuildArsenal();
        }

        // ---------- arsenal ----------

        /// <summary>Spare guns with a button per recipient: the hero or any squad member. The recipient's gun comes back here.</summary>
        void BuildArsenal()
        {
            if (_arsenal == null) return;
            _arsenal.Clear();
            if (Arsenal.Weapons.Count == 0)
            {
                var empty = new Label("Пусто. Лишние находки и сданные стволы лежат здесь.");
                empty.AddToClassList("arsenal-empty");
                _arsenal.Add(empty);
                return;
            }
            foreach (var weapon in new List<WeaponDefinition>(Arsenal.Weapons))
            {
                var w = weapon;
                var row = new VisualElement();
                row.AddToClassList("arsenal-row");
                var name = new Label(w.displayName);
                name.AddToClassList("arsenal-name");
                row.Add(name);
                if (_hero != null) row.Add(GiveButton("Герою", () => GiveHero(w)));
                foreach (var a in Ally.All)
                {
                    if (a.IsDead || a.IsTemporary) continue;
                    var ally = a;
                    string surname = ally.DisplayName.Contains(" ") ? ally.DisplayName.Substring(ally.DisplayName.LastIndexOf(' ') + 1) : ally.DisplayName;
                    row.Add(GiveButton(surname, () => GiveAlly(ally, w)));
                }
                _arsenal.Add(row);
            }
        }

        static Button GiveButton(string text, System.Action onClick)
        {
            var b = new Button(onClick) { text = text };
            b.AddToClassList("arsenal-give");
            return b;
        }

        void GiveHero(WeaponDefinition w)
        {
            if (_hero == null || !Arsenal.Take(w)) return;
            var old = _hero.TakeWeapon(w, null, 0);
            Arsenal.Store(old);
            Notifications.Post(old != null ? $"Герой взял {w.displayName}, сдал {old.displayName}" : $"Герой взял {w.displayName}");
        }

        static void GiveAlly(Ally ally, WeaponDefinition w)
        {
            if (ally == null || ally.IsDead || !Arsenal.Take(w)) return;
            var old = ally.Arm(w);
            Arsenal.Store(old);
            ally.Say($"Беру {w.displayName}");
        }

        void SetOpen(bool open)
        {
            _open = open;
            _pick = Pick.None;
            _panel.EnableInClassList("collapsed", !open);
            _hint.text = open ? "[V] закрыть" : "[V] приказы и рация";
            InputFocus.Set(this, open);
        }

        // ---------- orders ----------

        /// <summary>The allies selected on the map or in the list; everyone when none is selected.</summary>
        static IEnumerable<Ally> Targets()
        {
            if (UnitSelection.Instance != null) return UnitSelection.Instance.Targets(everyoneIfNone: true);
            return Ally.All;
        }

        void OnOrder(AllyOrder order)
        {
            if (order == AllyOrder.Hold) { _pick = Pick.Hold; return; }
            if (order == AllyOrder.Guard) { _pick = Pick.Guard; return; }
            foreach (var a in Targets()) a.Command(order, order == AllyOrder.Gather ? a.Position : (Vector2?)null);
        }

        void ApplyPick(Vector2 world)
        {
            if (_pick == Pick.Hold)
            {
                var group = new List<Ally>(Targets());
                for (int i = 0; i < group.Count; i++) group[i].Command(AllyOrder.Hold, world + UnitSelection.Formation(i, group.Count));
            }
            else
            {
                var guard = GuardObjectAt(world);
                foreach (var a in Targets())
                {
                    if (guard != null) a.Command(AllyOrder.Guard, world, guard);
                    else a.Command(AllyOrder.Hold, world);
                }
            }
            _pick = Pick.None;
        }

        /// <summary>A turret, building or the core under the cursor (within 1.5 tiles).</summary>
        static Transform GuardObjectAt(Vector2 world)
        {
            Transform best = null;
            float bestD = 1.5f * 1.5f;
            void Consider(Transform t)
            {
                if (t == null) return;
                float d = ((Vector2)t.position - world).sqrMagnitude;
                if (d < bestD) { bestD = d; best = t; }
            }
            foreach (var t in Turret.All) Consider(t.transform);
            foreach (var s in Structure.All) Consider(s.transform);
            var core = SnowTD.AI.FlowFieldService.Instance != null ? SnowTD.AI.FlowFieldService.Instance.Core : null;
            Consider(core);
            return best;
        }

        bool PointerOverPanel(Vector2 screen)
        {
            var panel = _root.panel;
            if (panel == null) return false;
            var picked = panel.Pick(RuntimePanelUtils.ScreenToPanel(panel, new Vector2(screen.x, Screen.height - screen.y)));
            for (var e = picked; e != null; e = e.parent) if (e == _panel) return true;
            return false;
        }

        // ---------- radio ----------

        void BuildRadio()
        {
            _radio.Clear();
            _radioButtons.Clear();
            var radio = RadioController.Instance;
            if (radio == null) return;
            for (int i = 0; i < radio.Config.calls.Length; i++)
            {
                int index = i;
                var call = radio.Config.calls[i];
                var b = new Button(() => { if (RadioController.Instance != null) RadioController.Instance.TryCall(index); });
                b.AddToClassList("radio-call");
                var title = new Label($"{call.displayName} — {ResourceNames.Join(call.cost)}");
                title.AddToClassList("radio-name");
                var info = new Label(call.description);
                info.AddToClassList("radio-info");
                b.Add(title);
                b.Add(info);
                _radio.Add(b);
                _radioButtons.Add(b);
            }
        }

        void RefreshRadio()
        {
            var radio = RadioController.Instance;
            if (radio == null) return;
            for (int i = 0; i < _radioButtons.Count; i++)
            {
                string why = radio.Blocker(i);
                _radioButtons[i].EnableInClassList("radio-call-off", why != null);
                var info = _radioButtons[i].Q<Label>(className: "radio-info");
                info.text = why != null ? $"{radio.Config.calls[i].description}  ✕ {why}" : radio.Config.calls[i].description;
            }
        }

        // ---------- members ----------

        void RebuildMembers()
        {
            BuildArsenal(); // the recipients changed
            _members.Clear();
            _shown.Clear();
            foreach (var a in Ally.All)
            {
                if (a.IsDead) continue;
                _shown.Add(a);
                var ally = a;
                var row = new VisualElement { name = "member" };
                row.AddToClassList("member");
                row.RegisterCallback<ClickEvent>(_ => { if (_open && UnitSelection.Instance != null) UnitSelection.Instance.Toggle(ally); });
                var top = new VisualElement();
                top.AddToClassList("member-top");
                var n = new Label { name = "name" };
                n.AddToClassList("member-name");
                var info = new Label { name = "info" };
                info.AddToClassList("member-info");
                top.Add(n);
                top.Add(info);
                var bar = new VisualElement();
                bar.AddToClassList("member-hp");
                var fill = new VisualElement { name = "hp" };
                fill.AddToClassList("member-hp-fill");
                bar.Add(fill);
                row.Add(top);
                row.Add(bar);
                _members.Add(row);
            }
        }

        bool MembersChanged()
        {
            int alive = 0;
            foreach (var a in Ally.All) if (!a.IsDead) alive++;
            if (alive != _shown.Count) return true;
            foreach (var a in _shown) if (a == null || a.IsDead) return true;
            return false;
        }

        void RefreshMembers()
        {
            if (MembersChanged()) RebuildMembers();
            int i = 0;
            foreach (var row in _members.Children())
            {
                var a = _shown[i++];
                if (a == null) continue;
                var def = a.Definition;
                string trait = AllyDefinition.TraitName(def.trait);
                row.Q<Label>("name").text = $"{a.DisplayName}{(a.Level > 1 ? $" · ур.{a.Level}" : "")}{(a.IsTemporary ? " (рация)" : "")}";
                string state = a.IsDowned ? $"РАНЕН — F, {Mathf.CeilToInt(a.DownSecondsLeft)} с"
                    : $"{AllyDefinition.SkillName(def.skill)}{(trait.Length > 0 ? ", " + trait : "")} · {AllyDefinition.OrderName(a.Order)}{(a.Carry.IsEmpty ? "" : " (" + a.Carry.Describe() + ")")}";
                row.Q<Label>("info").text = state;
                row.Q("hp").style.width = Length.Percent(a.Health.Normalized * 100f);
                row.EnableInClassList("member-on", UnitSelection.Instance != null && UnitSelection.Instance.IsSelected(a));
                row.EnableInClassList("member-down", a.IsDowned);
            }
            int squad = AllyRoster.Instance != null ? AllyRoster.Instance.SquadCount : _shown.Count;
            int max = AllyRoster.Instance != null ? AllyRoster.Instance.MaxSquad : squad;
            _title.text = _shown.Count == 0 ? "Отряд: никого" : $"Отряд {squad}/{max}";
        }

        // ---------- bubbles ----------

        void RefreshBubbles()
        {
            var panel = _root.panel;
            int used = 0;
            if (panel != null && viewCamera != null)
                foreach (var a in Ally.All)
                {
                    if (!a.Speaking || a.IsDead) continue;
                    if (used >= _bubblePool.Count)
                    {
                        var l = new Label();
                        l.AddToClassList("bubble");
                        l.pickingMode = PickingMode.Ignore;
                        _bubbles.Add(l);
                        _bubblePool.Add(l);
                    }
                    var b = _bubblePool[used++];
                    b.text = a.Speech;
                    b.style.display = DisplayStyle.Flex;
                    Vector2 p = RuntimePanelUtils.CameraTransformWorldToPanel(panel, a.transform.position + new Vector3(0f, 1.25f, 0f), viewCamera);
                    b.style.left = p.x;
                    b.style.top = p.y;
                }
            for (int i = used; i < _bubblePool.Count; i++) _bubblePool[i].style.display = DisplayStyle.None;
        }

        void Update()
        {
            bool building = BuildModeController.Active;
            float top = Mathf.Max(300f, SurvivalHudController.PanelBottom + 8f);
            if (top != _top) { _top = top; _panel.style.top = top; }
            _panel.style.display = building ? DisplayStyle.None : DisplayStyle.Flex;
            if (!building && _toggle.WasPressedThisFrame()) SetOpen(!_open);
            if (_open && building) SetOpen(false);

            if (_open)
            {
                bool esc = Keyboard.current != null && Keyboard.current.escapeKey.wasPressedThisFrame;
                if (esc || _cancel.WasPressedThisFrame()) { if (_pick != Pick.None) _pick = Pick.None; else if (esc) SetOpen(false); }
                if (_pick != Pick.None && _click.WasPressedThisFrame() && Mouse.current != null)
                {
                    Vector2 screen = Mouse.current.position.ReadValue();
                    if (!PointerOverPanel(screen) && viewCamera != null)
                        ApplyPick(viewCamera.ScreenToWorldPoint(new Vector3(screen.x, screen.y, -viewCamera.transform.position.z)));
                }
                _pickHint.text = _pick == Pick.Hold ? "ЛКМ по земле — где держать позицию (ПКМ — отмена)"
                    : _pick == Pick.Guard ? "ЛКМ по турели, постройке или ядру — что охранять (ПКМ — отмена)" : string.Empty;
                RefreshRadio();
            }
            RefreshMembers();
            RefreshBubbles();
        }
    }
}
