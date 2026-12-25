using SnowTD.Core;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

namespace SnowTD.UI
{
    /// <summary>Esc pauses the game (timeScale 0) and shows Resume / Main menu.</summary>
    [RequireComponent(typeof(UIDocument))]
    public sealed class PauseMenuController : MonoBehaviour
    {
        [SerializeField] InputActionAsset actions;

        InputAction _pause;
        VisualElement _overlay;

        public bool IsPaused { get; private set; }

        void OnEnable()
        {
            var root = GetComponent<UIDocument>().rootVisualElement;
            _overlay = root.Q("pause-overlay");
            root.Q<Button>("resume")?.RegisterCallback<ClickEvent>(_ => SetPaused(false));
            root.Q<Button>("to-menu")?.RegisterCallback<ClickEvent>(_ => ToMenu());
            SnowTD.Audio.VolumePanel.Build(root.Q("volume"));
            SnowTD.Tutorial.HintSettings.AddToggle(root.Q("volume"));

            _pause = actions.FindActionMap(InputDefinition.PlayerMap, true).FindAction(InputDefinition.Pause, true);
            _pause.performed += OnPause;
            _pause.Enable();
            SetPaused(false);
        }

        void OnDisable()
        {
            if (_pause != null) _pause.performed -= OnPause;
            Time.timeScale = 1f;
        }

        void OnPause(InputAction.CallbackContext _)
        {
            if (GameSession.Instance != null && GameSession.Instance.Result != SessionResult.Playing) return; // end screen owns the screen
            if (SnowTD.Core.InputFocus.WorldBlocked) return; // Esc closes the open menu (build mode, squad panel) instead
            SetPaused(!IsPaused);
        }

        void SetPaused(bool paused)
        {
            IsPaused = paused;
            Time.timeScale = paused ? 0f : 1f;
            if (_overlay != null) _overlay.style.display = paused ? DisplayStyle.Flex : DisplayStyle.None;
        }

        void ToMenu()
        {
            Time.timeScale = 1f;
            SceneManager.LoadScene(SceneNames.MainMenu);
        }
    }
}
