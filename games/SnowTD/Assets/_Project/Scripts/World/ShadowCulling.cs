using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering.Universal;
using UnityEngine.Tilemaps;

namespace SnowTD.World
{
    /// <summary>
    /// Keeps only the shadow casters that can show up on screen. URP 2D updates every enabled <see cref="ShadowCaster2D"/>
    /// each frame and walks all of them for every shadowed light, so the ~4500 trees, wrecks and buildings of a big map
    /// cost more than the whole rest of the frame. A shadow is drawn only inside a light's radius, so a static caster is
    /// switched off unless it touches a shadow-casting light whose circle reaches the camera view. A caster whose
    /// collider is off (a door pried open, a broken fence, a wreck) blocks nothing and throws no shadow either. Moving
    /// casters (people, zombies) and tilemap walls are left alone.
    /// </summary>
    public sealed class ShadowCulling : MonoBehaviour
    {
        [Tooltip("Seconds between visibility passes.")]
        [SerializeField, Min(0.05f)] float interval = 0.2f;
        [Tooltip("Seconds between scans for casters and lights placed during play.")]
        [SerializeField, Min(0.5f)] float rescanInterval = 2f;
        [Tooltip("Extra tiles around each light, so a moving light (the flashlight) never outruns a pass.")]
        [SerializeField, Min(0f)] float margin = 2f;

        struct Entry
        {
            public ShadowCaster2D caster;
            public Collider2D blocker;
            public Rect bounds;
            public bool culled; // switched off by this component, not by gameplay
        }

        readonly List<Entry> _casters = new List<Entry>();
        readonly HashSet<ShadowCaster2D> _known = new HashSet<ShadowCaster2D>();
        readonly List<Light2D> _lights = new List<Light2D>();
        readonly List<(Vector2 centre, float radius)> _relevant = new List<(Vector2, float)>();
        float _timer, _rescanTimer;

        public int ManagedCount => _casters.Count;

        void Start() => Rescan();

        void OnDisable()
        {
            for (int i = 0; i < _casters.Count; i++)
            {
                var e = _casters[i];
                if (e.culled && e.caster != null) e.caster.enabled = true;
                e.culled = false;
                _casters[i] = e;
            }
        }

        void LateUpdate()
        {
            _rescanTimer -= Time.unscaledDeltaTime;
            if (_rescanTimer <= 0f) Rescan();
            _timer -= Time.unscaledDeltaTime;
            if (_timer > 0f) return;
            _timer = interval;
            Refresh();
        }

        /// <summary>Picks up casters and lights added since the last scan (buildings, fires).</summary>
        void Rescan()
        {
            _rescanTimer = rescanInterval;
            foreach (var caster in FindObjectsByType<ShadowCaster2D>(FindObjectsInactive.Exclude, FindObjectsSortMode.None))
            {
                if (!_known.Add(caster) || !IsStatic(caster, out Collider2D blocker, out Rect bounds)) continue;
                _casters.Add(new Entry { caster = caster, blocker = blocker, bounds = bounds });
            }
            _lights.Clear();
            _lights.AddRange(FindObjectsByType<Light2D>(FindObjectsInactive.Exclude, FindObjectsSortMode.None));
        }

        static bool IsStatic(ShadowCaster2D caster, out Collider2D blocker, out Rect bounds)
        {
            blocker = null;
            bounds = default;
            if (caster.GetComponent<TilemapCollider2D>() != null || caster.GetComponent<CompositeCollider2D>() != null) return false;
            var collider = caster.GetComponent<Collider2D>();
            // A building or a prop throws its shadow by its drawing, a child of the object with the collider or next to it.
            if (collider == null && caster.transform.parent != null) collider = caster.transform.parent.GetComponentInChildren<Collider2D>();
            if (collider == null) return false;
            var body = collider.attachedRigidbody;
            if (body != null && body.bodyType != RigidbodyType2D.Static) return false;
            blocker = collider;
            // A collider that is off has no bounds.
            var b = collider.enabled ? collider.bounds : new Bounds(caster.transform.position, Vector3.one);
            bounds = Rect.MinMaxRect(b.min.x, b.min.y, b.max.x, b.max.y);
            return true;
        }

        /// <summary>Switches casters on near shadowed lights that reach the view, off everywhere else.</summary>
        public void Refresh()
        {
            var cam = Camera.main;
            if (cam == null || !cam.orthographic) return;
            float halfH = cam.orthographicSize, halfW = halfH * cam.aspect;
            Vector2 c = cam.transform.position;
            var view = Rect.MinMaxRect(c.x - halfW, c.y - halfH, c.x + halfW, c.y + halfH);

            _relevant.Clear();
            bool everything = false;
            foreach (var light in _lights)
            {
                if (light == null || !light.isActiveAndEnabled || !light.shadowsEnabled || light.intensity <= 0f) continue;
                if (light.lightType == Light2D.LightType.Global) continue; // global lights cast no 2D shadows
                if (light.lightType != Light2D.LightType.Point) { everything = true; break; }
                float r = light.pointLightOuterRadius + margin;
                Vector2 p = light.transform.position;
                if (CircleTouchesRect(p, r, view)) _relevant.Add((p, r));
            }

            for (int i = 0; i < _casters.Count; i++)
            {
                var e = _casters[i];
                if (e.caster == null) { _casters.RemoveAt(i); i--; continue; } // a felled tree drops its caster
                if (!e.culled && !e.caster.enabled) continue; // switched off by gameplay
                bool want = e.blocker != null && e.blocker.enabled && (everything || TouchesAny(e.bounds));
                if (want == e.caster.enabled) continue;
                e.caster.enabled = want;
                e.culled = !want;
                _casters[i] = e;
            }
        }

        bool TouchesAny(Rect bounds)
        {
            foreach (var (centre, radius) in _relevant)
                if (CircleTouchesRect(centre, radius, bounds)) return true;
            return false;
        }

        /// <summary>True when a circle overlaps a rectangle (edges touching count).</summary>
        public static bool CircleTouchesRect(Vector2 centre, float radius, Rect rect)
        {
            float dx = centre.x - Mathf.Clamp(centre.x, rect.xMin, rect.xMax);
            float dy = centre.y - Mathf.Clamp(centre.y, rect.yMin, rect.yMax);
            return dx * dx + dy * dy <= radius * radius;
        }
    }
}
