using UnityEditor;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Deterministic layout of the stage-1 test map (64×64): snow with drifts, a trodden path,
    /// an ice pond, a small walled base with a south gate, and forest around the edges.
    /// </summary>
    public static class TestMapLayout
    {
        public const int Size = 64;
        public const float HalfSize = Size / 2f;
        public static readonly Vector3 PlayerSpawn = new Vector3(0.5f, -1.5f, 0f);
        public static readonly Vector2 CorePosition = new Vector2(0.5f, 1.5f);
        /// <summary>Lamp posts just outside the base corners and at the range: they light up at dusk.</summary>
        public static readonly Vector2[] LampPositions =
        {
            new Vector2(-8.5f, 6.5f), new Vector2(8.5f, 6.5f), new Vector2(-8.5f, -6.5f), new Vector2(8.5f, -6.5f), new Vector2(14.5f, 6.5f),
        };
        /// <summary>2×2 anti-tank gun beside the trodden path just outside the south gate (cells 3..4, -8..-7).</summary>
        public static readonly Vector2 AntiTankPosition = new Vector2(4f, -7f);
        /// <summary>1×1 mortar in the south-west corner of the base; fires over the walls.</summary>
        public static readonly Vector2 MortarPosition = new Vector2(-4.5f, -2.5f);

        const int Seed = 1337;
        static readonly RectInt BaseRect = new RectInt(-7, -5, 15, 11); // x -7..7, y -5..5
        static readonly Vector2 PondCenter = new Vector2(18f, 16f);
        static readonly Vector2 PondRadii = new Vector2(7f, 5f);
        /// <summary>Shooting range east of the base: cleared ground, no trees.</summary>
        public static readonly RectInt RangeRect = new RectInt(9, -7, 17, 15);
        /// <summary>Range back-stop columns: metal (rifle-proof, AP passes) and wood (rifle passes).</summary>
        public const int RangePlateX = 22;

        public static void Paint(Tilemap ground, Tilemap walls, Transform treesRoot, GameObject[] treePrefabs,
            TileBase snow, TileBase snowDeep, TileBase path, TileBase dirt, TileBase ice, TileBase wallWood, TileBase wallMetal)
        {
            var rng = new System.Random(Seed);
            int half = Size / 2;

            for (int x = -half; x < half; x++)
            for (int y = -half; y < half; y++)
            {
                var cell = new Vector3Int(x, y, 0);
                ground.SetTile(cell, GroundAt(x, y, snow, snowDeep, path, dirt, ice));

                TileBase wall = WallAt(x, y, wallWood, wallMetal);
                if (wall != null) walls.SetTile(cell, wall);
                else if (WantsTree(x, y, rng))
                {
                    var tree = (GameObject)PrefabUtility.InstantiatePrefab(treePrefabs[TreeVariant(x, y, treePrefabs.Length)], treesRoot);
                    float jx = (float)rng.NextDouble() * 0.4f - 0.2f;
                    float jy = (float)rng.NextDouble() * 0.4f - 0.2f;
                    tree.transform.position = new Vector3(x + 0.5f + jx, y + 0.5f + jy, 0f);
                    float s = 0.85f + (float)rng.NextDouble() * 0.35f;
                    tree.transform.localScale = new Vector3(s, s, 1f);
                }
            }
        }

        // Variant from the cell, not the shared RNG, so the layout stays the same whatever the variant count.
        static int TreeVariant(int x, int y, int count) => (int)((uint)(x * 73856093 ^ y * 19349663) % (uint)count);

        static int PathX(int y) => Mathf.RoundToInt(2f * Mathf.Sin((y - BaseRect.yMin) * 0.15f)); // 0 at the gate
        static bool OnPath(int x, int y, int width) => y < BaseRect.yMin && Mathf.Abs(x - PathX(y)) <= width;

        static bool InPond(int x, int y)
        {
            var d = new Vector2((x + 0.5f - PondCenter.x) / PondRadii.x, (y + 0.5f - PondCenter.y) / PondRadii.y);
            return d.sqrMagnitude <= 1f;
        }

        static bool InBase(int x, int y, int margin) =>
            x >= BaseRect.xMin - margin && x < BaseRect.xMax + margin &&
            y >= BaseRect.yMin - margin && y < BaseRect.yMax + margin;

        static TileBase GroundAt(int x, int y, TileBase snow, TileBase snowDeep, TileBase path, TileBase dirt, TileBase ice)
        {
            if (InPond(x, y)) return ice;
            if (RangeRect.Contains(new Vector2Int(x, y))) return path;
            if (InBase(x, y, 0)) return dirt;
            if (OnPath(x, y, 1)) return path;
            return Mathf.PerlinNoise(x * 0.08f + 10f, y * 0.08f + 10f) > 0.62f ? snowDeep : snow;
        }

        static TileBase WallAt(int x, int y, TileBase wood, TileBase metal)
        {
            if (x == RangePlateX && y >= -3 && y <= 2) return metal;
            if (x == RangePlateX && y >= 4 && y <= 6) return wood;
            bool left = x == BaseRect.xMin, right = x == BaseRect.xMax - 1;
            bool bottom = y == BaseRect.yMin, top = y == BaseRect.yMax - 1;
            bool insideX = x >= BaseRect.xMin && x < BaseRect.xMax;
            bool insideY = y >= BaseRect.yMin && y < BaseRect.yMax;
            if (!(insideX && insideY) || !(left || right || bottom || top)) return null;
            if (bottom && Mathf.Abs(x) <= 1) return null; // south gate
            if (right && Mathf.Abs(y) <= 1) return null;  // east gate to the range
            return right ? metal : wood;
        }

        static bool WantsTree(int x, int y, System.Random rng)
        {
            if (InBase(x, y, 4) || InPond(x, y) || OnPath(x, y, 3)) return false;
            if (x >= RangeRect.xMin - 1 && x < RangeRect.xMax + 1 && y >= RangeRect.yMin - 1 && y < RangeRect.yMax + 1) return false;
            if (Vector2.Distance(new Vector2(x, y), PlayerSpawn) < 6f) return false;
            // Side-view trees stand ~2.5 tiles tall: keep them off the guns so they do not hide them.
            if (Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), AntiTankPosition) < 4f) return false;
            bool edge = Mathf.Abs(x) >= Size / 2 - 4 || Mathf.Abs(y) >= Size / 2 - 4;
            double roll = rng.NextDouble();
            if (edge) return roll < 0.55;
            return Mathf.PerlinNoise(x * 0.12f + 50f, y * 0.12f + 50f) > 0.58f && roll < 0.35;
        }
    }
}
