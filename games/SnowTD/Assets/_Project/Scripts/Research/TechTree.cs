using System;
using SnowTD.Economy;

namespace SnowTD.Research
{
    public enum TechBranch { Defences, Turrets, Gear, Camp }

    /// <summary>What a researched node changes besides opening buildings and recipes.</summary>
    public enum TechEffect { None, FastAmmo, BigCaravan, Bench2 }

    /// <summary>One node of the research tree.</summary>
    public sealed class TechNode
    {
        public string Id;
        public string Name;
        /// <summary>One line for the window: what the node opens.</summary>
        public string Opens;
        public TechBranch Branch;
        /// <summary>Row in its branch column (the window lays nodes out by branch and row).</summary>
        public int Row;
        /// <summary>Node that must be researched first (null = none).</summary>
        public string Parent;
        public ResourceAmount[] Cost = Array.Empty<ResourceAmount>();
        /// <summary>Seconds of work at the bench (one person, bench level 1).</summary>
        public float Seconds;
        /// <summary>Needs a blueprint found on the way (stashes, locked stores, rescued survivors).</summary>
        public bool NeedsBlueprint;
        /// <summary>Buildable asset names this node opens in the build menu.</summary>
        public string[] Buildables = Array.Empty<string>();
        /// <summary>Recipe id this node opens (null = none).</summary>
        public string Recipe;
        public TechEffect Effect;
    }

    /// <summary>One crafting recipe of the workbench.</summary>
    public sealed class CraftRecipe
    {
        public string Id;
        public string Name;
        public ResourceAmount[] Inputs = Array.Empty<ResourceAmount>();
        public ResourceAmount Output;
        public float Seconds;
        /// <summary>Node that opens it (null = known from the start).</summary>
        public string RequiresTech;
    }

    /// <summary>
    /// The research tree and the recipes (stage 11). Kept in code: the window, the build menu and the tests all read
    /// the same table. Buildings missing from every node are open from the start of the journey.
    /// </summary>
    public static class TechTree
    {
        public const string Bench2 = "bench2";

        static ResourceAmount[] Cost(params (ResourceType type, int amount)[] parts)
        {
            var list = new ResourceAmount[parts.Length];
            for (int i = 0; i < parts.Length; i++) list[i] = new ResourceAmount(parts[i].type, parts[i].amount);
            return list;
        }

        const ResourceType Wood = ResourceType.Wood, Scrap = ResourceType.Scrap, Fuel = ResourceType.Fuel,
            Comp = ResourceType.Components, Powder = ResourceType.Powder;

        public static readonly TechNode[] Nodes =
        {
            new TechNode { Id = "metal", Name = "Металлическая стена", Branch = TechBranch.Defences, Row = 0, Cost = Cost((Comp, 5), (Scrap, 30)), Seconds = 60f,
                Buildables = new[] { "Build_WallMetal" }, Opens = "Постройка: металлическая стена, 900 прочности, держит пули" },
            new TechNode { Id = "wire", Name = "Колючая проволока", Branch = TechBranch.Defences, Row = 1, Parent = "metal", Cost = Cost((Scrap, 20)), Seconds = 45f,
                Buildables = new[] { "Build_Wire" }, Opens = "Постройка: колючая проволока, сильно замедляет толпу" },
            new TechNode { Id = "bear", Name = "Капкан", Branch = TechBranch.Defences, Row = 2, Parent = "wire", Cost = Cost((Scrap, 25), (Comp, 2)), Seconds = 60f,
                Buildables = new[] { "Build_BearTrap" }, Opens = "Постройка: капкан, держит зомби 4 с" },
            new TechNode { Id = "gen", Name = "Генератор", Branch = TechBranch.Defences, Row = 3, Parent = "metal", Cost = Cost((Comp, 10), (Scrap, 30), (Fuel, 10)), Seconds = 120f,
                Buildables = new[] { "Build_Generator", "Build_Lamp" }, Opens = "Постройки: генератор (питание в радиусе 9) и электрофонарь" },
            new TechNode { Id = "spot", Name = "Прожектор", Branch = TechBranch.Defences, Row = 4, Parent = "gen", Cost = Cost((Comp, 8)), Seconds = 90f,
                Buildables = new[] { "Build_Spotlight" }, Opens = "Прожектор: ведёт цель лучом, слепит и замедляет" },
            new TechNode { Id = "heat", Name = "Обогреватель", Branch = TechBranch.Defences, Row = 5, Parent = "gen", Cost = Cost((Comp, 6), (Fuel, 10)), Seconds = 90f,
                Buildables = new[] { "Build_Heater" }, Opens = "Постройка: обогреватель" },

            new TechNode { Id = "tshot", Name = "Дробовая турель", Branch = TechBranch.Turrets, Row = 0, Cost = Cost((Comp, 8), (Scrap, 40)), Seconds = 120f,
                Buildables = new[] { "Build_TurretShotgun" }, Opens = "Турель: дробовая, ближний бой" },
            new TechNode { Id = "tsnip", Name = "Снайперская турель", Branch = TechBranch.Turrets, Row = 1, Parent = "tshot", NeedsBlueprint = true, Cost = Cost((Comp, 15), (Scrap, 30)), Seconds = 180f,
                Buildables = new[] { "Build_TurretSniper" }, Opens = "Турель: снайперская, бьёт особых зомби первыми" },
            new TechNode { Id = "tflame", Name = "Огнемёт", Branch = TechBranch.Turrets, Row = 2, Parent = "tshot", NeedsBlueprint = true, Cost = Cost((Comp, 12), (Fuel, 20)), Seconds = 180f,
                Buildables = new[] { "Build_TurretFlame" }, Opens = "Турель: огнемёт, поджигает толпу вблизи" },
            new TechNode { Id = "tmort", Name = "Миномёт", Branch = TechBranch.Turrets, Row = 3, Parent = "tsnip", NeedsBlueprint = true, Cost = Cost((Comp, 20), (Powder, 10)), Seconds = 240f,
                Buildables = new[] { "Build_TurretMortar" }, Opens = "Турель: миномёт, навесом через стены" },
            new TechNode { Id = "tat", Name = "Противотанковая", Branch = TechBranch.Turrets, Row = 4, Parent = "tmort", NeedsBlueprint = true, Cost = Cost((Comp, 25), (Scrap, 40)), Seconds = 240f,
                Buildables = new[] { "Build_TurretAT" }, Opens = "Турель: противотанковая пушка против громил" },

            new TechNode { Id = "molot", Name = "Коктейль", Branch = TechBranch.Gear, Row = 0, Cost = Cost((Fuel, 5)), Seconds = 45f,
                Recipe = "molotov", Opens = "Рецепт: коктейль Молотова" },
            new TechNode { Id = "gren", Name = "Граната", Branch = TechBranch.Gear, Row = 1, Parent = "molot", Cost = Cost((Powder, 5), (Comp, 3)), Seconds = 90f,
                Recipe = "grenade", Opens = "Рецепт: осколочная граната" },
            new TechNode { Id = "press", Name = "Пресс для патронов", Branch = TechBranch.Gear, Row = 2, Cost = Cost((Comp, 6)), Seconds = 90f,
                Effect = TechEffect.FastAmmo, Opens = "Патроны крафтятся вдвое быстрее" },
            new TechNode { Id = "med", Name = "Аптечный набор", Branch = TechBranch.Gear, Row = 3, Cost = Cost((Comp, 3)), Seconds = 60f,
                Recipe = "medicine", Opens = "Рецепт: медикаменты" },

            new TechNode { Id = "pack", Name = "Волокуши", Branch = TechBranch.Camp, Row = 0, Cost = Cost((Wood, 60), (Scrap, 20)), Seconds = 90f,
                Effect = TechEffect.BigCaravan, Opens = "Караван поднимает на 20% больше" },
            new TechNode { Id = Bench2, Name = "Верстак 2", Branch = TechBranch.Camp, Row = 1, Parent = "pack", Cost = Cost((Comp, 10), (Scrap, 30)), Seconds = 150f,
                Effect = TechEffect.Bench2, Opens = "Исследования и крафт в 1,5 раза быстрее" },
        };

        public static readonly CraftRecipe[] Recipes =
        {
            new CraftRecipe { Id = "ammo", Name = "Патроны", Inputs = Cost((Powder, 1), (Scrap, 1)), Output = new ResourceAmount(ResourceType.Ammo, 20), Seconds = 10f },
            new CraftRecipe { Id = "components", Name = "Компоненты", Inputs = Cost((Scrap, 4)), Output = new ResourceAmount(ResourceType.Components, 1), Seconds = 15f },
            new CraftRecipe { Id = "medicine", Name = "Медикаменты", Inputs = Cost((Fuel, 1), (Comp, 1)), Output = new ResourceAmount(ResourceType.Medicine, 2), Seconds = 20f, RequiresTech = "med" },
            new CraftRecipe { Id = "molotov", Name = "Коктейль", Inputs = Cost((Fuel, 1), (Scrap, 1)), Output = new ResourceAmount(ResourceType.Molotovs, 1), Seconds = 12f, RequiresTech = "molot" },
            new CraftRecipe { Id = "grenade", Name = "Граната", Inputs = Cost((Powder, 2), (Scrap, 1), (Comp, 1)), Output = new ResourceAmount(ResourceType.Grenades, 1), Seconds = 25f, RequiresTech = "gren" },
        };

        public static TechNode Node(string id)
        {
            foreach (var n in Nodes) if (n.Id == id) return n;
            return null;
        }

        public static CraftRecipe Recipe(string id)
        {
            foreach (var r in Recipes) if (r.Id == id) return r;
            return null;
        }

        /// <summary>The node that opens a building, or null when it is known from the start.</summary>
        public static TechNode NodeFor(string buildableName)
        {
            foreach (var n in Nodes)
                foreach (var b in n.Buildables)
                    if (b == buildableName) return n;
            return null;
        }

        public static string BranchName(TechBranch b) => b switch
        {
            TechBranch.Defences => "Укрепления",
            TechBranch.Turrets => "Турели",
            TechBranch.Gear => "Снаряжение",
            _ => "Лагерь",
        };
    }
}
