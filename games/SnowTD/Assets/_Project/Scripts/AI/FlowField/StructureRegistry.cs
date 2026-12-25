using System;
using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>
    /// Every breakable structure by world cell. Building, destroying or repairing raises <see cref="Changed"/>,
    /// which makes the flow fields rebuild.
    /// </summary>
    public static class StructureRegistry
    {
        static readonly Dictionary<Vector2Int, IBreakable> ByCell = new Dictionary<Vector2Int, IBreakable>();

        public static event Action Changed;
        public static IReadOnlyDictionary<Vector2Int, IBreakable> All => ByCell;

        public static void Register(IBreakable structure)
        {
            ByCell[structure.Cell] = structure;
            Changed?.Invoke();
        }

        public static void Unregister(IBreakable structure)
        {
            if (ByCell.TryGetValue(structure.Cell, out var existing) && existing == structure)
            {
                ByCell.Remove(structure.Cell);
                Changed?.Invoke();
            }
        }

        public static bool TryGet(Vector2Int cell, out IBreakable structure) => ByCell.TryGetValue(cell, out structure);

        public static Vector2Int CellOf(Vector2 world) => new Vector2Int(Mathf.FloorToInt(world.x), Mathf.FloorToInt(world.y));
    }
}
