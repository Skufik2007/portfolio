using System;
using SnowTD.Combat;
using SnowTD.Waves;
using SnowTD.World;
using UnityEngine;

namespace SnowTD.Core
{
    public enum SessionResult { Playing, Defeat, Victory }

    /// <summary>
    /// Win/lose rules of a location: the hero dying (one second life on Easy) or the base core being destroyed
    /// ends the run; surviving the last night completes the location. Freezes time when the run ends.
    /// </summary>
    public sealed class GameSession : MonoBehaviour
    {
        [SerializeField] Health playerHealth;
        [SerializeField] Health coreHealth;
        [SerializeField] Transform respawnPoint;
        [SerializeField] WaveDirectorConfig rules;
        [SerializeField, Range(0.1f, 1f)] float secondLifeHealth = 0.5f;

        bool _secondLifeUsed;

        public static GameSession Instance { get; private set; }
        public SessionResult Result { get; private set; } = SessionResult.Playing;
        public string Reason { get; private set; } = string.Empty;
        public float PlaySeconds { get; private set; }
        public bool SecondLifeUsed => _secondLifeUsed;

        public event Action<SessionResult, string> Ended;

        void Awake() => Instance = this;
        void OnDestroy()
        {
            if (Instance == this) Instance = null;
            SnowTD.AI.BaseCore.Founded -= OnCoreFounded;
        }

        void Start()
        {
            if (playerHealth != null) playerHealth.Died += OnPlayerDied;
            if (coreHealth != null) WatchCore(coreHealth);
            else if (SnowTD.AI.BaseCore.Current != null) WatchCore(SnowTD.AI.BaseCore.Current.Health);
            else SnowTD.AI.BaseCore.Founded += OnCoreFounded; // journey location: the campfire is lit later
            if (DayNightController.Instance != null)
                DayNightController.Instance.LocationCompleted += () => End(SessionResult.Victory, "Все ночи пережиты — путь к эвакуации открыт");
        }

        void Update() { if (Result == SessionResult.Playing) PlaySeconds += Time.deltaTime; }

        void WatchCore(Health core) => core.Died += () => End(SessionResult.Defeat, "Ядро базы уничтожено");

        void OnCoreFounded(SnowTD.AI.BaseCore core)
        {
            SnowTD.AI.BaseCore.Founded -= OnCoreFounded;
            coreHealth = core.Health;
            WatchCore(coreHealth);
        }

        /// <summary>Carries on a saved run.</summary>
        public void Restore(float playSeconds, bool secondLifeUsed)
        {
            PlaySeconds = playSeconds;
            _secondLifeUsed = secondLifeUsed;
        }

        void OnPlayerDied()
        {
            bool easy = rules != null && rules.difficulty == Difficulty.Easy && rules.secondLifeOnEasy;
            var respawn = respawnPoint != null ? respawnPoint : (SnowTD.AI.BaseCore.Current != null ? SnowTD.AI.BaseCore.Current.transform : null);
            if (easy && !_secondLifeUsed && respawn != null)
            {
                _secondLifeUsed = true;
                var body = playerHealth.GetComponent<Rigidbody2D>();
                if (body != null) { body.position = respawn.position; body.linearVelocity = Vector2.zero; }
                playerHealth.transform.position = respawn.position;
                playerHealth.Revive();
                playerHealth.TakeDamage(new DamageInfo(playerHealth.Max * (1f - secondLifeHealth), DamageKind.Melee, respawn.position, Vector2.zero, null));
                Notifications.Post("Вторая жизнь: вы снова на ногах у ядра базы", NoticeKind.Warning);
                return;
            }
            End(SessionResult.Defeat, "Герой погиб");
        }

        public void End(SessionResult result, string reason)
        {
            if (Result != SessionResult.Playing) return;
            Result = result;
            Reason = reason;
            Time.timeScale = 0f;
            Ended?.Invoke(result, reason);
        }
    }
}
