using SnowTD.Characters;
using SnowTD.Combat;
using SnowTD.World;
using UnityEngine;
using UnityEngine.UIElements;

namespace SnowTD.UI
{
    /// <summary>Stage-2 HUD: health and stamina, weapon/ammo block, grenade line, interaction prompt, flashbang whiteout.</summary>
    [RequireComponent(typeof(UIDocument))]
    public sealed class HudController : MonoBehaviour
    {
        [SerializeField] PlayerController player;
        [SerializeField] PlayerWeapons weapons;
        [SerializeField] PlayerGrenades grenades;
        [SerializeField] PlayerInteractor interactor;
        [SerializeField] Health playerHealth;
        [SerializeField, Min(0.1f)] float flashFadeSeconds = 2.5f;

        VisualElement _hpFill, _staminaFill, _reloadFill, _flash, _weaponPanel;
        Label _weaponName, _fireMode, _mag, _reserve, _grenade, _prompt, _status, _hint;
        int _hintMode = -1;

        const string DirectHint = "Прямое управление (Z — командовать) · ЛКМ огонь · ПКМ прицел · R перезарядка (держать — быстрая) · B режим · " +
            "T тип патронов · 1–4 оружие · G граната · колесо — тип гранаты · F взять · Q/E выглянуть";
        const string CommandHint = "Командование (Z — взять управление) · ЛКМ — выбрать бойца, рамка — группу, Shift — добавить · " +
            "ПКМ — приказ выбранным: земля — идти, враг — атаковать, турель/постройка — охранять · WASD камера · колесо зум · H к герою";
        float _flashStrength;
        int _lastHash = int.MinValue;
        int _lastGrenadeHash = int.MinValue;
        Interactable _lastPrompt;

        void OnEnable()
        {
            var root = GetComponent<UIDocument>().rootVisualElement;
            _hpFill = root.Q("hp-fill");
            _staminaFill = root.Q("stamina-fill");
            _reloadFill = root.Q("reload-fill");
            _flash = root.Q("flash");
            _weaponPanel = root.Q(className: "weapon");
            _weaponName = root.Q<Label>("weapon-name");
            _fireMode = root.Q<Label>("fire-mode");
            _mag = root.Q<Label>("mag");
            _reserve = root.Q<Label>("reserve");
            _grenade = root.Q<Label>("grenade");
            _prompt = root.Q<Label>("prompt");
            _prompt.style.display = DisplayStyle.None; // no empty box before the first thing in reach
            _lastPrompt = null;
            _status = root.Q<Label>("status");
            _hint = root.Q<Label>("controls-hint");
            _hintMode = -1;
            GrenadeEffects.PlayerFlashed += OnFlashed;
        }

        void OnDisable() => GrenadeEffects.PlayerFlashed -= OnFlashed;

        void OnFlashed(float strength) => _flashStrength = Mathf.Max(_flashStrength, strength);

        void Update()
        {
            SetWidth(_hpFill, playerHealth != null ? playerHealth.Normalized : 1f);
            SetWidth(_staminaFill, player.Stamina01);

            // The build menu takes the bottom of the screen; the weapon block and key hints step aside.
            var shown = SnowTD.Building.BuildModeController.Active ? DisplayStyle.None : DisplayStyle.Flex;
            _weaponPanel.style.display = shown;
            _hint.style.display = shown;

            UpdateWeaponBlock();

            int mode = player.DirectControl ? 1 : 0;
            if (mode != _hintMode)
            {
                _hintMode = mode;
                _hint.text = player.DirectControl ? DirectHint : CommandHint;
            }

            var g = grenades.Selected;
            int gHash = g != null ? g.GetInstanceID() * 31 + grenades.Count(g) : 0;
            if (gHash != _lastGrenadeHash)
            {
                _lastGrenadeHash = gHash;
                _grenade.text = g != null ? $"[G] {g.displayName} ×{grenades.Count(g)}   (колесо — сменить)" : string.Empty;
            }

            var target = interactor.Current;
            if (target != _lastPrompt)
            {
                _lastPrompt = target;
                _prompt.text = target != null ? target.Prompt : string.Empty;
                _prompt.style.display = target != null ? DisplayStyle.Flex : DisplayStyle.None;
            }

            if (_flashStrength > 0f) _flashStrength = Mathf.Max(0f, _flashStrength - Time.deltaTime / flashFadeSeconds);
            _flash.style.opacity = _flashStrength;
        }

        void UpdateWeaponBlock()
        {
            var def = weapons.CurrentWeapon;
            var state = weapons.CurrentState;
            if (def == null || state == null) return;

            SetWidth(_reloadFill, state.IsReloading ? state.ReloadProgress01 : 0f);
            int hash = HashState(state);
            if (hash == _lastHash) return; // rebuild strings only when something changed
            _lastHash = hash;

            _weaponName.text = $"{weapons.CurrentSlot + 1} · {def.displayName}";
            _fireMode.text = ModeName(state.Mode);
            _mag.text = state.Magazine.ToString();
            string ammoName = state.LoadedAmmo != null ? state.LoadedAmmo.displayName : "—";
            _reserve.text = $"/ {state.Stats.magazineSize}   запас {weapons.Ammo.Count(state.LoadedAmmo)} · {ammoName}";
            _status.text = state.IsReloading ? (state.CurrentReload == ReloadKind.Fast ? "Быстрая перезарядка" : "Перезарядка")
                : state.Magazine == 0 ? "Пусто — R" : weapons.IsSwitching ? "Смена оружия" : string.Empty;
        }

        int HashState(WeaponState s) => HashCodeOf(weapons.CurrentSlot, s.Magazine, weapons.Ammo.Count(s.LoadedAmmo),
            (int)s.Mode, s.LoadedAmmo != null ? s.LoadedAmmo.GetInstanceID() : 0, s.IsReloading ? 1 + (int)s.CurrentReload : 0,
            weapons.IsSwitching ? 1 : 0);

        static int HashCodeOf(int a, int b, int c, int d, int e, int f, int g) => System.HashCode.Combine(a, b, c, d, e, f, g);

        static void SetWidth(VisualElement e, float t) => e.style.width = Length.Percent(Mathf.Clamp01(t) * 100f);

        static string ModeName(FireMode m) => m switch
        {
            FireMode.Auto => "авто [B]",
            FireMode.Burst => "очередь [B]",
            _ => "одиночный [B]",
        };
    }
}
