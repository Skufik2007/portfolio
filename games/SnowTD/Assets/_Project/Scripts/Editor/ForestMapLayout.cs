using System.Collections.Generic;
using SnowTD.World;
using UnityEditor;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// «Лесной хутор» — the first journey location (160×160): a frozen forest, a lake, a road through an abandoned
    /// village (brick or log houses under roofs, plank floors, doors with porches, some split into two rooms by an inner
    /// door; roofless ruins with collapsed walls and snow inside; supplies left behind), wrecked cars along the road,
    /// junk and fuel to scavenge. Around the village: a side lane, a kolkhoz farm, a sawmill, fishing huts and a
    /// bathhouse by the lake, a forester's lodge and burnt houses by the camp road, joined by dirt tracks. The squad
    /// arrives at a clearing at the southern road end with no camp: the player picks a place for it. The road on to
    /// Seversk leaves from the eastern end of the main road. Deterministic from a seed.
    /// </summary>
    public static class ForestMapLayout
    {
        public const int Size = 160;
        public const float HalfSize = Size / 2f;
        const int Seed = 4242;

        /// <summary>Where the squad stopped on arrival: a trampled clearing with a box and a barrel. Far enough from
        /// the south edge (28 cells) that the campfire may be lit right there.</summary>
        static readonly Vector2 ArrivalPoint = new Vector2(0.5f, -51.5f);
        public static readonly Vector3 PlayerSpawn = new Vector3(0.5f, -54.5f, 0f);
        /// <summary>«Дорога на Северск»: the eastern end of the main road.</summary>
        public static Vector2 LeavePoint => new Vector2(77.5f, RoadY(77) + 0.5f);

        static readonly Vector2 LakeCenter = new Vector2(42f, 38f);
        static readonly Vector2 LakeRadii = new Vector2(16f, 10f);
        static readonly RectInt Camp = new RectInt(-7, -59, 15, 13);

        const int LaneX = -14;        // the side lane runs north from the main street here
        const int FarmTrackX = -38;   // the track to the kolkhoz farm
        const int LakeTrackX = 40;    // the track to the fishing huts
        const int ForestTrackX = 46;  // the path to the forester's lodge

        /// <summary>The village street with the lane, where junk and barrels lie about and only a stray tree grows.</summary>
        static readonly RectInt Village = new RectInt(-52, -24, 96, 36);
        /// <summary>Yards cleared of most trees: the lane and the outlying spots, each with some junk and a barrel.</summary>
        static readonly RectInt[] Yards =
        {
            new RectInt(-30, 4, 32, 40),    // side lane
            new RectInt(-68, 26, 34, 26),   // kolkhoz farm
            new RectInt(-76, -24, 20, 34),  // sawmill
            new RectInt(24, 13, 40, 14),    // lake shore
            new RectInt(44, -50, 22, 12),   // forester
        };

        /// <summary>Dirt tracks (polylines of cell centres) from the main road to the outlying spots.</summary>
        static readonly Vector2Int[][] Tracks =
        {
            new[] { new Vector2Int(LaneX, RoadY(LaneX)), new Vector2Int(LaneX, 42) },
            new[] { new Vector2Int(FarmTrackX, RoadY(FarmTrackX)), new Vector2Int(FarmTrackX, 32), new Vector2Int(-47, 32) },
            new[] { new Vector2Int(-69, RoadY(-69)), new Vector2Int(-69, -16) },
            new[] { new Vector2Int(LakeTrackX, RoadY(LakeTrackX)), new Vector2Int(LakeTrackX, 16) },
            new[] { new Vector2Int(27, 16), new Vector2Int(60, 16) },
            new[] { new Vector2Int(ForestTrackX, RoadY(ForestTrackX)), new Vector2Int(ForestTrackX, -44) },
        };

        public sealed class House
        {
            public RectInt Rect;           // walls on the border, floor inside
            public bool Brick;
            /// <summary>Roofless and half collapsed: no door, walls fallen in, snow inside.</summary>
            public bool Ruin;
            public Vector2Int Door;         // door cell in the outer wall (a gap in a ruin)
            public Vector2Int DoorOutward;  // the way out through the door: the porch stands there
            public int PartitionX = -1;     // inner north-south wall splitting the house in two rooms, or -1
            public Vector2Int InnerDoor;    // door cell in that wall
            public List<Vector2Int> Fallen = new List<Vector2Int>();
            /// <summary>The locked store: a steel door instead of the wooden one, guards and loot inside.</summary>
            public bool Locked;
            /// <summary>On the village street or the side lane (not an outlying spot).</summary>
            public bool Street;
            public Vector2 Center => new Vector2(Rect.center.x, Rect.center.y);

            /// <summary>Floor cells of each room, inside the walls.</summary>
            public List<RectInt> Rooms
            {
                get
                {
                    var inner = new RectInt(Rect.xMin + 1, Rect.yMin + 1, Rect.width - 2, Rect.height - 2);
                    if (PartitionX < 0) return new List<RectInt> { inner };
                    return new List<RectInt>
                    {
                        new RectInt(inner.xMin, inner.yMin, PartitionX - inner.xMin, inner.height),
                        new RectInt(PartitionX + 1, inner.yMin, inner.xMax - PartitionX - 1, inner.height),
                    };
                }
            }
        }

        public sealed class Props
        {
            public readonly List<(string prefab, Vector2 position, float angle)> Items = new List<(string, Vector2, float)>();
            public readonly List<House> Houses = new List<House>();
            /// <summary>The locked store's door (position, angle) and where its guards wait.</summary>
            public (Vector2 door, float angle, List<Vector2> guards)? Store;
            /// <summary>Army crates (cartridges, components, powder) — the locked store's supplies.</summary>
            public readonly List<Vector2> ArmyCrates = new List<Vector2>();
            /// <summary>A floor point in every whole house but the store, where a survivor could hole up.</summary>
            public readonly List<Vector2> Hideouts = new List<Vector2>();
            /// <summary>Gun cases and blueprint stashes: what lies where (weapon asset name, research node id).</summary>
            public readonly List<(CacheKind kind, Vector2 position, string weapon, string ammo, int rounds, string blueprint)> Caches =
                new List<(CacheKind, Vector2, string, string, int, string)>();
        }

        /// <summary>The main road: from the camp north into the village, then across the map east–west.</summary>
        static int RoadY(int x) => Mathf.RoundToInt(-6f + 4f * Mathf.Sin(x * 0.045f));
        static int SouthRoadX(int y) => Mathf.RoundToInt(2f * Mathf.Sin(y * 0.08f));

        static bool OnRoad(int x, int y, int width) =>
            Mathf.Abs(y - RoadY(x)) <= width || (y < RoadY(x) && y > Camp.yMin && Mathf.Abs(x - SouthRoadX(y)) <= width);

        /// <summary>Within <paramref name="width"/> of a dirt track's centre line.</summary>
        static bool OnTrack(int x, int y, float width)
        {
            var p = new Vector2(x, y);
            foreach (var track in Tracks)
                for (int i = 1; i < track.Length; i++)
                {
                    Vector2 a = track[i - 1], b = track[i], ab = b - a;
                    float t = Mathf.Clamp01(Vector2.Dot(p - a, ab) / ab.sqrMagnitude);
                    if ((a + ab * t - p).sqrMagnitude <= width * width) return true;
                }
            return false;
        }

        static bool InYard(Vector2Int c)
        {
            foreach (var yard in Yards) if (yard.Contains(c)) return true;
            return false;
        }

        static bool InLake(int x, int y)
        {
            var d = new Vector2((x + 0.5f - LakeCenter.x) / LakeRadii.x, (y + 0.5f - LakeCenter.y) / LakeRadii.y);
            return d.sqrMagnitude <= 1f;
        }

        public static Props Paint(Tilemap ground, Tilemap walls, Transform treesRoot, GameObject[] treePrefabs,
            TileBase snow, TileBase snowDeep, TileBase path, TileBase dirt, TileBase ice, TileBase floor, TileBase floorRuin,
            TileBase wallWood, TileBase wallBrick, TileBase wallWoodRuin, TileBase wallBrickRuin)
        {
            var rng = new System.Random(Seed);
            var props = new Props();
            var houses = PlanHouses(rng);
            props.Houses.AddRange(houses);
            // Stage 11c: the brick street house farthest down the road from the arrival is the locked store.
            House store = null;
            foreach (var h in houses)
                if (h.Street && !h.Ruin && (store == null || (h.Brick && !store.Brick)
                    || (h.Brick == store.Brick && (h.Center - ArrivalPoint).sqrMagnitude > (store.Center - ArrivalPoint).sqrMagnitude))) store = h;
            if (store != null) store.Locked = true;
            var occupied = new HashSet<Vector2Int>();
            foreach (var h in houses)
                for (int x = h.Rect.xMin - 2; x <= h.Rect.xMax + 1; x++)
                for (int y = h.Rect.yMin - 2; y <= h.Rect.yMax + 1; y++)
                    occupied.Add(new Vector2Int(x, y));

            int half = Size / 2;
            for (int x = -half; x < half; x++)
            for (int y = -half; y < half; y++)
            {
                var cell = new Vector3Int(x, y, 0);
                ground.SetTile(cell, GroundAt(x, y, snow, snowDeep, path, dirt, ice));
            }

            foreach (var h in houses)
            {
                var wall = h.Ruin ? (h.Brick ? wallBrickRuin : wallWoodRuin) : (h.Brick ? wallBrick : wallWood);
                for (int x = h.Rect.xMin; x < h.Rect.xMax; x++)
                for (int y = h.Rect.yMin; y < h.Rect.yMax; y++)
                {
                    var c = new Vector2Int(x, y);
                    ground.SetTile((Vector3Int)c, h.Ruin ? floorRuin : floor);
                    bool edge = x == h.Rect.xMin || y == h.Rect.yMin || x == h.Rect.xMax - 1 || y == h.Rect.yMax - 1;
                    bool partition = x == h.PartitionX && c != h.InnerDoor && y > h.Rect.yMin && y < h.Rect.yMax - 1;
                    if (!edge && !partition) continue;
                    if ((!h.Ruin && c == h.Door) || h.Fallen.Contains(c)) continue;
                    walls.SetTile((Vector3Int)c, wall);
                }
                if (h.Locked)
                {
                    var guards = new List<Vector2>();
                    foreach (var room in h.Rooms) guards.Add(new Vector2(room.center.x, room.center.y));
                    if (guards.Count < 3) guards.Add(new Vector2(h.Rooms[0].xMax - 0.5f, h.Rooms[0].yMin + 0.5f));
                    if (guards.Count < 3) guards.Add(new Vector2(h.Rooms[0].xMin + 0.5f, h.Rooms[0].yMax - 0.5f));
                    props.Store = (new Vector2(h.Door.x + 0.5f, h.Door.y + 0.5f), h.DoorOutward.x != 0 ? 90f : 0f, guards);
                    var last = h.Rooms[h.Rooms.Count - 1];
                    props.Caches.Add((CacheKind.WeaponCase, new Vector2(h.Rooms[0].xMin + 0.5f, h.Rooms[0].yMin + 0.5f), "Weapon_Bolt_Krechet", "Ammo_762_Bolt", 30, null));
                    props.Caches.Add((CacheKind.Stash, new Vector2(last.xMax - 0.5f, last.yMax - 0.5f), null, null, 0, "tmort"));
                    props.ArmyCrates.Add(new Vector2(last.xMax - 0.5f, last.yMin + 0.5f));
                }
                else if (!h.Ruin)
                {
                    props.Items.Add(("Building/Door", new Vector2(h.Door.x + 0.5f, h.Door.y + 0.5f), h.DoorOutward.x != 0 ? 90f : 0f));
                    props.Hideouts.Add(new Vector2(h.Rooms[0].center.x, h.Rooms[0].center.y));
                }
                if (h.PartitionX >= 0) props.Items.Add(("Building/Door", new Vector2(h.InnerDoor.x + 0.5f, h.InnerDoor.y + 0.5f), 90f));
                // Supplies left behind inside: a box in one of the rooms, sometimes a second one or a junk heap.
                var rooms = h.Rooms;
                var r = rooms[rng.Next(rooms.Count)];
                var inside = new Vector2(r.xMin + 0.5f + rng.Next(r.width), r.yMin + 0.5f + rng.Next(r.height));
                props.Items.Add((ResourceContentSetup.LootBox, inside, 0f));
                if (rng.NextDouble() < 0.5)
                {
                    var last = rooms[rooms.Count - 1];
                    props.Items.Add((rng.NextDouble() < 0.5 ? ResourceContentSetup.LootBox : ResourceContentSetup.JunkPile,
                        new Vector2(last.xMax - 0.5f, last.yMax - 0.5f), 0f));
                }
            }

            // Stage 11b: three gun cases and a blueprint stash in the houses: the rifle in a ruin, the stash in the last whole house (the forester's lodge).
            var whole = houses.FindAll(h => !h.Ruin && !h.Locked);
            var ruins = houses.FindAll(h => h.Ruin);
            Vector2 Corner(House h) { var r = h.Rooms[0]; return new Vector2(r.xMin + 0.5f, r.yMin + 0.5f); }
            if (whole.Count > 0)
            {
                props.Caches.Add((CacheKind.WeaponCase, Corner(whole[whole.Count / 3]), "Weapon_SMG_Shmel", "Ammo_9mm", 60, null));
                props.Caches.Add((CacheKind.WeaponCase, Corner(whole[(2 * whole.Count) / 3]), "Weapon_Revolver_Poloz", "Ammo_357", 18, null));
                props.Caches.Add((CacheKind.Stash, Corner(whole[whole.Count - 1]), null, null, 0, "tsnip"));
            }
            if (ruins.Count > 0) props.Caches.Add((CacheKind.WeaponCase, Corner(ruins[0]), "Weapon_Rifle_Soyka", "Ammo_545", 60, null));

            // Wrecks along the road, junk and barrels in the village, a few loose boxes.
            for (int i = 0; i < 9; i++)
            {
                int x = -70 + i * 16 + rng.Next(-4, 5);
                props.Items.Add((ResourceContentSetup.CarWreck, new Vector2(x + 0.5f, RoadY(x) + (rng.NextDouble() < 0.5 ? 2.2f : -2.2f)), (float)(rng.NextDouble() * 40 - 20)));
            }
            for (int i = 0; i < 14; i++)
                props.Items.Add((ResourceContentSetup.JunkPile, RandomFree(rng, Village, occupied), 0f));
            for (int i = 0; i < 10; i++)
                props.Items.Add((ResourceContentSetup.FuelBarrel, RandomFree(rng, Village, occupied), 0f));
            foreach (var yard in Yards)
            {
                props.Items.Add((ResourceContentSetup.JunkPile, RandomFree(rng, yard, occupied), 0f));
                props.Items.Add((ResourceContentSetup.JunkPile, RandomFree(rng, yard, occupied), 0f));
                props.Items.Add((ResourceContentSetup.FuelBarrel, RandomFree(rng, yard, occupied), 0f));
            }
            for (int i = 0; i < 6; i++)
                props.Items.Add((ResourceContentSetup.LootBox, RandomFree(rng, new RectInt(-70, -70, 140, 140), occupied), 0f));
            // The arrival clearing: a box and a barrel the squad brought.
            props.Items.Add((ResourceContentSetup.LootBox, ArrivalPoint + new Vector2(3f, 1.5f), 0f));
            props.Items.Add((ResourceContentSetup.FuelBarrel, ArrivalPoint + new Vector2(-3f, 1.5f), 0f));

            foreach (var item in props.Items)
                for (int dx = -1; dx <= 1; dx++)
                for (int dy = -1; dy <= 1; dy++)
                    occupied.Add(new Vector2Int(Mathf.FloorToInt(item.position.x) + dx, Mathf.FloorToInt(item.position.y) + dy));

            for (int x = -half; x < half; x++)
            for (int y = -half; y < half; y++)
            {
                if (occupied.Contains(new Vector2Int(x, y)) || !WantsTree(x, y, rng)) continue;
                var tree = (GameObject)PrefabUtility.InstantiatePrefab(treePrefabs[TreeVariant(x, y, treePrefabs.Length)], treesRoot);
                float jx = (float)rng.NextDouble() * 0.4f - 0.2f, jy = (float)rng.NextDouble() * 0.4f - 0.2f;
                tree.transform.position = new Vector3(x + 0.5f + jx, y + 0.5f + jy, 0f);
                float s = 0.85f + (float)rng.NextDouble() * 0.4f;
                tree.transform.localScale = new Vector3(s, s, 1f);
            }
            return props;
        }

        static int TreeVariant(int x, int y, int count) => (int)((uint)(x * 73856093 ^ y * 19349663) % (uint)count);

        static TileBase GroundAt(int x, int y, TileBase snow, TileBase snowDeep, TileBase path, TileBase dirt, TileBase ice)
        {
            if (InLake(x, y)) return ice;
            float camp = Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), ArrivalPoint);
            if (camp < 6f) return path;     // snow trampled where the squad stopped
            if (OnRoad(x, y, 1) || OnTrack(x, y, 1f)) return path;
            return Mathf.PerlinNoise(x * 0.06f + 10f, y * 0.06f + 10f) > 0.6f ? snowDeep : snow;
        }

        static bool WantsTree(int x, int y, System.Random rng)
        {
            if (InLake(x, y) || OnRoad(x, y, 3) || OnTrack(x, y, 2.5f)) return false;
            var c = new Vector2Int(x, y);
            if (Camp.Contains(c) || (Mathf.Abs(x - Camp.center.x) < 12 && Mathf.Abs(y - Camp.center.y) < 10)) return false;
            if (Village.Contains(c) || InYard(c)) return rng.NextDouble() < 0.03; // a stray tree in the yards
            bool edge = Mathf.Abs(x) >= Size / 2 - 3 || Mathf.Abs(y) >= Size / 2 - 3;
            double roll = rng.NextDouble();
            if (edge) return roll < 0.7;
            float forest = Mathf.PerlinNoise(x * 0.05f + 300f, y * 0.05f + 300f);
            if (forest > 0.62f) return roll < 0.55;  // dense woods
            if (forest > 0.48f) return roll < 0.18;  // light woods
            return roll < 0.03;                      // open snow
        }

        static Vector2 RandomFree(System.Random rng, RectInt area, HashSet<Vector2Int> occupied)
        {
            for (int tries = 0; tries < 200; tries++)
            {
                int x = area.xMin + rng.Next(area.width), y = area.yMin + rng.Next(area.height);
                if (occupied.Contains(new Vector2Int(x, y)) || InLake(x, y) || OnRoad(x, y, 1) || OnTrack(x, y, 1f)) continue;
                occupied.Add(new Vector2Int(x, y));
                return new Vector2(x + 0.5f, y + 0.5f);
            }
            return area.center;
        }

        /// <summary>
        /// Houses on both sides of the village street and of the side lane, doors facing the road. Wide houses are split
        /// into two rooms by an inner wall with a door. Five street houses are roofless ruins (no door, about a third of
        /// the walls fallen in). Then the outlying spots, laid by hand: the farm, the sawmill, the lake shore, the
        /// forester's lodge and the burnt houses by the camp road, most of them ruins.
        /// </summary>
        static List<House> PlanHouses(System.Random rng)
        {
            var houses = new List<House>();
            // Gaps left in each row of the street for the camp road, the lane and the tracks.
            var keepOpen = new Dictionary<bool, int[]>
            {
                [true] = new[] { FarmTrackX, LaneX, LakeTrackX },
                [false] = new[] { SouthRoadX(RoadY(0)), ForestTrackX },
            };
            foreach (bool north in new[] { true, false })
            for (int x = Village.xMin + (north ? 2 : 5); x < Village.xMax - 4;)
            {
                int w = 6 + rng.Next(4), h = 5 + rng.Next(3);
                int gap = System.Array.FindIndex(keepOpen[north], k => x <= k + 5 && x + w >= k - 4);
                if (gap >= 0) { x = keepOpen[north][gap] + 6; continue; }
                int road = RoadY(x + w / 2);
                int y0 = north ? road + 4 : road - 4 - h;
                var side = north ? Vector2Int.down : Vector2Int.up;
                houses.Add(Whole(new RectInt(x, y0, w, h), rng.NextDouble() < 0.45, side, rng, street: true));
                x += w + 2 + rng.Next(4);
            }

            // The side lane: three houses on each side, doors to the lane.
            foreach (bool west in new[] { true, false })
            for (int y = RoadY(LaneX) + 15, n = 0; n < 3; n++)
            {
                int w = 6 + rng.Next(3), h = 5 + rng.Next(2);
                int x0 = west ? LaneX - 3 - w : LaneX + 3;
                houses.Add(Whole(new RectInt(x0, y, w, h), rng.NextDouble() < 0.35, west ? Vector2Int.right : Vector2Int.left, rng, street: true));
                y += h + 2 + rng.Next(2);
            }

            // Five ruins, picked at random along the street and the lane.
            int streetCount = houses.Count;
            for (int picked = 0; picked < 5 && picked < streetCount; )
            {
                var house = houses[rng.Next(streetCount)];
                if (house.Ruin) continue;
                MakeRuin(house, rng);
                picked++;
            }

            // Kolkhoz farm, north-west: two long ruined cowsheds, a ruined shed, the watchman's house by the track.
            houses.Add(Ruin(new RectInt(-66, 30, 18, 7), true, Vector2Int.right, rng));
            houses.Add(Ruin(new RectInt(-64, 42, 13, 6), false, Vector2Int.down, rng));
            houses.Add(Ruin(new RectInt(-46, 44, 5, 4), false, Vector2Int.down, rng));
            houses.Add(Whole(new RectInt(-44, 34, 6, 5), false, Vector2Int.down, rng));
            // Sawmill at the west road end: the ruined mill shed, the brick office, a ruined plank store.
            houses.Add(Ruin(new RectInt(-74, -1, 13, 8), false, Vector2Int.down, rng));
            houses.Add(Whole(new RectInt(-72, -21, 6, 5), true, Vector2Int.up, rng));
            houses.Add(Ruin(new RectInt(-62, -20, 5, 4), false, Vector2Int.up, rng));
            // The lake's southern shore: fishing huts (two of them ruins) and a bathhouse, all facing the track.
            houses.Add(Whole(new RectInt(26, 18, 5, 4), false, Vector2Int.down, rng));
            houses.Add(Ruin(new RectInt(34, 18, 5, 4), false, Vector2Int.down, rng));
            houses.Add(Whole(new RectInt(48, 18, 5, 5), false, Vector2Int.down, rng));
            houses.Add(Ruin(new RectInt(56, 18, 5, 4), false, Vector2Int.down, rng));
            // The forester's lodge deep in the south-eastern woods and his ruined woodshed.
            houses.Add(Whole(new RectInt(48, -46, 7, 5), false, Vector2Int.left, rng));
            houses.Add(Ruin(new RectInt(58, -45, 5, 4), false, Vector2Int.left, rng));
            // Burnt houses along the camp road.
            houses.Add(Ruin(new RectInt(6, -34, 6, 5), false, Vector2Int.left, rng));
            houses.Add(Ruin(new RectInt(-13, -40, 6, 5), true, Vector2Int.right, rng));
            return houses;
        }

        /// <summary>A roofed house with its door in the wall facing <paramref name="outward"/>; 8+ cells wide gets two rooms.</summary>
        static House Whole(RectInt rect, bool brick, Vector2Int outward, System.Random rng, bool street = false)
        {
            var house = new House { Rect = rect, Brick = brick, Street = street, DoorOutward = outward };
            house.Door = DoorCell(rect, outward, rng);
            if (rect.width >= 8)
            {
                int px = rect.xMin + rect.width / 2;
                if (px == house.Door.x) px--; // the front door must not open onto the inner wall
                house.PartitionX = px;
                house.InnerDoor = new Vector2Int(px, rect.yMin + 1 + rng.Next(rect.height - 2));
            }
            return house;
        }

        /// <summary>A roofless ruin, its doorway gap in the wall facing <paramref name="outward"/>.</summary>
        static House Ruin(RectInt rect, bool brick, Vector2Int outward, System.Random rng)
        {
            var house = new House { Rect = rect, Brick = brick, DoorOutward = outward, Door = DoorCell(rect, outward, rng) };
            MakeRuin(house, rng);
            return house;
        }

        static void MakeRuin(House house, System.Random rng)
        {
            house.Ruin = true;
            house.PartitionX = -1;
            Collapse(house, rng);
        }

        /// <summary>A door cell in the middle part of the wall that faces <paramref name="outward"/> (never a corner).</summary>
        static Vector2Int DoorCell(RectInt r, Vector2Int outward, System.Random rng)
        {
            if (outward.y != 0)
                return new Vector2Int(r.xMin + 1 + rng.Next(r.width - 2), outward.y < 0 ? r.yMin : r.yMax - 1);
            return new Vector2Int(outward.x < 0 ? r.xMin : r.xMax - 1, r.yMin + 1 + rng.Next(r.height - 2));
        }

        /// <summary>Knocks out runs of one to three wall cells around a ruin (corners stand), the doorway among them.</summary>
        static void Collapse(House house, System.Random rng)
        {
            var r = house.Rect;
            var ring = new List<Vector2Int>();
            for (int x = r.xMin + 1; x < r.xMax - 1; x++) ring.Add(new Vector2Int(x, r.yMax - 1));
            for (int y = r.yMax - 2; y > r.yMin; y--) ring.Add(new Vector2Int(r.xMax - 1, y));
            for (int x = r.xMax - 2; x > r.xMin; x--) ring.Add(new Vector2Int(x, r.yMin));
            for (int y = r.yMin + 1; y < r.yMax - 1; y++) ring.Add(new Vector2Int(r.xMin, y));
            house.Fallen.Add(house.Door);
            for (int i = 0; i < ring.Count; i++)
            {
                if (rng.NextDouble() >= 0.16) continue;
                int run = 1 + rng.Next(3);
                for (int k = 0; k < run && i + k < ring.Count; k++)
                    if (!house.Fallen.Contains(ring[i + k])) house.Fallen.Add(ring[i + k]);
                i += run;
            }
        }
    }
}
