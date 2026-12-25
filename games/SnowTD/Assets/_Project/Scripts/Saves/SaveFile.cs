using System;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using UnityEngine;

namespace SnowTD.Saves
{
    public enum SaveStatus { None, Ok, Damaged, Incompatible }

    public readonly struct SaveReadResult
    {
        public readonly SaveStatus Status;
        public readonly RunSave Save;
        /// <summary>The newest file could not be used; this is the dawn before it.</summary>
        public readonly bool FromSpare;

        public SaveReadResult(SaveStatus status, RunSave save = null, bool fromSpare = false)
        {
            Status = status;
            Save = save;
            FromSpare = fromSpare;
        }
    }

    /// <summary>
    /// The save on disk. First line: magic, format version and SHA-256 of the rest; then JSON. Written to a temp file
    /// that replaces the old one, which stays as a spare, so a crash or a torn write never costs more than one dawn.
    /// Reading never throws: a file is usable, damaged or from another version.
    /// </summary>
    public static class SaveFile
    {
        const string Magic = "SnowTD-run";
        public const string SpareSuffix = ".bak";
        public const string TempSuffix = ".tmp";

        public static string Encode(RunSave save, int version = RunSave.Version)
        {
            string body = JsonUtility.ToJson(save);
            return $"{Magic} {version.ToString(CultureInfo.InvariantCulture)} {Hash(body)}\n{body}";
        }

        public static SaveReadResult Decode(string text)
        {
            int eol = text != null ? text.IndexOf('\n') : -1;
            if (eol < 0) return new SaveReadResult(SaveStatus.Damaged);
            var head = text.Substring(0, eol).Split(' ');
            if (head.Length != 3 || head[0] != Magic || !int.TryParse(head[1], NumberStyles.None, CultureInfo.InvariantCulture, out int version))
                return new SaveReadResult(SaveStatus.Damaged);
            if (version != RunSave.Version) return new SaveReadResult(SaveStatus.Incompatible);
            string body = text.Substring(eol + 1);
            if (Hash(body) != head[2]) return new SaveReadResult(SaveStatus.Damaged);
            try
            {
                var save = JsonUtility.FromJson<RunSave>(body);
                return save != null && save.IsUsable ? new SaveReadResult(SaveStatus.Ok, save) : new SaveReadResult(SaveStatus.Damaged);
            }
            catch (ArgumentException) { return new SaveReadResult(SaveStatus.Damaged); }
        }

        /// <summary>Writes the save; throws <see cref="IOException"/> or <see cref="UnauthorizedAccessException"/> when the disk refuses.</summary>
        public static void Write(string path, RunSave save)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string temp = path + TempSuffix;
            byte[] bytes = new UTF8Encoding(false).GetBytes(Encode(save));
            using (var stream = new FileStream(temp, FileMode.Create, FileAccess.Write))
            {
                stream.Write(bytes, 0, bytes.Length);
                stream.Flush(true);
            }
            if (!File.Exists(path)) File.Move(temp, path);
            else if (ReadOne(path).Status == SaveStatus.Ok) File.Replace(temp, path, path + SpareSuffix);
            else File.Replace(temp, path, null); // a bad file must not push out a good spare
        }

        /// <summary>The newest usable save: the file itself, otherwise the spare.</summary>
        public static SaveReadResult Read(string path)
        {
            var main = ReadOne(path);
            if (main.Status == SaveStatus.Ok) return main;
            var spare = ReadOne(path + SpareSuffix);
            if (spare.Status == SaveStatus.Ok) return new SaveReadResult(SaveStatus.Ok, spare.Save, fromSpare: true);
            return main.Status != SaveStatus.None ? main : spare;
        }

        public static void Delete(string path)
        {
            File.Delete(path);
            File.Delete(path + SpareSuffix);
            File.Delete(path + TempSuffix);
        }

        static SaveReadResult ReadOne(string path)
        {
            try
            {
                return File.Exists(path) ? Decode(File.ReadAllText(path, Encoding.UTF8)) : new SaveReadResult(SaveStatus.None);
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                Debug.LogWarning($"[SaveFile] {path}: {e.Message}");
                return new SaveReadResult(SaveStatus.Damaged);
            }
        }

        static string Hash(string body)
        {
            using var sha = SHA256.Create();
            var sb = new StringBuilder(64);
            foreach (byte b in sha.ComputeHash(Encoding.UTF8.GetBytes(body))) sb.Append(b.ToString("x2", CultureInfo.InvariantCulture));
            return sb.ToString();
        }
    }
}
