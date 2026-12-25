# Builds terrain and tree sprites from the free (CC0) sources in Tools/ArtSource/external:
#   ambientcg/*.jpg  — seamless photo textures from ambientCG (CC0), stored at 512 px;
#   kenney/*.png     — snowy trees from Kenney's Foliage Pack (CC0).
# Terrain: each texture is resampled seamlessly (ground: 512 px = 8×8 cells; 64 px per cell), colour-graded
# to sit with the flat-shaded pawns, and written to Assets/_Project/Art/Sprites/Terrain.
# Walls and floors (wall_*.png, tile_floor*.png) are NOT built here: they come from Tools/export-house-art.ps1 (hand-painted, see Tools/ArtSource/wallstyles/mockup.html).
# Trees: a dark outline is added to match the rest of the art; written to Assets/_Project/Art/Sprites/Trees.
# Unity slices terrain sheets into 64-px cells (ProjectSetup.ConfigureTerrainImports) for TextureTile.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;

public static class TerrainArt
{
    const int Cell = 64;
    static int Size = 256;

    // Seamless resample: draw the source 3×3 and keep the centre, so the edges blend with their wrap-around neighbours.
    static Bitmap Resample(string path)
    {
        using (var src = new Bitmap(path))
        using (var big = new Bitmap(Size * 3, Size * 3))
        {
            MendSeam(src, true);
            MendSeam(src, false);
            using (var g = Graphics.FromImage(big))
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                using (var wrap = new ImageAttributes())
                {
                    wrap.SetWrapMode(WrapMode.Tile);
                    for (int x = 0; x < 3; x++)
                    for (int y = 0; y < 3; y++)
                        g.DrawImage(src, new Rectangle(x * Size, y * Size, Size, Size), 0, 0, src.Width, src.Height, GraphicsUnit.Pixel, wrap);
                }
            }
            return big.Clone(new Rectangle(Size, Size, Size, Size), PixelFormat.Format32bppArgb);
        }
    }

    // The stored 512 px photos carry a light line one pixel wide along every edge (an earlier downscale left it), a grid
    // on the snow every 8 cells. The pixel columns (or rows) at the seam are shifted to the brightness their
    // neighbours on both sides lead to; the grain stays.
    static void MendSeam(Bitmap bmp, bool columns)
    {
        const int Band = 4, Around = 6;
        int across = columns ? bmp.Width : bmp.Height, along = columns ? bmp.Height : bmp.Width;
        Func<int, int, Color> get = (k, i) => { int a = (k + across) % across; return columns ? bmp.GetPixel(a, i) : bmp.GetPixel(i, a); };
        Func<int, double[]> mean = k =>
        {
            var sum = new double[3];
            for (int i = 0; i < along; i++) { var c = get(k, i); sum[0] += c.R; sum[1] += c.G; sum[2] += c.B; }
            for (int n = 0; n < 3; n++) sum[n] /= along;
            return sum;
        };
        double[] left = new double[3], right = new double[3];
        for (int k = 0; k < Around; k++)
        {
            double[] l = mean(-Band - 1 - k), r = mean(Band + k);
            for (int n = 0; n < 3; n++) { left[n] += l[n] / Around; right[n] += r[n] / Around; }
        }
        for (int k = -Band; k < Band; k++)
        {
            double t = (k + 0.5 + Band + Around * 0.5) / (2 * Band + Around);
            var now = mean(k);
            var shift = new double[3];
            for (int n = 0; n < 3; n++) shift[n] = left[n] + (right[n] - left[n]) * t - now[n];
            for (int i = 0; i < along; i++)
            {
                var c = get(k, i);
                double spread = (i % 8) / 8.0 - 0.4375; // rounding must not swallow the fraction of a level
                var mended = Color.FromArgb(c.A, Clamp(c.R + shift[0] + spread), Clamp(c.G + shift[1] + spread), Clamp(c.B + shift[2] + spread));
                int a = (k + across) % across;
                if (columns) bmp.SetPixel(a, i, mended); else bmp.SetPixel(i, a, mended);
            }
        }
    }

    static int Clamp(double v) { return v < 0 ? 0 : v > 255 ? 255 : (int)(v + 0.5); }

    static Color Grade(Color c, double bright, double contrast, double sat, double tr, double tg, double tb)
    {
        double r = c.R / 255.0, g = c.G / 255.0, b = c.B / 255.0;
        double l = 0.299 * r + 0.587 * g + 0.114 * b;
        r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
        r = (r - 0.5) * contrast + 0.5; g = (g - 0.5) * contrast + 0.5; b = (b - 0.5) * contrast + 0.5;
        return Color.FromArgb(c.A, Clamp(r * bright * tr * 255), Clamp(g * bright * tg * 255), Clamp(b * bright * tb * 255));
    }

    static Bitmap Graded(string src, double bright, double contrast, double sat, double tr, double tg, double tb)
    {
        var bmp = Resample(src);
        for (int x = 0; x < Size; x++)
        for (int y = 0; y < Size; y++)
            bmp.SetPixel(x, y, Grade(bmp.GetPixel(x, y), bright, contrast, sat, tr, tg, tb));
        return bmp;
    }

    public static void Ground(int size, string src, string dst, double bright, double contrast, double sat, double tr, double tg, double tb)
    {
        Size = size;
        using (var bmp = Graded(src, bright, contrast, sat, tr, tg, tb)) bmp.Save(dst, ImageFormat.Png);
    }

    // Tree: outline of the given width in a dark cold green, drawn under the original sprite.
    public static void Tree(string src, string dst, int width, double bright, double sat)
    {
        using (var img = (Bitmap)Image.FromFile(src))
        {
            int pad = width + 2, w = img.Width + pad * 2, h = img.Height + pad * 2;
            using (var outBmp = new Bitmap(w, h, PixelFormat.Format32bppArgb))
            {
                var outline = Color.FromArgb(255, 30, 40, 36);
                for (int x = 0; x < w; x++)
                for (int y = 0; y < h; y++)
                {
                    bool near = false;
                    for (int dx = -width; dx <= width && !near; dx++)
                    for (int dy = -width; dy <= width && !near; dy++)
                    {
                        if (dx * dx + dy * dy > width * width) continue;
                        int sx = x - pad + dx, sy = y - pad + dy;
                        if (sx >= 0 && sy >= 0 && sx < img.Width && sy < img.Height && img.GetPixel(sx, sy).A > 100) near = true;
                    }
                    if (near) outBmp.SetPixel(x, y, outline);
                }
                for (int x = 0; x < img.Width; x++)
                for (int y = 0; y < img.Height; y++)
                {
                    var c = img.GetPixel(x, y);
                    if (c.A == 0) continue;
                    // Snow caps and frost stay bright; only the foliage and bark are toned down.
                    double lum = (0.299 * c.R + 0.587 * c.G + 0.114 * c.B) / 255.0;
                    var gc = lum > 0.8 ? c : Grade(c, bright, 1.0, sat, 1.0, 1.0, 1.0);
                    var o = outBmp.GetPixel(x + pad, y + pad);
                    double a = c.A / 255.0;
                    outBmp.SetPixel(x + pad, y + pad, Color.FromArgb(Math.Max(c.A, o.A), Clamp(o.R + (gc.R - o.R) * a), Clamp(o.G + (gc.G - o.G) * a), Clamp(o.B + (gc.B - o.B) * a)));
                }
                outBmp.Save(dst, ImageFormat.Png);
            }
        }
    }
}
'@

$root = Split-Path -Parent $PSScriptRoot
$ext = Join-Path $PSScriptRoot 'ArtSource\external'
$terrain = Join-Path $root 'Assets\_Project\Art\Sprites\Terrain'
$trees = Join-Path $root 'Assets\_Project\Art\Sprites\Trees'
New-Item -ItemType Directory -Force $terrain, $trees | Out-Null

# name, source, brightness, contrast, saturation, tint r/g/b
$ground = @(
    @('tile_snow',      'Snow004',   1.04, 0.75, 0.60, 0.98, 1.00, 1.02),
    @('tile_snow_deep', 'Snow010A',  0.97, 0.90, 0.60, 0.97, 1.00, 1.03),
    @('tile_path',      'Snow011',   1.16, 0.32, 0.45, 0.99, 0.99, 1.00),
    @('tile_dirt',      'Ground103', 0.82, 0.95, 0.70, 1.00, 0.98, 0.98),
    @('tile_ice',       'Ice003',    1.55, 0.55, 0.45, 0.94, 1.00, 1.08)
)
foreach ($t in $ground) {
    [TerrainArt]::Ground(512, (Join-Path $ext "ambientcg\$($t[1]).jpg"), (Join-Path $terrain "$($t[0]).png"), $t[2], $t[3], $t[4], $t[5], $t[6], $t[7])
    Write-Output "$($t[0]).png"
}

# Kenney foliage number -> tree sprite
$treeMap = @(@('027', 'tree_pine_small', 0.72, 0.55), @('028', 'tree_pine_a', 0.72, 0.55), @('029', 'tree_pine_b', 0.66, 0.5),
    @('031', 'tree_frost_a', 0.98, 0.9), @('032', 'tree_frost_b', 0.98, 0.9), @('034', 'tree_bare', 0.85, 0.8))
foreach ($t in $treeMap) {
    [TerrainArt]::Tree((Join-Path $ext "kenney\foliagePack_$($t[0]).png"), (Join-Path $trees "$($t[1]).png"), 3, $t[2], $t[3])
    Write-Output "$($t[1]).png"
}

