using NUnit.Framework;
using SnowTD.World;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.Tests
{
    public class TextureTileTests
    {
        [Test]
        public void PlainSheet_WrapsByBlock_RowsFromTheTop()
        {
            Assert.AreEqual(12, TextureTile.SpriteIndex(0, 0, 4, false, 0), "cell (0,0) is the bottom-left slice");
            Assert.AreEqual(3, TextureTile.SpriteIndex(3, 3, 4, false, 0), "top-right slice");
            Assert.AreEqual(TextureTile.SpriteIndex(1, 2, 4, false, 0), TextureTile.SpriteIndex(-3, -2, 4, false, 0), "negative cells wrap");
        }

        [Test]
        public void ConnectedSheet_PicksTheMaskBlock()
        {
            // Mask 0 = top-left block; mask 5 (north + south) = second column, second row of blocks; sheet is 16 wide.
            Assert.AreEqual(3 * 16, TextureTile.SpriteIndex(0, 0, 4, true, 0), "cell (0,0): bottom row of the top-left block");
            Assert.AreEqual((4 + 3) * 16 + 4, TextureTile.SpriteIndex(0, 0, 4, true, TextureTile.North | TextureTile.South));
            Assert.AreEqual(15 * 16 + 15, TextureTile.SpriteIndex(3, 0, 4, true, 15), "last cell of the last block");
        }

        [Test]
        public void ConnectedWalls_JoinAndSplitOnTheTilemap()
        {
            var texture = new Texture2D(4, 4);
            var tile = ScriptableObject.CreateInstance<TextureTile>();
            tile.connected = true;
            tile.blockSize = 4;
            tile.sprites = new Sprite[256];
            for (int i = 0; i < tile.sprites.Length; i++) tile.sprites[i] = Sprite.Create(texture, new Rect(0, 0, 4, 4), Vector2.zero);
            var go = new GameObject("Grid", typeof(Grid));
            var map = new GameObject("Walls", typeof(Tilemap)).GetComponent<Tilemap>();
            map.transform.SetParent(go.transform);
            try
            {
                var a = new Vector3Int(0, 0, 0);
                var b = new Vector3Int(1, 0, 0);
                map.SetTile(a, tile);
                Assert.AreSame(tile.sprites[TextureTile.SpriteIndex(0, 0, 4, true, 0)], map.GetSprite(a), "alone: edged on all sides");

                map.SetTile(b, tile);
                Assert.AreSame(tile.sprites[TextureTile.SpriteIndex(0, 0, 4, true, TextureTile.East)], map.GetSprite(a), "joined to the east");
                Assert.AreSame(tile.sprites[TextureTile.SpriteIndex(1, 0, 4, true, TextureTile.West)], map.GetSprite(b), "joined to the west");

                map.SetTile(b, null);
                Assert.AreSame(tile.sprites[TextureTile.SpriteIndex(0, 0, 4, true, 0)], map.GetSprite(a), "neighbour gone: edged again");
            }
            finally
            {
                Object.DestroyImmediate(go);
                Object.DestroyImmediate(tile);
                Object.DestroyImmediate(texture);
            }
        }
    }
}
