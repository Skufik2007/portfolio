using System;
using UnityEngine;

namespace SnowTD.Core
{
    /// <summary>Requests camera shake from anywhere (shots, explosions); the camera attenuates by distance.</summary>
    public static class CameraShake
    {
        public static event Action<Vector2, float> Requested;

        public static void Request(Vector2 source, float trauma)
        {
            if (trauma > 0f) Requested?.Invoke(source, trauma);
        }
    }
}
