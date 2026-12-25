using System;
using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Core;
using SnowTD.Defense;
using SnowTD.Economy;
using SnowTD.World;
using UnityEngine;
using UnityEngine.InputSystem;

namespace SnowTD.Building
{
    public enum BuildTool { Inspect, Place, Demolish }

    /// <summary>
    /// X toggles build mode. Pick a building in the menu, see a ghost snapped to the grid (green = can build, red = can't),
    /// R rotates, LMB lays a paid blueprint, RMB/Esc steps back. The demolish tool removes buildings and blueprints for a
    /// refund; with nothing picked, LMB selects a turret (priority, on/off, upgrade) or the base campfire (level, upgrade).
    /// During the day the world pauses while planning; at night there is no such luxury.
    /// </summary>
    public sealed class BuildModeController : MonoBehaviour
    {
        [SerializeField] InputActionAsset actions;
        [SerializeField] BuildCatalog catalog;
        [SerializeField] ConstructionSite sitePrefab;
        [SerializeField] SpriteRenderer ghost;
        [SerializeField] SpriteRenderer cellMarkerPrefab;
        [SerializeField] Camera viewCamera;

        InputAction _toggle, _place, _cancel, _rotate;
        readonly List<SpriteRenderer> _markers = new List<SpriteRenderer>();
        readonly List<Vector2Int> _cells = new List<Vector2Int>();
        bool _pausedByUs;

        public static BuildModeController Instance { get; private set; }
        /// <summary>True while the build menu is open: weapons, grenades and hero orders stand down.</summary>
        public static bool Active => Instance != null && Instance.IsOpen;

        public bool IsOpen { get; private set; }
        public BuildTool Tool { get; private set; } = BuildTool.Inspect;
        public BuildableDefinition Selected { get; private set; }
        public int Rotation { get; private set; }
        public string PlacementReason { get; private set; } = string.Empty;
        /// <summary>Grid origin of the ghost under the pointer while placing, and whether it can be built there.</summary>
        public Vector2Int GhostOrigin { get; private set; }
        public bool GhostValid { get; private set; }
        public Turret InspectedTurret { get; private set; }
        /// <summary>The base campfire picked for the inspector (level, build zone, upgrade).</summary>
        public BaseCore InspectedCore { get; private set; }
        public BuildCatalog Catalog => catalog;
        /// <summary>Set by the build HUD each frame: the pointer is over a menu panel, so world clicks are ignored.</summary>
        public Func<Vector2, bool> PointerOverUi { get; set; }

        public event Action Changed;

        void Awake()
        {
            Instance = this;
            var map = actions.FindActionMap(InputDefinition.PlayerMap, true);
            _toggle = map.FindAction(InputDefinition.BuildMode, true);
            _place = map.FindAction(InputDefinition.Fire, true);
            _cancel = map.FindAction(InputDefinition.Aim, true);
            _rotate = map.FindAction(InputDefinition.Reload, true);
            if (viewCamera == null) viewCamera = Camera.main;
            SetGhostVisible(false);
        }

        void OnDestroy()
        {
            InputFocus.Set(this, false);
            if (Instance == this) Instance = null;
        }

        public void Open()
        {
            if (IsOpen || (GameSession.Instance != null && GameSession.Instance.Result != SessionResult.Playing)) return;
            IsOpen = true;
            InputFocus.Set(this, true);
            Tool = BuildTool.Inspect;
            var dn = DayNightController.Instance;
            bool daylight = dn == null || dn.Phase == DayPhase.Morning || dn.Phase == DayPhase.Day;
            if (daylight && Time.timeScale > 0f) { Time.timeScale = 0f; _pausedByUs = true; }
            Changed?.Invoke();
        }

        public void Close()
        {
            if (!IsOpen) return;
            IsOpen = false;
            InputFocus.Set(this, false);
            Selected = null;
            InspectedTurret = null;
            InspectedCore = null;
            Tool = BuildTool.Inspect;
            if (_pausedByUs) { Time.timeScale = 1f; _pausedByUs = false; }
            SetGhostVisible(false);
            Changed?.Invoke();
        }

        public void Select(BuildableDefinition def)
        {
            if (def != null && !SnowTD.Research.Workshop.BuildableOpen(def.name)) return; // still to be researched
            Selected = def;
            Tool = def != null ? BuildTool.Place : BuildTool.Inspect;
            InspectedTurret = null;
            InspectedCore = null;
            Changed?.Invoke();
        }

        public void SetDemolish()
        {
            Selected = null;
            Tool = BuildTool.Demolish;
            InspectedTurret = null;
            InspectedCore = null;
            Changed?.Invoke();
        }

        void Update()
        {
            if (_toggle.WasPressedThisFrame()) { if (IsOpen) Close(); else Open(); }
            if (!IsOpen) return;
            if (Keyboard.current != null && Keyboard.current.escapeKey.wasPressedThisFrame) { StepBack(); return; }

            Vector2 screen = Mouse.current != null ? Mouse.current.position.ReadValue() : Vector2.zero;
            bool overUi = PointerOverUi != null && PointerOverUi(screen);
            Vector2 world = viewCamera.ScreenToWorldPoint(new Vector3(screen.x, screen.y, -viewCamera.transform.position.z));

            if (_cancel.WasPressedThisFrame()) StepBack();
            if (Tool == BuildTool.Place && Selected != null && Selected.rotatable && _rotate.WasPressedThisFrame())
            {
                Rotation = (Rotation + 1) % 4;
                Changed?.Invoke();
            }

            switch (Tool)
            {
                case BuildTool.Place: UpdatePlace(world, overUi); break;
                case BuildTool.Demolish: SetGhostVisible(false); if (!overUi && _place.WasPressedThisFrame()) DemolishAt(world); break;
                default: SetGhostVisible(false); if (!overUi && _place.WasPressedThisFrame()) InspectAt(world); break;
            }
        }

        /// <summary>A catalog entry by asset name (debug, tests, screenshots).</summary>
        public BuildableDefinition CatalogItem(string assetName)
        {
            foreach (var d in catalog.items) if (d != null && d.name == assetName) return d;
            return null;
        }

        /// <summary>Lays a blueprint and finishes it at once (debug, tests, screenshots); false when it cannot go there.</summary>
        public bool BuildNow(BuildableDefinition def, Vector2Int origin, int rotation = 0)
        {
            if (def == null || !BuildPlacement.CanPlace(def, origin, rotation, out _)) return false;
            LaySite(def, origin, rotation).AddWork(def.buildSeconds + 1f);
            return true;
        }

        /// <summary>Lays a blueprint without checks or payment (saved runs; <see cref="BuildNow"/> checks first).</summary>
        public ConstructionSite LaySite(BuildableDefinition def, Vector2Int origin, int rotation)
        {
            var site = Instantiate(sitePrefab);
            site.Begin(def, origin, rotation);
            return site;
        }

        void StepBack()
        {
            if (Tool != BuildTool.Inspect || InspectedTurret != null || InspectedCore != null) Select(null);
            else Close();
        }

        void UpdatePlace(Vector2 world, bool overUi)
        {
            var origin = BuildMath.OriginForCursor(world, Selected.footprint, Rotation);
            bool ok = BuildPlacement.CanPlace(Selected, origin, Rotation, out string reason);
            var bank = BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;
            if (ok && bank != null && !bank.CanAfford(Selected.cost)) { ok = false; reason = "не хватает ресурсов"; }
            if (reason != PlacementReason) { PlacementReason = reason; Changed?.Invoke(); }
            GhostOrigin = origin;
            GhostValid = ok;
            ShowGhost(origin, ok && !overUi);

            if (overUi || !_place.WasPressedThisFrame() || !ok) return;
            if (bank != null && !bank.TrySpend(Selected.cost)) return;
            var site = Instantiate(sitePrefab);
            site.Begin(Selected, origin, Rotation);
            SnowTD.Audio.Sound.PlayUi(SnowTD.Audio.SoundId.Build);
        }

        void ShowGhost(Vector2Int origin, bool valid)
        {
            SetGhostVisible(true);
            var color = valid ? new Color(0.45f, 1f, 0.5f, 0.55f) : new Color(1f, 0.35f, 0.3f, 0.55f);
            ghost.sprite = Selected.icon;
            ghost.color = color;
            ghost.transform.position = BuildMath.Center(origin, Selected.footprint, Rotation);
            ghost.transform.rotation = Quaternion.Euler(0f, 0f, Selected.rotatable ? Rotation * 90f : 0f);
            var size = BuildMath.RotatedSize(Selected.footprint, Rotation);
            float native = Selected.icon != null ? Mathf.Max(Selected.icon.bounds.size.x, Selected.icon.bounds.size.y) : 1f;
            ghost.transform.localScale = Vector3.one * (Mathf.Max(size.x, size.y) / Mathf.Max(0.01f, native));

            BuildMath.Cells(origin, Selected.footprint, Rotation, _cells);
            while (_markers.Count < _cells.Count) _markers.Add(Instantiate(cellMarkerPrefab, transform));
            for (int i = 0; i < _markers.Count; i++)
            {
                bool used = i < _cells.Count;
                _markers[i].enabled = used;
                if (!used) continue;
                _markers[i].transform.position = new Vector3(_cells[i].x + 0.5f, _cells[i].y + 0.5f, 0f);
                _markers[i].color = new Color(color.r, color.g, color.b, 0.22f);
            }
        }

        void SetGhostVisible(bool visible)
        {
            if (ghost != null) ghost.enabled = visible;
            if (!visible) foreach (var m in _markers) m.enabled = false;
        }

        void DemolishAt(Vector2 world)
        {
            var cell = StructureRegistry.CellOf(world);
            foreach (var site in ConstructionSite.All)
                if (site.Covers(cell)) { site.Cancel(); Notifications.Post("Чертёж отменён — ресурсы возвращены"); return; }

            foreach (var s in Structure.All)
            {
                s.CoveredCells(_cells);
                if (!_cells.Contains(cell)) continue;
                Notifications.Post($"Снесено: {(s.Definition != null ? s.Definition.displayName : s.name)}");
                s.Demolish();
                return;
            }

            var turret = TurretAt(world);
            if (turret != null) { Notifications.Post($"Снесено: {turret.Definition.displayName}"); turret.Demolish(); return; }

            if (WallHealthMap.Main != null && WallHealthMap.Main.RemoveWall(cell, out var def, out float health01))
            {
                if (def != null && BaseStorage.Instance != null) BaseStorage.Instance.Bank.Add(def.cost, def.refundFraction * health01);
                Notifications.Post("Стена разобрана");
            }
        }

        void InspectAt(Vector2 world)
        {
            if (SnowTD.Research.Workbench.At(world) != null) { SnowTD.Research.Workbench.RequestWindow(); return; }
            InspectedTurret = TurretAt(world);
            var core = BaseCore.Current;
            InspectedCore = InspectedTurret == null && core != null && ((Vector2)core.transform.position - world).sqrMagnitude <= 0.8f * 0.8f ? core : null;
            Changed?.Invoke();
        }

        static Turret TurretAt(Vector2 world)
        {
            foreach (var t in Turret.All)
            {
                var size = t.Definition != null ? t.Definition.footprint : Vector2Int.one;
                Vector2 d = world - (Vector2)t.transform.position;
                if (Mathf.Abs(d.x) <= size.x * 0.5f && Mathf.Abs(d.y) <= size.y * 0.5f) return t;
            }
            return null;
        }
    }
}
