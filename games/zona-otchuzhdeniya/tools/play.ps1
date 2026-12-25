# Мёртвая полоса — запуск из папки проекта (для себя): стабильная сборка + браузер.
#
# Игра собирается в папку .play\ и открывается по адресу http://127.0.0.1:4173/ (vite preview).
# Это отдельно от сервера разработки (npm run dev, порт 5173): правки в коде не перезагружают
# и не роняют игру посреди рейда. Если код изменился с прошлого запуска — сборка обновляется сама.
# Сохранения — в папке saves\ проекта. Запуск: двойной щелчок по «Запустить игру.bat» в корне.
param([switch]$NoBrowser)

$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$port = 4173
$url = "http://127.0.0.1:$port/"
$out = Join-Path $root '.play'
$stamp = Join-Path $out '.stamp'
try { $Host.UI.RawUI.WindowTitle = 'Мёртвая полоса — не закрывайте, пока играете' } catch {}

function Fail([string]$msg) {
  Write-Host ''
  Write-Host $msg -ForegroundColor Red
  Read-Host 'Нажмите Enter, чтобы закрыть'
  exit 1
}

# Самый свежий исходник игры — чтобы понять, устарела ли сборка
function SourcesTime {
  $items = @('src', 'maps', 'index.html', 'vite.config.ts', 'package.json', 'tools\saves') | ForEach-Object { Join-Path $root $_ } | Where-Object { Test-Path -LiteralPath $_ }
  $newest = Get-ChildItem -LiteralPath $items -Recurse -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
  if ($newest) { $newest.LastWriteTimeUtc } else { [datetime]::MinValue }
}
function BuildTime {
  if (Test-Path -LiteralPath $stamp) { (Get-Item -LiteralPath $stamp).LastWriteTimeUtc } else { [datetime]::MinValue }
}

# Игра уже запущена (окно открыто) — просто открыть её в браузере
$running = $false
try {
  $c = New-Object System.Net.Sockets.TcpClient
  $c.Connect('127.0.0.1', $port)
  $c.Close()
  $running = $true
} catch {}
if ($running) {
  Write-Host 'Игра уже запущена — открываю её в браузере.'
  if ((SourcesTime) -gt (BuildTime)) {
    Write-Host 'Есть новая версия: закройте чёрное окно игры и запустите «Запустить игру.bat» снова.' -ForegroundColor Yellow
    Start-Sleep -Seconds 4
  }
  if (-not $NoBrowser) { Start-Process $url }
  Start-Sleep -Seconds 2
  exit 0
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Fail 'Не найден Node.js. Установите его с https://nodejs.org (версия LTS) и запустите снова.'
}
if (-not (Test-Path -LiteralPath (Join-Path $root 'node_modules'))) {
  Write-Host 'Первый запуск: устанавливаю зависимости (1–2 минуты)...'
  & npm.cmd install
  if ($LASTEXITCODE -ne 0) { Fail 'Не удалось установить зависимости.' }
}

# Сборка (только если код изменился)
$hasBuild = Test-Path -LiteralPath (Join-Path $out 'index.html')
if (-not $hasBuild -or (SourcesTime) -gt (BuildTime)) {
  Write-Host 'Собираю свежую версию игры (несколько секунд)...'
  $started = Get-Date
  # Во временную папку: неудачная сборка не должна стереть рабочую
  $next = Join-Path $root '.play-next'
  & npx.cmd vite build --outDir $next --emptyOutDir --logLevel warn
  if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath (Join-Path $next 'index.html'))) {
    if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Recurse -Force }
    Move-Item -LiteralPath $next -Destination $out
    New-Item -ItemType File -Force -Path $stamp | Out-Null
    (Get-Item -LiteralPath $stamp).LastWriteTime = $started
  } elseif ($hasBuild) {
    Write-Host 'Новая версия не собралась — запускаю предыдущую.' -ForegroundColor Yellow
  } else {
    Fail 'Не удалось собрать игру. Пришлите текст ошибки выше.'
  }
}

Write-Host ''
Write-Host '  МЁРТВАЯ ПОЛОСА' -ForegroundColor Yellow
Write-Host ''
Write-Host "  Игра открыта в браузере: $url"
Write-Host '  Если браузер не открылся — скопируйте этот адрес в адресную строку.'
Write-Host "  Сохранения: $(Join-Path $root 'saves')"
Write-Host ''
Write-Host '  Не закрывайте это окно, пока играете. Чтобы выйти — закройте его.' -ForegroundColor Gray
Write-Host ''
$serveArgs = @('vite', 'preview', '--outDir', $out, '--port', "$port", '--strictPort', '--host', '127.0.0.1')
if (-not $NoBrowser) { $serveArgs += '--open' }
& npx.cmd @serveArgs
# Сюда попадаем, только если сервер остановился сам — не закрываем окно молча
Fail "Сервер игры остановился (код $LASTEXITCODE). Пришлите текст выше, если это ошибка."
