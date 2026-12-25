using SnowTD.Core;
using SnowTD.World;
using UnityEngine;
using UnityEngine.InputSystem;

namespace SnowTD.Characters
{
    /// <summary>
    /// Moves and aims the hero. In direct control: WASD movement, mouse aim, sprint/stamina, crouch, Q/E lean.
    /// Otherwise the hero follows orders from <see cref="HeroCommander"/> (<see cref="SetCommand"/>).
    /// Drawn as a layered pawn (front/side/back billboard) that faces the cursor; see <see cref="PawnRenderer"/>.
    /// </summary>
    [RequireComponent(typeof(Rigidbody2D))]
    public sealed class PlayerController : MonoBehaviour
    {
        [SerializeField] PlayerConfig config;
        [SerializeField] InputActionAsset actions;
        [SerializeField] Transform visualRoot;
        [SerializeField] PawnRenderer pawn;
        [SerializeField] Camera viewCamera;

        Rigidbody2D _rb;
        StaminaModel _stamina;
        MovementParams _moveParams;

        InputAction _move, _look, _sprint, _crouch, _leanLeft, _leanRight, _aim;

        Vector2 _desiredVelocity;
        float _facing;
        float _lean;
        Vector2 _leanOffset;
        Vector2 _commandMove, _commandAim;
        bool _commandFire;

        public bool IsSprinting { get; private set; }
        public bool IsCrouched { get; private set; }
        public bool IsAiming { get; private set; }
        public Vector2 AimPoint { get; private set; }
        /// <summary>World point under the mouse cursor (the aim point only in direct control).</summary>
        public Vector2 CursorPoint { get; private set; }
        /// <summary>True: keyboard/mouse steer the hero. False: he carries out <see cref="SetCommand"/> orders.</summary>
        public bool DirectControl { get; set; } = true;
        /// <summary>Trigger held by the commander (read by <see cref="PlayerWeapons"/> outside direct control).</summary>
        public bool CommandFire => !DirectControl && _commandFire;
        public float FacingDegrees => _facing;
        public float Stamina01 => _stamina?.Normalized ?? 1f;
        /// <summary>Point that vision and shots originate from (shifted by leaning).</summary>
        public Vector2 ViewOrigin => (Vector2)transform.position + _leanOffset;
        public PlayerConfig Config => config;
        public PawnRenderer Pawn => pawn;

        float _dazedUntil, _slowUntil, _slowFactor = 1f;

        /// <summary>Survival penalties set every frame (cold, broken leg): movement and aim spread multipliers, sprint allowed.</summary>
        public float SpeedModifier { get; set; } = 1f;
        public float SpreadModifier { get; set; } = 1f;
        public bool CanSprint { get; set; } = true;
        /// <summary>Ground under the feet (deep snow, trodden path), set by the terrain lookup.</summary>
        public float GroundSpeed => GroundSurface.SpeedAt(transform.position);

        /// <summary>Retching after an albino's scream: no walking, aiming or shooting for a moment.</summary>
        public bool IsDazed => Time.time < _dazedUntil;
        public void Daze(float seconds) => _dazedUntil = Mathf.Max(_dazedUntil, Time.time + seconds);

        /// <summary>Wading through sticky goo. The strongest slow wins.</summary>
        public void Slow(float factor, float seconds)
        {
            if (Time.time >= _slowUntil || factor < _slowFactor) _slowFactor = Mathf.Clamp(factor, 0.05f, 1f);
            _slowUntil = Mathf.Max(_slowUntil, Time.time + seconds);
        }

        void Awake()
        {
            _rb = GetComponent<Rigidbody2D>();
            SnowTD.Core.SlipperyBody.Apply(GetComponent<Collider2D>());
            _rb.gravityScale = 0f;
            _rb.freezeRotation = true;
            _rb.interpolation = RigidbodyInterpolation2D.Interpolate;

            _moveParams = config.ToMovementParams();
            _stamina = new StaminaModel(config.staminaMax, config.sprintDrainPerSecond,
                config.staminaRegenPerSecond, config.staminaRegenDelay, config.staminaRestartThreshold);

            var map = actions.FindActionMap(InputDefinition.PlayerMap, throwIfNotFound: true);
            _move = map.FindAction(InputDefinition.Move, true);
            _look = map.FindAction(InputDefinition.Look, true);
            _sprint = map.FindAction(InputDefinition.Sprint, true);
            _crouch = map.FindAction(InputDefinition.Crouch, true);
            _leanLeft = map.FindAction(InputDefinition.LeanLeft, true);
            _leanRight = map.FindAction(InputDefinition.LeanRight, true);
            _aim = map.FindAction(InputDefinition.Aim, true);

            if (viewCamera == null) viewCamera = Camera.main;
        }

        /// <summary>Order for this frame outside direct control: walk direction (length ≤ 1), point to face and shoot at.</summary>
        public void SetCommand(Vector2 move, Vector2 aimPoint, bool fire)
        {
            _commandMove = Vector2.ClampMagnitude(move, 1f);
            _commandAim = aimPoint;
            _commandFire = fire;
        }

        void OnEnable() => actions.FindActionMap(InputDefinition.PlayerMap, true).Enable();
        void OnDisable() => actions.FindActionMap(InputDefinition.PlayerMap, true)?.Disable();

        void Update()
        {
            float dt = Time.deltaTime;
            bool direct = DirectControl;
            Vector2 move = direct ? MovementMath.ClampInput(_move.ReadValue<Vector2>()) : _commandMove;
            if (IsDazed) move = Vector2.zero;
            bool moving = move.sqrMagnitude > 0.01f;

            if (direct && _crouch.WasPressedThisFrame()) IsCrouched = !IsCrouched;
            IsAiming = direct && _aim.IsPressed() && !IsDazed;

            bool sprintHeld = direct && _sprint.IsPressed() && moving && CanSprint;
            if (direct && IsCrouched && _sprint.WasPressedThisFrame()) IsCrouched = false; // sprint stands the hero up
            bool wantsSprint = sprintHeld && !IsCrouched;
            IsSprinting = _stamina.Tick(dt, wantsSprint);

            float speed = MovementMath.ComputeSpeed(_moveParams, IsSprinting, IsCrouched, IsAiming);
            if (Time.time < _slowUntil) speed *= _slowFactor;
            speed *= SpeedModifier * GroundSpeed;
            _desiredVelocity = move * speed;

            UpdateAim(dt);
            UpdateLean(dt);
            UpdateVisuals(dt, moving, speed);
        }

        void FixedUpdate()
        {
            _rb.linearVelocity = Vector2.MoveTowards(_rb.linearVelocity, _desiredVelocity,
                config.acceleration * Time.fixedDeltaTime);
        }

        void UpdateAim(float dt)
        {
            if (viewCamera == null) return;
            Vector2 screen = _look.ReadValue<Vector2>();
            Vector3 world = viewCamera.ScreenToWorldPoint(new Vector3(screen.x, screen.y, -viewCamera.transform.position.z));
            CursorPoint = world;
            AimPoint = DirectControl ? CursorPoint : _commandAim;

            Vector2 toAim = AimPoint - (Vector2)transform.position;
            if (toAim.sqrMagnitude > 0.0025f)
                _facing = Mathf.MoveTowardsAngle(_facing, MovementMath.FacingAngle(toAim), config.turnSpeed * dt);
        }

        void UpdateLean(float dt)
        {
            float target = 0f;
            if (DirectControl && _leanLeft.IsPressed()) target -= 1f;
            if (DirectControl && _leanRight.IsPressed()) target += 1f;
            _lean = Mathf.MoveTowards(_lean, target, config.leanSpeed * dt);
            Vector2 offset = MovementMath.LeanOffset(_facing, _lean, config.leanDistance);

            // Leaning cannot push the view/shot origin into or through a wall.
            float length = offset.magnitude;
            if (length > 0.001f)
            {
                var hit = Physics2D.CircleCast(transform.position, LeanProbeRadius, offset / length, length, Layers.ObstaclesMask);
                if (hit.collider != null) offset *= Mathf.Max(0f, hit.distance - 0.05f) / length;
            }
            _leanOffset = offset;
        }

        const float LeanProbeRadius = 0.18f;

        /// <summary>0 = standing still, 1 = walking speed or faster.</summary>
        public float Speed01 => _moveParams.WalkSpeed > 0f ? Mathf.Clamp01(_rb.linearVelocity.magnitude / _moveParams.WalkSpeed) : 0f;

        void UpdateVisuals(float dt, bool moving, float speed)
        {
            // Leaning shifts the whole pawn a little toward the peek side.
            if (visualRoot != null) visualRoot.localPosition = _leanOffset * config.leanVisualFactor;
            if (pawn == null) return;

            float rad = (_facing + 90f) * Mathf.Deg2Rad;
            pawn.SetLookDirection(new Vector2(Mathf.Cos(rad), Mathf.Sin(rad)));
            float speed01 = _moveParams.WalkSpeed > 0f ? Mathf.Clamp01(_rb.linearVelocity.magnitude / (_moveParams.WalkSpeed * _moveParams.SprintMultiplier)) : 0f;
            pawn.SetMotion(moving ? speed01 : 0f);
            pawn.SetPose(IsCrouched ? PawnPose.Crouched : PawnPose.Standing);
        }

        void OnDrawGizmosSelected()
        {
            Gizmos.color = Color.cyan;
            Gizmos.DrawWireSphere(ViewOrigin, 0.15f);
            Gizmos.DrawLine(ViewOrigin, AimPoint);
        }
    }
}
