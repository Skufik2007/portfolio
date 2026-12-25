using SnowTD.AI;
using SnowTD.Economy;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Core
{
    /// <summary>
    /// A journey location's rules in the scene: the squad arrives with cargo and no base, the clock waits until the
    /// campfire is lit, and the road on opens after enough nights. Maps without it (the test map) keep the old rules.
    /// </summary>
    public sealed class Location : MonoBehaviour
    {
        [SerializeField] LocationConfig config;

        bool _leaveAnnounced;

        public static Location Instance { get; private set; }
        /// <summary>Journey rules are on (build zone, storehouse deliveries, night arena, leaving).</summary>
        public static bool Active => Instance != null;

        public LocationConfig Config => config;
        public int NightsSurvived { get; private set; }
        public bool CanLeave => NightsSurvived >= config.minNightsBeforeLeave;

        void Awake()
        {
            Instance = this;
            gameObject.AddComponent<SnowTD.Saves.RunSaver>(); // journey maps save themselves at dawn
            gameObject.AddComponent<SnowTD.Tutorial.HintsController>();
        }

        void OnDestroy()
        {
            if (Instance == this) Instance = null;
            BaseCore.Founded -= OnFounded;
            if (DayNightController.Instance != null) DayNightController.Instance.PhaseChanged -= OnPhaseChanged;
        }

        void Start()
        {
            bool arriving = !SnowTD.Saves.SaveSystem.Restoring; // a saved run brings its own stock and has been greeted
            if (arriving && BaseStorage.Instance != null) BaseStorage.Instance.Bank.Add(config.startingCargo);
            var dn = DayNightController.Instance;
            if (dn != null)
            {
                dn.Paused = BaseCore.Current == null;
                dn.PhaseChanged += OnPhaseChanged;
            }
            BaseCore.Founded += OnFounded;
            if (!arriving) return;

            Notifications.Post($"{config.displayName}. Найдите место для лагеря и разведите костёр (X → База → Костёр-штаб)", NoticeKind.Warning);
            Notifications.Post("Орды ходят только ночью и все тянутся к Северску. Нам туда же", NoticeKind.Info);
        }

        /// <summary>Carries on a saved run.</summary>
        public void Restore(int nightsSurvived)
        {
            NightsSurvived = nightsSurvived;
            _leaveAnnounced = CanLeave;
        }

        void OnFounded(BaseCore core)
        {
            var dn = DayNightController.Instance;
            if (dn == null || !dn.Paused) return;
            dn.Paused = false;
            Notifications.Post("Лагерь разбит. Часы пошли: стройтесь до темноты", NoticeKind.Good);
        }

        void OnPhaseChanged(DayPhase phase, int day)
        {
            if (phase != DayPhase.Morning || day <= 1) return;
            NightsSurvived = day - 1;
            if (!CanLeave || _leaveAnnounced) return;
            _leaveAnnounced = true;
            Notifications.Post($"Можно уходить: {config.nextStop} на восточном конце дороги", NoticeKind.Good);
        }
    }
}
