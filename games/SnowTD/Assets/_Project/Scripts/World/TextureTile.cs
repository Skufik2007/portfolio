using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.World
{
    /// <summary>
    /// A tile that lays a seamless texture over a block of cells: each cell shows the slice of the texture under it,
    /// picked by its position, so large ground areas read as one continuous surface instead of a repeating stamp.
    /// <see cref="sprites"/> holds the slices row by row from the top-left.
    /// A <see cref="connected"/> tile (walls) also looks at its four neighbours: the sheet then holds one block per
    /// neighbour mask, edged only on the open sides, so two walls side by side join without a seam.
    /// </summary>
    [CreateAssetMenu(menuName = "SnowTD/Texture Tile")]
    public sealed class TextureTile : TileBase
    {
        public const int North = 1, East = 2, South = 4, West = 8;
        static readonly Vector3Int[] Sides = { Vector3Int.up, Vector3Int.right, Vector3Int.down, Vector3Int.left };

        public Sprite[] sprites = System.Array.Empty<Sprite>();
        [Min(1)] public int blockSize = 4;
        [Tooltip("Joins with neighbouring cells of the same tile; the sheet holds 16 blocks (4×4), one per neighbour mask.")]
        public bool connected;
        public Tile.ColliderType colliderType = Tile.ColliderType.None;

        /// <summary>
        /// Index into <see cref="sprites"/> for a cell. Plain sheets are one block; connected sheets are 4×4 blocks,
        /// block <paramref name="mask"/> at column mask % 4, row mask / 4 (from the top).
        /// </summary>
        public static int SpriteIndex(int x, int y, int blockSize, bool connected, int mask)
        {
            int col = Mod(x, blockSize);
            int row = blockSize - 1 - Mod(y, blockSize);
            if (!connected) return row * blockSize + col;
            int width = blockSize * 4;
            return ((mask / 4) * blockSize + row) * width + (mask % 4) * blockSize + col;
        }

        public int NeighbourMask(Vector3Int position, ITilemap tilemap)
        {
            int mask = 0;
            for (int i = 0; i < 4; i++)
                if (tilemap.GetTile(position + Sides[i]) == this) mask |= 1 << i;
            return mask;
        }

        public override void RefreshTile(Vector3Int position, ITilemap tilemap)
        {
            tilemap.RefreshTile(position);
            if (!connected) return;
            foreach (var side in Sides)
                if (tilemap.GetTile(position + side) == this) tilemap.RefreshTile(position + side);
        }

        public override void GetTileData(Vector3Int position, ITilemap tilemap, ref TileData tileData)
        {
            int mask = connected ? NeighbourMask(position, tilemap) : 0;
            int i = SpriteIndex(position.x, position.y, blockSize, connected, mask);
            tileData.sprite = sprites.Length == 0 ? null : sprites[i < sprites.Length ? i : 0];
            tileData.color = Color.white;
            tileData.transform = Matrix4x4.identity;
            tileData.flags = TileFlags.LockTransform;
            tileData.colliderType = colliderType;
        }

        static int Mod(int a, int n) => ((a % n) + n) % n;
    }
}
