param([string[]]$Names)
# Renders _img/<name>.html to kwork-images/parser-<name>.png at 3000x2000 and converts to JPG.
Add-Type -AssemblyName System.Drawing
$edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$dir = $PSScriptRoot
$out = Join-Path (Split-Path (Split-Path $dir)) "kwork-images"
$codec = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq 'image/jpeg'
$ep = New-Object Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), ([long]90)
foreach ($n in $Names) {
  $png = Join-Path $dir "$n.png"
  $prof = Join-Path $env:TEMP ("edge-s-" + [guid]::NewGuid().ToString("N"))
  $url = "file:///" + ((Join-Path $dir "$n.html") -replace '\\','/')
  $p = Start-Process -FilePath $edge -ArgumentList @("--headless=new","--disable-gpu","--hide-scrollbars","--force-device-scale-factor=2","--window-size=1500,1000","--virtual-time-budget=8000","--user-data-dir=$prof","--screenshot=$png",$url) -PassThru -WindowStyle Hidden
  $p.WaitForExit(90000) | Out-Null
  Remove-Item $prof -Recurse -Force -ErrorAction SilentlyContinue
  $img = [Drawing.Image]::FromFile($png)
  $img.Save((Join-Path $out "parser-$n.jpg"), $codec, $ep)
  "{0}: {1}x{2}" -f $n, $img.Width, $img.Height
  $img.Dispose()
}
