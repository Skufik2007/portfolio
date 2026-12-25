using UnityEngine;

namespace SnowTD.World
{
    /// <summary>
    /// The wind in the trees. It is one value that the shader of every tree reads, so thousands of them sway without a
    /// single script. Light gusts in fine weather; in a blizzard they come faster and harder and the trees lean the way
    /// the snow is driven.
    /// </summary>
    public sealed class ForestWind : MonoBehaviour
    {
        static readonly int WindId = Shader.PropertyToID("_ForestWind");
        // Radians per second.
        const float CalmPace = 1.2f, StormPace = 3.4f;
        // Tiles sideways per tile of height.
        const float CalmBend = 0.042f, StormBend = 0.065f, StormLean = -0.08f;
        /// <summary>Both waves of the shader repeat after this, so the phase can start over without a jump.</summary>
        const float Cycle = 20f * Mathf.PI;

        float _phase;

        void Update()
        {
            // Added up instead of taken from the clock: a change of pace must not throw the trees about.
            _phase = Mathf.Repeat(_phase + Mathf.Lerp(CalmPace, StormPace, Weather.Strength) * Time.deltaTime, Cycle);
            Shader.SetGlobalVector(WindId, At(_phase, Weather.Strength));
        }

        void OnDisable() => Shader.SetGlobalVector(WindId, Vector4.zero);

        /// <summary>x: phase of the gusts, y: how far they bend a tree, z: how far it leans all the time.</summary>
        public static Vector4 At(float phase, float storm) =>
            new Vector4(phase, Mathf.Lerp(CalmBend, StormBend, storm), StormLean * storm, 0f);
    }
}
