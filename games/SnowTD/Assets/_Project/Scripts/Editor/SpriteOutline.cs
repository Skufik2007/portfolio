using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEngine;
using Object = UnityEngine.Object;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Outline of a drawing, exact to a pixel. The physics shape Unity generates runs a few pixels outside a small sprite
    /// and cuts its corners square, so a round barrel would stand in a square.
    /// </summary>
    static class SpriteOutline
    {
        /// <summary>Softer pixels are painted shadows and smooth edges, not the thing itself.</summary>
        public const float SolidAlpha = 200f / 255f;
        /// <summary>How far the simplified outline may stray from the pixels.</summary>
        const float TolerancePixels = 1f;

        static readonly Vector2Int[] Neighbours = { Vector2Int.right, Vector2Int.left, Vector2Int.up, Vector2Int.down };

        /// <summary>The outer edge of the largest piece of the drawing, clockwise, in the sprite's local units.</summary>
        public static Vector2[] Of(Sprite sprite)
        {
            var texture = new Texture2D(2, 2);
            try
            {
                // From the file: the imported texture is not readable and may be smaller.
                texture.LoadImage(File.ReadAllBytes(AssetDatabase.GetAssetPath(sprite.texture)));
                float scale = texture.width / (float)sprite.texture.width;
                int left = Mathf.RoundToInt(sprite.rect.x * scale), bottom = Mathf.RoundToInt(sprite.rect.y * scale);
                int width = Mathf.Min(Mathf.RoundToInt(sprite.rect.width * scale), texture.width - left);
                int height = Mathf.Min(Mathf.RoundToInt(sprite.rect.height * scale), texture.height - bottom);
                var pixels = texture.GetPixels(left, bottom, width, height);
                var solid = new bool[width, height];
                for (int i = 0; i < pixels.Length; i++) solid[i % width, i / width] = pixels[i].a > SolidAlpha;

                var piece = LargestPiece(solid);
                if (piece.Count == 0) throw new InvalidOperationException($"Nothing solid is drawn in {sprite.name}");
                var path = Simplify(Trace(new HashSet<Vector2Int>(piece), piece[0]));
                return path.ConvertAll(p => (p / scale - sprite.pivot) / sprite.pixelsPerUnit).ToArray();
            }
            finally
            {
                Object.DestroyImmediate(texture);
            }
        }

        /// <summary>Pixels of the largest connected piece, its lowest leftmost one first.</summary>
        static List<Vector2Int> LargestPiece(bool[,] solid)
        {
            int width = solid.GetLength(0), height = solid.GetLength(1);
            var best = new List<Vector2Int>();
            for (int y = 0; y < height; y++)
            for (int x = 0; x < width; x++)
            {
                if (!solid[x, y]) continue;
                var piece = new List<Vector2Int> { new Vector2Int(x, y) };
                solid[x, y] = false; // taken
                for (int i = 0; i < piece.Count; i++)
                    foreach (var step in Neighbours)
                    {
                        var p = piece[i] + step;
                        if (p.x < 0 || p.y < 0 || p.x >= width || p.y >= height || !solid[p.x, p.y]) continue;
                        solid[p.x, p.y] = false;
                        piece.Add(p);
                    }
                if (piece.Count > best.Count) best = piece;
            }
            return best;
        }

        /// <summary>Walks round the piece along the edges of its pixels, the drawing always on the right, and notes every turn.</summary>
        static List<Vector2> Trace(HashSet<Vector2Int> piece, Vector2Int start)
        {
            var corners = new List<Vector2>();
            Vector2Int at = start, way = Vector2Int.up;
            do
            {
                at += way;
                var right = new Vector2Int(way.y, -way.x);
                // The pixels ahead on both sides of the line walked, named by their lower left corners.
                bool onRight = piece.Contains(at + (way + right - Vector2Int.one) / 2);
                bool onLeft = piece.Contains(at + (way - right - Vector2Int.one) / 2);
                var next = !onRight ? right : onLeft ? -right : way;
                if (next != way) corners.Add(at);
                way = next;
            } while (at != start || way != Vector2Int.up);
            return corners;
        }

        /// <summary>Drops the corners that move the outline by less than the tolerance (Douglas-Peucker on a loop).</summary>
        static List<Vector2> Simplify(List<Vector2> loop)
        {
            int far = 0;
            for (int i = 1; i < loop.Count; i++)
                if ((loop[i] - loop[0]).sqrMagnitude > (loop[far] - loop[0]).sqrMagnitude) far = i;
            var kept = new List<Vector2>();
            Simplify(loop, 0, far, kept);
            Simplify(loop, far, loop.Count, kept);
            return kept;
        }

        /// <summary>Keeps the corners that matter from <paramref name="first"/> up to but not including <paramref name="last"/>.</summary>
        static void Simplify(List<Vector2> loop, int first, int last, List<Vector2> kept)
        {
            Vector2 a = loop[first], along = loop[last % loop.Count] - a;
            int worst = -1;
            float most = TolerancePixels;
            for (int i = first + 1; i < last; i++)
            {
                var p = loop[i] - a;
                float t = along == Vector2.zero ? 0f : Mathf.Clamp01(Vector2.Dot(p, along) / along.sqrMagnitude);
                float off = (p - along * t).magnitude;
                if (off <= most) continue;
                most = off;
                worst = i;
            }
            if (worst < 0) { kept.Add(a); return; }
            Simplify(loop, first, worst, kept);
            Simplify(loop, worst, last, kept);
        }
    }
}
