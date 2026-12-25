using UnityEngine;

namespace SnowTD.Survival
{
    /// <summary>Balance of the light survival layer: cold, wounds, medicine, hunger (spec §6).</summary>
    [CreateAssetMenu(menuName = "SnowTD/Survival/Survival Config", fileName = "SurvivalConfig")]
    public sealed class SurvivalConfig : ScriptableObject
    {
        [Header("Body temperature, °C")]
        public float normalTemperature = 36.6f;
        [Tooltip("Below this: shivering — slower, shakier aim.")]
        public float chillTemperature = 35f;
        [Tooltip("Below this: frostbite — much slower, hurts.")]
        public float frostbiteTemperature = 33f;
        public float minTemperature = 28f;
        [Tooltip("Cooling away from heat, °C per second, by day and by night.")]
        [Min(0f)] public float coolingDay = 0.005f;
        [Min(0f)] public float coolingNight = 0.012f;
        [Tooltip("Warming next to a fire or heater at full strength, °C per second.")]
        [Min(0f)] public float warming = 0.06f;
        [Tooltip("Clothing: share of the cooling it stops (0 = naked, 1 = never cold).")]
        [Range(0f, 0.9f)] public float clothingInsulation = 0.3f;
        [Range(0.1f, 1f)] public float chillSpeed = 0.9f;
        [Min(1f)] public float chillSpread = 1.2f;
        [Range(0.1f, 1f)] public float frostbiteSpeed = 0.75f;
        [Min(1f)] public float frostbiteSpread = 1.5f;
        [Min(0f)] public float frostbiteDamagePerSecond = 1.5f;

        [Header("Wounds from zombie hits")]
        [Range(0f, 1f)] public float bleedChance = 0.35f;
        [Min(0f)] public float bleedDamagePerSecond = 1.2f;
        [Tooltip("Hits at least this strong can break a bone.")]
        [Min(0f)] public float fractureMinDamage = 18f;
        [Range(0f, 1f)] public float fractureChance = 0.3f;
        [Range(0.1f, 1f)] public float fractureSpeed = 0.7f;

        [Header("Infection (bites)")]
        [Range(0f, 1f)] public float infectChance = 0.5f;
        [Tooltip("Infection added by an infecting bite, min..max (death at 100).")]
        public Vector2 infectPerBite = new Vector2(8f, 15f);
        [Tooltip("Once infected, it keeps growing by itself (points per second) until treated.")]
        [Min(0f)] public float infectionGrowth = 0.05f;

        [Header("Medicine: one medkit treats everything")]
        [Tooltip("Health a medkit restores, over medkitSeconds; it also stops bleeding, sets a broken bone and clears infection.")]
        [Min(0f)] public float medkitHeal = 50f;
        [Min(0.1f)] public float medkitSeconds = 5f;
        [Min(0)] public int startingMedkits = 2;
        [Tooltip("Medkits carried at most; topped up from base storage (Медикаменты) at the campfire.")]
        [Min(1)] public int carryMedkits = 3;

        [Header("Hunger")]
        public bool hungerEnabled = true;
        [Tooltip("Hunger lost per second (100 = full).")]
        [Min(0f)] public float hungerPerSecond = 0.12f;
        [Tooltip("Eats from base storage at the campfire when hunger drops below this.")]
        [Range(0f, 100f)] public float eatBelow = 45f;
        [Min(0f)] public float foodPerMeal = 35f;
        [Min(0f)] public float eatRadius = 3f;
        [Min(0f)] public float starvingDamagePerSecond = 0.5f;
    }
}
