using SnowTD.Core;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace SnowTD.Audio
{
    /// <summary>
    /// Music only in the main menu and at night: the menu themes take turns, a night theme fades in when night falls
    /// and out at dawn, followed by a short dawn sting. Days are left to the ambience.
    /// </summary>
    public sealed class MusicPlayer : MonoBehaviour
    {
        const float NightFadeIn = 4f, DawnFadeOut = 5f, SceneFade = 1.5f;

        SoundBank _bank;
        LoopLayer _music;
        AudioSource _sting;
        DayNightController _clock;

        public bool IsNightMusic => _music != null && _music.Set == _bank.nightMusic;
        public bool IsMenuMusic => _music != null && _music.Set == _bank.menuMusic;

        public void Init(SoundBank bank)
        {
            _bank = bank;
            _music = new LoopLayer(gameObject);
            _sting = gameObject.AddComponent<AudioSource>();
            _sting.playOnAwake = false;
            _sting.spatialBlend = 0f;
            SceneManager.sceneLoaded += OnSceneLoaded;
            OnSceneLoaded(SceneManager.GetActiveScene(), LoadSceneMode.Single);
        }

        void OnDestroy() => SceneManager.sceneLoaded -= OnSceneLoaded;

        void OnSceneLoaded(Scene scene, LoadSceneMode mode)
        {
            if (_clock != null) _clock.PhaseChanged -= OnPhase;
            _clock = DayNightController.Instance;
            if (_clock != null) _clock.PhaseChanged += OnPhase;
            if (scene.name == SceneNames.MainMenu) _music.Play(_bank.menuMusic, SceneFade);
            else _music.Play(_clock != null && _clock.Phase == DayPhase.Night ? _bank.nightMusic : null, SceneFade);
        }

        void OnPhase(DayPhase phase, int day)
        {
            if (phase == DayPhase.Night) _music.Play(_bank.nightMusic, NightFadeIn);
            else if (phase == DayPhase.Morning && _music.Set == _bank.nightMusic)
            {
                _music.Play(null, DawnFadeOut);
                if (_bank.dawn != null) { _sting.clip = _bank.dawn; _sting.Play(); }
            }
        }

        void Update()
        {
            float level = _bank.musicVolume * VolumeSettings.Music;
            _music.Volume = level;
            _sting.volume = level;
            _music.Tick(Time.unscaledDeltaTime);
        }
    }
}
