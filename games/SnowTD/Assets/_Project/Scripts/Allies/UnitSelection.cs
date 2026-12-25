using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Building;
using SnowTD.Characters;
using SnowTD.Core;
using SnowTD.Defense;
using UnityEngine;
using UnityEngine.InputSystem;

namespace SnowTD.Allies
{
    /// <summary>
    /// RTS-style command of every unit in command mode: LMB selects the hero or an ally (Shift adds, drag a box for a
    /// group, click empty ground to go back to the hero); RMB orders everyone selected — ground: go and hold there
    /// (a group spreads out), a zombie: attack it, a turret/building/the core: guard it, a blueprint or damaged
    /// building: build or repair, a tree/wreck/barrel/crate: gather from it and haul to base. Selected units get a ring under their feet.
    /// </summary>
    public sealed class UnitSelection : MonoBehaviour
    {
        [SerializeField] InputActionAsset actions;
        [SerializeField] Camera viewCamera;
        [SerializeField] PlayerController hero;
        [SerializeField] Sprite ringSprite;
        [SerializeField] Sprite boxSprite;
        [SerializeField] Material unlitMaterial;
        [SerializeField, Min(2f)] float dragThresholdPixels = 8f;

        static readonly Color HeroRing = new Color(1f, 0.85f, 0.35f, 0.9f);
        static readonly Color AllyRing = new Color(0.45f, 1f, 0.55f, 0.9f);

        readonly HashSet<Ally> _allies = new HashSet<Ally>();
        readonly List<SpriteRenderer> _rings = new List<SpriteRenderer>();
        InputAction _select, _order;
        HeroCommander _commander;
        SpriteRenderer _box;
        Vector2 _dragStart;
        bool _dragging, _pressed;

        public static UnitSelection Instance { get; private set; }
        public bool HeroSelected { get; private set; } = true;
        public IReadOnlyCollection<Ally> SelectedAllies => _allies;
        public bool IsSelected(Ally a) => _allies.Contains(a);

        void Awake()
        {
            Instance = this;
            var map = actions.FindActionMap(InputDefinition.PlayerMap, true);
            _select = map.FindAction(InputDefinition.Fire, true);
            _order = map.FindAction(InputDefinition.Order, true);
            if (viewCamera == null) viewCamera = Camera.main;
            if (hero != null) _commander = hero.GetComponent<HeroCommander>();
            _box = new GameObject("SelectionBox").AddComponent<SpriteRenderer>();
            _box.transform.SetParent(transform, false);
            _box.sprite = boxSprite;
            _box.sharedMaterial = unlitMaterial;
            _box.sortingOrder = SortingOrders.Overlay - 1;
            _box.color = new Color(0.55f, 1f, 0.6f, 0.18f);
            _box.enabled = false;
        }

        void OnDestroy() { if (Instance == this) Instance = null; }

        bool CommandMode => hero != null && !hero.DirectControl && !InputFocus.WorldBlocked;

        // ---------- selection API (also used by the squad panel) ----------

        public void SelectHero()
        {
            _allies.Clear();
            HeroSelected = true;
        }

        public void Toggle(Ally ally)
        {
            if (ally == null) return;
            if (!_allies.Remove(ally)) _allies.Add(ally);
            if (_allies.Count > 0) HeroSelected = false;
            else HeroSelected = true;
        }

        public void SelectOnly(Ally ally)
        {
            _allies.Clear();
            _allies.Add(ally);
            HeroSelected = false;
        }

        /// <summary>Allies orders apply to: the selected ones, or (from the panel) everyone when none is selected.</summary>
        public IEnumerable<Ally> Targets(bool everyoneIfNone)
        {
            _allies.RemoveWhere(a => a == null || a.IsDead);
            if (_allies.Count == 0 && everyoneIfNone)
            {
                foreach (var a in Ally.All) if (!a.IsDead && !a.IsDowned) yield return a;
                yield break;
            }
            foreach (var a in _allies) if (!a.IsDowned) yield return a;
        }

        // ---------- input ----------

        void Update()
        {
            _allies.RemoveWhere(a => a == null || a.IsDead);
            if (_allies.Count == 0) HeroSelected = true;
            if (_commander != null) _commander.AcceptsOrders = HeroSelected;

            if (!CommandMode || Mouse.current == null) { _pressed = _dragging = false; _box.enabled = false; DrawRings(); return; }
            Vector2 screen = Mouse.current.position.ReadValue();

            if (_select.WasPressedThisFrame() && !OverUi(screen)) { _pressed = true; _dragStart = screen; _dragging = false; }
            if (_pressed && (screen - _dragStart).magnitude > dragThresholdPixels) _dragging = true;
            if (_pressed && _dragging) DrawBox(_dragStart, screen);
            if (_pressed && _select.WasReleasedThisFrame())
            {
                bool add = Keyboard.current != null && Keyboard.current.shiftKey.isPressed;
                if (_dragging) BoxSelect(_dragStart, screen, add);
                else ClickSelect(World(screen), add);
                _pressed = _dragging = false;
                _box.enabled = false;
            }

            if (_order.WasPressedThisFrame() && !OverUi(screen) && _allies.Count > 0) OrderAllies(World(screen));
            DrawRings();
        }

        static bool OverUi(Vector2 screen) => SnowTD.UI.UiPointer.IsOverUi(screen);

        Vector2 World(Vector2 screen) => viewCamera.ScreenToWorldPoint(new Vector3(screen.x, screen.y, -viewCamera.transform.position.z));

        void ClickSelect(Vector2 world, bool add)
        {
            Ally hit = null;
            float best = 0.7f * 0.7f;
            foreach (var a in Ally.All)
            {
                if (a.IsDead) continue;
                float d = (a.Position - world).sqrMagnitude;
                if (d < best) { best = d; hit = a; }
            }
            bool heroHit = ((Vector2)hero.transform.position - world).sqrMagnitude < 0.7f * 0.7f;
            if (hit != null)
            {
                if (add) Toggle(hit);
                else SelectOnly(hit);
            }
            else if (heroHit || !add) SelectHero();
        }

        void BoxSelect(Vector2 a, Vector2 b, bool add)
        {
            Vector2 wa = World(a), wb = World(b);
            var rect = Rect.MinMaxRect(Mathf.Min(wa.x, wb.x), Mathf.Min(wa.y, wb.y), Mathf.Max(wa.x, wb.x), Mathf.Max(wa.y, wb.y));
            if (!add) _allies.Clear();
            foreach (var ally in Ally.All)
                if (!ally.IsDead && rect.Contains(ally.Position)) _allies.Add(ally);
            HeroSelected = _allies.Count == 0 || rect.Contains(hero.transform.position);
        }

        void OrderAllies(Vector2 world)
        {
            var targets = new List<Ally>(Targets(false));
            if (targets.Count == 0) return;

            var zombie = ZombieAt(world);
            if (zombie != null) { foreach (var a in targets) a.OrderAttack(zombie); return; }

            if (SnowTD.Research.Workbench.At(world) != null) { foreach (var a in targets) a.Command(AllyOrder.Craft); return; }
            if (WorkAt(world)) { foreach (var a in targets) a.Command(AllyOrder.Work); return; }

            var node = SnowTD.World.ResourceNode.Nearest(world, 0.9f);
            if (node != null) { foreach (var a in targets) a.OrderGather(node); return; }

            var guard = GuardObjectAt(world);
            if (guard != null) { foreach (var a in targets) a.Command(AllyOrder.Guard, world, guard); return; }

            // A group spreads out around the point instead of piling onto one spot.
            for (int i = 0; i < targets.Count; i++)
                targets[i].Command(AllyOrder.Hold, world + Formation(i, targets.Count));
        }

        /// <summary>Offset of the i-th unit in a loose ring around the ordered point.</summary>
        public static Vector2 Formation(int i, int count)
        {
            if (count <= 1 || i == 0) return Vector2.zero;
            float angle = (i - 1) * Mathf.PI * 2f / (count - 1);
            return new Vector2(Mathf.Cos(angle), Mathf.Sin(angle)) * 0.9f;
        }

        static Zombie ZombieAt(Vector2 world)
        {
            var manager = ZombieManager.Instance;
            if (manager == null) return null;
            Zombie best = null;
            float bestD = 0.8f * 0.8f;
            foreach (var z in manager.Active)
            {
                if (!z.IsAlive) continue;
                float d = ((Vector2)z.transform.position - world).sqrMagnitude;
                if (d < bestD) { bestD = d; best = z; }
            }
            return best;
        }

        static bool WorkAt(Vector2 world)
        {
            var cell = StructureRegistry.CellOf(world);
            foreach (var s in ConstructionSite.All) if (s.Covers(cell)) return true;
            foreach (var r in Upkeep.Repairables)
                if (r.CurrentHealth > 0f && r.CurrentHealth < r.MaxHealth && (r.Position - world).sqrMagnitude < 0.8f) return true;
            return false;
        }

        static Transform GuardObjectAt(Vector2 world)
        {
            Transform best = null;
            float bestD = 1.2f * 1.2f;
            void Consider(Transform t)
            {
                if (t == null) return;
                float d = ((Vector2)t.position - world).sqrMagnitude;
                if (d < bestD) { bestD = d; best = t; }
            }
            foreach (var t in Turret.All) Consider(t.transform);
            foreach (var s in Structure.All) Consider(s.transform);
            var core = FlowFieldService.Instance != null ? FlowFieldService.Instance.Core : null;
            Consider(core);
            return best;
        }

        // ---------- visuals ----------

        void DrawBox(Vector2 a, Vector2 b)
        {
            Vector2 wa = World(a), wb = World(b);
            _box.enabled = true;
            _box.transform.position = (wa + wb) * 0.5f;
            float native = boxSprite != null ? Mathf.Max(0.01f, boxSprite.bounds.size.x) : 1f;
            _box.transform.localScale = new Vector3(Mathf.Abs(wb.x - wa.x) / native, Mathf.Abs(wb.y - wa.y) / native, 1f);
        }

        void DrawRings()
        {
            int used = 0;
            bool show = hero != null && !hero.DirectControl;
            if (show && HeroSelected) Ring(used++, hero.transform.position, HeroRing);
            if (show) foreach (var a in _allies) if (a != null && !a.IsDead) Ring(used++, a.Position, AllyRing);
            for (int i = used; i < _rings.Count; i++) _rings[i].enabled = false;
        }

        void Ring(int index, Vector2 position, Color color)
        {
            while (_rings.Count <= index)
            {
                var sr = new GameObject("Ring").AddComponent<SpriteRenderer>();
                sr.transform.SetParent(transform, false);
                sr.sprite = ringSprite;
                sr.sharedMaterial = unlitMaterial;
                sr.sortingOrder = SortingOrders.GroundDecal + 3;
                float native = ringSprite != null ? Mathf.Max(0.01f, ringSprite.bounds.size.x) : 1f;
                sr.transform.localScale = Vector3.one * (0.85f / native);
                _rings.Add(sr);
            }
            var r = _rings[index];
            r.enabled = true;
            r.color = color;
            r.transform.position = position + new Vector2(0f, -0.2f);
        }
    }
}
