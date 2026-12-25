using System.Collections;
using System.Collections.Generic;
using Blinny.Core;
using UnityEngine;

namespace Blinny.Game
{
    /// <summary>
    /// Stage 1 game screen: draws the stack, flips on tap, temporary IMGUI HUD.
    /// The HUD is replaced by a real UI in stage 2.
    /// </summary>
    public sealed class GameController : MonoBehaviour
    {
        const string LevelKey = "blinny.level";
        const float RowHeight = 0.55f;
        const float PancakeHeight = 0.36f;
        const float MinWidth = 1.6f;
        const float MaxWidth = 5.0f;
        const float StackBaseY = -2.6f;

        static readonly Color Enamel = new Color32(0x1f, 0x4f, 0x9c, 0xff);
        static readonly Color Golden = new Color32(0xf0, 0xb5, 0x4a, 0xff);
        static readonly Color Burnt = new Color32(0x7a, 0x3f, 0x1b, 0xff);
        static readonly Color PlateColor = new Color32(0xf4, 0xf6, 0xfb, 0xff);

        GameSession _session;
        readonly List<Transform> _pancakes = new List<Transform>();
        Transform _stackRoot;
        Sprite _topHalf, _bottomHalf, _full;
        bool _busy;
        int _hintIndex = -1;

        public GameSession Session => _session;
        public bool Busy => _busy;

        void Awake()
        {
            var cam = Camera.main;
            cam.orthographic = true;
            cam.backgroundColor = Enamel;
            cam.clearFlags = CameraClearFlags.SolidColor;

            BuildSprites();
            _stackRoot = new GameObject("Stack").transform;

            var plate = new GameObject("Plate").AddComponent<SpriteRenderer>();
            plate.sprite = _full;
            plate.color = PlateColor;
            plate.transform.position = new Vector3(0, StackBaseY - RowHeight * 0.75f, 0);
            plate.transform.localScale = new Vector3(5.6f, 0.45f, 1);
            plate.sortingOrder = -1;

            StartLevel(Mathf.Max(1, PlayerPrefs.GetInt(LevelKey, 1)));
        }

        void Update()
        {
            FitCamera();
            if (_busy || _session.IsWon) return;
            if (Input.GetMouseButtonDown(0)) // also fires for the first touch on phones
            {
                int i = RowAt(Camera.main.ScreenToWorldPoint(Input.mousePosition));
                if (i >= 0) Flip(i + 1);
            }
        }

        public void StartLevel(int number)
        {
            _session = new GameSession(LevelGenerator.Make(number));
            PlayerPrefs.SetInt(LevelKey, number);
            _hintIndex = -1;
            Rebuild();
        }

        public void Flip(int k)
        {
            if (_busy || _session.IsWon || k < PancakeLogic.MinFlip(_session.Level.Burnt)) return;
            StartCoroutine(FlipRoutine(k));
        }

        // ---------- view ----------

        void Rebuild()
        {
            // detach first: Destroy is deferred to the end of the frame
            foreach (var p in _pancakes) { p.SetParent(null); Destroy(p.gameObject); }
            _pancakes.Clear();
            int n = _session.Stack.Length;
            for (int i = 0; i < n; i++)
            {
                int v = _session.Stack[i];
                var go = new GameObject("Pancake " + Mathf.Abs(v));
                go.transform.SetParent(_stackRoot, false);
                go.transform.localPosition = new Vector3(0, YOf(i, n), 0);
                float width = Mathf.Lerp(MinWidth, MaxWidth, (Mathf.Abs(v) - 1f) / Mathf.Max(1, _session.Level.Count - 1));
                go.transform.localScale = new Vector3(width, PancakeHeight, 1);

                Color down = _session.Level.Burnt ? Burnt : Golden;
                AddHalf(go.transform, _topHalf, v > 0 ? Golden : down, i == _hintIndex);
                AddHalf(go.transform, _bottomHalf, v > 0 ? down : Golden, i == _hintIndex);
                _pancakes.Add(go.transform);
            }
        }

        void AddHalf(Transform parent, Sprite sprite, Color color, bool highlighted)
        {
            var sr = new GameObject("half").AddComponent<SpriteRenderer>();
            sr.transform.SetParent(parent, false);
            sr.sprite = sprite;
            sr.color = highlighted ? Color.Lerp(color, Color.white, 0.35f) : color;
        }

        static float YOf(int index, int n) => StackBaseY + (n - 1 - index) * RowHeight;

        int RowAt(Vector3 world)
        {
            int n = _session.Stack.Length;
            int fromBottom = Mathf.RoundToInt((world.y - StackBaseY) / RowHeight);
            int i = n - 1 - fromBottom;
            if (i < 0 || i >= n) return -1;
            return Mathf.Abs(world.x) <= MaxWidth / 2f + 0.3f ? i : -1;
        }

        IEnumerator FlipRoutine(int k)
        {
            _busy = true;
            _hintIndex = -1;
            int n = _session.Stack.Length;

            // pivot at the centre of the flipped group; rotating it 180° reverses order and turns each pancake over
            var pivot = new GameObject("FlipPivot").transform;
            pivot.position = new Vector3(0, (YOf(0, n) + YOf(k - 1, n)) / 2f, 0);
            for (int i = 0; i < k; i++) _pancakes[i].SetParent(pivot, true);

            float lift = 0.4f + k * 0.08f;
            float duration = 0.26f + k * 0.04f;
            Vector3 start = pivot.position;
            for (float t = 0; t < duration; t += Time.deltaTime)
            {
                float u = t / duration;
                float up = Mathf.Sin(Mathf.Clamp01(u) * Mathf.PI) * lift;
                float angle = Mathf.SmoothStep(0, 180, Mathf.InverseLerp(0.15f, 0.85f, u));
                pivot.position = start + Vector3.up * up;
                pivot.rotation = Quaternion.Euler(0, 0, angle);
                yield return null;
            }

            for (int i = 0; i < k; i++) _pancakes[i].SetParent(_stackRoot, true);
            Destroy(pivot.gameObject);
            _session.TryFlip(k);
            Rebuild();
            _busy = false;
        }

        void FitCamera()
        {
            // keep the widest pancake plus margins visible on narrow portrait screens
            var cam = Camera.main;
            cam.orthographicSize = Mathf.Max(5f, (MaxWidth + 1.2f) / 2f / cam.aspect);
        }

        void BuildSprites()
        {
            const int w = 128, h = 32;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            float r = h / 2f;
            for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                // capsule with a soft 1px edge
                float cx = Mathf.Clamp(x + 0.5f, r, w - r);
                float d = Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), new Vector2(cx, r));
                tex.SetPixel(x, y, new Color(1, 1, 1, Mathf.Clamp01(r - d)));
            }
            tex.Apply();
            float ppu = w; // 1 world unit wide at scale 1
            _full = Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), ppu);
            _topHalf = Sprite.Create(tex, new Rect(0, h / 2, w, h / 2), new Vector2(0.5f, 0f), ppu);
            _bottomHalf = Sprite.Create(tex, new Rect(0, 0, w, h / 2), new Vector2(0.5f, 1f), ppu);
        }

        // ---------- temporary HUD ----------

        void OnGUI()
        {
            float s = Screen.height / 800f;
            var label = new GUIStyle(GUI.skin.label) { fontSize = Mathf.RoundToInt(22 * s) };
            var button = new GUIStyle(GUI.skin.button) { fontSize = Mathf.RoundToInt(20 * s) };
            float pad = 12 * s, lineH = 32 * s;

            string mode = _session.Level.Burnt ? "  (подгоревшей стороной вниз)" : "";
            GUI.Label(new Rect(pad, pad, Screen.width, lineH), $"Уровень {_session.Level.Number}{mode}", label);
            GUI.Label(new Rect(pad, pad + lineH, Screen.width, lineH), $"Ходов: {_session.Moves}   Минимум: {_session.Level.Optimal}", label);

            float bw = (Screen.width - pad * 4) / 3f, bh = 56 * s, by = Screen.height - bh - pad;
            GUI.enabled = !_busy;
            if (GUI.Button(new Rect(pad, by, bw, bh), "Отменить", button) && _session.Undo()) Rebuild();
            if (GUI.Button(new Rect(pad * 2 + bw, by, bw, bh), "Заново", button)) { _session.Restart(); _hintIndex = -1; Rebuild(); }
            if (GUI.Button(new Rect(pad * 3 + bw * 2, by, bw, bh), "Подсказка", button))
            {
                int k = _session.Hint();
                if (k > 0) { _hintIndex = k - 1; Rebuild(); }
            }
            GUI.enabled = true;

            if (_session.IsWon && !_busy)
            {
                var box = new Rect(Screen.width * 0.1f, Screen.height * 0.3f, Screen.width * 0.8f, 200 * s);
                GUI.Box(box, "");
                string stars = new string('★', _session.Stars) + new string('☆', 3 - _session.Stars);
                GUI.Label(new Rect(box.x + pad, box.y + pad, box.width, lineH * 2), $"Готово! {stars}\nХодов: {_session.Moves}", label);
                if (GUI.Button(new Rect(box.x + pad, box.yMax - bh - pad, box.width - pad * 2, bh), "Следующий уровень", button))
                    StartLevel(_session.Level.Number + 1);
            }
        }
    }
}
