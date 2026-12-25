using SnowTD.AI;
using SnowTD.Core;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>
    /// Outlines the square around the base campfire where building is allowed, while build mode is open. Before the
    /// camp exists, while the campfire-HQ is being placed, it outlines the future level-1 zone around the ghost
    /// (yellow, or red where the fire cannot go) and tints the band along the map edge where no fire may be lit.
    /// </summary>
    [RequireComponent(typeof(LineRenderer))]
    public sealed class BuildZoneView : MonoBehaviour
    {
        static readonly Color ZoneColor = new Color(1f, 0.85f, 0.4f, 0.8f);
        static readonly Color RefusedColor = new Color(1f, 0.3f, 0.25f, 0.85f);
        static readonly Color BandColor = new Color(1f, 0.2f, 0.15f, 0.16f);

        LineRenderer _line;
        RectInt _shown;
        Color _shownColor;
        readonly SpriteRenderer[] _band = new SpriteRenderer[4];
        RectInt _bandMap;
        int _bandMargin = -1;

        void Awake()
        {
            _line = GetComponent<LineRenderer>();
            _line.loop = true;
            _line.positionCount = 4;
            _line.useWorldSpace = true;
            _line.widthMultiplier = 0.08f;
            _line.startColor = _line.endColor = ZoneColor;
            _line.sortingOrder = SortingOrders.BuildZone;
            _line.enabled = false;

            var square = Sprite.Create(Texture2D.whiteTexture, new Rect(0, 0, 4, 4), new Vector2(0.5f, 0.5f), 4f);
            for (int i = 0; i < _band.Length; i++)
            {
                var sr = new GameObject($"NoCampBand{i}").AddComponent<SpriteRenderer>();
                sr.transform.SetParent(transform, false);
                sr.sprite = square;
                if (_line.sharedMaterial != null) sr.sharedMaterial = _line.sharedMaterial;
                sr.color = BandColor;
                sr.sortingOrder = SortingOrders.BuildZone - 1;
                sr.enabled = false;
                _band[i] = sr;
            }
        }

        void LateUpdate()
        {
            var core = BaseCore.Current;
            var build = BuildModeController.Instance;
            bool open = Location.Active && BuildModeController.Active;
            bool founding = open && core == null && build.Tool == BuildTool.Place && build.Selected != null && build.Selected.foundsBase;

            ShowBand(founding);
            bool show = open && (core != null || founding);
            if (_line.enabled != show) _line.enabled = show;
            if (!show) return;

            var zone = core != null ? core.BuildZone : BaseArea.Square(build.GhostOrigin, BaseLevels.ZoneSize(1));
            var color = core != null || build.GhostValid ? ZoneColor : RefusedColor;
            if (zone.Equals(_shown) && color == _shownColor) return;
            _shown = zone;
            _shownColor = color;
            _line.startColor = _line.endColor = color;
            _line.SetPosition(0, new Vector3(zone.xMin, zone.yMin, 0f));
            _line.SetPosition(1, new Vector3(zone.xMax, zone.yMin, 0f));
            _line.SetPosition(2, new Vector3(zone.xMax, zone.yMax, 0f));
            _line.SetPosition(3, new Vector3(zone.xMin, zone.yMax, 0f));
        }

        /// <summary>The edge band where the campfire-HQ is refused: four strips laid once per map and margin.</summary>
        void ShowBand(bool visible)
        {
            var flow = FlowFieldService.Instance;
            int margin = Location.Instance != null ? Location.Instance.Config.campEdgeMargin : 0;
            visible &= flow != null && margin > 0;
            foreach (var sr in _band) if (sr.enabled != visible) sr.enabled = visible;
            if (!visible) return;

            var map = flow.MapRect;
            if (map.Equals(_bandMap) && margin == _bandMargin) return;
            _bandMap = map;
            _bandMargin = margin;
            float m = Mathf.Min(margin, map.height / 2f);
            Strip(_band[0], new Rect(map.xMin, map.yMin, map.width, m));                    // south
            Strip(_band[1], new Rect(map.xMin, map.yMax - m, map.width, m));                // north
            Strip(_band[2], new Rect(map.xMin, map.yMin + m, m, map.height - 2f * m));      // west
            Strip(_band[3], new Rect(map.xMax - m, map.yMin + m, m, map.height - 2f * m));  // east
        }

        static void Strip(SpriteRenderer sr, Rect r)
        {
            sr.transform.position = new Vector3(r.center.x, r.center.y, 0f);
            sr.transform.localScale = new Vector3(r.width, r.height, 1f);
        }
    }
}
