using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// Soft, organic borders between ground types for the baked ground: at any point the terrain weights come from the
    /// four nearest cell centres (bilinear), sampled at a noise-warped position so borders wander instead of following
    /// the grid, then sharpened so a border is about half a cell wide. Pure math, shared by the editor baker and tests.
    /// </summary>
    public static class GroundBlend
    {
        /// <summary>Ground types per cell, row-major from the bottom-left cell at <see cref="origin"/>.</summary>
        public readonly struct Grid
        {
            public readonly int[] types;
            public readonly int width, height;
            public readonly Vector2Int origin;

            public Grid(int[] types, int width, int height, Vector2Int origin)
            {
                this.types = types; this.width = width; this.height = height; this.origin = origin;
            }

            public int At(int cellX, int cellY)
            {
                int x = Mathf.Clamp(cellX - origin.x, 0, width - 1);
                int y = Mathf.Clamp(cellY - origin.y, 0, height - 1);
                return types[y * width + x];
            }
        }

        /// <summary>Fills <paramref name="weights"/> (one per type, summing to 1) for a world point.</summary>
        public static void Weights(in Grid grid, float worldX, float worldY, float warp, float sharpness, float[] weights)
        {
            for (int i = 0; i < weights.Length; i++) weights[i] = 0f;
            float wx = worldX + (Noise(worldX * 0.9f, worldY * 0.9f, 11) - 0.5f) * 2f * warp
                              + (Noise(worldX * 2.7f, worldY * 2.7f, 23) - 0.5f) * warp * 0.5f;
            float wy = worldY + (Noise(worldX * 0.9f, worldY * 0.9f, 37) - 0.5f) * 2f * warp
                              + (Noise(worldX * 2.7f, worldY * 2.7f, 53) - 0.5f) * warp * 0.5f;

            float u = wx - 0.5f, v = wy - 0.5f; // cell centres sit at +0.5
            int x0 = Mathf.FloorToInt(u), y0 = Mathf.FloorToInt(v);
            float fx = u - x0, fy = v - y0;
            weights[grid.At(x0, y0)] += (1f - fx) * (1f - fy);
            weights[grid.At(x0 + 1, y0)] += fx * (1f - fy);
            weights[grid.At(x0, y0 + 1)] += (1f - fx) * fy;
            weights[grid.At(x0 + 1, y0 + 1)] += fx * fy;

            float sum = 0f;
            for (int i = 0; i < weights.Length; i++)
            {
                if (weights[i] <= 0f) continue;
                weights[i] = Mathf.Pow(weights[i], sharpness);
                sum += weights[i];
            }
            for (int i = 0; i < weights.Length; i++) weights[i] /= sum;
        }

        /// <summary>Smooth value noise in [0, 1].</summary>
        public static float Noise(float x, float y, int seed)
        {
            int x0 = Mathf.FloorToInt(x), y0 = Mathf.FloorToInt(y);
            float fx = x - x0, fy = y - y0;
            fx = fx * fx * (3f - 2f * fx);
            fy = fy * fy * (3f - 2f * fy);
            float a = Hash(x0, y0, seed), b = Hash(x0 + 1, y0, seed);
            float c = Hash(x0, y0 + 1, seed), d = Hash(x0 + 1, y0 + 1, seed);
            return Mathf.Lerp(Mathf.Lerp(a, b, fx), Mathf.Lerp(c, d, fx), fy);
        }

        static float Hash(int x, int y, int seed)
        {
            unchecked
            {
                uint h = (uint)(x * 374761393 + y * 668265263 + seed * 2147483647);
                h = (h ^ (h >> 13)) * 1274126177u;
                h ^= h >> 16;
                return (h & 0xFFFFFF) / (float)0xFFFFFF;
            }
        }
    }
}
