using UnityEngine.InputSystem;

namespace SnowTD.Core
{
    /// <summary>
    /// Single source of truth for action names and default keyboard/mouse bindings.
    /// The editor tool serialises this into SnowTDControls.inputactions; players can rebind on top of it.
    /// </summary>
    public static class InputDefinition
    {
        public const string PlayerMap = "Player";
        public const string Scheme = "Keyboard&Mouse";

        public const string Move = "Move";
        public const string Look = "Look";
        public const string Sprint = "Sprint";
        public const string Crouch = "Crouch";
        public const string LeanLeft = "LeanLeft";
        public const string LeanRight = "LeanRight";
        public const string Fire = "Fire";
        public const string Aim = "Aim";
        public const string Reload = "Reload";
        public const string FireMode = "FireMode";
        public const string CycleAmmo = "CycleAmmo";
        public const string Grenade = "Grenade";
        public const string GrenadeCycle = "GrenadeCycle";
        public const string Interact = "Interact";
        public const string Inventory = "Inventory";
        public const string BuildMode = "BuildMode";
        public const string Workshop = "Workshop";
        public const string AlliesMenu = "AlliesMenu";
        public const string Pause = "Pause";
        public const string TacticalPause = "TacticalPause";
        public const string DebugMenu = "DebugMenu";
        public const string ToggleControl = "ToggleControl";
        public const string Order = "Order";
        public const string FocusHero = "FocusHero";
        public const string Zoom = "Zoom";
        public const string HideHint = "HideHint";

        public static readonly string[] WeaponSlots = { "Weapon1", "Weapon2", "Weapon3", "Weapon4" };
        public static readonly string[] QuickSlots = { "Quick5", "Quick6", "Quick7", "Quick8", "Quick9" };

        public static InputActionAsset CreateAsset()
        {
            var asset = UnityEngine.ScriptableObject.CreateInstance<InputActionAsset>();
            asset.name = "SnowTDControls";
            asset.AddControlScheme(Scheme).WithRequiredDevice("<Keyboard>").WithRequiredDevice("<Mouse>");

            var map = asset.AddActionMap(PlayerMap);

            var move = map.AddAction(Move, InputActionType.Value, expectedControlLayout: "Vector2");
            move.AddCompositeBinding("2DVector")
                .With("Up", "<Keyboard>/w", Scheme)
                .With("Down", "<Keyboard>/s", Scheme)
                .With("Left", "<Keyboard>/a", Scheme)
                .With("Right", "<Keyboard>/d", Scheme);

            map.AddAction(Look, InputActionType.Value, expectedControlLayout: "Vector2")
                .AddBinding("<Mouse>/position", groups: Scheme);

            Button(map, Sprint, "<Keyboard>/leftShift");
            Button(map, Crouch, "<Keyboard>/c");
            Button(map, LeanLeft, "<Keyboard>/q");
            Button(map, LeanRight, "<Keyboard>/e");
            Button(map, Fire, "<Mouse>/leftButton");
            Button(map, Aim, "<Mouse>/rightButton");
            Button(map, Reload, "<Keyboard>/r");
            Button(map, FireMode, "<Keyboard>/b");
            Button(map, CycleAmmo, "<Keyboard>/t");
            Button(map, Grenade, "<Keyboard>/g");
            map.AddAction(GrenadeCycle, InputActionType.Value, expectedControlLayout: "Vector2")
                .AddBinding("<Mouse>/scroll", groups: Scheme);
            Button(map, Interact, "<Keyboard>/f");
            Button(map, Inventory, "<Keyboard>/tab");
            Button(map, BuildMode, "<Keyboard>/x");
            Button(map, Workshop, "<Keyboard>/k");
            Button(map, AlliesMenu, "<Keyboard>/v");
            Button(map, Pause, "<Keyboard>/escape");
            Button(map, TacticalPause, "<Keyboard>/space");
            Button(map, DebugMenu, "<Keyboard>/f1");
            // Strategy (command) mode: Z switches between commanding the hero and steering him directly,
            // RMB orders a move / attack, H centres the camera on the hero, the wheel zooms.
            Button(map, ToggleControl, "<Keyboard>/z");
            Button(map, Order, "<Mouse>/rightButton");
            Button(map, FocusHero, "<Keyboard>/h");
            Button(map, HideHint, "<Keyboard>/n");
            map.AddAction(Zoom, InputActionType.Value, expectedControlLayout: "Vector2")
                .AddBinding("<Mouse>/scroll", groups: Scheme);

            for (int i = 0; i < WeaponSlots.Length; i++)
                Button(map, WeaponSlots[i], $"<Keyboard>/{i + 1}");
            for (int i = 0; i < QuickSlots.Length; i++)
                Button(map, QuickSlots[i], $"<Keyboard>/{i + 5}");

            return asset;
        }

        static void Button(InputActionMap map, string name, string path) =>
            map.AddAction(name, InputActionType.Button).AddBinding(path, groups: Scheme);
    }
}
