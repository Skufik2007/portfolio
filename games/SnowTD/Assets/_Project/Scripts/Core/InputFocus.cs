using System.Collections.Generic;

namespace SnowTD.Core
{
    /// <summary>
    /// Open menus that take the mouse away from the world (build mode, the squad panel). While any is open, weapons,
    /// grenades and hero orders stand down and Esc closes the menu instead of pausing.
    /// </summary>
    public static class InputFocus
    {
        static readonly HashSet<object> Blockers = new HashSet<object>();

        public static bool WorldBlocked => Blockers.Count > 0;

        public static void Set(object owner, bool blocking)
        {
            if (blocking) Blockers.Add(owner);
            else Blockers.Remove(owner);
        }

        public static void Clear() => Blockers.Clear();
    }
}
