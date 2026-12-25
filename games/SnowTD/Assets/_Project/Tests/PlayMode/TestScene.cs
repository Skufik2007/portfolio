using SnowTD.Allies;
using UnityEngine;

namespace SnowTD.Tests
{
    /// <summary>Shared setup for tests on the real test map.</summary>
    public static class TestScene
    {
        /// <summary>Removes the squad so tests of zombies, turrets and the hero are not decided by allies' guns.</summary>
        public static void RemoveAllies()
        {
            foreach (var a in Object.FindObjectsByType<Ally>(FindObjectsSortMode.None)) Object.DestroyImmediate(a.gameObject);
        }
    }
}
