using System;

namespace SnowTD.Core
{
    public enum NoticeKind { Info, Good, Warning, Danger }

    /// <summary>Corner messages ("Survivor found", "North — large group"). Any system posts; the HUD shows them.</summary>
    public static class Notifications
    {
        public static event Action<string, NoticeKind> Posted;

        public static void Post(string text, NoticeKind kind = NoticeKind.Info)
        {
            if (!string.IsNullOrEmpty(text)) Posted?.Invoke(text, kind);
        }
    }
}
