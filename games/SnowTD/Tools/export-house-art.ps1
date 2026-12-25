# Exports the hand-painted house art from Tools/ArtSource/wallstyles/mockup.html (rendered by headless Edge) into
# Assets/_Project/Art/Sprites/Terrain:
#   wall_wood / wall_brick / wall_metal  — connected wall sheets (1024 px, 16 neighbour-mask blocks of 4×4 cells);
#   wall_wood_ruin / wall_brick_ruin     — the same walls with snow lying on top, for roofless ruins;
#   tile_floor / tile_floor_ruin         — seamless 512-px plank floors (the ruin one with torn-out boards and snow).
# Run Tools/import-terrain-art.ps1 first (the ruin floor samples its snow sheet), then this, then the Unity setup.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$page = ([System.Uri](Join-Path $PSScriptRoot 'ArtSource\wallstyles\mockup.html')).AbsoluteUri
$terrain = Join-Path $root 'Assets\_Project\Art\Sprites\Terrain'
$edge = (Get-Command msedge -ErrorAction SilentlyContinue).Source
if (-not $edge) { $edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe' }
# Edge cannot write to a path with non-ASCII characters, so render into the temp folder and copy.
$tmp = Join-Path ([System.IO.Path]::GetTempPath()) 'snowtd-house-art'
New-Item -ItemType Directory -Force $tmp | Out-Null

function Render($query, $size, $name) {
    $shot = Join-Path $tmp "$name.png"
    Start-Process $edge -Wait -ArgumentList '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
        '--virtual-time-budget=60000', "--window-size=$size,$size", "--screenshot=$shot", "$page`?$query"
    Copy-Item $shot (Join-Path $terrain "$name.png") -Force
    Write-Output "$name.png"
}

Render 'sheet=clean_wood' 1024 'wall_wood'
Render 'sheet=clean_brick' 1024 'wall_brick'
Render 'sheet=clean_metal' 1024 'wall_metal'
Render 'sheet=winter_wood' 1024 'wall_wood_ruin'
Render 'sheet=winter_brick' 1024 'wall_brick_ruin'
Render 'floor=clean' 512 'tile_floor'
Render 'floor=ruin' 512 'tile_floor_ruin'
