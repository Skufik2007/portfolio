using UnityEngine;

namespace SnowTD.Combat
{
    /// <summary>Static obstacle with fixed bullet resistance (trees, rocks).</summary>
    public sealed class StaticSurface : MonoBehaviour, ISurface
    {
        [SerializeField] SurfaceSpec surface = new SurfaceSpec(2f, 4f, false);
        public SurfaceProps GetSurface(Vector2 point) => surface.ToProps();
    }
}
