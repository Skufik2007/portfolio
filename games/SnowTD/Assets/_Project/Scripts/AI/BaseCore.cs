using SnowTD.Building;
using SnowTD.Combat;
using SnowTD.Core;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.AI
{
    /// <summary>
    /// The heart of the base (campfire / radio / generator). Idle hordes path toward it, breaking walls if needed.
    /// Its health bar is shown above it. On journey locations it is the first thing built: the base may only grow
    /// inside a square around it, and upgrading the fire widens that square.
    /// </summary>
    [RequireComponent(typeof(Health))]
    public sealed class BaseCore : MonoBehaviour
    {
        [SerializeField] Transform healthFill;
        [Tooltip("Fire sprite, scaled up a little with each level.")]
        [SerializeField] Transform fireSprite;

        public static BaseCore Current { get; private set; }
        /// <summary>A base core appeared: at scene start on the test map, when the campfire is lit on a journey.</summary>
        public static event System.Action<BaseCore> Founded;

        public Health Health { get; private set; }
        public int Level { get; private set; } = 1;
        public Vector2Int Cell => Vector2Int.FloorToInt(transform.position);
        public RectInt BuildZone => BaseArea.Square(Cell, BaseLevels.ZoneSize(Level));
        public bool CanUpgrade => Level < BaseLevels.Max;
        public event System.Action<int> LevelChanged;

        void Awake()
        {
            Health = GetComponent<Health>();
            Layers.MakeLow(gameObject);
            if (fireSprite == null)
            {
                var sprite = transform.Find("Sprite");
                if (sprite != null) fireSprite = sprite;
            }
        }

        void Start()
        {
            if (FlowFieldService.Instance != null) FlowFieldService.Instance.SetCore(transform);
            Current = this;
            Founded?.Invoke(this);
        }

        void OnDestroy() { if (Current == this) Current = null; }

        void Update()
        {
            if (healthFill != null) healthFill.localScale = new Vector3(Health.Normalized, 1f, 1f);
        }

        /// <summary>Pays for the next level from base storage; false when at the top or short of resources.</summary>
        public bool TryUpgrade()
        {
            var bank = BaseStorage.Instance != null ? BaseStorage.Instance.Bank : null;
            if (!CanUpgrade || bank == null || !bank.TrySpend(BaseLevels.UpgradeCost(Level))) return false;
            Level++;
            ScaleFire();
            int size = BaseLevels.ZoneSize(Level);
            Notifications.Post($"Костёр: уровень {Level}, зона стройки {size}×{size}", NoticeKind.Good);
            LevelChanged?.Invoke(Level);
            return true;
        }

        void ScaleFire() { if (fireSprite != null) fireSprite.localScale = Vector3.one * (1f + 0.12f * (Level - 1)); }

        /// <summary>A saved camp, before anyone hears it was founded.</summary>
        public void Restore(float health, int level)
        {
            Level = Mathf.Clamp(level, 1, BaseLevels.Max);
            ScaleFire();
            Health.Restore(health);
        }
    }
}
