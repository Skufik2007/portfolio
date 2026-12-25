using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace SnowTD.Tutorial
{
    /// <summary>Whether first-day hints are shown, kept between runs in PlayerPrefs, and its switch for settings panels.</summary>
    public static class HintSettings
    {
        public const string Key = "snowtd.hints";

        public static event Action Changed;

        public static bool Enabled
        {
            get => PlayerPrefs.GetInt(Key, 1) != 0;
            set
            {
                if (Enabled == value) return;
                PlayerPrefs.SetInt(Key, value ? 1 : 0);
                PlayerPrefs.Save();
                Changed?.Invoke();
            }
        }

        /// <summary>Adds the switch to a settings container (after the volume sliders).</summary>
        public static void AddToggle(VisualElement container)
        {
            if (container == null) return;
            var toggle = new Toggle("Подсказки") { name = "hints-toggle", value = Enabled };
            toggle.AddToClassList("settings-toggle");
            toggle.RegisterValueChangedCallback(e => Enabled = e.newValue);
            container.Add(toggle);
        }
    }
}
