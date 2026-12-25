using SnowTD.Characters;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// World-space crosshair at the cursor: a ring whose radius is the current spread at that distance,
    /// so bloom, movement, crouch and aiming are visible. Hides the OS cursor while active.
    /// In strategy mode the OS cursor is back and the ring marks the hero's order instead:
    /// green on the point he walks to, red around the enemy he shoots at.
    /// </summary>
    [RequireComponent(typeof(LineRenderer))]
    public sealed class Crosshair : MonoBehaviour
    {
        const int Segments = 40;

        [SerializeField] PlayerController player;
        [SerializeField] PlayerWeapons weapons;
        [SerializeField] HeroCommander commander;
        [SerializeField, Min(0.01f)] float minRadius = 0.08f;
        [SerializeField, Min(0.01f)] float maxRadius = 4f;

        LineRenderer _line;
        readonly Vector3[] _points = new Vector3[Segments];

        void Awake()
        {
            _line = GetComponent<LineRenderer>();
            _line.positionCount = Segments;
            _line.loop = true;
            _line.useWorldSpace = true;
        }

        void OnEnable() => Cursor.visible = false;
        void OnDisable() => Cursor.visible = true;

        void LateUpdate()
        {
            if (SnowTD.Core.InputFocus.WorldBlocked) { _line.enabled = false; Cursor.visible = true; return; }
            if (!player.DirectControl) { DrawOrderMarker(); return; }

            Cursor.visible = Time.timeScale <= 0f; // show the OS cursor only on the pause menu
            _line.enabled = true;
            Vector2 center = player.AimPoint;
            float dist = Vector2.Distance(player.ViewOrigin, center);
            float radius = Mathf.Clamp(Mathf.Tan(weapons.CurrentSpreadDegrees * Mathf.Deg2Rad) * dist, minRadius, maxRadius);
            var state = weapons.CurrentState;
            bool blocked = state == null || state.IsReloading || weapons.IsSwitching || state.Magazine == 0 || player.IsSprinting;
            Ring(center, radius, blocked ? new Color(1f, 1f, 1f, 0.35f) : new Color(1f, 1f, 1f, 0.9f));
        }

        void DrawOrderMarker()
        {
            Cursor.visible = true;
            var target = commander != null ? commander.CurrentTarget : null;
            if (target != null) Ring(target.transform.position, 0.55f, new Color(1f, 0.3f, 0.25f, 0.9f));
            else if (commander != null && commander.MoveGoal.HasValue) Ring(commander.MoveGoal.Value, 0.25f, new Color(0.45f, 1f, 0.5f, 0.9f));
            else _line.enabled = false;
        }

        void Ring(Vector2 center, float radius, Color color)
        {
            _line.enabled = true;
            for (int i = 0; i < Segments; i++)
            {
                float a = i * Mathf.PI * 2f / Segments;
                _points[i] = new Vector3(center.x + Mathf.Cos(a) * radius, center.y + Mathf.Sin(a) * radius, 0f);
            }
            _line.SetPositions(_points);
            _line.startColor = color;
            _line.endColor = color;
        }
    }
}
