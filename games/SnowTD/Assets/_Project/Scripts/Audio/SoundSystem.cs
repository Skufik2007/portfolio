using System.Collections.Generic;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

namespace SnowTD.Audio
{
    /// <summary>
    /// Plays the game's one-shot sounds from a pool of 32 voices (<see cref="SoundVoices"/> decides which). Created on
    /// the first scene load when Resources holds a <see cref="SoundBank"/>, lives across scenes together with the music,
    /// the ambience and the only AudioListener. Also clicks on UI buttons and chimes on good and warning notices.
    /// </summary>
    public sealed class SoundSystem : MonoBehaviour
    {
        const int VoiceCount = 32;
        const float UiScanSeconds = 1f;

        AudioSource[] _sources;
        float[] _baseVolume;
        SoundVoices _voices;
        SoundBank _bank;
        readonly HashSet<VisualElement> _hookedRoots = new HashSet<VisualElement>();
        float _nextUiScan;

        public static SoundSystem Instance { get; private set; }
        public SoundBank Bank => _bank;
        /// <summary>Sounds started since the system came up (tests and the dev overlay read it).</summary>
        public int Started { get; private set; }
        public SoundId LastStarted { get; private set; }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Boot()
        {
            if (Instance != null) return;
            var bank = Resources.Load<SoundBank>(SoundBank.ResourcePath);
            if (bank == null) return;
            var go = new GameObject("Audio");
            DontDestroyOnLoad(go);
            go.AddComponent<AudioListener>();
            go.AddComponent<SoundSystem>().Init(bank);
            go.AddComponent<MusicPlayer>().Init(bank);
            go.AddComponent<AmbiencePlayer>().Init(bank);
        }

        void Init(SoundBank bank)
        {
            _bank = bank;
            Instance = this;
            _sources = new AudioSource[VoiceCount];
            _baseVolume = new float[VoiceCount];
            for (int i = 0; i < VoiceCount; i++)
            {
                var s = gameObject.AddComponent<AudioSource>();
                s.playOnAwake = false;
                s.spatialBlend = 0f;
                _sources[i] = s;
            }
            _voices = new SoundVoices(VoiceCount, System.Enum.GetValues(typeof(SoundId)).Length);
            VolumeSettings.Changed += ApplyVolume;
            Notifications.Posted += OnNotice;
            SceneManager.sceneLoaded += OnSceneLoaded;
            ApplyVolume();
        }

        void OnDestroy()
        {
            if (Instance != this) return;
            Instance = null;
            VolumeSettings.Changed -= ApplyVolume;
            Notifications.Posted -= OnNotice;
            SceneManager.sceneLoaded -= OnSceneLoaded;
        }

        void ApplyVolume()
        {
            AudioListener.volume = VolumeSettings.Master;
            float fx = VolumeSettings.Effects;
            for (int i = 0; i < _sources.Length; i++) if (_sources[i].isPlaying) _sources[i].volume = _baseVolume[i] * fx;
        }

        /// <summary>
        /// Starts <paramref name="id"/>; heard from the view centre when <paramref name="positional"/>, otherwise
        /// straight in both ears (interface). False when it is not played (no clip, too far, over its limits).
        /// </summary>
        public bool Play(SoundId id, Vector2 position, bool positional, float pitchScale = 1f)
        {
            var e = _bank.Get(id);
            if (e == null || e.clips.Length == 0) return false;
            float heard = 1f, pan = 0f;
            if (positional)
            {
                var cam = Camera.main;
                if (cam != null)
                {
                    Vector2 centre = cam.transform.position;
                    heard = SoundMath.Attenuation(Vector2.Distance(centre, position), e.near, e.far);
                    pan = SoundMath.Pan(position.x - centre.x, cam.orthographic ? cam.orthographicSize * cam.aspect : 12f);
                }
            }
            float volume = e.volume * heard;
            if (volume < 0.01f) return false;
            var clip = e.clips[Random.Range(0, e.clips.Length)];
            if (clip == null) return false;
            float pitch = e.pitch * pitchScale * (1f + Random.Range(-e.pitchJitter, e.pitchJitter));
            int slot = _voices.Take(id, volume, clip.length / Mathf.Max(0.1f, pitch), e.maxVoices, e.cooldown, Time.unscaledTime);
            if (slot < 0) return false;

            var s = _sources[slot];
            s.Stop();
            s.clip = clip;
            s.pitch = pitch;
            s.panStereo = pan;
            _baseVolume[slot] = volume;
            s.volume = volume * VolumeSettings.Effects;
            s.Play();
            Started++;
            LastStarted = id;
            return true;
        }

        void OnNotice(string text, NoticeKind kind)
        {
            if (kind == NoticeKind.Good) Play(SoundId.NoticeGood, default, false);
            else if (kind == NoticeKind.Warning || kind == NoticeKind.Danger) Play(SoundId.NoticeWarning, default, false);
        }

        void OnSceneLoaded(Scene scene, LoadSceneMode mode)
        {
            _hookedRoots.Clear();
            _nextUiScan = 0f;
        }

        void Update()
        {
            // UI Toolkit has no global click event: every document root gets one trickle-down handler.
            if (Time.unscaledTime < _nextUiScan) return;
            _nextUiScan = Time.unscaledTime + UiScanSeconds;
            foreach (var doc in FindObjectsByType<UIDocument>(FindObjectsSortMode.None))
            {
                var root = doc.rootVisualElement;
                if (root != null && _hookedRoots.Add(root)) root.RegisterCallback<ClickEvent>(OnUiClick, TrickleDown.TrickleDown);
            }
        }

        void OnUiClick(ClickEvent evt)
        {
            if (evt.target is Button b && b.enabledInHierarchy) Play(SoundId.Click, default, false);
        }
    }

    /// <summary>Shorthand for gameplay code; silent when there is no sound system (edit-mode tests, no bank).</summary>
    public static class Sound
    {
        public static void Play(SoundId id, Vector2 position, float pitchScale = 1f)
        {
            var s = SoundSystem.Instance;
            if (s != null && id != SoundId.None) s.Play(id, position, true, pitchScale);
        }

        public static void PlayUi(SoundId id)
        {
            var s = SoundSystem.Instance;
            if (s != null && id != SoundId.None) s.Play(id, default, false);
        }
    }
}
