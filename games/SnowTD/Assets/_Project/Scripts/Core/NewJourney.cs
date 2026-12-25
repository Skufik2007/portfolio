using SnowTD.Combat;
using SnowTD.Research;
using SnowTD.Saves;

namespace SnowTD.Core
{
    /// <summary>Forgets everything that outlives a scene: a new journey starts with bare hands.</summary>
    public static class NewJourney
    {
        public static void Reset()
        {
            JourneyState.Reset();
            Workshop.Reset();
            Arsenal.Reset();
            SaveSystem.ClearPending();
        }
    }
}
