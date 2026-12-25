using SnowTD.Core;
using SnowTD.Saves;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

namespace SnowTD.UI
{
    /// <summary>
    /// Main menu: continue the saved run (only when there is a usable one), start over (asks first if that run would be
    /// lost), test map, settings. Says so when a save is damaged or comes from another version.
    /// </summary>
    [RequireComponent(typeof(UIDocument))]
    public sealed class MainMenuController : MonoBehaviour
    {
        VisualElement _main, _settings, _confirm;
        RunSave _save;

        void OnEnable()
        {
            NewJourney.Reset(); // a journey starts from the menu

            var root = GetComponent<UIDocument>().rootVisualElement;
            _main = root.Q("main-panel");
            _settings = root.Q("settings-panel");
            _confirm = root.Q("confirm-panel");

            ShowSave(root);
            root.Q<Button>("continue")?.RegisterCallback<ClickEvent>(_ => SaveSystem.Continue(_save));
            root.Q<Button>("play-forest")?.RegisterCallback<ClickEvent>(_ => NewRun());
            root.Q<Button>("play-test")?.RegisterCallback<ClickEvent>(_ => SceneManager.LoadScene(SceneNames.TestMap));
            SetVisible(root.Q("play-test"), Application.CanStreamedLevelBeLoaded(SceneNames.TestMap)); // not in the players' build
            root.Q<Button>("quit")?.RegisterCallback<ClickEvent>(_ => Quit());
            root.Q<Button>("confirm-new")?.RegisterCallback<ClickEvent>(_ => SceneManager.LoadScene(SceneNames.Forest));
            root.Q<Button>("confirm-back")?.RegisterCallback<ClickEvent>(_ => Show(_main));

            SnowTD.Audio.VolumePanel.Build(_settings?.Q("volume"));
            SnowTD.Tutorial.HintSettings.AddToggle(_settings?.Q("volume"));
            root.Q<Button>("settings")?.RegisterCallback<ClickEvent>(_ => Show(_settings));
            root.Q<Button>("settings-back")?.RegisterCallback<ClickEvent>(_ => Show(_main));
        }

        void ShowSave(VisualElement root)
        {
            var read = SaveSystem.Read();
            _save = read.Status == SaveStatus.Ok ? read.Save : null;

            string problem = SaveSystem.Problem;
            SaveSystem.Problem = string.Empty;
            if (problem.Length == 0)
                problem = read.Status switch
                {
                    SaveStatus.Damaged => "Сохранение повреждено, продолжить нельзя. Можно начать новый путь",
                    SaveStatus.Incompatible => "Сохранение сделано в другой версии игры, продолжить нельзя. Можно начать новый путь",
                    SaveStatus.Ok when read.FromSpare => "Последнее сохранение не читается, загрузится предыдущий рассвет",
                    _ => string.Empty,
                };

            SetVisible(root.Q("continue"), _save != null);
            SetText(root.Q<Label>("continue-info"), _save != null ? SaveSystem.Describe(_save) : string.Empty);
            SetText(root.Q<Label>("save-problem"), problem);
        }

        void NewRun()
        {
            if (_save == null || _confirm == null) { SceneManager.LoadScene(SceneNames.Forest); return; }
            SetText(_confirm.Q<Label>("confirm-text"),
                $"Есть сохранение: {SaveSystem.Describe(_save)}.\nНовый путь заменит его на первом же рассвете");
            Show(_confirm);
        }

        void Show(VisualElement panel)
        {
            SetVisible(_main, panel == _main);
            SetVisible(_settings, panel == _settings);
            SetVisible(_confirm, panel == _confirm);
        }

        static void SetText(Label label, string text)
        {
            if (label == null) return;
            label.text = text;
            SetVisible(label, text.Length > 0);
        }

        static void SetVisible(VisualElement element, bool visible)
        {
            if (element != null) element.style.display = visible ? DisplayStyle.Flex : DisplayStyle.None;
        }

        static void Quit()
        {
#if UNITY_EDITOR
            UnityEditor.EditorApplication.isPlaying = false;
#else
            Application.Quit();
#endif
        }
    }
}
