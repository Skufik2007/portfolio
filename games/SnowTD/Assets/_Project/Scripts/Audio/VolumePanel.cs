using System;
using UnityEngine.UIElements;

namespace SnowTD.Audio
{
    /// <summary>Fills a UI container with the three volume sliders (master, music, effects) bound to <see cref="VolumeSettings"/>.</summary>
    public static class VolumePanel
    {
        public static void Build(VisualElement container)
        {
            if (container == null) return;
            container.Clear();
            container.Add(new Label("Громкость") { name = "volume-title" });
            container.Add(Row("Общая", "volume-master", () => VolumeSettings.Master, v => VolumeSettings.Master = v));
            container.Add(Row("Музыка", "volume-music", () => VolumeSettings.Music, v => VolumeSettings.Music = v));
            container.Add(Row("Эффекты", "volume-effects", () => VolumeSettings.Effects, v => VolumeSettings.Effects = v));
        }

        static VisualElement Row(string label, string name, Func<float> get, Action<float> set)
        {
            var slider = new Slider(label, 0f, 100f) { name = name, value = get() * 100f };
            slider.AddToClassList("volume-slider");
            var value = new Label(Percent(slider.value)) { name = name + "-value" };
            value.AddToClassList("volume-value");
            slider.RegisterValueChangedCallback(e => { set(e.newValue / 100f); value.text = Percent(e.newValue); });
            var row = new VisualElement();
            row.AddToClassList("volume-row");
            row.Add(slider);
            row.Add(value);
            return row;
        }

        static string Percent(float v) => $"{UnityEngine.Mathf.RoundToInt(v)}%";
    }
}
