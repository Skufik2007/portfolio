# Подготовка текстур: исходники CC0 (art/polyhaven/*.jpg, 1k) -> src/assets/textures/*.jpg (512 px).
# Запуск из корня проекта:  powershell -ExecutionPolicy Bypass -File tools/textures/build-textures.ps1
# Исходники скачиваются так (источник — Poly Haven, лицензия CC0):
#   https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/<id>/<id>_diff_1k.jpg
#   (у части текстур суффикс _diffuse_1k.jpg)
param(
  [int]$Size = 512,
  [int]$Quality = 88
)
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$src = Join-Path $root 'art/polyhaven'
$dst = Join-Path $root 'src/assets/textures'
New-Item -ItemType Directory -Force -Path $dst | Out-Null

$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$params = New-Object System.Drawing.Imaging.EncoderParameters 1
$params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$Quality)

Get-ChildItem -Path $src -Filter *.jpg | ForEach-Object {
  $img = [System.Drawing.Image]::FromFile($_.FullName)
  $bmp = New-Object System.Drawing.Bitmap $Size, $Size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  # WrapTileFlipXY убирает тёмную кайму по краям при масштабировании (текстура остаётся бесшовной)
  $attr = New-Object System.Drawing.Imaging.ImageAttributes
  $attr.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
  $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, $Size, $Size), 0, 0, $img.Width, $img.Height, [System.Drawing.GraphicsUnit]::Pixel, $attr)
  $out = Join-Path $dst $_.Name
  $bmp.Save($out, $codec, $params)
  $g.Dispose(); $bmp.Dispose(); $img.Dispose()
  Write-Output ("{0}: {1} KB" -f $_.Name, [math]::Round((Get-Item $out).Length / 1KB))
}
