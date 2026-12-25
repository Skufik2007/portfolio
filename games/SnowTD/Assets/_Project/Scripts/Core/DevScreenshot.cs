using System.Collections;
using System.IO;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace SnowTD.Core
{
    /// <summary>
    /// Dev tool for automated visual checks of a player build. Inactive unless the build is launched with
    /// <c>-snowtd-shots &lt;folder&gt;</c>: it then captures the main menu, the test map and «Лесной хутор», and quits.
    /// </summary>
    public sealed class DevScreenshot : MonoBehaviour
    {
        const string Flag = "-snowtd-shots";
        [SerializeField] float settleSeconds = 2f;

        void Awake()
        {
            string folder = ReadFolderArg();
            if (folder == null) { Destroy(gameObject); return; }
            DontDestroyOnLoad(gameObject);
            SnowTD.Saves.SaveSystem.Enabled = false; // screenshots must not touch the player's run
            StartCoroutine(Run(folder));
        }

        static string ReadFolderArg()
        {
            var args = System.Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == Flag) return args[i + 1];
            return null;
        }

        IEnumerator Run(string folder)
        {
            Directory.CreateDirectory(folder);
            yield return new WaitUntil(() => SceneManager.GetActiveScene().name == SceneNames.MainMenu);
            yield return new WaitForSecondsRealtime(settleSeconds);
            ScreenCapture.CaptureScreenshot(Path.Combine(folder, "main_menu.png"));
            yield return new WaitForSecondsRealtime(0.5f);

            if (!Application.CanStreamedLevelBeLoaded(SceneNames.TestMap))
            {
                // The players' build has no test map: the journey location is all there is to show.
                SceneManager.LoadScene(SceneNames.Forest);
                yield return new WaitUntil(() => SceneManager.GetActiveScene().name == SceneNames.Forest);
                yield return new WaitForSecondsRealtime(settleSeconds);
                ScreenCapture.CaptureScreenshot(Path.Combine(folder, "forest_arrival.png"));
                yield return new WaitForSecondsRealtime(0.5f);
                Application.Quit();
                yield break;
            }

            SceneManager.LoadScene(SceneNames.TestMap);
            yield return new WaitUntil(() => SceneManager.GetActiveScene().name == SceneNames.TestMap);
            yield return new WaitForSecondsRealtime(settleSeconds);
            ScreenCapture.CaptureScreenshot(Path.Combine(folder, "test_map.png"));
            yield return new WaitForSecondsRealtime(0.5f);

            var clock = SnowTD.World.DayNightController.Instance;
            if (clock != null)
            {
                for (int i = 0; i < 4 && !clock.IsNight; i++) clock.SkipPhase();
                yield return new WaitForSecondsRealtime(3f); // lights fade in
                ScreenCapture.CaptureScreenshot(Path.Combine(folder, "night.png"));
                yield return new WaitForSecondsRealtime(0.5f);
            }

            var build = Building.BuildModeController.Instance;
            if (build != null)
            {
                build.Open();
                if (build.Catalog.items.Length > 0) build.Select(build.Catalog.items[0]);
                yield return new WaitForSecondsRealtime(0.5f);
                ScreenCapture.CaptureScreenshot(Path.Combine(folder, "build_mode.png"));
                yield return new WaitForSecondsRealtime(0.5f);
            }

            var squad = SnowTD.UI.AlliesHudController.Instance;
            if (squad != null)
            {
                if (build != null) build.Close();
                squad.Show(true);
                foreach (var ally in SnowTD.Allies.Ally.All) { ally.Say("На позиции!"); break; }
                yield return new WaitForSecondsRealtime(0.5f);
                ScreenCapture.CaptureScreenshot(Path.Combine(folder, "squad.png"));
                yield return new WaitForSecondsRealtime(0.5f);
                squad.Show(false);
            }

            var weather = SnowTD.World.WeatherController.Instance;
            if (weather != null)
            {
                if (build != null) build.Close();
                weather.StartNow(60f);
                yield return new WaitForSecondsRealtime(0.6f);
                ScreenCapture.CaptureScreenshot(Path.Combine(folder, "blizzard.png"));
                yield return new WaitForSecondsRealtime(0.5f);
            }
            // The first journey location: arrival with no camp, the camp lit by the road, the village from above,
            // inside a house, then the night arena around the campfire.
            SceneManager.LoadScene(SceneNames.Forest);
            yield return new WaitUntil(() => SceneManager.GetActiveScene().name == SceneNames.Forest);
            yield return new WaitForSecondsRealtime(settleSeconds);
            ScreenCapture.CaptureScreenshot(Path.Combine(folder, "forest_arrival.png"));
            yield return new WaitForSecondsRealtime(0.5f);

            var forestBuild = Building.BuildModeController.Instance;
            var arrived = FindFirstObjectByType<SnowTD.Characters.PlayerController>();
            if (forestBuild != null && arrived != null)
            {
                var fire = Vector2Int.FloorToInt(arrived.transform.position) + new Vector2Int(0, 3);
                forestBuild.BuildNow(forestBuild.CatalogItem("Build_CampCore"), fire);
                yield return null;
                yield return null;
                forestBuild.BuildNow(forestBuild.CatalogItem("Build_Stockpile"), fire + new Vector2Int(1, 0));
                forestBuild.Open();
                yield return new WaitForSecondsRealtime(0.6f);
                ScreenCapture.CaptureScreenshot(Path.Combine(folder, "forest_camp.png"));
                yield return new WaitForSecondsRealtime(0.5f);
                forestBuild.Close();
            }
            var cam = Camera.main;
            if (cam != null)
            {
                var rig = cam.GetComponent<SnowTD.World.CameraRig>();
                if (rig != null) rig.enabled = false;
                cam.transform.position = new Vector3(0f, -5f, -10f);
                cam.orthographicSize = 18f;
                yield return new WaitForSecondsRealtime(0.5f);
                ScreenCapture.CaptureScreenshot(Path.Combine(folder, "forest_village.png"));
                yield return new WaitForSecondsRealtime(0.5f);

                // Inside a two-room house: the hero's room shows under the lifted roof, the other one stays dark.
                var fog = SnowTD.World.RoomFog.All.Count > 0 ? SnowTD.World.RoomFog.All[0] : null;
                var hero = FindFirstObjectByType<SnowTD.Characters.PlayerController>();
                if (fog != null && hero != null)
                {
                    var house = Vector2.zero;
                    var rooms = fog.transform.parent.GetComponentsInChildren<SnowTD.World.RoomFog>();
                    foreach (var r in rooms) house += r.Room.center / rooms.Length;
                    var body = hero.GetComponent<Rigidbody2D>();
                    if (body != null) body.position = fog.Room.center;
                    hero.transform.position = fog.Room.center;
                    cam.transform.position = new Vector3(house.x, house.y, -10f);
                    cam.orthographicSize = 7.5f;
                    yield return new WaitForSecondsRealtime(1.2f);
                    ScreenCapture.CaptureScreenshot(Path.Combine(folder, "forest_house.png"));
                    yield return new WaitForSecondsRealtime(0.5f);
                }

                // Nightfall: the location closes in to the arena round the campfire, fog or blizzard at its edge.
                var forestClock = SnowTD.World.DayNightController.Instance;
                var core = SnowTD.AI.BaseCore.Current;
                if (forestClock != null && core != null)
                {
                    for (int i = 0; i < 4 && !forestClock.IsNight; i++) forestClock.SkipPhase();
                    cam.transform.position = new Vector3(core.transform.position.x, core.transform.position.y, -10f);
                    cam.orthographicSize = 26f;
                    yield return new WaitForSecondsRealtime(3f);
                    ScreenCapture.CaptureScreenshot(Path.Combine(folder, "forest_night_arena.png"));
                    yield return new WaitForSecondsRealtime(0.5f);
                }
            }
            Application.Quit();
        }
    }
}
