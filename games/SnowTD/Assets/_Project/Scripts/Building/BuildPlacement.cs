using System.Collections.Generic;
using SnowTD.AI;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>Whether a footprint can be built on: inside the map, on clear ground, not on walls, buildings, blueprints or people.</summary>
    public static class BuildPlacement
    {
        static readonly List<Vector2Int> Cells = new List<Vector2Int>();
        static readonly List<Vector2Int> Other = new List<Vector2Int>();
        static readonly Collider2D[] Hits = new Collider2D[4];

        public static bool CanPlace(BuildableDefinition def, Vector2Int origin, int rotation, out string reason)
        {
            reason = string.Empty;
            var flow = FlowFieldService.Instance;
            if (def == null || flow == null) { reason = "нет данных карты"; return false; }

            // Journey locations: the campfire comes first and the base grows only inside its square.
            var core = BaseCore.Current;
            if (def.foundsBase)
            {
                if (core != null) { reason = "лагерь уже разбит"; return false; }
                foreach (var s in ConstructionSite.All) if (s.Definition != null && s.Definition.foundsBase) { reason = "костёр уже заложен"; return false; }
            }
            bool zoned = Location.Active && !def.foundsBase;
            if (zoned && core == null) { reason = "сначала разведите костёр"; return false; }

            BuildMath.Cells(origin, def.footprint, rotation, Cells);
            foreach (var cell in Cells)
            {
                if (zoned && !core.BuildZone.Contains(cell)) { reason = "вне зоны базы — улучшите костёр"; return false; }
                int idx = flow.IndexOf(new Vector2(cell.x + 0.5f, cell.y + 0.5f));
                if (idx < 0) { reason = "за краем карты"; return false; }
                if (flow.Grid.IsBlocked(idx)) { reason = "место занято"; return false; }
                if (WallHealthMap.Main != null && WallHealthMap.Main.HasWall(cell)) { reason = "здесь стена"; return false; }
                if (StructureRegistry.TryGet(cell, out _)) { reason = "здесь постройка"; return false; }
                foreach (var s in ConstructionSite.All) if (s.Covers(cell)) { reason = "здесь чертёж"; return false; }
                foreach (var s in Structure.All)
                {
                    s.CoveredCells(Other);
                    if (Other.Contains(cell)) { reason = "здесь постройка"; return false; }
                }
            }

            if (def.foundsBase && Location.Active && !CampSiteAllowed(origin, out reason)) return false;

            var size = BuildMath.RotatedSize(def.footprint, rotation);
            var filter = new ContactFilter2D { useLayerMask = true, layerMask = (1 << Layers.Player) | (1 << Layers.Enemies), useTriggers = false };
            if (Physics2D.OverlapBox(BuildMath.Center(origin, def.footprint, rotation), new Vector2(size.x, size.y) * 0.9f, 0f, filter, Hits) > 0)
            {
                reason = "мешают люди или зомби";
                return false;
            }
            return true;
        }

        /// <summary>
        /// Where the campfire-HQ may be lit on a journey location: far enough from the map edge for the night arena,
        /// not on the lake ice, not inside a roofed house (a roofless ruin is fine). Walls and props are checked by
        /// <see cref="CanPlace"/> as for any building.
        /// </summary>
        public static bool CampSiteAllowed(Vector2Int cell, out string reason)
        {
            reason = string.Empty;
            var flow = FlowFieldService.Instance;
            int margin = Location.Instance != null ? Location.Instance.Config.campEdgeMargin : 0;
            if (flow != null && BaseArea.EdgeDistance(cell, flow.MapRect) < margin)
            {
                reason = "слишком близко к краю: ночью не хватит места для обороны";
                return false;
            }
            var center = new Vector2(cell.x + 0.5f, cell.y + 0.5f);
            if (SnowTD.World.GroundSurface.IsIce(center)) { reason = "на льду костёр не разжечь"; return false; }
            foreach (var roof in SnowTD.World.Roof.All)
                if (SnowTD.World.Roof.Contains(roof.House, center)) { reason = "в доме с крышей костёр не разводят"; return false; }
            return true;
        }

        /// <summary>Researched (or known from the start) on this journey.</summary>
        public static bool Unlocked(BuildableDefinition def) => def != null && SnowTD.Research.Workshop.BuildableOpen(def.name);

        /// <summary>Whether the build menu lists it now: on a journey, only the campfire until the camp exists, then all but it.</summary>
        public static bool Offered(BuildableDefinition def)
        {
            if (def == null) return false;
            if (def.foundsBase) return Location.Active && BaseCore.Current == null;
            return !Location.Active || BaseCore.Current != null;
        }
    }
}
