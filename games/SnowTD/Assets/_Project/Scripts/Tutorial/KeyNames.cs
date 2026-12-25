using System.Collections.Generic;
using System.Text.RegularExpressions;
using SnowTD.Core;
using UnityEngine.InputSystem;

namespace SnowTD.Tutorial
{
    /// <summary>Puts the keys an action is bound to right now into a text: "{Reload} — перезарядка".</summary>
    public static class KeyNames
    {
        static readonly Regex Slot = new Regex(@"\{(\w+)\}");
        static readonly string[] MoveOrder = { "up", "left", "down", "right" };
        static readonly Dictionary<string, string> Names = new Dictionary<string, string>
        {
            ["Left Button"] = "ЛКМ", ["Right Button"] = "ПКМ", ["Middle Button"] = "СКМ", ["Scroll"] = "колесо",
            ["Left Shift"] = "Shift", ["Right Shift"] = "Shift", ["Left Control"] = "Ctrl", ["Left Alt"] = "Alt",
            ["Space"] = "Пробел", ["Escape"] = "Esc",
        };

        public static string Fill(string text, InputActionAsset actions, string open = "<b>", string close = "</b>") =>
            Slot.Replace(text, m => open + Of(actions, m.Groups[1].Value) + close);

        public static string Of(InputActionAsset actions, string action)
        {
            var a = actions.FindActionMap(InputDefinition.PlayerMap, true).FindAction(action, true);
            if (a.bindings.Count == 0) return "?";
            if (!a.bindings[0].isComposite) return Name(a.bindings[0].effectivePath);
            string keys = string.Empty;
            foreach (string part in MoveOrder)
                foreach (var b in a.bindings)
                    if (b.isPartOfComposite && b.name.ToLowerInvariant() == part) keys += Name(b.effectivePath);
            return keys;
        }

        static string Name(string path)
        {
            string name = InputControlPath.ToHumanReadableString(path, InputControlPath.HumanReadableStringOptions.OmitDevice);
            return Names.TryGetValue(name, out string known) ? known : name.ToUpperInvariant();
        }
    }
}
