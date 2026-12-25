using SnowTD.Audio;
using SnowTD.Combat;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.Rendering;

namespace SnowTD.Characters
{
    /// <summary>
    /// Draws a character as a layered front/side/back billboard ("pawn") on the top-down map: body, buckle, blood,
    /// head, beard, hair, hat and held weapon, plus a soft contact shadow under the feet. Picks the facing from the look
    /// direction (West mirrors East), turns the weapon toward the aim, bobs while walking, crouches and lies down.
    /// Shots kick the weapon and body back, flash at the muzzle and throw casings; reloads lower the weapon.
    /// Hits (read from the owner's <see cref="Health"/>) shove the body and flash it white; lying down is a fall away
    /// from the last blow, getting up the same in reverse. Zombies lean back and lunge at what they strike; workers
    /// swap the weapon for a tool and swing it at the job (<see cref="PawnMotion"/> holds the curves).
    /// The figure sits in a SortingGroup ordered by Y so pawns lower on screen draw in front.
    /// </summary>
    public sealed class PawnRenderer : MonoBehaviour
    {
        const float FacingHysteresisDegrees = 8f;
        const float FlashSeconds = 0.05f, FlashLength = 0.32f, FlashTiltDegrees = 8f;
        const float BodyPush = 0.035f, BodyLeanDegrees = 2.5f;
        const float ReloadDipDegrees = 30f, ReloadPull = 0.05f, ReloadBlendSeconds = 0.15f, ReloadEndKick = 0.5f;
        const int MaxSpentDrop = 8;

        [SerializeField] PawnSpriteSet sprites;
        [SerializeField] PawnLook look = PawnLook.Default;
        [Tooltip("Figure pivot above the physics position so the feet stand on it (world units).")]
        [SerializeField] float figureLift = 0.36f;
        [SerializeField, Min(0f)] float bobHeight = 0.035f;
        [SerializeField, Min(0f)] float bobFrequency = 9f;
        [SerializeField, Min(0f)] float swayDegrees = 3f;
        [SerializeField] Vector2 handSouth = new Vector2(0f, -0.24f);
        [SerializeField] Vector2 handEast = new Vector2(0.08f, -0.2f);
        [SerializeField] Vector2 handNorth = new Vector2(0f, -0.16f);

        [SerializeField, HideInInspector] Transform figure;
        [SerializeField, HideInInspector] SortingGroup group;
        [SerializeField, HideInInspector] SpriteRenderer shadow, body, buckle, blood, head, beard, hair, hat, weapon;
        [SerializeField, HideInInspector] SpriteRenderer aura, apparel, shield, eye;
        [SerializeField, HideInInspector] SpriteRenderer[] stains;
        [SerializeField, HideInInspector] SpriteRenderer flash;

        PawnFacing _facing = PawnFacing.South;
        float _lookAngle = -90f;
        float _bobPhase;
        float _speed01;
        PawnPose _pose;
        float _lyingAngle = 90f;
        Color _tint = Color.white;
        float _alpha = 1f;
        bool _dirty = true;

        // Shooting: recoil spring, muzzle flash, queued casings (pump/bolt delay) and the reload pose.
        WeaponMotion _motion;
        RecoilSpring _recoil;
        float _flashTimer, _flashTilt;
        bool _flashFresh; // a shot is always drawn on at least one frame, however long it was
        readonly float[] _casingTimers = new float[4];
        int _casingsQueued, _spent;
        bool _reloading, _reloadSingle;
        float _reloadProgress, _reloadBlend;
        // Zombieland mode (zombies): RimWorld-proportioned bodies and heads, gear and wounds instead of the hero layers.
        const float ZlHeadRise = 0.34f, ZlHeadSide = 0.09f, ZlPixelsPerUnit = 85f, FeetBelowFigure = 0.57f;
        static readonly float[] ZlBodyBottom = { 107f, 107f, 107f, 112f, 126f }; // lowest body pixel in the 128-px frame, per ZombieBody
        static readonly Vector2[] StainSpots = { new Vector2(-0.1f, 0.05f), new Vector2(0.12f, -0.08f), new Vector2(0f, -0.2f) };
        ZombielandSprites _zl;
        ZombieLook _zlook;
        int _suitWear, _helmetWear, _shieldWear;
        bool _rage;

        // Hits: a stiff spring shoves the figure along the blow, the layers flash toward white; the last blow picks
        // which way a falling body goes and how far it slides.
        const float KnockStiffness = 600f, KnockDamping = 29f, KnockImpulse = 40f, MaxKnockSpeed = 6f, FlashWhite = 0.55f;
        Health _health;
        Vector2 _knock, _knockVelocity;
        float _hitFlash;
        Vector2 _lastHitDir;
        float _lastHitTime = -10f, _recentDamage;
        bool _lastHitBlast;
        // Falling: seconds since lying down began (-1 = not animating) and getting up; slide in world units.
        float _fallTime = -1f, _riseTime = -1f;
        Vector2 _fallSlide;
        // Zombie strikes: wind-up refreshed every frame by the AI, lunge timed from the blow.
        float _meleeWindup, _sinceStrike = 10f, _leanAtStrike;
        int _meleeWindupFrame = -10;
        Vector2 _meleeDir;
        // Work: the tool replaces the weapon while the owner keeps calling SetWork.
        Sprite _heldSprite;
        PawnTool _workTool;
        int _workFrame = -10;
        Vector2 _workPoint;
        IWorkTarget _workTarget;
        float _workPhase, _workKick, _workBlockedUntil;

        public PawnFacing Facing => _facing;
        public PawnLook Look => look;
        public SpriteRenderer WeaponRenderer => weapon;
        public bool IsZombieland => _zl != null;
        /// <summary>Current recoil, 0 = at rest, about 1 right after a shot.</summary>
        public float Recoil => _recoil.Value;
        /// <summary>Highest recoil during the last frame's step, so tests see the kick even at a low frame rate.</summary>
        public float RecoilPeak => _recoil.Peak;
        public bool FlashVisible => flash != null && flash.enabled;
        /// <summary>0..1 how far the weapon is lowered for a reload.</summary>
        public float ReloadPose => _reloadBlend;
        /// <summary>True while the owner keeps a job going (the tool is in hand).</summary>
        public bool IsWorking => _workFrame >= Time.frameCount - 1 && _pose != PawnPose.Lying;
        public PawnTool WorkTool => _workTool;
        /// <summary>Current figure tilt in degrees (falls, leans); for tests.</summary>
        public float FigureAngle => figure != null ? Mathf.DeltaAngle(0f, figure.localEulerAngles.z) : 0f;
        /// <summary>Seconds of wind-up a strike of this zombie takes.</summary>
        public float MeleeWindupSeconds => PawnMotion.Melee(_zl != null ? _zlook.body : ZombieBody.Male).Windup;

        void Awake()
        {
            if (figure == null) Build();
            if (flash == null && weapon != null) flash = Layer("MuzzleFlash", weapon.transform, 11);
            ApplyFlashMaterial();
            _health = GetComponentInParent<Health>();
            if (_health != null) _health.Damaged += OnDamaged;
            _dirty = true;
        }

        void OnDestroy()
        {
            if (_health != null) _health.Damaged -= OnDamaged;
        }

        /// <summary>Creates the layer hierarchy (called by the editor setup so prefabs carry it).</summary>
        public void Build()
        {
            shadow = Layer("Shadow", transform, SortingOrders.GroundDecal + 1);
            figure = new GameObject("Figure").transform;
            figure.SetParent(transform, false);
            group = figure.gameObject.AddComponent<SortingGroup>();
            body = Layer("Body", figure, 0);
            buckle = Layer("Buckle", figure, 1);
            blood = Layer("Blood", figure, 2);
            head = Layer("Head", figure, 3);
            beard = Layer("Beard", figure, 4);
            hair = Layer("Hair", figure, 5);
            hat = Layer("Hat", figure, 6);
            weapon = Layer("Weapon", figure, 10);
            flash = Layer("MuzzleFlash", weapon.transform, 11);
            flash.enabled = false;
            aura = Layer("Aura", figure, -2);
            apparel = Layer("Apparel", figure, 2);
            shield = Layer("Shield", figure, 9);
            eye = Layer("Eye", figure, 7);
            stains = new SpriteRenderer[StainSpots.Length];
            for (int i = 0; i < stains.Length; i++) stains[i] = Layer("Stain" + i, figure, 1);
        }

        void ApplyFlashMaterial()
        {
            if (flash != null && sprites != null && sprites.flashMaterial != null) flash.sharedMaterial = sprites.flashMaterial;
        }

        static SpriteRenderer Layer(string name, Transform parent, int order)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sortingOrder = order;
            return sr;
        }

        public void Configure(PawnSpriteSet set, PawnLook newLook)
        {
            if (set != null) sprites = set;
            ApplyFlashMaterial();
            look = newLook;
            _zl = null;
            _pose = PawnPose.Standing;
            _tint = Color.white;
            ResetMotion();
            _dirty = true;
            Refresh();
        }

        /// <summary>Draws this pawn as a Zombieland zombie (bodies, heads, gear from <paramref name="art"/>).</summary>
        public void ConfigureZombie(ZombielandSprites art, ZombieLook newLook)
        {
            _zl = art;
            _zlook = newLook;
            _suitWear = _helmetWear = _shieldWear = newLook.gear == ZombieGear.Tanky ? 0 : -1;
            _rage = false;
            _pose = PawnPose.Standing;
            _tint = Color.white;
            ResetMotion();
            _dirty = true;
            Refresh();
        }

        /// <summary>A pooled or re-skinned pawn starts still: no knock, flash, fall, strike or job carried over.</summary>
        void ResetMotion()
        {
            _knock = _knockVelocity = Vector2.zero;
            _hitFlash = 0f;
            _lastHitTime = -10f;
            _recentDamage = 0f;
            _fallTime = _riseTime = -1f;
            _fallSlide = Vector2.zero;
            _meleeWindup = 0f;
            _sinceStrike = 10f;
            _workFrame = -10;
        }

        /// <summary>Tanky armour wear, 0 = intact … 4 = nearly gone, -1 = lost (no longer drawn).</summary>
        public void SetArmorWear(int suit, int helmet, int shieldWear)
        {
            if (suit == _suitWear && helmet == _helmetWear && shieldWear == _shieldWear) return;
            _suitWear = suit; _helmetWear = helmet; _shieldWear = shieldWear;
            _dirty = true;
        }

        /// <summary>Raging zombies get a glowing red eye.</summary>
        public void SetRage(bool on)
        {
            if (on == _rage) return;
            _rage = on;
            _dirty = true;
        }

        /// <summary>Face a direction (movement or aim). Small wobbles near sector borders do not flip the sprite.</summary>
        public void SetLookDirection(Vector2 direction)
        {
            if (direction.sqrMagnitude < 1e-6f || IsWorking) return; // a worker faces the job
            _lookAngle = Mathf.Atan2(direction.y, direction.x) * Mathf.Rad2Deg;
            var next = FacingFor(_lookAngle, _facing);
            if (next != _facing) { _facing = next; _dirty = true; }
        }

        public void SetWeapon(Sprite sprite, WeaponMotion motion = null)
        {
            if (weapon == null) return;
            _heldSprite = sprite;
            if (!IsWorking)
            {
                weapon.sprite = sprite;
                weapon.enabled = sprite != null;
            }
            if (motion != _motion) { _casingsQueued = 0; _spent = 0; }
            _motion = motion;
        }

        /// <summary>One shot from the held weapon: recoil, muzzle flash and (maybe delayed) casing.</summary>
        public void Fire()
        {
            if (IsWorking) StopWork(0.6f); // shooting drops the tool for a moment
            if (weapon == null || _heldSprite == null || _motion == null) return;
            Sound.Play(_motion.shot, weapon.transform.position);
            _recoil.Kick();
            _flashTimer = FlashSeconds;
            _flashFresh = true;
            _flashTilt = Random.Range(-FlashTiltDegrees, FlashTiltDegrees);
            var flashes = sprites != null ? sprites.muzzleFlashes : null;
            if (flash != null && flashes != null && flashes.Length > 0) flash.sprite = flashes[Random.Range(0, flashes.Length)];
            if (_motion.casing != CasingKind.None)
            {
                if (_motion.casingDelay <= 0f) EjectCasing();
                else if (_casingsQueued < _casingTimers.Length) _casingTimers[_casingsQueued++] = _motion.casingDelay;
            }
            else _spent++;
        }

        /// <summary>
        /// Reload pose, called every frame by the owner. <paramref name="progress01"/> runs over the whole reload, or
        /// over each round when <paramref name="singleRound"/>. The start drops the magazine or the spent casings.
        /// </summary>
        public void SetReload(bool active, float progress01, bool singleRound)
        {
            if (active && !_reloading) OnReloadStarted();
            if (!active && _reloading) _recoil.Kick(ReloadEndKick); // snaps back up
            _reloading = active;
            _reloadProgress = Mathf.Clamp01(progress01);
            _reloadSingle = singleRound;
        }

        void OnReloadStarted()
        {
            if (_motion == null || weapon == null || !weapon.enabled) return;
            Sound.Play(_motion.reload, transform.position);
            float groundY = transform.position.y;
            switch (_motion.reloadDrop)
            {
                case ReloadDrop.Magazine:
                    CasingPool.DropMagazine(weapon.transform.position, groundY);
                    break;
                case ReloadDrop.SpentCasings:
                    var kind = _motion.casing == CasingKind.None ? CasingKind.Brass : _motion.casing;
                    for (int i = Mathf.Min(_spent, MaxSpentDrop); i > 0; i--)
                        CasingPool.Eject(weapon.transform.position, groundY, new Vector2(Random.Range(-0.3f, 0.3f), -0.2f), kind);
                    break;
            }
            _spent = 0;
        }

        void EjectCasing()
        {
            var t = weapon.transform;
            Vector2 port = t.TransformPoint(_motion.ejectPort);
            Vector2 up = ((Vector2)t.TransformDirection(Vector3.up)).normalized; // follows the upright flip
            Vector2 back = -(Vector2)t.right;
            CasingPool.Eject(port, transform.position.y, (up + back * 0.4f).normalized, _motion.casing);
        }

        public void SetMotion(float speed01) => _speed01 = Mathf.Clamp01(speed01);
        /// <summary>0 = standing, 1 = as fast as this pawn goes.</summary>
        public float Motion => _speed01;

        // On the frame of a hero-style head.
        static readonly Vector2 MouthSouth = new Vector2(0f, 0.17f), MouthEast = new Vector2(0.3f, 0.17f), OverHead = new Vector2(0f, 0.55f);

        /// <summary>Where a person's breath shows, in the world and in any pose; seen from behind it rises over the head.</summary>
        public Vector2 Mouth => figure.TransformPoint(_facing switch
        {
            PawnFacing.North => OverHead,
            PawnFacing.South => MouthSouth,
            PawnFacing.West => new Vector2(-MouthEast.x, MouthEast.y),
            _ => MouthEast,
        });

        /// <summary>The way the face is turned, in the world; a lying pawn looks where its figure has been turned.</summary>
        public Vector2 LookDirection => figure.TransformDirection(new Vector2(Mathf.Cos(_lookAngle * Mathf.Deg2Rad), Mathf.Sin(_lookAngle * Mathf.Deg2Rad)));

        /// <summary>
        /// Changes the pose. Lying down falls away from the last blow (random side without one) and, unless
        /// <paramref name="slide"/> is off, slides along it; standing up from lying rises. <paramref name="instant"/>
        /// skips the animation (a pooled zombie that spawns crawling).
        /// </summary>
        public void SetPose(PawnPose pose, bool instant = false, bool slide = true)
        {
            if (pose == _pose) return;
            var previous = _pose;
            _pose = pose;
            if (pose == PawnPose.Lying)
            {
                bool recent = Time.time - _lastHitTime < 0.4f && _lastHitDir != Vector2.zero;
                float side = recent && Mathf.Abs(_lastHitDir.x) > 0.2f ? Mathf.Sign(_lastHitDir.x) : (Random.value < 0.5f ? 1f : -1f);
                _lyingAngle = -side * 90f; // falling toward +X turns the figure clockwise
                _fallSlide = recent && slide ? _lastHitDir * PawnMotion.FallSlide(_recentDamage, _lastHitBlast) : Vector2.zero;
                _fallTime = instant ? PawnMotion.SlideSeconds + PawnMotion.BounceSeconds : 0f;
                _riseTime = -1f;
                _knock = _knockVelocity = Vector2.zero;
            }
            else if (previous == PawnPose.Lying) _riseTime = instant ? -1f : 0f;
        }

        void OnDamaged(DamageInfo info)
        {
            if (info.Kind == DamageKind.Fire || info.Kind == DamageKind.Status) return;
            // Pellets of one shotgun blast arrive together: they add up for the fall, the knock speed is capped.
            _recentDamage = (Time.time - _lastHitTime > 0.15f ? 0f : _recentDamage) + info.Amount;
            _lastHitTime = Time.time;
            _lastHitBlast = info.Kind == DamageKind.Explosion;
            if (_hitFlash <= 0f) _dirty = true;
            _hitFlash = PawnMotion.HitFlashSeconds;
            if (info.Direction.sqrMagnitude < 1e-6f) return;
            _lastHitDir = info.Direction.normalized;
            if (_pose == PawnPose.Lying) return;
            _knockVelocity += _lastHitDir * (PawnMotion.KnockDistance(info.Amount, info.Kind) * KnockImpulse);
            if (_knockVelocity.sqrMagnitude > MaxKnockSpeed * MaxKnockSpeed) _knockVelocity = _knockVelocity.normalized * MaxKnockSpeed;
        }

        /// <summary>Called every frame while a zombie closes in for a blow: <paramref name="progress01"/> of the wind-up.</summary>
        public void MeleeWindup(Vector2 toTarget, float progress01)
        {
            if (toTarget.sqrMagnitude > 1e-6f) _meleeDir = toTarget.normalized;
            _meleeWindup = Mathf.Clamp01(progress01);
            _meleeWindupFrame = Time.frameCount;
        }

        /// <summary>The blow lands now: lunge at the target and settle back.</summary>
        public void MeleeStrike(Vector2 toTarget)
        {
            if (toTarget.sqrMagnitude > 1e-6f) _meleeDir = toTarget.normalized;
            _leanAtStrike = _meleeWindupFrame >= Time.frameCount - 1 ? _meleeWindup : 0f;
            _meleeWindup = 0f;
            _sinceStrike = 0f;
        }

        /// <summary>
        /// Called every frame while working on <paramref name="target"/>: the weapon is put away, the tool swings at
        /// the job and <paramref name="feedback"/> hears each blow. Stopping the calls ends the work.
        /// </summary>
        public void SetWork(PawnTool tool, Vector2 target, IWorkTarget feedback = null)
        {
            if (Time.time < _workBlockedUntil || _pose == PawnPose.Lying) return;
            if (!IsWorking || tool != _workTool) { _workPhase = 0f; _workKick = 0f; }
            _workTool = tool;
            _workPoint = target;
            _workTarget = feedback;
            _workFrame = Time.frameCount;
        }

        void StopWork(float blockSeconds)
        {
            _workFrame = -10;
            _workBlockedUntil = Time.time + blockSeconds;
        }

        /// <summary>Multiplies every layer colour (hit flash, burning, frozen); white = normal.</summary>
        public void SetTint(Color tint)
        {
            if (tint == _tint) return;
            _tint = tint;
            _dirty = true;
        }

        /// <summary>Fade used by line-of-sight visibility (0 = hidden).</summary>
        public void SetVisibilityAlpha(float alpha)
        {
            alpha = Mathf.Clamp01(alpha);
            if (Mathf.Approximately(alpha, _alpha)) return;
            _alpha = alpha;
            _dirty = true;
        }

        /// <summary>Facing sector with hysteresis: East ±45°, North, West, South.</summary>
        public static PawnFacing FacingFor(float angleDeg, PawnFacing current)
        {
            float a = Mathf.Repeat(angleDeg + 360f, 360f);
            PawnFacing raw = a < 45f || a >= 315f ? PawnFacing.East : a < 135f ? PawnFacing.North : a < 225f ? PawnFacing.West : PawnFacing.South;
            if (raw == current) return current;
            float center = current switch { PawnFacing.East => 0f, PawnFacing.North => 90f, PawnFacing.West => 180f, _ => 270f };
            return Mathf.Abs(Mathf.DeltaAngle(a, center)) <= 45f + FacingHysteresisDegrees ? current : raw;
        }

        void LateUpdate()
        {
            if (sprites == null || figure == null) return;
            float dt = Time.deltaTime;
            bool working = IsWorking;
            if (working) FaceWork();
            if (_hitFlash > 0f && (_hitFlash -= dt) <= 0f) _dirty = true;
            if (_dirty) Refresh();

            if (_speed01 > 0.01f) _bobPhase += dt * bobFrequency * (0.6f + _speed01);
            float bob = Mathf.Abs(Mathf.Sin(_bobPhase)) * bobHeight * _speed01;
            float sway = Mathf.Sin(_bobPhase) * swayDegrees * _speed01;
            StepShooting(dt);
            StepKnock(dt);
            // Recoil pushes the body away from the aim and leans it back a little.
            float rad = _lookAngle * Mathf.Deg2Rad;
            float side = Mathf.Cos(rad) >= 0f ? 1f : -1f;
            var look = new Vector2(Mathf.Cos(rad), Mathf.Sin(rad));
            var push = new Vector3(-look.x, -look.y * 0.5f, 0f) * (_recoil.Value * BodyPush);
            sway -= side * _recoil.Value * BodyLeanDegrees;

            // Knock, strike lunge and work reach are world offsets; the pawn may be scaled (big zombies).
            float toLocal = 1f / Mathf.Max(0.01f, Mathf.Abs(transform.lossyScale.x));
            push += (Vector3)(_knock * toLocal);
            float meleeLean = 0f;
            if (_zl != null) push += (Vector3)(_meleeDir * (StepMelee(dt, out meleeLean) * toLocal));
            sway -= meleeLean * Mathf.Clamp(_meleeDir.x * 2f, -1f, 1f); // leaning toward +X is clockwise
            if (working)
            {
                StepWork(dt);
                push += (Vector3)(look * (PawnMotion.WorkReach(_workTool, _workPhase, _workKick) * toLocal));
                sway -= side * PawnMotion.WorkLean(_workTool, _workPhase, _workKick);
            }

            float shadowShare = 1f;
            switch (_pose)
            {
                case PawnPose.Lying:
                    if (_fallTime >= 0f) _fallTime += dt;
                    float fall = PawnMotion.FallShare(_fallTime < 0f ? 10f : _fallTime);
                    float travel = PawnMotion.EaseOut((_fallTime < 0f ? 10f : _fallTime) / PawnMotion.SlideSeconds);
                    PlaceFallen(fall, travel, toLocal);
                    shadowShare = 1f - fall;
                    break;
                case PawnPose.Crouched:
                    figure.localPosition = new Vector3(0f, figureLift * 0.8f + bob * 0.5f, 0f) + push;
                    figure.localRotation = Quaternion.Euler(0f, 0f, sway * 0.5f);
                    figure.localScale = new Vector3(1.05f, 0.85f, 1f);
                    break;
                default:
                    if (_riseTime >= 0f)
                    {
                        // Getting up: the fall in reverse, sliding back over the physics position.
                        _riseTime += dt;
                        float down = PawnMotion.RiseShare(_riseTime);
                        if (_riseTime >= PawnMotion.RiseSeconds) _riseTime = -1f;
                        PlaceFallen(down, down, toLocal);
                        shadowShare = 1f - down;
                        break;
                    }
                    figure.localPosition = new Vector3(0f, figureLift + bob, 0f) + push;
                    figure.localRotation = Quaternion.Euler(0f, 0f, sway);
                    figure.localScale = Vector3.one;
                    break;
            }

            UpdateWeapon(working);
            // Lower on screen = closer to the camera = drawn on top. Range kept below the vision fog (1000).
            group.sortingOrder = 300 - Mathf.RoundToInt(transform.position.y * 4f);
            shadow.enabled = shadowShare > 0.5f;
        }

        /// <summary>Between standing (0) and lying (1): tilted by <paramref name="fall"/>, lowered and slid by <paramref name="travel"/>.</summary>
        void PlaceFallen(float fall, float travel, float toLocal)
        {
            var standing = new Vector3(0f, figureLift, 0f);
            var lying = new Vector3(0f, 0.05f, 0f) + (Vector3)(_fallSlide * toLocal);
            figure.localPosition = Vector3.LerpUnclamped(standing, lying, Mathf.Clamp01(travel));
            figure.localRotation = Quaternion.Euler(0f, 0f, _lyingAngle * fall);
            figure.localScale = Vector3.one;
        }

        void StepKnock(float dt)
        {
            // Semi-implicit steps short enough for the stiff spring to stay stable through a frame hitch.
            for (float left = Mathf.Min(dt, 0.1f); left > 0f; left -= 0.02f)
            {
                float h = Mathf.Min(0.02f, left);
                _knockVelocity += (-_knock * KnockStiffness - _knockVelocity * KnockDamping) * h;
                _knock += _knockVelocity * h;
            }
            if (_knock.sqrMagnitude < 1e-8f && _knockVelocity.sqrMagnitude < 1e-6f) _knock = _knockVelocity = Vector2.zero;
        }

        /// <summary>Strike offset toward the target this frame; the wind-up fades if the AI stopped refreshing it.</summary>
        float StepMelee(float dt, out float lean)
        {
            if (_meleeWindupFrame < Time.frameCount - 1) _meleeWindup = 0f;
            if (_sinceStrike < 10f) _sinceStrike += dt;
            var style = PawnMotion.Melee(_zlook.body);
            return PawnMotion.MeleeOffset(style, _meleeWindup, _sinceStrike, _leanAtStrike, out lean);
        }

        /// <summary>Turns toward the job, overriding the owner's look while the tool is out.</summary>
        void FaceWork()
        {
            Vector2 to = _workPoint - (Vector2)transform.position;
            if (to.sqrMagnitude < 1e-4f) return;
            _lookAngle = Mathf.Atan2(to.y, to.x) * Mathf.Rad2Deg;
            var next = FacingFor(_lookAngle, _facing);
            if (next != _facing) { _facing = next; _dirty = true; }
        }

        /// <summary>Advances the work cycle; the moment the tool meets the job the target hears it and the body follows through.</summary>
        void StepWork(float dt)
        {
            float period = PawnMotion.SwingPeriod(_workTool), impact = PawnMotion.SwingImpact(_workTool);
            float before = _workPhase;
            _workPhase += dt;
            _workKick = Mathf.Max(0f, _workKick - dt * PawnMotion.WorkKickDecay);
            if (before < impact && _workPhase >= impact)
            {
                _workKick = 1f;
                // A Unity object behind the interface may have been destroyed (felled, finished) since the last call.
                bool alive = _workTarget != null && !(_workTarget is Object o && o == null);
                Sound.Play(alive && _workTarget is IWorkSound ws ? ws.WorkSound : ToolSound(_workTool), _workPoint);
                if (alive) _workTarget.Struck(transform.position);
            }
            if (_workPhase >= period) _workPhase -= period;
        }

        static SoundId ToolSound(PawnTool tool) => tool switch
        {
            PawnTool.Axe => SoundId.Chop,
            PawnTool.Crowbar => SoundId.Pry,
            PawnTool.Wrench => SoundId.Scavenge,
            PawnTool.Hammer => SoundId.Build,
            _ => SoundId.None,
        };

        void StepShooting(float dt)
        {
            _recoil.Step(dt);
            if (_flashFresh) _flashFresh = false;
            else if (_flashTimer > 0f) _flashTimer -= dt;
            _reloadBlend = Mathf.MoveTowards(_reloadBlend, _reloading ? 1f : 0f, dt / ReloadBlendSeconds);
            for (int i = _casingsQueued - 1; i >= 0; i--)
            {
                _casingTimers[i] -= dt;
                if (_casingTimers[i] > 0f) continue;
                if (weapon != null && weapon.enabled && _motion != null) EjectCasing();
                _casingTimers[i] = _casingTimers[--_casingsQueued];
            }
        }

        void UpdateWeapon(bool working)
        {
            if (weapon == null) return;
            // The tool (none for bare hands) replaces the weapon while working.
            var held = working ? sprites.Tool(_workTool) : _heldSprite;
            if (weapon.sprite != held) weapon.sprite = held;
            weapon.enabled = held != null;
            if (!weapon.enabled)
            {
                if (flash != null) flash.enabled = false;
                return;
            }
            Vector2 hand = _facing switch
            {
                PawnFacing.North => handNorth,
                PawnFacing.South => handSouth,
                PawnFacing.West => new Vector2(-handEast.x, handEast.y),
                _ => handEast,
            };
            bool left = Mathf.Abs(Mathf.DeltaAngle(_lookAngle, 180f)) < 90f;
            float sign = left ? -1f : 1f; // "muzzle up" turns the other way when the gun is flipped
            float rad = _lookAngle * Mathf.Deg2Rad;
            var along = new Vector2(Mathf.Cos(rad), Mathf.Sin(rad));
            var up = new Vector2(-along.y, along.x) * sign;

            float kick = _recoil.Value;
            float kickBack = _motion != null ? _motion.kickBack : 0f, kickDegrees = _motion != null ? _motion.kickDegrees : 0f;
            // Reload: lowered and pulled in; each loaded round (or the magazine going in) gives a small jolt.
            float jolt = _reloadSingle
                ? Mathf.Sin(_reloadProgress * Mathf.PI)
                : Mathf.Clamp01(Mathf.Sin((_reloadProgress - 0.4f) / 0.25f * Mathf.PI));
            float dip = ReloadDipDegrees * _reloadBlend;

            var t = weapon.transform;
            t.localScale = new Vector3(1f, left ? -1f : 1f, 1f); // keep the gun upright when aiming left
            weapon.sortingOrder = _facing == PawnFacing.North ? -1 : 10; // held in front unless facing away
            if (working)
            {
                // A positive swing angle brings the tool down onto the job (clockwise when it points right).
                t.localPosition = hand;
                t.localRotation = Quaternion.Euler(0f, 0f, _lookAngle - sign * PawnMotion.SwingAngle(_workTool, _workPhase));
                if (flash != null) flash.enabled = false;
                return;
            }
            t.localPosition = hand - along * (kick * kickBack + ReloadPull * _reloadBlend) + up * (0.03f * jolt * _reloadBlend);
            t.localRotation = Quaternion.Euler(0f, 0f, _lookAngle + sign * (kick * kickDegrees - dip));
            UpdateFlash();
        }

        void UpdateFlash()
        {
            if (flash == null) return;
            bool show = _flashTimer > 0f && flash.sprite != null && _motion != null && _pose != PawnPose.Lying;
            flash.enabled = show;
            if (!show) return;
            // Full size on the first frame, smaller on the second.
            float k = (_flashTimer > FlashSeconds * 0.5f ? 1f : 0.7f) * _motion.flashSize;
            var size = flash.sprite.bounds.size;
            float length = FlashLength * k * _motion.flashLength;
            float width = length * size.y / Mathf.Max(0.001f, size.x) * _motion.flashWidth / _motion.flashLength;
            var ft = flash.transform;
            ft.localRotation = Quaternion.Euler(0f, 0f, _flashTilt);
            ft.localPosition = (Vector3)_motion.muzzle + ft.localRotation * new Vector3(length * 0.5f, 0f, 0f);
            ft.localScale = new Vector3(length / Mathf.Max(0.001f, size.x), width / Mathf.Max(0.001f, size.y), 1f);
            flash.sortingOrder = weapon.sortingOrder + 1;
            flash.color = new Color(1f, 1f, 1f, _alpha);
        }

        void Refresh()
        {
            _dirty = false;
            if (sprites == null || figure == null) return;
            var f = _facing;
            bool flip = f == PawnFacing.West;
            if (_zl != null) { RefreshZombie(f, flip); return; }
            ResetZombieLayers();

            Set(body, sprites.Body(look.body, f), look.cloth, flip);
            Set(buckle, sprites.Buckle(look.body, f), Color.white, flip);
            Set(blood, look.bloody ? sprites.Blood(look.body, f) : null, Color.white, flip);
            Set(head, sprites.Head(look.head, f), look.skin, flip);
            Set(beard, sprites.Beard(look.beard, f), look.hairColor, flip);
            Set(hair, look.beanie ? null : sprites.Hair(look.hair, f), look.hairColor, flip);
            Set(hat, look.beanie ? sprites.Beanie(f) : null, look.hatColor, flip);

            PlaceShadow(look.body == PawnBody.Thin ? 0.5f : look.body == PawnBody.Fat ? 0.78f : 0.6f, sprites.Shadow(look.body, f == PawnFacing.West ? PawnFacing.East : f));
            if (weapon != null) weapon.color = new Color(_tint.r, _tint.g, _tint.b, _tint.a * _alpha);
        }

        /// <summary>
        /// Soft ellipse right under the feet, as wide as the body; falls back to the projected silhouette when the
        /// sprite set has no contact shadow.
        /// </summary>
        void PlaceShadow(float bodyWidth, Sprite projected)
        {
            var contact = sprites != null ? sprites.contactShadow : null;
            if (contact != null)
            {
                shadow.sprite = contact;
                float native = Mathf.Max(0.01f, contact.bounds.size.x);
                shadow.transform.localPosition = new Vector3(0.03f, figureLift - FeetBelowFigure - 0.02f, 0f);
                shadow.transform.localScale = new Vector3(bodyWidth / native, bodyWidth * 0.36f / Mathf.Max(0.01f, contact.bounds.size.y), 1f);
                shadow.color = new Color(0f, 0f, 0f, 0.32f * _tint.a * _alpha);
                return;
            }
            shadow.sprite = projected;
            shadow.color = new Color(0f, 0f, 0f, 0.22f * _tint.a * _alpha);
        }

        void RefreshZombie(PawnFacing f, bool flip)
        {
            var zl = _zl;
            var z = _zlook;
            float side = f == PawnFacing.East ? ZlHeadSide : f == PawnFacing.West ? -ZlHeadSide : 0f;
            float bodyY = (ZlBodyBottom[(int)z.body] - 64f) / ZlPixelsPerUnit - FeetBelowFigure;
            var bodyPos = new Vector3(0f, bodyY, 0f);
            var headPos = new Vector3(side, bodyY + ZlHeadRise, 0f);

            Place(body, zl.Body(z.body, f), z.skin, flip, bodyPos);
            Place(head, zl.Head(z.head, f), z.skin, flip, headPos);
            Set(buckle, null, Color.white, flip);
            Set(blood, null, Color.white, flip);
            Set(beard, null, Color.white, flip);
            Set(hair, null, Color.white, flip);

            Sprite gear = null, helmet = null, carried = null;
            switch (z.gear)
            {
                case ZombieGear.Tanky:
                    if (_suitWear >= 0) gear = zl.Suit(_suitWear, f);
                    if (_helmetWear >= 0) helmet = zl.Helmet(_helmetWear, f);
                    if (_shieldWear >= 0) carried = zl.Shield(_shieldWear, f);
                    break;
                case ZombieGear.Miner: helmet = zl.Miner(f); break;
                case ZombieGear.BombVest: gear = zl.Vest(f); break;
            }
            if (gear == null && z.glowing) gear = zl.Glow(z.body == ZombieBody.Hulk ? ZombieBody.Male : z.body, f);
            if (apparel != null) Place(apparel, gear, Color.white, flip, bodyPos);
            Place(hat, helmet, Color.white, flip, headPos);
            if (shield != null)
            {
                // Held in front, low on the body; behind the zombie when it walks away from the camera.
                Place(shield, carried, Color.white, flip, bodyPos + new Vector3(f == PawnFacing.South ? 0.1f : side * 2f, -0.05f, 0f));
                shield.sortingOrder = f == PawnFacing.North ? -1 : 9;
            }
            if (eye != null)
                Place(eye, _rage && f != PawnFacing.North ? zl.rageEye : null, Color.white, flip,
                    headPos + new Vector3(f == PawnFacing.South ? -0.07f : side * 1.2f, 0.02f, 0f));
            if (aura != null) Place(aura, z.bumps ? zl.toxicAura : null, new Color(1f, 1f, 1f, 0.7f), false, bodyPos + new Vector3(0f, 0.2f, 0f));

            if (stains != null)
            {
                int[] picks = { z.stainA, z.stainB, z.stainC };
                for (int i = 0; i < stains.Length; i++)
                {
                    int s = picks[i];
                    bool show = s >= 0 && s < zl.stains.Length && f != PawnFacing.East && f != PawnFacing.West && z.gear != ZombieGear.Tanky;
                    var spot = StainSpots[i];
                    if (f == PawnFacing.North) spot.x = -spot.x;
                    Place(stains[i], show ? zl.stains[s] : null, new Color(1f, 1f, 1f, 0.9f), false, bodyPos + (Vector3)spot);
                }
            }

            float width = z.body switch { ZombieBody.Thin => 0.5f, ZombieBody.Female => 0.58f, ZombieBody.Fat => 0.8f, ZombieBody.Hulk => 0.85f, _ => 0.62f };
            var shadowBody = z.body == ZombieBody.Thin ? PawnBody.Thin : z.body == ZombieBody.Fat || z.body == ZombieBody.Hulk ? PawnBody.Fat : PawnBody.Average;
            PlaceShadow(width, sprites != null ? sprites.Shadow(shadowBody, f == PawnFacing.West ? PawnFacing.East : f) : null);
        }

        /// <summary>Hero-style pawns: zombie-only layers off, every layer back at the frame origin.</summary>
        void ResetZombieLayers()
        {
            body.transform.localPosition = Vector3.zero;
            head.transform.localPosition = Vector3.zero;
            hat.transform.localPosition = Vector3.zero;
            if (apparel != null) apparel.enabled = false;
            if (shield != null) shield.enabled = false;
            if (eye != null) eye.enabled = false;
            if (aura != null) aura.enabled = false;
            if (stains != null) foreach (var s in stains) s.enabled = false;
        }

        void Place(SpriteRenderer r, Sprite sprite, Color color, bool flip, Vector3 position)
        {
            Set(r, sprite, color, flip);
            r.transform.localPosition = position;
        }

        void Set(SpriteRenderer r, Sprite sprite, Color color, bool flip)
        {
            r.sprite = sprite;
            r.enabled = sprite != null;
            r.flipX = flip;
            var c = color * _tint;
            if (_hitFlash > 0f) c = Color.Lerp(c, new Color(1f, 1f, 1f, c.a), FlashWhite);
            c.a *= _alpha;
            r.color = c;
        }
    }
}
