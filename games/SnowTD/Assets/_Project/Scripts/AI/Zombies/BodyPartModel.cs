using System;

namespace SnowTD.AI
{
    public enum BodyPart { Head, Torso, Legs }

    [Serializable]
    public struct BodyPartWeights
    {
        public float head;
        public float torso;
        public float legs;

        public BodyPartWeights(float head, float torso, float legs)
        {
            this.head = head;
            this.torso = torso;
            this.legs = legs;
        }
    }

    /// <summary>
    /// Picks which body part a bullet hit. Seen from above the head sits in the middle of the silhouette, so
    /// hits close to the centre line favour the head and grazing hits favour limbs; shots from behind favour the
    /// torso (the head is shielded by the back). Base weights come from the zombie's config.
    /// </summary>
    public static class BodyPartModel
    {
        /// <param name="lateral01">0 = bullet passes through the centre, 1 = grazes the edge of the collider.</param>
        /// <param name="facingDot">Dot of the zombie's facing with the direction toward the shooter (1 = shot in the face, -1 = in the back).</param>
        /// <param name="roll">Uniform random value in [0, 1).</param>
        public static BodyPart Pick(in BodyPartWeights w, float lateral01, float facingDot, float roll)
        {
            float lateral = Math.Clamp(lateral01, 0f, 1f);
            float front = Math.Clamp((facingDot + 1f) * 0.5f, 0f, 1f); // 0 back .. 1 front

            float head = Math.Max(0f, w.head) * 2f * (1f - lateral) * (1f - lateral) * (0.5f + front);
            float torso = Math.Max(0f, w.torso) * (1.5f - front * 0.5f);
            float legs = Math.Max(0f, w.legs) * (0.5f + lateral);

            float total = head + torso + legs;
            if (total <= 0f) return BodyPart.Torso;
            float r = Math.Clamp(roll, 0f, 0.99999f) * total;
            if (r < head) return BodyPart.Head;
            if (r < head + torso) return BodyPart.Torso;
            return BodyPart.Legs;
        }
    }
}
