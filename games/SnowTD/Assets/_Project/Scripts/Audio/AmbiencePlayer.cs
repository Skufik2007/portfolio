using SnowTD.AI;
using SnowTD.Core;
using SnowTD.World;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace SnowTD.Audio
{
    /// <summary>
    /// The world's background: wind by day, blizzard or the night murmur at night (by the night's arena edge), the
    /// crackle of the campfire when the view is near it, crows now and then by day, groans from the zombies around,
    /// and a bell when night falls. A quiet wind under the menu music.
    /// </summary>
    public sealed class AmbiencePlayer : MonoBehaviour
    {
        const float BedFade = 4f, MenuWindShare = 0.4f;
        const float CampNear = 3f, CampFar = 16f;
        const float GroanFar = 26f;

        SoundBank _bank;
        LoopLayer _bed, _camp;
        DayNightController _clock;
        bool _menu;
        float _nextCrow, _nextGroan;

        public AudioClip[] BedSet => _bed?.Set;

        public void Init(SoundBank bank)
        {
            _bank = bank;
            _bed = new LoopLayer(gameObject);
            _camp = new LoopLayer(gameObject);
            SceneManager.sceneLoaded += OnSceneLoaded;
            OnSceneLoaded(SceneManager.GetActiveScene(), LoadSceneMode.Single);
        }

        void OnDestroy() => SceneManager.sceneLoaded -= OnSceneLoaded;

        void OnSceneLoaded(Scene scene, LoadSceneMode mode)
        {
            if (_clock != null) _clock.PhaseChanged -= OnPhase;
            _clock = DayNightController.Instance;
            if (_clock != null) _clock.PhaseChanged += OnPhase;
            _menu = scene.name == SceneNames.MainMenu;
            _nextCrow = Time.unscaledTime + Random.Range(15f, 40f);
            _camp.Play(null, 0.5f);
            PickBed();
        }

        void OnPhase(DayPhase phase, int day)
        {
            if (phase == DayPhase.Night) Sound.PlayUi(SoundId.Nightfall);
        }

        void PickBed()
        {
            if (_menu || _clock == null) { _bed.Play(_menu ? _bank.windDay : null, BedFade); return; }
            if (_clock.Phase != DayPhase.Night) { _bed.Play(_bank.windDay, BedFade); return; }
            var zone = DefenseZone.Current;
            bool blizzard = zone != null && zone.Active && zone.EdgeKind == NightEdgeKind.Blizzard;
            _bed.Play(blizzard && _bank.blizzard.Length > 0 ? _bank.blizzard : _bank.nightBed, BedFade);
        }

        void Update()
        {
            float dt = Time.unscaledDeltaTime, fx = VolumeSettings.Effects;
            PickBed();
            _bed.Volume = _bank.ambienceVolume * fx * (_menu ? MenuWindShare : 1f);
            _bed.Tick(dt);

            var cam = Camera.main;
            Vector2 centre = cam != null ? (Vector2)cam.transform.position : Vector2.zero;
            var core = BaseCore.Current;
            float campHeard = core != null && cam != null ? SoundMath.Attenuation(Vector2.Distance(centre, core.transform.position), CampNear, CampFar) : 0f;
            _camp.Play(campHeard > 0f ? _bank.campfire : null, 1f);
            _camp.Volume = _bank.campfireVolume * fx * campHeard;
            _camp.Tick(dt);

            if (_menu || _clock == null || cam == null || Time.timeScale <= 0f) return;
            if (_clock.Phase == DayPhase.Day || _clock.Phase == DayPhase.Morning)
            {
                if (Time.unscaledTime >= _nextCrow)
                {
                    _nextCrow = Time.unscaledTime + Random.Range(25f, 70f);
                    Sound.Play(SoundId.Crow, centre + Random.insideUnitCircle.normalized * Random.Range(10f, 18f));
                }
            }
            if (Time.unscaledTime >= _nextGroan) { _nextGroan = Time.unscaledTime + Random.Range(0.7f, 1.6f); Groan(centre); }
        }

        /// <summary>One of the zombies within earshot of the view groans (a few tries at random, no full scan).</summary>
        void Groan(Vector2 centre)
        {
            var zm = ZombieManager.Instance;
            if (zm == null || zm.Active.Count == 0) return;
            for (int tries = 0; tries < 6; tries++)
            {
                var z = zm.Active[Random.Range(0, zm.Active.Count)];
                if (z == null || !z.IsAlive || !z.gameObject.activeSelf) continue;
                Vector2 p = z.transform.position;
                if ((p - centre).sqrMagnitude > GroanFar * GroanFar) continue;
                Sound.Play(SoundId.ZombieGroan, p, Random.Range(0.85f, 1.1f));
                return;
            }
        }
    }
}
