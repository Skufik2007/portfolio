using SnowTD.AI;
using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.InputSystem;

namespace SnowTD.Characters
{
    /// <summary>
    /// Strategy-style control of the hero. RMB on the ground orders a move (pathed round walls through the hero's flow
    /// field), RMB on an enemy orders an attack (close to firing range with line of sight, then shoot until it dies).
    /// Standing without orders, the hero engages the nearest zombie he can see in range, like a drafted RimWorld pawn;
    /// while walking to a point he holds fire. Z hands the hero to direct WASD/mouse control and back.
    /// </summary>
    [RequireComponent(typeof(PlayerController), typeof(PlayerWeapons))]
    public sealed class HeroCommander : MonoBehaviour
    {
        const int EnemiesMask = 1 << Layers.Enemies;

        [SerializeField] InputActionAsset actions;
        [SerializeField] Camera viewCamera;
        [SerializeField] bool startInDirectControl;
        [Tooltip("Farthest an idle hero opens fire on his own (also capped by the weapon's range), tiles.")]
        [SerializeField, Min(1f)] float autoEngageRange = 16f;
        [Tooltip("Fraction of the weapon's range the hero closes to for an attack order.")]
        [SerializeField, Range(0.3f, 1f)] float attackRangeFraction = 0.8f;
        [SerializeField, Min(0.05f)] float arriveDistance = 0.3f;
        [Tooltip("How close to an enemy a right click must be to count as an attack order, tiles.")]
        [SerializeField, Min(0.1f)] float pickRadius = 0.6f;
        [SerializeField, Min(0.05f)] float scanInterval = 0.2f;
        [SerializeField, Min(0.05f)] float chaseRepathInterval = 0.5f;

        PlayerController _player;
        PlayerWeapons _weapons;
        Health _health;
        InputAction _toggle, _order;
        readonly Collider2D[] _overlap = new Collider2D[32];
        ContactFilter2D _enemyFilter;

        FlowField _field;
        float _scanTimer, _repathTimer;
        int _chaseCell = -1;

        public bool DirectControl => _player.DirectControl;
        /// <summary>Point the hero was ordered to walk to, if any.</summary>
        public Vector2? MoveGoal { get; private set; }
        /// <summary>Enemy the hero was ordered to attack, if any.</summary>
        public Health OrderedTarget { get; private set; }
        /// <summary>Enemy the hero is shooting at or about to (ordered or picked automatically).</summary>
        public Health CurrentTarget { get; private set; }
        /// <summary>False while other units are selected: right-clicks then order them, not the hero.</summary>
        public bool AcceptsOrders { get; set; } = true;

        void Awake()
        {
            _player = GetComponent<PlayerController>();
            _weapons = GetComponent<PlayerWeapons>();
            _health = GetComponent<Health>();
            var map = actions.FindActionMap(InputDefinition.PlayerMap, true);
            _toggle = map.FindAction(InputDefinition.ToggleControl, true);
            _order = map.FindAction(InputDefinition.Order, true);
            _enemyFilter = new ContactFilter2D { useLayerMask = true, layerMask = EnemiesMask, useTriggers = true };
            if (viewCamera == null) viewCamera = Camera.main;
            SetDirectControl(startInDirectControl);
        }

        public void SetDirectControl(bool direct)
        {
            _player.DirectControl = direct;
            Stop();
        }

        /// <summary>Cancels all orders: the hero stands and only engages what comes into range.</summary>
        public void Stop()
        {
            MoveGoal = null;
            OrderedTarget = null;
            CurrentTarget = null;
            _field = null;
            _player.SetCommand(Vector2.zero, _player.AimPoint, false);
        }

        public void OrderMove(Vector2 point)
        {
            OrderedTarget = null;
            CurrentTarget = null;
            MoveGoal = point;
            _field = FlowFieldService.Instance != null ? FlowFieldService.Instance.HeroFieldTo(point) : null;
        }

        public void OrderAttack(Health target)
        {
            if (target == null || !target.IsAlive) return;
            MoveGoal = null;
            OrderedTarget = target;
            _chaseCell = -1;
            _repathTimer = 0f;
        }

        void Update()
        {
            float dt = Time.deltaTime;
            if (dt <= 0f) return; // paused
            if (_toggle.WasPressedThisFrame()) SetDirectControl(!_player.DirectControl);
            if (_player.DirectControl) return;
            if (_health != null && !_health.IsAlive) { _player.SetCommand(Vector2.zero, _player.AimPoint, false); return; }

            if (_order.WasPressedThisFrame() && AcceptsOrders && !SnowTD.Core.InputFocus.WorldBlocked) IssueOrderAtCursor();

            if (OrderedTarget != null && !OrderedTarget.IsAlive) OrderedTarget = null;
            Vector2 position = transform.position;
            float range = WeaponRange();

            // Target: the ordered one, else (only while not walking to a point) the nearest visible zombie in range.
            _scanTimer -= dt;
            if (OrderedTarget != null) CurrentTarget = OrderedTarget;
            else if (MoveGoal.HasValue) CurrentTarget = null;
            else if (_scanTimer <= 0f || CurrentTarget == null || !CurrentTarget.IsAlive)
            {
                _scanTimer = scanInterval;
                CurrentTarget = NearestVisibleZombie(position, Mathf.Min(autoEngageRange, range));
            }
            if (CurrentTarget != null && !CurrentTarget.IsAlive) CurrentTarget = null;

            Vector2 move = Vector2.zero;
            bool fire = false;
            if (CurrentTarget != null)
            {
                Vector2 targetPos = CurrentTarget.transform.position;
                float dist = Vector2.Distance(position, targetPos);
                bool canShoot = dist <= range && HasLineOfSight(_player.ViewOrigin, targetPos);
                if (OrderedTarget != null && (dist > range * attackRangeFraction || !canShoot))
                    move = Chase(position, targetPos, dt);
                fire = canShoot;
            }
            else if (MoveGoal.HasValue)
            {
                move = FollowField(position, MoveGoal.Value);
                if (Vector2.Distance(position, MoveGoal.Value) <= arriveDistance) { MoveGoal = null; _field = null; move = Vector2.zero; }
            }

            Vector2 aim = CurrentTarget != null ? (Vector2)CurrentTarget.transform.position
                : move.sqrMagnitude > 0.01f ? position + move * 3f
                : _player.AimPoint;
            _player.SetCommand(move, aim, fire);
        }

        void IssueOrderAtCursor()
        {
            Vector2 point = _player.CursorPoint;
            var enemy = EnemyAt(point);
            if (enemy != null) OrderAttack(enemy);
            else OrderMove(point);
        }

        Vector2 Chase(Vector2 position, Vector2 targetPos, float dt)
        {
            var service = FlowFieldService.Instance;
            if (service == null) return (targetPos - position).normalized;
            _repathTimer -= dt;
            int cell = service.IndexOf(targetPos);
            if (_field == null || (cell != _chaseCell && _repathTimer <= 0f))
            {
                _chaseCell = cell;
                _repathTimer = chaseRepathInterval;
                _field = service.HeroFieldTo(targetPos);
            }
            return FollowField(position, targetPos);
        }

        Vector2 FollowField(Vector2 position, Vector2 goal)
        {
            var service = FlowFieldService.Instance;
            // Last cell (or no pathing on this map): walk straight at the point.
            if (service == null || _field == null || service.IndexOf(position) == service.IndexOf(goal))
                return (goal - position).normalized;
            return service.TryStep(_field, position, out var dir, out _) ? dir : (goal - position).normalized;
        }

        float WeaponRange()
        {
            var weapon = _weapons.CurrentWeapon;
            return weapon != null ? weapon.stats.range : autoEngageRange;
        }

        Health EnemyAt(Vector2 point)
        {
            int n = Physics2D.OverlapCircle(point, pickRadius, _enemyFilter, _overlap);
            Health best = null;
            float bestDist = float.MaxValue;
            for (int i = 0; i < n; i++)
            {
                var h = _overlap[i].GetComponentInParent<Health>();
                if (h == null || !h.IsAlive) continue;
                float d = ((Vector2)h.transform.position - point).sqrMagnitude;
                if (d < bestDist) { bestDist = d; best = h; }
            }
            return best;
        }

        Health NearestVisibleZombie(Vector2 position, float radius)
        {
            int n = Physics2D.OverlapCircle(position, radius, _enemyFilter, _overlap);
            Health best = null;
            float bestDist = float.MaxValue;
            for (int i = 0; i < n; i++)
            {
                var zombie = _overlap[i].GetComponentInParent<Zombie>();
                if (zombie == null || !zombie.IsAlive) continue; // training dummies only by explicit order
                Vector2 p = zombie.transform.position;
                float d = (p - position).sqrMagnitude;
                if (d >= bestDist || !HasLineOfSight(_player.ViewOrigin, p)) continue;
                bestDist = d;
                best = zombie.Health;
            }
            return best;
        }

        static bool HasLineOfSight(Vector2 from, Vector2 to) =>
            Physics2D.Linecast(from, to, Layers.VisionBlockMask).collider == null;
    }
}
