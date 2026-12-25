using System;
using System.Collections.Generic;
using UnityEngine;

namespace SnowTD.Saves
{
    /// <summary>
    /// One run at dawn, as plain data: no engine objects. Assets are written by name, map objects (which never move)
    /// are found by position. The map is stored as a difference from its scene. Bump <see cref="Version"/> whenever
    /// a field changes meaning or a location is rebuilt with another layout: old files are then refused with a message.
    /// </summary>
    [Serializable]
    public sealed class RunSave
    {
        public const int Version = 1;

        public string scene = string.Empty;
        public string location = string.Empty;
        /// <summary>Round-trip UTC time.</summary>
        public string savedAt = string.Empty;

        public int day = 1;
        public float phaseElapsed;
        public float playSeconds;
        public bool secondLifeUsed;
        public int kills;
        public WeatherSave weather = new WeatherSave();
        public RadioSave radio = new RadioSave();

        public CampSave camp = new CampSave();
        public List<CountSave> storage = new List<CountSave>();
        public WorkshopSave workshop = new WorkshopSave();
        public ArsenalSave arsenal = new ArsenalSave();
        public JourneySave journey = new JourneySave();

        public HeroSave hero = new HeroSave();
        public List<AllySave> allies = new List<AllySave>();
        public List<ZombieSave> zombies = new List<ZombieSave>();

        public List<StructureSave> structures = new List<StructureSave>();
        public List<TurretSave> turrets = new List<TurretSave>();
        public List<SiteSave> sites = new List<SiteSave>();

        public List<WallSave> walls = new List<WallSave>();
        public List<MapStructureSave> mapStructures = new List<MapStructureSave>();
        public List<NodeSave> nodes = new List<NodeSave>();
        public List<Vector2> openCaches = new List<Vector2>();
        public List<StoreSave> stores = new List<StoreSave>();
        public List<Vector2Int> revealedRooms = new List<Vector2Int>();
        /// <summary>First-day hints done or hidden.</summary>
        public List<string> hints = new List<string>();
        public RescueSave rescue = new RescueSave();

        public int NightsSurvived => day - 1;

        /// <summary>The minimum without which a run cannot be rebuilt.</summary>
        public bool IsUsable => !string.IsNullOrEmpty(scene) && day >= 2 && camp != null && camp.health > 0f && hero != null && hero.health > 0f;
    }

    /// <summary>So many of something: a resource, a round type, a grenade.</summary>
    [Serializable]
    public struct CountSave
    {
        public string id;
        public int count;
        public CountSave(string id, int count) { this.id = id; this.count = count; }
    }

    [Serializable]
    public sealed class WeatherSave
    {
        /// <summary>Seconds until an announced blizzard hits; negative = none announced.</summary>
        public float warning = -1f;
        public float remaining;
        public float strength;
    }

    [Serializable]
    public sealed class RadioSave
    {
        public float cooldown;
        public List<IncomingSave> incoming = new List<IncomingSave>();
        /// <summary>Battery seconds of every sentry drone in the air.</summary>
        public List<float> drones = new List<float>();
    }

    /// <summary>A paid-for radio squad still on its way.</summary>
    [Serializable]
    public struct IncomingSave
    {
        public int call;
        public float seconds;
    }

    [Serializable]
    public sealed class CampSave
    {
        public Vector2 position;
        public float health;
        public int level = 1;
    }

    [Serializable]
    public sealed class WorkshopSave
    {
        public List<string> done = new List<string>();
        public List<string> blueprints = new List<string>();
        public string active = string.Empty;
        public float progress;
        public List<JobSave> queue = new List<JobSave>();
    }

    [Serializable]
    public struct JobSave
    {
        public string recipe;
        public float progress;
    }

    [Serializable]
    public sealed class ArsenalSave
    {
        public List<string> weapons = new List<string>();
        public bool heroArrivedArmed;
        public List<string> heroCarried = new List<string>();
        public List<AllyGunSave> allyCarried = new List<AllyGunSave>();
    }

    [Serializable]
    public struct AllyGunSave
    {
        public string ally;
        public string weapon;
    }

    [Serializable]
    public sealed class JourneySave
    {
        public List<string> survivors = new List<string>();
        public List<CountSave> cargo = new List<CountSave>();
        public int locationsCleared;
    }

    /// <summary>Cold, wounds, hunger and medkits of the hero or an ally.</summary>
    [Serializable]
    public sealed class BodySave
    {
        public float celsius;
        public bool bleeding;
        public bool fracture;
        public float infection;
        public float hunger;
        public int medkits;
        public float medkitLeft;
        public float medkitRate;
    }

    [Serializable]
    public sealed class HeroSave
    {
        public Vector2 position;
        public float health;
        public BodySave body = new BodySave();
        /// <summary>Four slots; an empty weapon name is an empty slot.</summary>
        public List<GunSave> guns = new List<GunSave>();
        public int slot;
        public List<CountSave> rounds = new List<CountSave>();
        public List<CountSave> grenades = new List<CountSave>();
        public int grenade;
        public List<CountSave> backpack = new List<CountSave>();
    }

    [Serializable]
    public struct GunSave
    {
        public string weapon;
        public string ammo;
        public int magazine;
        public int mode;
    }

    [Serializable]
    public sealed class AllySave
    {
        public string definition = string.Empty;
        public Vector2 position;
        public float health;
        public int kills;
        public int level = 1;
        public BodySave body = new BodySave();
        public string weapon = string.Empty;
        public int magazine;
        public int reserve;
        public int order;
        public Vector2 holdPoint;
        public bool guards;
        public Vector2 guardPoint;
        /// <summary>Kind of node being gathered, -1 = none.</summary>
        public int gather = -1;
        public List<CountSave> carry = new List<CountSave>();
        public bool downed;
        public float downSeconds;
        /// <summary>Radio squads: time left and the way out; negative = stays for good.</summary>
        public float secondsLeft = -1f;
        public Vector2 exit;
    }

    [Serializable]
    public sealed class ZombieSave
    {
        public string definition = string.Empty;
        public Vector2 position;
        public float health;
        public bool crawling;
        public float legDamage;
        public float suit, helmet, shield;
        public bool hunting;
        public Vector2 target;
    }

    [Serializable]
    public sealed class StructureSave
    {
        public string definition = string.Empty;
        public Vector2Int origin;
        public int rotation;
        public float health;
        /// <summary>Trap charges or fuel, whatever this building holds.</summary>
        public float stock;
    }

    [Serializable]
    public sealed class TurretSave
    {
        public string definition = string.Empty;
        public Vector2 position;
        public int rotation;
        /// <summary>0 = a wreck waiting to be salvaged.</summary>
        public float health;
        public int ammo;
        public int level = 1;
        public bool on = true;
        public int priority;
        public float angle;
    }

    [Serializable]
    public sealed class SiteSave
    {
        public string definition = string.Empty;
        public Vector2Int origin;
        public int rotation;
        public float work;
    }

    /// <summary>A wall cell that differs from the map: another tile or worn health; an empty tile = the wall is gone.</summary>
    [Serializable]
    public sealed class WallSave
    {
        public Vector2Int cell;
        public string tile = string.Empty;
        public float health;
    }

    /// <summary>A door that came with the map and was damaged; no health = it is gone.</summary>
    [Serializable]
    public sealed class MapStructureSave
    {
        public Vector2 position;
        public float health;
    }

    /// <summary>A tree, wreck or crate somebody took from: what is left, per yield.</summary>
    [Serializable]
    public sealed class NodeSave
    {
        public Vector2 position;
        public int[] left = Array.Empty<int>();
    }

    [Serializable]
    public sealed class StoreSave
    {
        public Vector2 position;
        public bool open;
        public float work;
    }

    [Serializable]
    public sealed class RescueSave
    {
        public int held;
        public List<int> usedHouses = new List<int>();
    }
}
