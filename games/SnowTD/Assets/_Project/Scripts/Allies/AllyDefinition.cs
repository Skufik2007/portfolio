using SnowTD.Characters;
using SnowTD.Combat;
using UnityEngine;

namespace SnowTD.Allies
{
    public enum AllySkill { Shooter, Builder, Medic, Mechanic }

    /// <summary>Character traits (spec §8.1): the coward falls back early, the marksman shoots straighter, the walrus barely feels the cold.</summary>
    public enum AllyTrait { None, Coward, Marksman, Walrus }

    public enum AllyOrder { Follow, Hold, Guard, Work, Refill, Heal, Retreat, Gather, Craft }

    /// <summary>One survivor or radio-squad member: who they are, how they look, what they carry and do best.</summary>
    [CreateAssetMenu(menuName = "SnowTD/Allies/Ally", fileName = "Ally")]
    public sealed class AllyDefinition : ScriptableObject
    {
        public string displayName = "Выживший";
        public PawnLook look = PawnLook.Default;
        public WeaponDefinition weapon;
        public AmmoType ammo;
        public AllySkill skill;
        public AllyTrait trait;

        [Header("Body")]
        [Min(1f)] public float maxHealth = 100f;
        [Min(0.1f)] public float moveSpeed = 3f;
        [Min(1f)] public float sightRange = 14f;
        [Tooltip("Rounds carried besides the magazine; topped up from base storage near the campfire.")]
        [Min(0)] public int reserveRounds = 120;

        [Header("Work (skill multiplies its own job by 1.5)")]
        [Min(0.1f)] public float buildSpeed = 0.8f;
        [Min(1f)] public float repairPerSecond = 40f;
        [Min(1f)] public float refillPerSecond = 18f;
        [Tooltip("Health restored per second when treating someone (costs base medicine).")]
        [Min(1f)] public float healPerSecond = 12f;

        [Header("Radio squads")]
        [Tooltip("Arrives by radio and leaves when its time is up.")]
        public bool temporary;
        public AllyOrder defaultOrder = AllyOrder.Follow;

        public static string SkillName(AllySkill s) => s switch
        {
            AllySkill.Builder => "строитель",
            AllySkill.Medic => "медик",
            AllySkill.Mechanic => "механик",
            _ => "стрелок",
        };

        public static string TraitName(AllyTrait t) => t switch
        {
            AllyTrait.Coward => "Трус",
            AllyTrait.Marksman => "Меткий",
            AllyTrait.Walrus => "Морж",
            _ => string.Empty,
        };

        public static string OrderName(AllyOrder o) => o switch
        {
            AllyOrder.Hold => "держит позицию",
            AllyOrder.Guard => "охраняет",
            AllyOrder.Work => "строит и чинит",
            AllyOrder.Refill => "пополняет турели",
            AllyOrder.Heal => "лечит",
            AllyOrder.Retreat => "на базе",
            AllyOrder.Gather => "добывает",
            _ => "следует",
        };
    }
}
