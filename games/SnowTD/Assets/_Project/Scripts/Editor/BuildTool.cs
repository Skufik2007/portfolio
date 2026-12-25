using System.IO;
using System.Linq;
using SnowTD.Core;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace SnowTD.EditorTools
{
    /// <summary>
    /// Windows player builds. Batch: -executeMethod SnowTD.EditorTools.BuildTool.BuildWindows (development) or
    /// BuildDemo (for players: no test map, no development flags, credits next to the exe).
    /// </summary>
    public static class BuildTool
    {
        const string OutputPath = "Builds/Windows/SnowTD.exe";

        [MenuItem("SnowTD/Build Windows (dev)")]
        public static void BuildWindowsMenu() => Build(exitWhenDone: false);

        public static void BuildWindows() => Build(exitWhenDone: true);

        [MenuItem("SnowTD/Build Demo (players)")]
        public static void BuildDemoMenu() => BuildPlayers(exitWhenDone: false);

        public static void BuildDemo() => BuildPlayers(exitWhenDone: true);

        static void BuildPlayers(bool exitWhenDone)
        {
            // A build somebody may be playing is never overwritten: a second one of the same day gets a number.
            string day = $"Builds/SnowTD-Demo-{System.DateTime.Now:yyyy-MM-dd}", folder = day;
            for (int n = 2; Directory.Exists(folder); n++) folder = $"{day}-{n}";
            var options = new BuildPlayerOptions
            {
                scenes = EditorBuildSettings.scenes.Where(s => s.enabled && Path.GetFileNameWithoutExtension(s.path) != SceneNames.TestMap)
                    .Select(s => s.path).ToArray(),
                locationPathName = $"{folder}/SnowTD.exe",
                target = BuildTarget.StandaloneWindows64,
                options = BuildOptions.None,
            };
            BuildReport report = BuildPipeline.BuildPlayer(options);
            bool ok = report.summary.result == BuildResult.Succeeded;
            if (ok) File.WriteAllText($"{folder}/CREDITS.txt", CreditsText.Compose(), new System.Text.UTF8Encoding(true));
            Debug.Log($"[BuildTool] {report.summary.result}: {folder}, {report.summary.totalSize / (1024 * 1024)} MB, {report.summary.totalErrors} errors");
            if (exitWhenDone) EditorApplication.Exit(ok ? 0 : 1);
        }

        static void Build(bool exitWhenDone)
        {
            var options = new BuildPlayerOptions
            {
                scenes = EditorBuildSettings.scenes.Where(s => s.enabled).Select(s => s.path).ToArray(),
                locationPathName = OutputPath,
                target = BuildTarget.StandaloneWindows64,
                options = BuildOptions.Development,
            };
            BuildReport report = BuildPipeline.BuildPlayer(options);
            bool ok = report.summary.result == BuildResult.Succeeded;
            Debug.Log($"[BuildTool] {report.summary.result}: {OutputPath}, {report.summary.totalSize / (1024 * 1024)} MB, {report.summary.totalErrors} errors");
            if (exitWhenDone) EditorApplication.Exit(ok ? 0 : 1);
        }
    }
}
