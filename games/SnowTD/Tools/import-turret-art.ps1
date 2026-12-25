# Copies turret artwork from the Fortifications - Industrial RimWorld mod (AobaKuma) into
# Assets/_Project/Art/Sprites/Turrets, adapted to SnowTD: transparent margins are trimmed symmetrically
# (so the rotation centre stays the texture centre) and the image is resampled to 64 px per world unit.
# PLACEHOLDER ART: the mod ships without a licence — replace before any public release.
param(
    [string]$ModRoot = 'D:\RimWorld\Mods\Fortifications - Industrial\Textures'
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$dst = Join-Path (Split-Path -Parent $PSScriptRoot) 'Assets\_Project\Art\Sprites\Turrets'
New-Item -ItemType Directory -Force $dst | Out-Null
$ppu = 64

# source, output name, world size of the FULL source texture (RimWorld drawSize × SnowTD scale)
$items = @(
    @('ATGun\FT_AntiTankGun_Base_south.png', 'turret_at_base', 2.3),
    @('ATGun\FT_ATGun.png', 'turret_at_gun', 2.8),
    @('ATGun\FT_AntiTankGun.png', 'turret_at_icon', 1.5),
    @('FT_MortarBase.png', 'turret_mortar_base', 1.3),
    @('FT_MortarGun.png', 'turret_mortar_gun', 1.3),
    @('FT_Mortar_Icon.png', 'turret_mortar_icon', 1.5)
)

foreach ($it in $items) {
    $src = [System.Drawing.Bitmap]::FromFile((Join-Path $ModRoot $it[0]))
    $w = $src.Width; $h = $src.Height
    # Largest distance of any opaque pixel from the centre, per axis.
    $rx = 0; $ry = 0
    for ($y = 0; $y -lt $h; $y += 1) {
        for ($x = 0; $x -lt $w; $x += 1) {
            if ($src.GetPixel($x, $y).A -gt 8) {
                $dx = [Math]::Abs($x + 0.5 - $w / 2); $dy = [Math]::Abs($y + 0.5 - $h / 2)
                if ($dx -gt $rx) { $rx = $dx }; if ($dy -gt $ry) { $ry = $dy }
            }
        }
    }
    $cw = [Math]::Min($w, [int][Math]::Ceiling($rx * 2) + 4); $ch = [Math]::Min($h, [int][Math]::Ceiling($ry * 2) + 4)
    $scale = $it[2] * $ppu / $w
    $ow = [Math]::Max(2, [int][Math]::Round($cw * $scale)); $oh = [Math]::Max(2, [int][Math]::Round($ch * $scale))
    $out = New-Object System.Drawing.Bitmap $ow, $oh, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($out)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
    $srcRect = New-Object System.Drawing.RectangleF (($w - $cw) / 2), (($h - $ch) / 2), $cw, $ch
    $g.DrawImage($src, (New-Object System.Drawing.RectangleF 0, 0, $ow, $oh), $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
    $g.Dispose(); $src.Dispose()
    $path = Join-Path $dst ($it[1] + '.png')
    $out.Save($path, [System.Drawing.Imaging.ImageFormat]::Png); $out.Dispose()
    Write-Output "$($it[1]).png ${ow}x${oh}"
}
