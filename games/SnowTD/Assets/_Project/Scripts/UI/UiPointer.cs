using UnityEngine;
using UnityEngine.UIElements;

namespace SnowTD.UI
{
    /// <summary>Whether the mouse is over an on-screen panel (so a click there does not also act in the world).</summary>
    public static class UiPointer
    {
        static readonly string[] PanelClasses = { "hud-panel", "build-panel", "inspector", "wb-window" };
        static UIDocument[] _docs;
        static int _docsFrame = -1000;

        public static bool IsOverUi(Vector2 screen)
        {
            if (Time.frameCount - _docsFrame > 120 || _docs == null)
            {
                _docs = Object.FindObjectsByType<UIDocument>(FindObjectsSortMode.None);
                _docsFrame = Time.frameCount;
            }
            foreach (var doc in _docs)
            {
                if (doc == null || !doc.isActiveAndEnabled) continue;
                var panel = doc.rootVisualElement?.panel;
                if (panel == null) continue;
                var picked = panel.Pick(RuntimePanelUtils.ScreenToPanel(panel, new Vector2(screen.x, Screen.height - screen.y)));
                for (var e = picked; e != null; e = e.parent)
                {
                    if (e.resolvedStyle.display == DisplayStyle.None) break;
                    foreach (var c in PanelClasses) if (e.ClassListContains(c)) return true;
                }
            }
            return false;
        }
    }
}
