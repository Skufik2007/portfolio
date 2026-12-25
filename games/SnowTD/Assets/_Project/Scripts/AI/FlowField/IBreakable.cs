using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>A structure occupying a grid cell that zombies can tear down (wall tile, fence, door).</summary>
    public interface IBreakable
    {
        Vector2Int Cell { get; }
        Vector2 Position { get; }
        float Health { get; }
        bool IsIntact { get; }
        void TakeStructureDamage(float amount, Vector2 from);
    }

    /// <summary>
    /// Marks an object whose colliders are covered by <see cref="StructureRegistry"/> cells, so the flow field treats
    /// them as breakable instead of permanently blocked.
    /// </summary>
    public interface IBreakableStructure { }
}
