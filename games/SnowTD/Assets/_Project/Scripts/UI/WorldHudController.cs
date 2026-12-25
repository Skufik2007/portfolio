using System.Collections.Generic;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Saves;
using SnowTD.Waves;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;
using Compass = SnowTD.Waves.Compass;

namespace SnowTD.UI
{
    /// <summary>
    /// Day/night HUD: clock and phase with the time to dark or wave count, base core health, a RimWorld-style
    /// notification feed, wave warnings at the screen edge they come from, and the defeat/victory screen.
    /// </summary>
    [RequireComponent(typeof(UIDocument))]
    public sealed class WorldHudController : MonoBehaviour
    {
        [SerializeField] Health coreHealth;
        [SerializeField, Min(1f)] float noticeSeconds = 7f;
        [SerializeField, Min(1)] int maxNotices = 5;
        [SerializeField, Min(1f)] float waveMarkSeconds = 18f;

        Label _phase, _sub, _endTitle, _endReason, _endStats;
        VisualElement _coreFill, _feed, _end;
        readonly Dictionary<Compass, Label> _marks = new Dictionary<Compass, Label>();
        readonly Dictionary<Compass, float> _markTimers = new Dictionary<Compass, float>();
        readonly List<(VisualElement element, float until)> _notices = new List<(VisualElement, float)>();
        string _lastPhaseText, _lastSubText;
        VisualElement _markerLayer;
        Button _endContinue, _endRetry;
        bool _retryAsked;
        readonly List<Label> _markerPool = new List<Label>();

        void OnEnable()
        {
            var root = GetComponent<UIDocument>().rootVisualElement;
            _phase = root.Q<Label>("phase");
            _sub = root.Q<Label>("phase-sub");
            _coreFill = root.Q("core-fill");
            _feed = root.Q("feed");
            _end = root.Q("end-overlay");
            _endTitle = root.Q<Label>("end-title");
            _endReason = root.Q<Label>("end-reason");
            _endStats = root.Q<Label>("end-stats");
            _marks[Compass.North] = root.Q<Label>("wave-north");
            _marks[Compass.South] = root.Q<Label>("wave-south");
            _marks[Compass.East] = root.Q<Label>("wave-east");
            _marks[Compass.West] = root.Q<Label>("wave-west");
            _endContinue = root.Q<Button>("end-continue");
            _endContinue?.RegisterCallback<ClickEvent>(_ => SaveSystem.Continue());
            _endRetry = root.Q<Button>("end-retry");
            _endRetry?.RegisterCallback<ClickEvent>(_ => OnRetry());
            DemoEndView.Bind(root);
            root.Q<Button>("end-menu")?.RegisterCallback<ClickEvent>(_ => ToMenu());
            Notifications.Posted += OnNotice;
            _markerLayer = new VisualElement { pickingMode = PickingMode.Ignore };
            _markerLayer.style.position = Position.Absolute;
            _markerLayer.style.left = 0; _markerLayer.style.top = 0; _markerLayer.style.right = 0; _markerLayer.style.bottom = 0;
            root.Insert(0, _markerLayer);
            EventMarkers.Clear(); // markers belong to the scene that set them
        }

        void Start()
        {
            if (WaveDirector.Instance != null) WaveDirector.Instance.WaveAnnounced += OnWaveAnnounced;
            if (GameSession.Instance != null) GameSession.Instance.Ended += OnEnded;
        }

        void OnDisable()
        {
            Notifications.Posted -= OnNotice;
            if (WaveDirector.Instance != null) WaveDirector.Instance.WaveAnnounced -= OnWaveAnnounced;
            if (GameSession.Instance != null) GameSession.Instance.Ended -= OnEnded;
        }

        void OnNotice(string text, NoticeKind kind)
        {
            var label = new Label(text);
            label.AddToClassList("notice");
            if (kind != NoticeKind.Info) label.AddToClassList($"notice-{kind.ToString().ToLowerInvariant()}");
            _feed.Insert(0, label);
            _notices.Insert(0, (label, Time.unscaledTime + noticeSeconds));
            while (_notices.Count > maxNotices)
            {
                _feed.Remove(_notices[_notices.Count - 1].element);
                _notices.RemoveAt(_notices.Count - 1);
            }
        }

        void OnWaveAnnounced(Compass dir, string size)
        {
            var mark = _marks[dir];
            mark.text = $"{WavePlanner.Name(dir)} — {size}";
            mark.style.display = DisplayStyle.Flex;
            _markTimers[dir] = Time.time + waveMarkSeconds;
        }

        void OnEnded(SessionResult result, string reason)
        {
            bool win = result == SessionResult.Victory;
            UnityEngine.Cursor.visible = true;
            if (win && Location.Active) { DemoEndView.Show(_end.parent); return; } // left by the road: the demo is over
            _end.style.display = DisplayStyle.Flex;
            _endTitle.text = win ? "ЛОКАЦИЯ ПРОЙДЕНА" : "ПОРАЖЕНИЕ";
            _endTitle.EnableInClassList("end-victory", win);
            _endTitle.EnableInClassList("end-defeat", !win);
            _endReason.text = reason;
            // Defeat keeps the last dawn: offer it, and ask twice before starting over (that run would replace it).
            _retryAsked = win || !Location.Active || SaveSystem.Read().Status != SaveStatus.Ok;
            if (_endContinue != null) _endContinue.style.display = _retryAsked ? DisplayStyle.None : DisplayStyle.Flex;
            var dn = DayNightController.Instance;
            int kills = WaveDirector.Instance != null ? WaveDirector.Instance.KillsTotal : 0;
            int minutes = Mathf.FloorToInt(GameSession.Instance.PlaySeconds / 60f);
            _endStats.text = $"День {(dn != null ? dn.Day : 1)} · убито заражённых: {kills} · {minutes} мин";
        }

        void Update()
        {
            UpdateClock();
            if (coreHealth == null && SnowTD.AI.BaseCore.Current != null) coreHealth = SnowTD.AI.BaseCore.Current.Health;
            var coreRow = _coreFill.parent.parent;
            var rowDisplay = coreHealth != null ? DisplayStyle.Flex : DisplayStyle.None; // no bar until the camp is lit
            if (coreRow.style.display != rowDisplay) coreRow.style.display = rowDisplay;
            if (coreHealth != null) _coreFill.style.width = Length.Percent(coreHealth.Normalized * 100f);

            for (int i = _notices.Count - 1; i >= 0; i--)
            {
                var (element, until) = _notices[i];
                float left = until - Time.unscaledTime;
                if (left <= 0f) { _feed.Remove(element); _notices.RemoveAt(i); }
                else if (left < 1f) element.style.opacity = left;
            }
            foreach (var kv in _markTimers)
                if (Time.time > kv.Value) _marks[kv.Key].style.display = DisplayStyle.None;
            UpdateMarkers();
        }

        /// <summary>A mark over each event on screen; off screen, an arrow at the edge pointing to it with the distance.</summary>
        void UpdateMarkers()
        {
            var cam = Camera.main;
            var panel = _markerLayer.panel;
            int used = 0;
            if (cam != null && panel != null)
            {
                float w = _markerLayer.resolvedStyle.width, h = _markerLayer.resolvedStyle.height;
                Vector2 eye = cam.transform.position;
                foreach (var m in EventMarkers.All)
                {
                    if (used >= _markerPool.Count)
                    {
                        var l = new Label { pickingMode = PickingMode.Ignore };
                        l.AddToClassList("event-mark");
                        _markerLayer.Add(l);
                        _markerPool.Add(l);
                    }
                    var label = _markerPool[used++];
                    label.style.display = DisplayStyle.Flex;
                    label.EnableInClassList("event-mark-urgent", m.Urgent);
                    Vector2 p = RuntimePanelUtils.CameraTransformWorldToPanel(panel, m.Position + new Vector2(0f, 1.6f), cam);
                    const float pad = 40f;
                    bool inside = p.x > pad && p.y > pad && p.x < w - pad && p.y < h - pad;
                    if (inside) label.text = $"! {m.Label}";
                    else
                    {
                        Vector2 c = new Vector2(w * 0.5f, h * 0.5f), d = p - c;
                        float k = Mathf.Min((w * 0.5f - pad) / Mathf.Max(1f, Mathf.Abs(d.x)), (h * 0.5f - pad) / Mathf.Max(1f, Mathf.Abs(d.y)));
                        p = c + d * Mathf.Min(1f, k);
                        string arrow = Mathf.Abs(d.x) > Mathf.Abs(d.y) ? (d.x > 0f ? "►" : "◄") : (d.y > 0f ? "▼" : "▲");
                        label.text = $"{arrow} {m.Label} · {Mathf.RoundToInt(Vector2.Distance(eye, m.Position))} м";
                    }
                    label.style.left = p.x;
                    label.style.top = p.y;
                }
            }
            for (int i = used; i < _markerPool.Count; i++) _markerPool[i].style.display = DisplayStyle.None;
        }

        void UpdateClock()
        {
            var dn = DayNightController.Instance;
            if (dn == null) return;
            var c = dn.Cycle;
            string phase, sub;
            if (dn.Paused)
            {
                phase = "ЛАГЕРЬ НЕ РАЗБИТ";
                sub = "найдите место и разведите костёр (X → База)";
            }
            else switch (c.Phase)
            {
                case DayPhase.Morning:
                    phase = $"УТРО · ДЕНЬ {c.Day}";
                    sub = $"до темноты {Clock(c.UntilDark)}";
                    break;
                case DayPhase.Day:
                    phase = $"ДЕНЬ {c.Day}";
                    sub = $"до темноты {Clock(c.UntilDark)}";
                    break;
                case DayPhase.Evening:
                    phase = $"ВЕЧЕР · ДЕНЬ {c.Day}";
                    sub = $"до темноты {Clock(c.UntilDark)} — возвращайтесь на базу";
                    break;
                default:
                    var wd = WaveDirector.Instance;
                    phase = c.IsFinalNight ? $"НОЧЬ {c.Day} · ПОСЛЕДНЯЯ" : $"НОЧЬ {c.Day}";
                    string waves = wd != null && wd.WavesTotal > 0 ? $"волна {Mathf.Min(wd.WavesArrived + 1, wd.WavesTotal)} из {wd.WavesTotal} · " : string.Empty;
                    sub = $"{waves}до рассвета {Clock(c.PhaseRemaining)}";
                    break;
            }
            if (phase != _lastPhaseText) { _phase.text = phase; _lastPhaseText = phase; }
            if (sub != _lastSubText) { _sub.text = sub; _lastSubText = sub; }
        }

        static string Clock(float seconds)
        {
            int s = Mathf.Max(0, Mathf.CeilToInt(seconds));
            return $"{s / 60}:{s % 60:00}";
        }

        void OnRetry()
        {
            if (_retryAsked) { Restart(); return; }
            _retryAsked = true;
            _endRetry.text = "Точно заново? Сохранение заменится";
        }

        static void Restart()
        {
            Time.timeScale = 1f;
            if (Location.Active) NewJourney.Reset(); // nothing learned or carried in the lost run comes along
            SceneManager.LoadScene(SceneManager.GetActiveScene().name);
        }

        static void ToMenu()
        {
            Time.timeScale = 1f;
            SceneManager.LoadScene(SceneNames.MainMenu);
        }
    }
}
