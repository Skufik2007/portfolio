using UnityEngine;

namespace SnowTD.World
{
    [CreateAssetMenu(menuName = "SnowTD/Config/Camera", fileName = "CameraConfig")]
    public sealed class CameraConfig : ScriptableObject
    {
        [Min(1f)] public float orthographicSize = 7.5f;
        [Tooltip("Seconds to catch up with the focus point.")]
        [Min(0.01f)] public float followSmoothTime = 0.12f;
        [Tooltip("Fraction of the cursor offset the camera leans toward while not aiming.")]
        [Range(0f, 1f)] public float idleLookAhead = 0.15f;
        [Tooltip("Fraction of the cursor offset the camera leans toward while aiming (RMB).")]
        [Range(0f, 1f)] public float aimLookAhead = 0.45f;
        [Tooltip("Maximum look-ahead distance in tiles.")]
        [Min(0f)] public float maxLookAhead = 6f;

        [Header("Strategy mode (free camera)")]
        [Tooltip("WASD pan speed at the default zoom, tiles per second (scales with zoom).")]
        [Min(0f)] public float panSpeed = 14f;
        [Min(1f)] public float minOrthographicSize = 4f;
        [Min(1f)] public float maxOrthographicSize = 22f;
        [Tooltip("Size multiplier per mouse-wheel notch.")]
        [Range(1.01f, 2f)] public float zoomStep = 1.15f;
        [Tooltip("Seconds to settle on a new zoom.")]
        [Min(0.01f)] public float zoomSmoothTime = 0.08f;

        [Header("Shake")]
        [Min(0f)] public float shakeMaxOffset = 0.6f;
        [Min(0f)] public float shakeMaxAngle = 2.5f;
        [Min(0f)] public float shakeFrequency = 22f;
        [Tooltip("Trauma lost per second.")]
        [Min(0f)] public float shakeDecay = 1.6f;
        [Tooltip("Shake requests closer than this (tiles) apply fully.")]
        [Min(0f)] public float shakeFullDistance = 6f;
        [Tooltip("Shake requests farther than this (tiles) are ignored.")]
        [Min(0f)] public float shakeZeroDistance = 25f;
    }
}
