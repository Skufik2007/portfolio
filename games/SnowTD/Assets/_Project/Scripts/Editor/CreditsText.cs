using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace SnowTD.EditorTools
{
    /// <summary>The credits file that goes with a players' build, put together from the notes kept next to the assets.</summary>
    public static class CreditsText
    {
        const string Root = "Assets/_Project/";

        public static string Compose()
        {
            var t = new StringBuilder();
            t.AppendLine("SnowTD: авторы и лицензии использованных материалов").AppendLine();

            t.AppendLine("== Zombieland (спрайты зомби) ==");
            t.AppendLine("Мод для RimWorld, автор Andreas Pardeike, https://github.com/pardeike/Zombieland").AppendLine();
            t.AppendLine(File.ReadAllText(Root + "Art/Sprites/Zombieland/LICENSE.txt").Trim()).AppendLine();

            t.AppendLine("== Blood Animations (логика брызг крови) ==");
            t.AppendLine(File.ReadAllText(Root + "Scripts/Combat/Fx/LICENSE-BloodAnimations.txt").Trim()).AppendLine();

            t.AppendLine("== TMC Weapon Pack - Continued (модели оружия) ==");
            t.AppendLine("Мод для RimWorld, авторы Rick и TMC. Используется часть моделей по договорённости с авторами.").AppendLine();

            t.AppendLine("== Земля и деревья (CC0 1.0) ==");
            t.AppendLine("ambientCG, https://ambientcg.com");
            t.AppendLine("Kenney, Foliage Pack, https://kenney.nl/assets/foliage-pack").AppendLine();

            t.AppendLine("== Звуки и музыка (CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/) ==");
            foreach (string source in Sounds()) t.AppendLine(source);
            return t.ToString().Replace("\r\n", "\n").Replace("\n", "\r\n");
        }

        /// <summary>"Name, page" of every sound source, each once, from the table in Audio/CREDITS.md.</summary>
        public static IEnumerable<string> Sounds() =>
            File.ReadAllLines(Root + "Audio/CREDITS.md")
                .Select(l => l.Split('|'))
                .Where(c => c.Length > 4 && c[3].Trim().StartsWith("http"))
                .Select(c => $"{c[2].Trim()}, {c[3].Trim()}")
                .Distinct()
                .OrderBy(s => s, System.StringComparer.Ordinal);
    }
}
