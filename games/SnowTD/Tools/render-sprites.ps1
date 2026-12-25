# Renders Tools/ArtSource/**/*.svg to PNG sprites in Assets/_Project/Art/Sprites (sub-folders are mirrored)
# using headless Microsoft Edge. The SVG width/height attributes set the output pixel size.
# Re-run after editing any SVG (and after `node Tools/pawn-art.mjs` for pawn layers).
# -Only <sub-folder> renders just that ArtSource folder, e.g. -Only fx
# -Name <drawings> renders just these files, e.g. -Name campfire,fx_soft
param(
    [string]$Edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    [string]$Only = '',
    [string[]]$Name = @()
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $PSScriptRoot 'ArtSource'
$dst = Join-Path $root 'Assets\_Project\Art\Sprites'

$from = if ($Only) { Join-Path $src $Only } else { $src }
foreach ($svg in Get-ChildItem $from -Filter *.svg -Recurse) {
    if ($Name -and $Name -notcontains $svg.BaseName) { continue }
    $relDir = $svg.DirectoryName.Substring($src.Length).TrimStart('\')
    $outDir = if ($relDir) { Join-Path $dst ((Get-Culture).TextInfo.ToTitleCase($relDir)) } else { $dst }
    New-Item -ItemType Directory -Force $outDir | Out-Null

    $xml = [xml](Get-Content $svg.FullName -Raw)
    $w = [int]$xml.svg.width; $h = [int]$xml.svg.height
    $out = Join-Path $outDir ($svg.BaseName + '.png')
    $url = 'file:///' + ($svg.FullName -replace '\\', '/')
    Remove-Item $out -ErrorAction SilentlyContinue
    $edgeArgs = @('--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000',
        "--window-size=$w,$h", "`"--screenshot=$out`"", "`"$url`"")
    Start-Process -FilePath $Edge -ArgumentList $edgeArgs -Wait -WindowStyle Hidden -RedirectStandardError "$env:TEMP\snowtd-edge.log"
    if (-not (Test-Path $out)) { throw "Render failed: $($svg.Name)" }
    Write-Output "$($svg.BaseName).png ${w}x${h}"
}
