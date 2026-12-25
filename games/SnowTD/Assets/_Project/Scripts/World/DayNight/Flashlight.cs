using SnowTD.Characters;
using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// The hero's flashlight: a spot light pointing where the pawn looks, switched on automatically at dusk.
    /// It lets turrets and the hero see further at night — and makes the hero easy for zombies to spot.
    /// </summary>
    [RequireComponent(typeof(LightSource))]
    public sealed class Flashlight : MonoBehaviour
    {
        [SerializeField] PlayerController player;

        LightSource _source;

        void Awake() => _source = GetComponent<LightSource>();

        void LateUpdate()
        {
            var dn = DayNightController.Instance;
            bool dark = dn != null && (dn.Phase == DayPhase.Night || (dn.Phase == DayPhase.Evening && dn.Cycle.Phase01 > 0.4f));
            if (dark != _source.IsOn) _source.SetOn(dark);
            if (!dark || player == null) return;

            transform.position = player.ViewOrigin;
            float rad = (player.FacingDegrees + 90f) * Mathf.Deg2Rad;
            var dir = new Vector2(Mathf.Cos(rad), Mathf.Sin(rad));
            transform.rotation = Quaternion.LookRotation(Vector3.forward, dir);
        }
    }
}
