using System;
using UnityEngine;

namespace SnowTD.Audio
{
    /// <summary>
    /// All of the game's audio: one-shot sounds with their mixing rules, ambience loops and music. Built by the editor
    /// setup from Assets/_Project/Audio and kept in Resources so the sound system finds it in any scene.
    /// </summary>
    [CreateAssetMenu(menuName = "SnowTD/Audio/Sound Bank", fileName = "SoundBank")]
    public sealed class SoundBank : ScriptableObject
    {
        public const string ResourcePath = "SoundBank";

        [Serializable]
        public sealed class Entry
        {
            public SoundId id;
            public AudioClip[] clips = Array.Empty<AudioClip>();
            [Range(0f, 1f)] public float volume = 0.8f;
            [Tooltip("Random pitch spread, ± this share of the base pitch.")]
            [Range(0f, 0.5f)] public float pitchJitter = 0.06f;
            [Range(0.25f, 2f)] public float pitch = 1f;
            [Tooltip("At most this many at once; a new one replaces the oldest.")]
            [Min(1)] public int maxVoices = 4;
            [Tooltip("Seconds before the same sound may start again.")]
            [Min(0f)] public float cooldown;
            [Tooltip("Heard at full volume within this many cells, silent past far.")]
            [Min(0f)] public float near = 10f;
            [Min(1f)] public float far = 32f;
        }

        public Entry[] entries = Array.Empty<Entry>();

        [Header("Ambience loops")]
        public AudioClip[] windDay = Array.Empty<AudioClip>();
        public AudioClip[] blizzard = Array.Empty<AudioClip>();
        public AudioClip[] nightBed = Array.Empty<AudioClip>();
        public AudioClip[] campfire = Array.Empty<AudioClip>();
        [Range(0f, 1f)] public float ambienceVolume = 0.45f;
        [Range(0f, 1f)] public float campfireVolume = 0.7f;

        [Header("Music")]
        public AudioClip[] menuMusic = Array.Empty<AudioClip>();
        public AudioClip[] nightMusic = Array.Empty<AudioClip>();
        [Tooltip("Short sting when morning comes after a night.")]
        public AudioClip dawn;
        [Range(0f, 1f)] public float musicVolume = 0.55f;

        Entry[] _byId;

        public Entry Get(SoundId id)
        {
            if (_byId == null || _byId.Length != Enum.GetValues(typeof(SoundId)).Length)
            {
                _byId = new Entry[Enum.GetValues(typeof(SoundId)).Length];
                foreach (var e in entries) if (e != null) _byId[(int)e.id] = e;
            }
            int i = (int)id;
            return i > 0 && i < _byId.Length ? _byId[i] : null;
        }

        void OnValidate() => _byId = null;
    }
}
