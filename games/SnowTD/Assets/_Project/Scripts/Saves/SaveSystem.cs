using System;
using System.Globalization;
using System.IO;
using SnowTD.Core;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace SnowTD.Saves
{
    /// <summary>
    /// The one saved run. <see cref="RunSaver"/> writes it at dawn, the main menu and the defeat screen continue it,
    /// leaving a location with a victory removes it.
    /// </summary>
    public static class SaveSystem
    {
        public const string FileName = "run.save";

        static string _folder;

        /// <summary>Where the save lives: the player's data folder unless tests moved it.</summary>
        public static string Folder => _folder ?? Application.persistentDataPath;
        public static string FilePath => Path.Combine(Folder, FileName);
        /// <summary>Off in dev tools that drive the game themselves, so they never touch the player's run.</summary>
        public static bool Enabled { get; set; } = true;

        /// <summary>The run being loaded: the location scene takes it on its first frame.</summary>
        public static RunSave Pending { get; private set; }
        /// <summary>This location is about to be filled from a save: no arrival cargo, recruits or greetings.</summary>
        public static bool Restoring => Pending != null && Location.Active;
        /// <summary>What went wrong with loading, for the main menu to show once.</summary>
        public static string Problem { get; set; } = string.Empty;

        /// <summary>Tests: keep saves in another folder; null = the player's.</summary>
        public static void UseFolder(string folder) => _folder = folder;

        public static SaveReadResult Read() => SaveFile.Read(FilePath);

        /// <summary>Writes the run; false (with a log entry) when the disk refuses.</summary>
        public static bool Write(RunSave save)
        {
            if (!Enabled) return false;
            try { SaveFile.Write(FilePath, save); return true; }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                Debug.LogWarning($"[SaveSystem] not saved: {e.Message}");
                return false;
            }
        }

        public static void Delete()
        {
            if (!Enabled) return;
            try { SaveFile.Delete(FilePath); }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { Debug.LogWarning($"[SaveSystem] not deleted: {e.Message}"); }
        }

        /// <summary>Loads the saved morning; false when there is nothing usable.</summary>
        public static bool Continue()
        {
            var read = Read();
            if (read.Status != SaveStatus.Ok) return false;
            Continue(read.Save);
            return true;
        }

        public static void Continue(RunSave save)
        {
            Pending = save;
            Time.timeScale = 1f;
            SceneManager.LoadScene(save.scene);
        }

        public static void ClearPending() => Pending = null;

        /// <summary>"Лесной хутор · день 4 · сохранено 23.12 14:05"</summary>
        public static string Describe(RunSave save)
        {
            string when = DateTime.TryParse(save.savedAt, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var t)
                ? $" · сохранено {t.ToLocalTime().ToString("dd.MM HH:mm", CultureInfo.InvariantCulture)}" : string.Empty;
            return $"{save.location} · день {save.day}{when}";
        }
    }
}
