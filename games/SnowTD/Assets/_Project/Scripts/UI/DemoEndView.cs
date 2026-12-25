using SnowTD.Core;
using SnowTD.Waves;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

namespace SnowTD.UI
{
    /// <summary>
    /// The demo's last screen, shown when the squad leaves the farm: where they are headed, what this run came to,
    /// thanks. Everything on it is taken from the run (<see cref="JourneyState"/> is recorded at departure).
    /// </summary>
    public static class DemoEndView
    {
        public static void Bind(VisualElement root)
        {
            root.Q<Button>("demo-new")?.RegisterCallback<ClickEvent>(_ => NewRun());
            root.Q<Button>("demo-menu")?.RegisterCallback<ClickEvent>(_ => Open(SceneNames.MainMenu));
        }

        public static void Show(VisualElement root)
        {
            var loc = Location.Instance;
            root.Q<Label>("demo-text").text =
                $"«{loc.Config.displayName}» остался позади. Большие орды идут только ночью и все в одну сторону: к Северску, " +
                "откуда началась зараза. Отряд идёт туда же. Чем ближе к городу, тем больше орды.";
            var stats = root.Q("demo-stats");
            stats.Clear();
            Row(stats, "Пережито ночей", loc.NightsSurvived.ToString());
            Row(stats, "Ушли с хутора", JourneyState.Survivors.Count > 0 ? string.Join(", ", JourneyState.Survivors) : LeavePoint.HeroName);
            Row(stats, "Караван взял", LeavePoint.Describe(JourneyState.Cargo));
            if (WaveDirector.Instance != null) Row(stats, "Убито заражённых", WaveDirector.Instance.KillsTotal.ToString());
            if (GameSession.Instance != null) Row(stats, "Время в игре", $"{Mathf.Max(1, Mathf.RoundToInt(GameSession.Instance.PlaySeconds / 60f))} мин");
            root.Q("demo-overlay").style.display = DisplayStyle.Flex;
        }

        static void Row(VisualElement parent, string name, string value)
        {
            var row = new VisualElement();
            row.AddToClassList("demo-row");
            var n = new Label(name);
            n.AddToClassList("demo-name");
            var v = new Label(value);
            v.AddToClassList("demo-value");
            row.Add(n);
            row.Add(v);
            parent.Add(row);
        }

        static void NewRun()
        {
            NewJourney.Reset();
            Open(SceneNames.Forest);
        }

        static void Open(string scene)
        {
            Time.timeScale = 1f;
            SceneManager.LoadScene(scene);
        }
    }
}
