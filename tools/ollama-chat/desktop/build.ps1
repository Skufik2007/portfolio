# Builds OllamaChat.exe into ..\app and puts a shortcut on the desktop.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$Here = $PSScriptRoot
$Out = Join-Path (Split-Path $Here -Parent) 'app'

# --- icon: orange rounded square with a white asterisk, PNG-compressed ICO with several sizes ---
function New-IconPng([int]$s) {
    $bmp = New-Object System.Drawing.Bitmap $s, $s
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $r = [single]($s * 0.25)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc(0, 0, $r, $r, 180, 90)
    $path.AddArc($s - $r - 1, 0, $r, $r, 270, 90)
    $path.AddArc($s - $r - 1, $s - $r - 1, $r, $r, 0, 90)
    $path.AddArc(0, $s - $r - 1, $r, $r, 90, 90)
    $path.CloseFigure()
    $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(217, 119, 87))), $path)
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), ([single][Math]::Max(1.5, $s * 0.11))
    $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
    $c = $s / 2; $len = $s * 0.29
    foreach ($deg in 0, 45, 90, 135) {
        $a = $deg * [Math]::PI / 180
        $dx = [single]([Math]::Cos($a) * $len); $dy = [single]([Math]::Sin($a) * $len)
        $g.DrawLine($pen, [single]($c - $dx), [single]($c - $dy), [single]($c + $dx), [single]($c + $dy))
    }
    $g.Dispose()
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    , $ms.ToArray()
}

$sizes = 16, 24, 32, 48, 64, 128, 256
$pngs = foreach ($s in $sizes) { , (New-IconPng $s) }
$ico = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $ico
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
    $s = $sizes[$i]; $dim = if ($s -ge 256) { 0 } else { $s }
    $w.Write([byte]$dim); $w.Write([byte]$dim); $w.Write([byte]0); $w.Write([byte]0)
    $w.Write([uint16]1); $w.Write([uint16]32)
    $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$offset)
    $offset += $pngs[$i].Length
}
foreach ($p in $pngs) { $w.Write($p) }
$w.Flush()
[IO.File]::WriteAllBytes((Join-Path $Here 'app.ico'), $ico.ToArray())

# --- build ---
$running = Get-Process OllamaChat -ErrorAction SilentlyContinue
if ($running) { $running | Stop-Process -Force; $running | Wait-Process -Timeout 10 -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 500 }
# Empty the folder instead of deleting it: it may be open in Explorer
if (Test-Path $Out) { Get-ChildItem $Out | Remove-Item -Recurse -Force }
dotnet publish (Join-Path $Here 'OllamaChat.csproj') -c Release -r win-x64 --self-contained false `
    -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o $Out
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }

# --- desktop shortcut ---
$exe = Join-Path $Out 'OllamaChat.exe'
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Ollama Chat.lnk'
$sc = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$sc.TargetPath = $exe
$sc.WorkingDirectory = $Out
$sc.IconLocation = "$exe,0"
$sc.Description = 'Local chat with Ollama models'
$sc.Save()
Write-Host "Done: $exe"
Write-Host "Shortcut: $lnk"
