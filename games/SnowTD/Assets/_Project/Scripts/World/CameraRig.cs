using SnowTD.Characters;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.InputSystem;

namespace SnowTD.World
{
    /// <summary>
    /// Top-down camera. While the hero is under direct control it tracks his view origin and leans toward the cursor
    /// (more while aiming); in strategy mode it is free: WASD pans, the wheel zooms, H centres on the hero.
    /// Trauma-based shake for explosions in both.
    /// </summary>
    [RequireComponent(typeof(Camera))]
    public sealed class CameraRig : MonoBehaviour
    {
        [SerializeField] CameraConfig config;
        [SerializeField] PlayerController target;
        [SerializeField] InputActionAsset actions;

        Camera _camera;
        Vector3 _velocity;
        Vector2 _basePosition;
        float _trauma;
        float _seed;
        float _size, _sizeVelocity;
        Vector2 _freeFocus;
        bool _wasDirect = true;
        InputAction _pan, _zoom, _focusHero;

        public float Trauma => _trauma;

        void Awake()
        {
            _camera = GetComponent<Camera>();
            _camera.orthographic = true;
            _camera.orthographicSize = config.orthographicSize;
            _seed = Random.value * 100f;
            _size = config.orthographicSize;
            if (target != null) _basePosition = target.ViewOrigin;
            var map = actions != null ? actions.FindActionMap(InputDefinition.PlayerMap) : null;
            if (map != null)
            {
                _pan = map.FindAction(InputDefinition.Move);
                _zoom = map.FindAction(InputDefinition.Zoom);
                _focusHero = map.FindAction(InputDefinition.FocusHero);
            }
        }

        /// <summary>Adds shake trauma in [0, 1]; perceived shake grows with trauma squared.</summary>
        public void AddShake(float amount) => _trauma = Mathf.Clamp01(_trauma + Mathf.Max(0f, amount));

        public void SetTarget(PlayerController player) => target = player;

        /// <summary>Straight to the hero, no pan (a loaded run starts where he stands).</summary>
        public void SnapToTarget()
        {
            if (target == null) return;
            _basePosition = _freeFocus = target.ViewOrigin;
            _velocity = Vector3.zero;
        }

        void OnEnable() => CameraShake.Requested += OnShakeRequested;
        void OnDisable() => CameraShake.Requested -= OnShakeRequested;

        void OnShakeRequested(Vector2 source, float trauma)
        {
            float d = Vector2.Distance(source, transform.position);
            float k = 1f - Mathf.InverseLerp(config.shakeFullDistance, config.shakeZeroDistance, d);
            AddShake(trauma * k);
        }

        void LateUpdate()
        {
            if (target == null) return;

            Vector2 focus = target.DirectControl ? FollowFocus() : FreeFocus();
            _wasDirect = target.DirectControl;
            _camera.orthographicSize = Mathf.SmoothDamp(_camera.orthographicSize, _size, ref _sizeVelocity, config.zoomSmoothTime);

            Vector3 current = _basePosition;
            _basePosition = Vector3.SmoothDamp(current, focus, ref _velocity, config.followSmoothTime);

            float shake = _trauma * _trauma;
            float t = Time.time * config.shakeFrequency;
            Vector2 offset = new Vector2(Mathf.PerlinNoise(_seed, t) - 0.5f, Mathf.PerlinNoise(_seed + 17f, t) - 0.5f)
                             * (2f * config.shakeMaxOffset * shake);
            float angle = (Mathf.PerlinNoise(_seed + 31f, t) - 0.5f) * 2f * config.shakeMaxAngle * shake;
            _trauma = Mathf.Max(0f, _trauma - config.shakeDecay * Time.deltaTime);

            transform.SetPositionAndRotation(
                new Vector3(_basePosition.x + offset.x, _basePosition.y + offset.y, transform.position.z),
                Quaternion.Euler(0f, 0f, angle));
        }

        Vector2 FollowFocus()
        {
            Vector2 origin = target.ViewOrigin;
            Vector2 toCursor = target.AimPoint - origin;
            float k = target.IsAiming ? config.aimLookAhead : config.idleLookAhead;
            return origin + Vector2.ClampMagnitude(toCursor * k, config.maxLookAhead);
        }

        Vector2 FreeFocus()
        {
            if (_wasDirect) _freeFocus = _basePosition; // switching to strategy keeps the view where it is
            if (_focusHero != null && _focusHero.WasPressedThisFrame()) _freeFocus = target.ViewOrigin;
            if (_pan != null)
                _freeFocus += _pan.ReadValue<Vector2>() * (config.panSpeed * _size / config.orthographicSize * Time.unscaledDeltaTime);
            float scroll = _zoom != null ? _zoom.ReadValue<Vector2>().y : 0f;
            if (Mathf.Abs(scroll) > 0.01f)
                _size = Mathf.Clamp(scroll > 0f ? _size / config.zoomStep : _size * config.zoomStep,
                    config.minOrthographicSize, config.maxOrthographicSize);
            return _freeFocus;
        }
    }
}
