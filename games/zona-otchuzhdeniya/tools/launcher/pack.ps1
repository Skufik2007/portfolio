# Собирает архив для запуска игры в браузере: release\Mertvaya-Polosa.zip
# (папка game\ со сборкой, «Запустить игру.bat», server.ps1, «Как запустить.txt»).
# Запуск: npm run pack   (сначала собирает игру, затем вызывает этот скрипт)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$dist = Join-Path $root 'dist'
if (-not (Test-Path -LiteralPath (Join-Path $dist 'index.html'))) { throw 'Нет сборки dist — выполните npm run build' }
$out = Join-Path $root 'release'
$stage = Join-Path $out 'Mertvaya-Polosa'
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $stage 'game') | Out-Null
Copy-Item -Path (Join-Path $dist '*') -Destination (Join-Path $stage 'game') -Recurse
foreach ($f in @('server.ps1', 'Запустить игру.bat', 'Как запустить.txt')) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f) -Destination $stage
}
$zip = Join-Path $out 'Mertvaya-Polosa.zip'
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
Compress-Archive -Path $stage -DestinationPath $zip
Write-Output ("Готово: {0} ({1} КБ)" -f $zip, [math]::Round((Get-Item -LiteralPath $zip).Length / 1KB))
