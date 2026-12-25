using System;
using System.IO;
using System.Linq;
using NUnit.Framework;
using UnityEngine;
using Object = UnityEngine.Object;

namespace SnowTD.Tests
{
    /// <summary>
    /// The ground sheets repeat every 8 cells, so a row or column that stands out at a sheet's edge draws a grid of
    /// light lines over the whole map.
    /// </summary>
    public class TerrainSheetTests
    {
        const string Dir = "Assets/_Project/Art/Sprites/Terrain";
        const int EdgeLines = 4;
        /// <summary>A baked chunk carries a few pixels of its neighbours round the 512 of its own.</summary>
        const int BakedEdge = 10;

        [TestCase("tile_snow")]
        [TestCase("tile_snow_deep")]
        [TestCase("tile_path")]
        [TestCase("tile_dirt")]
        [TestCase("tile_ice")]
        public void Sheet_HasNoLinesAlongItsEdges(string name)
        {
            var texture = new Texture2D(2, 2);
            try
            {
                Assert.IsTrue(texture.LoadImage(File.ReadAllBytes($"{Dir}/{name}.png")), name);
                int size = texture.width;
                Assert.AreEqual(size, texture.height, "square sheet");
                var pixels = texture.GetPixels32();
                foreach (bool columns in new[] { true, false })
                {
                    float inside = 0f, edge = 0f;
                    int worst = 0;
                    for (int line = 0; line < size; line++)
                    {
                        float off = Mathf.Abs(StandsOut(pixels, size, line, columns));
                        bool atEdge = line < EdgeLines || line >= size - EdgeLines;
                        if (!atEdge) inside = Mathf.Max(inside, off);
                        else if (off > edge) { edge = off; worst = line; }
                    }
                    Assert.Less(edge, inside * 1.5f + 0.5f, $"{(columns ? "column" : "row")} {worst} stands out by {edge:0.00} of 255, lines inside the sheet by {inside:0.00} at most");
                }
            }
            finally { Object.DestroyImmediate(texture); }
        }

        /// <summary>The same on the painted ground of the first location: the chunks are cut along the sheets' edges.</summary>
        [Test]
        public void ForestGround_HasNoGrid()
        {
            var files = Directory.GetFiles("Assets/_Project/Art/Generated/ForestGround", "ground_*.jpg").OrderBy(f => f, StringComparer.Ordinal).ToArray();
            Assert.Greater(files.Length, 40);
            var texture = new Texture2D(2, 2);
            try
            {
                foreach (bool columns in new[] { true, false })
                {
                    double[] sums = null;
                    int size = 0, read = 0;
                    for (int f = 0; f < files.Length; f += files.Length / 40)
                    {
                        Assert.IsTrue(texture.LoadImage(File.ReadAllBytes(files[f])), files[f]);
                        if (sums == null) { size = texture.width; sums = new double[size]; }
                        if (texture.width != size || texture.height != size) continue;
                        var pixels = texture.GetPixels32();
                        read++;
                        for (int line = 1; line < size - 1; line++) sums[line] += StandsOut(pixels, size, line, columns);
                    }
                    Assert.Greater(read, 30, "chunks of one size");
                    float inside = 0f, edge = 0f;
                    int worst = 0;
                    for (int line = 1; line < size - 1; line++)
                    {
                        float off = Mathf.Abs((float)(sums[line] / read));
                        bool atEdge = line < BakedEdge || line >= size - BakedEdge;
                        if (!atEdge) inside = Mathf.Max(inside, off);
                        else if (off > edge) { edge = off; worst = line; }
                    }
                    Assert.Less(edge, inside * 1.5f + 0.5f, $"{(columns ? "column" : "row")} {worst} of the chunks stands out by {edge:0.00} of 255, inside by {inside:0.00} at most");
                }
            }
            finally { Object.DestroyImmediate(texture); }
        }

        /// <summary>Mean brightness of a line against its two neighbours, the sheet wrapping round.</summary>
        static float StandsOut(Color32[] pixels, int size, int line, bool column)
        {
            int before = (line + size - 1) % size, after = (line + 1) % size;
            double sum = 0;
            for (int i = 0; i < size; i++)
                sum += Brightness(At(line, i)) - (Brightness(At(before, i)) + Brightness(At(after, i))) * 0.5f;
            return (float)(sum / size);

            Color32 At(int across, int along) => column ? pixels[along * size + across] : pixels[across * size + along];
        }

        static float Brightness(Color32 c) => 0.299f * c.r + 0.587f * c.g + 0.114f * c.b;
    }
}
