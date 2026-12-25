# Copies the zombie art SnowTD uses from the Zombieland RimWorld mod (Andreas Pardeike, MIT licence) into
# Assets/_Project/Art/Sprites/Zombieland with SnowTD names, and slices bodies, heads and wound stains out of the
# mod's PartsNew atlas. Run once per mod update:
#   powershell Tools/import-zombieland-art.ps1 -ModPath <extracted Zombieland folder>
# Facings: front = S, side = E (West mirrors it), back = N.
param([Parameter(Mandatory = $true)][string]$ModPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$tex = Join-Path $ModPath '1.6\Textures'
$root = Split-Path -Parent $PSScriptRoot
$dst = Join-Path $root 'Assets\_Project\Art\Sprites\Zombieland'
if (Test-Path $dst) { Get-ChildItem $dst -Filter *.png | Remove-Item }
New-Item -ItemType Directory -Force $dst | Out-Null
Copy-Item (Join-Path $ModPath 'LICENSE') (Join-Path $dst 'LICENSE.txt')

$facing = @{ front = 'S'; side = 'E'; back = 'N'; south = 'S'; east = 'E'; north = 'N' }

# --- bodies, heads and stains from the atlas ---
$json = Get-Content (Join-Path $tex 'PartsNew.json') -Raw | ConvertFrom-Json
$atlas = [System.Drawing.Bitmap]::FromFile((Join-Path $tex 'PartsNew.png'))
foreach ($r in $json.regions) {
    $x, $y, $w, $h = $r.rect
    $name = $null
    if ($r.name -match '^Zombie/Naked_(Thin|Male|Female|Fat|Hulk)_(front|side|back)$') {
        $name = "zl_body_$($Matches[1].ToLower())_$($facing[$Matches[2]])"
    } elseif ($r.name -match '^Zombie/(Male|Female)_(Average|Narrow)_(Normal|Pointy|Wide)_(front|side|back)$') {
        $name = "zl_head_$($Matches[1].ToLower())_$($Matches[2].ToLower())_$($Matches[3].ToLower())_$($facing[$Matches[4]])"
    } elseif ($r.name -match '^Stains/(\w+)$') {
        $name = "zl_stain_$($Matches[1].ToLower())"
    }
    if ($null -eq $name) { continue }
    if ($r.rotated) { $t = $w; $w = $h; $h = $t }
    $part = $atlas.Clone([System.Drawing.Rectangle]::new($x, $y, $w, $h), $atlas.PixelFormat)
    if ($r.rotated) { $part.RotateFlip('Rotate270FlipNone') }
    $part.Save((Join-Path $dst "$name.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    $part.Dispose()
}
$atlas.Dispose()

# --- gear and effects: source (relative to Textures) -> SnowTD name ---
function CopyArt([string]$src, [string]$name) { Copy-Item (Join-Path $tex $src) (Join-Path $dst "$name.png") }
foreach ($lvl in 0..4) {
    foreach ($f in 'south', 'east', 'north') {
        CopyArt "TankySuit\TankySuit${lvl}_$f.png" "zl_tanky_suit_${lvl}_$($facing[$f])"
        CopyArt "TankyHelmet\TankyHelmet${lvl}_$f.png" "zl_tanky_helmet_${lvl}_$($facing[$f])"
    }
    foreach ($f in 'south', 'east') { CopyArt "TankyShield\TankyShield${lvl}_$f.png" "zl_tanky_shield_${lvl}_$($facing[$f])" }
}
foreach ($f in 'south', 'east', 'north') {
    CopyArt "MinerHelmet\MinerHelmet0_$f.png" "zl_miner_helmet_$($facing[$f])"
    CopyArt "BombVest\BombVest_Hulk_$f.png" "zl_bomb_vest_$($facing[$f])"
    foreach ($b in 'Thin', 'Male', 'Female', 'Fat') { CopyArt "Electrifier\Glowing\Naked_${b}_$f.png" "zl_glow_$($b.ToLower())_$($facing[$f])" }
}
foreach ($i in 0..3) { CopyArt "Electrifier\Arc$i.png" "zl_arc_$i"; CopyArt "Electrifier\Absorb$i.png" "zl_absorb_$i" }
foreach ($s in 'Small', 'Medium', 'Large') { CopyArt "Bumps\Bump$s.png" "zl_bump_$($s.ToLower())" }
foreach ($p in 'back', 'middle', 'front') { CopyArt "Spitter\Spitter-$p.png" "zl_spitter_$p" }
foreach ($g in 'A', 'B', 'C') { CopyArt "StickyGoo\StickyGoo$g.png" "zl_sticky_goo_$($g.ToLower())" }
foreach ($i in 1..7) { CopyArt "Confused\Confused$i.png" "zl_confused_$i" }
CopyArt 'Spitter\ZombieBall.png' 'zl_spit_ball'
CopyArt 'Electrifier\Shine.png' 'zl_shine'
CopyArt 'ToxicAura.png' 'zl_toxic_aura'
CopyArt 'RageEye.png' 'zl_rage_eye'
CopyArt 'BombLight.png' 'zl_bomb_light'
CopyArt 'Blood.png' 'zl_blood'
CopyArt 'SkinColors.png' 'zl_skin_colors'

Write-Output "$((Get-ChildItem $dst -Filter *.png).Count) sprites -> $dst"
