using UnityEngine;
using UnityEngine.SceneManagement;

namespace SnowTD.Core
{
    /// <summary>First scene in the build: applies global runtime settings, then opens the main menu.</summary>
    public sealed class BootLoader : MonoBehaviour
    {
        [SerializeField] int targetFrameRate = 144;

        void Start()
        {
            Application.targetFrameRate = targetFrameRate;
            SceneManager.LoadScene(SceneNames.MainMenu);
        }
    }
}
