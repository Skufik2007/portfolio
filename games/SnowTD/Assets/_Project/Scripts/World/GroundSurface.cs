using System;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.World
{
    /// <summary>
    /// What the ground is like underfoot (spec §6): deep snow slows, trodden paths and cleared ground do not; snow takes
    /// footprints; ice can crack. Reads the ground tilemap once into a grid so hundreds of zombies can ask every frame.
    /// </summary>
    public sealed class GroundSurface : MonoBehaviour
    {
        [Serializable]
        public struct Entry
        {
            public TileBase tile;
            [Range(0.2f, 1.5f)] public float speed;
            public bool footprints;
            public bool ice;
        }

        [SerializeField] Tilemap ground;
        [SerializeField] Entry[] entries = Array.Empty<Entry>();

        float[] _speed;
        bool[] _prints, _ice;
        BoundsInt _bounds;

        public static GroundSurface Instance { get; private set; }

        void Awake()
        {
            Instance = this;
            Rebuild();
        }

        void OnDestroy() { if (Instance == this) Instance = null; }

        public void Rebuild()
        {
            if (ground == null) return;
            _bounds = ground.cellBounds;
            int n = _bounds.size.x * _bounds.size.y;
            _speed = new float[n];
            _prints = new bool[n];
            _ice = new bool[n];
            for (int y = 0; y < _bounds.size.y; y++)
            for (int x = 0; x < _bounds.size.x; x++)
            {
                int i = y * _bounds.size.x + x;
                _speed[i] = 1f;
                var tile = ground.GetTile(new Vector3Int(_bounds.xMin + x, _bounds.yMin + y, 0));
                foreach (var e in entries)
                {
                    if (e.tile != tile) continue;
                    _speed[i] = e.speed;
                    _prints[i] = e.footprints;
                    _ice[i] = e.ice;
                    break;
                }
            }
        }

        int IndexOf(Vector2 world)
        {
            if (_speed == null) return -1;
            int x = Mathf.FloorToInt(world.x) - _bounds.xMin, y = Mathf.FloorToInt(world.y) - _bounds.yMin;
            if (x < 0 || y < 0 || x >= _bounds.size.x || y >= _bounds.size.y) return -1;
            return y * _bounds.size.x + x;
        }

        /// <summary>Walking speed multiplier at a point (1 off the map or without a ground lookup).</summary>
        public static float SpeedAt(Vector2 world)
        {
            var g = Instance;
            int i = g != null ? g.IndexOf(world) : -1;
            return i >= 0 ? g._speed[i] : 1f;
        }

        public static bool TakesFootprints(Vector2 world)
        {
            var g = Instance;
            int i = g != null ? g.IndexOf(world) : -1;
            return i >= 0 && g._prints[i];
        }

        public static bool IsIce(Vector2 world)
        {
            var g = Instance;
            int i = g != null ? g.IndexOf(world) : -1;
            return i >= 0 && g._ice[i];
        }
    }
}
