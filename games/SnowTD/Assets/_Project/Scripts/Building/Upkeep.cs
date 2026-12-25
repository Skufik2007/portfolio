using System.Collections.Generic;
using SnowTD.Economy;
using UnityEngine;

namespace SnowTD.Building
{
    /// <summary>Something the hero can patch up by holding F next to it, paying part of its build cost.</summary>
    public interface IRepairable
    {
        Vector2 Position { get; }
        float CurrentHealth { get; }
        float MaxHealth { get; }
        BuildableDefinition Buildable { get; }
        void Repair(float amount);
    }

    /// <summary>Something that holds a consumable the hero tops up from base storage (turret ammo, generator fuel).</summary>
    public interface IRefillable
    {
        Vector2 Position { get; }
        ResourceType RefillResource { get; }
        int RefillCapacity { get; }
        int RefillCurrent { get; }
        /// <summary>Label for the prompt: "патроны", "топливо".</summary>
        string RefillLabel { get; }
        void Refill(int amount);
    }

    /// <summary>Registries the hero's builder searches for nearby work.</summary>
    public static class Upkeep
    {
        static readonly List<IRepairable> RepairablesList = new List<IRepairable>();
        static readonly List<IRefillable> RefillablesList = new List<IRefillable>();

        public static IReadOnlyList<IRepairable> Repairables => RepairablesList;
        public static IReadOnlyList<IRefillable> Refillables => RefillablesList;

        public static void Add(IRepairable r) { if (!RepairablesList.Contains(r)) RepairablesList.Add(r); }
        public static void Remove(IRepairable r) => RepairablesList.Remove(r);
        public static void Add(IRefillable r) { if (!RefillablesList.Contains(r)) RefillablesList.Add(r); }
        public static void Remove(IRefillable r) => RefillablesList.Remove(r);
    }
}
