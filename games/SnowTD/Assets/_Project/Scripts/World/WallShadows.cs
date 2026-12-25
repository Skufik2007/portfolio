using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.World
{
    /// <summary>
    /// Keeps a ground-level tilemap of soft wall shadows in step with the wall tilemap: every wall cell gets a shadow tile
    /// (a connected <see cref="TextureTile"/> whose sprite reaches past the cell onto the open sides), so walls built,
    /// broken or demolished at runtime gain or lose their shadow with them.
    /// </summary>
    [RequireComponent(typeof(Tilemap))]
    public sealed class WallShadows : MonoBehaviour
    {
        [SerializeField] Tilemap walls;
        [SerializeField] TileBase shadowTile;

        Tilemap _shadows;

        void Awake()
        {
            _shadows = GetComponent<Tilemap>();
            Sync();
        }

        void OnEnable() => Tilemap.tilemapTileChanged += OnTilesChanged;
        void OnDisable() => Tilemap.tilemapTileChanged -= OnTilesChanged;

        /// <summary>Rebuilds every shadow from the wall layer.</summary>
        public void Sync()
        {
            if (walls == null || _shadows == null) return;
            _shadows.ClearAllTiles();
            var cells = new System.Collections.Generic.List<Vector3Int>();
            foreach (var pos in walls.cellBounds.allPositionsWithin)
                if (walls.HasTile(pos)) cells.Add(pos);
            var tiles = new TileBase[cells.Count];
            for (int i = 0; i < tiles.Length; i++) tiles[i] = shadowTile;
            _shadows.SetTiles(cells.ToArray(), tiles); // one batched write: big maps have thousands of wall cells
        }

        void OnTilesChanged(Tilemap map, Tilemap.SyncTile[] changed)
        {
            if (map != walls || _shadows == null) return;
            foreach (var t in changed) _shadows.SetTile(t.position, t.tile != null ? shadowTile : null);
        }
    }
}
