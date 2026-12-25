using UnityEngine;

namespace SnowTD.Audio
{
    /// <summary>
    /// A bed of sound from a set of clips that never stops: two sources take turns, each next clip fades in over the
    /// end of the previous one, so recordings that do not loop cleanly still do. Changing the set crossfades to it.
    /// Driven by its owner's Update with unscaled time (keeps playing in the pause menu).
    /// </summary>
    public sealed class LoopLayer
    {
        const float MaxOverlap = 3f;

        readonly AudioSource[] _src = new AudioSource[2];
        readonly float[] _fade = new float[2];   // 0..1 per source
        readonly float[] _fadeTo = new float[2];
        int _current;
        AudioClip[] _set;
        float _fadeSeconds = 3f;

        public float Volume { get; set; }
        public AudioClip[] Set => _set;
        public bool IsPlaying => _src[0].isPlaying || _src[1].isPlaying;

        public LoopLayer(GameObject host)
        {
            for (int i = 0; i < 2; i++)
            {
                var s = host.AddComponent<AudioSource>();
                s.playOnAwake = false;
                s.spatialBlend = 0f;
                s.loop = false;
                _src[i] = s;
            }
        }

        /// <summary>Crossfades to clips from <paramref name="set"/> (null or empty fades out).</summary>
        public void Play(AudioClip[] set, float fadeSeconds)
        {
            if (set == _set) return;
            _set = set;
            _fadeSeconds = Mathf.Max(0.05f, fadeSeconds);
            _fadeTo[_current] = 0f;
            if (set != null && set.Length > 0) StartNext();
        }

        void StartNext()
        {
            int next = 1 - _current;
            var s = _src[next];
            var previous = _src[_current].clip;
            var clip = _set[Random.Range(0, _set.Length)];
            if (_set.Length > 1 && clip == previous) clip = _set[(System.Array.IndexOf(_set, clip) + 1) % _set.Length];
            s.clip = clip;
            s.time = 0f;
            s.Play();
            _fade[next] = 0f;
            _fadeTo[next] = 1f;
            _fadeTo[_current] = 0f;
            _current = next;
        }

        public void Tick(float dt)
        {
            var cur = _src[_current];
            if (_set != null && _set.Length > 0 && cur.clip != null && cur.isPlaying)
            {
                float overlap = Mathf.Min(MaxOverlap, cur.clip.length * 0.3f);
                if (cur.time >= cur.clip.length - overlap) { _fadeSeconds = overlap; StartNext(); }
            }
            else if (_set != null && _set.Length > 0 && !cur.isPlaying) StartNext();

            for (int i = 0; i < 2; i++)
            {
                _fade[i] = Mathf.MoveTowards(_fade[i], _fadeTo[i], dt / _fadeSeconds);
                _src[i].volume = Volume * _fade[i];
                if (_fade[i] <= 0f && _fadeTo[i] <= 0f && _src[i].isPlaying) _src[i].Stop();
            }
        }
    }
}
