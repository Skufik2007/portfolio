using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.Combat
{
    /// <summary>Bullet resistance per tile type for a wall tilemap (wood lets rifle rounds through, metal does not).</summary>
    [RequireComponent(typeof(Tilemap))]
    public sealed class TileSurfaceMap : MonoBehaviour, ISurface
    {
        [Serializable]
        public struct Entry
        {
            public TileBase tile;
            public SurfaceSpec surface;
        }

        [SerializeField] Entry[] entries = Array.Empty<Entry>();
        [SerializeField] SurfaceSpec fallback = new SurfaceSpec(6f, 10f, false);

        Tilemap _tilemap;
        Dictionary<TileBase, SurfaceProps> _lookup;

        void Awake()
        {
            _tilemap = GetComponent<Tilemap>();
            _lookup = new Dictionary<TileBase, SurfaceProps>();
            foreach (var e in entries)
                if (e.tile != null) _lookup[e.tile] = e.surface.ToProps();
        }

        public SurfaceProps GetSurface(Vector2 point)
        {
            var tile = _tilemap.GetTile(_tilemap.WorldToCell(point));
            return tile != null && _lookup.TryGetValue(tile, out var props) ? props : fallback.ToProps();
        }
    }
}
