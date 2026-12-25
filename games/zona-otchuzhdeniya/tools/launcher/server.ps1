# Мёртвая полоса — запуск в браузере без установки программ.
# Маленький веб-сервер на встроенном в Windows PowerShell: раздаёт папку game\ по адресу
# http://127.0.0.1:47815/ и открывает игру в браузере по умолчанию.
# Сохранения пишутся в папку saves\ рядом с этим файлом (и копией в браузер), поэтому
# не пропадают при смене или очистке браузера. Там же — автоматические резервные копии
# (saves\backups) и удалённые сохранения (saves\deleted). API — как в tools/saves/savesApi.ts.
# Закройте окно, чтобы остановить сервер.
param(
  [int]$Port = 47815,
  [switch]$NoBrowser
)

$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'game'))
$savesDir = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'saves'))
$backupsDir = Join-Path $savesDir 'backups'
$deletedDir = Join-Path $savesDir 'deleted'
$url = "http://127.0.0.1:$Port/"
try { $Host.UI.RawUI.WindowTitle = 'Мёртвая полоса — не закрывайте, пока играете' } catch {}

$types = @{
  '.html' = 'text/html; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.json' = 'application/json'
  '.tmj'  = 'application/json'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
  '.txt'  = 'text/plain; charset=utf-8'
  '.ogg'  = 'audio/ogg'
  '.wav'  = 'audio/wav'
}
$statusText = @{ 200 = 'OK'; 400 = 'Bad Request'; 404 = 'Not Found'; 405 = 'Method Not Allowed'; 413 = 'Payload Too Large'; 500 = 'Internal Server Error' }

$nameRe = '^[A-Za-z0-9_-]{1,32}$'
$backupRe = '^[A-Za-z0-9_-]{1,80}\.json$'
$backupIntervalMin = 10
$maxBackups = 10
$maxBody = 8MB

if (-not (Test-Path -LiteralPath (Join-Path $root 'index.html'))) {
  Write-Host 'Не найдена папка game рядом с этим файлом. Распакуйте архив целиком и запустите снова.' -ForegroundColor Red
  Read-Host 'Нажмите Enter, чтобы закрыть'
  exit 1
}

try {
  $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
  $listener.Start()
} catch {
  # Порт занят — скорее всего, игра уже запущена в другом окне
  Write-Host 'Игра уже запущена — открываю её в браузере.'
  if (-not $NoBrowser) { Start-Process $url }
  Start-Sleep -Seconds 3
  exit 0
}

Write-Host ''
Write-Host '  МЁРТВАЯ ПОЛОСА' -ForegroundColor Yellow
Write-Host ''
Write-Host "  Игра открыта в браузере: $url"
Write-Host '  Если браузер не открылся — скопируйте этот адрес в адресную строку.'
Write-Host "  Сохранения: $savesDir"
Write-Host ''
Write-Host '  Не закрывайте это окно, пока играете. Чтобы выйти — закройте его.' -ForegroundColor Gray
Write-Host ''
if (-not $NoBrowser) { Start-Process $url }

$ascii = [System.Text.Encoding]::ASCII
$utf8 = New-Object System.Text.UTF8Encoding($false)
$epoch = [datetime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)

function Send([System.Net.Sockets.NetworkStream]$s, [int]$code, [string]$type, [byte[]]$body) {
  $head = "HTTP/1.1 $code $($statusText[$code])`r`nContent-Type: $type`r`nContent-Length: $($body.Length)`r`nCache-Control: no-cache`r`nConnection: close`r`n`r`n"
  $hb = $ascii.GetBytes($head)
  $s.Write($hb, 0, $hb.Length)
  if ($body.Length -gt 0) { $s.Write($body, 0, $body.Length) }
}

function SendJson([System.Net.Sockets.NetworkStream]$s, [int]$code, $obj) {
  $json = $obj | ConvertTo-Json -Compress -Depth 5
  Send $s $code 'application/json; charset=utf-8' ($utf8.GetBytes($json))
}

function Stamp { Get-Date -Format 'yyyy-MM-dd_HH-mm-ss-fff' }

function FileInfoJson($f, [string]$key) {
  $o = @{ mtime = [long](($f.LastWriteTimeUtc - $epoch).TotalMilliseconds); size = $f.Length }
  $o[$key] = if ($key -eq 'name') { $f.BaseName } else { $f.Name }
  $o
}

function SlotBackups([string]$name) {
  if (-not (Test-Path -LiteralPath $backupsDir)) { return @() }
  @(Get-ChildItem -LiteralPath $backupsDir -Filter "$($name)_*.json" -File | Where-Object { $_.Name -match $backupRe } | Sort-Object Name -Descending)
}

# Запрос целиком: заголовки до пустой строки, затем тело ровно Content-Length байт
function ReadRequest([System.Net.Sockets.NetworkStream]$s) {
  $ms = New-Object System.IO.MemoryStream
  $buf = New-Object byte[] 16384
  $headEnd = -1
  $text = ''
  while ($headEnd -lt 0) {
    $n = $s.Read($buf, 0, $buf.Length)
    if ($n -le 0) { return $null }
    $ms.Write($buf, 0, $n)
    $text = $ascii.GetString($ms.GetBuffer(), 0, [int]$ms.Length)
    $headEnd = $text.IndexOf("`r`n`r`n")
    if ($headEnd -lt 0 -and $ms.Length -gt 65536) { return $null }
  }
  $lines = $text.Substring(0, $headEnd) -split "`r`n"
  $len = 0
  foreach ($l in ($lines | Select-Object -Skip 1)) {
    if ($l -match '^Content-Length:\s*(\d+)') { $len = [long]$Matches[1] }
  }
  if ($len -gt $maxBody) { return @{ TooLarge = $true } }
  $body = New-Object byte[] $len
  $start = $headEnd + 4
  $have = [int]$ms.Length - $start
  if ($have -gt $len) { $have = [int]$len }
  if ($have -gt 0) { [Array]::Copy($ms.GetBuffer(), $start, $body, 0, $have) }
  while ($have -lt $len) {
    $n = $s.Read($body, $have, [int]($len - $have))
    if ($n -le 0) { return $null }
    $have += $n
  }
  $parts = "$($lines[0])" -split ' '
  if ($parts.Length -lt 2) { return $null }
  $target = $parts[1]
  $q = ''
  if ($target.Contains('?')) { $q = ($target -split '\?', 2)[1] }
  return @{ Method = $parts[0]; Path = [Uri]::UnescapeDataString(($target -split '\?')[0]); Query = $q; Body = $body }
}

function HandleSaves([System.Net.Sockets.NetworkStream]$s, $req) {
  $rest = $req.Path.Substring('/api/saves'.Length)
  $parts = @($rest -split '/' | Where-Object { $_ -ne '' })
  $m = $req.Method
  if ($parts.Count -eq 0) {
    if ($m -ne 'GET') { return SendJson $s 405 @{ ok = $false } }
    $files = @()
    if (Test-Path -LiteralPath $savesDir) {
      $files = @(Get-ChildItem -LiteralPath $savesDir -Filter '*.json' -File | Where-Object { $_.BaseName -match $nameRe } | ForEach-Object { FileInfoJson $_ 'name' })
    }
    # Последнее удаление каждого слота (дата файла в deleted = время удаления)
    $deleted = @{}
    if (Test-Path -LiteralPath $deletedDir) {
      foreach ($d in Get-ChildItem -LiteralPath $deletedDir -Filter '*.json' -File) {
        if ($d.Name -match '^(.+)_\d{4}-\d{2}-\d{2}_') {
          $dn = $Matches[1]
          if ($dn -notmatch $nameRe) { continue }
          $dt = [long](($d.LastWriteTimeUtc - $epoch).TotalMilliseconds)
          if (-not $deleted.ContainsKey($dn) -or $deleted[$dn] -lt $dt) { $deleted[$dn] = $dt }
        }
      }
    }
    $del = @($deleted.Keys | ForEach-Object { @{ name = $_; mtime = $deleted[$_] } })
    return SendJson $s 200 @{ ok = $true; dir = $savesDir; files = $files; deleted = $del }
  }
  $name = $parts[0]
  if ($name -notmatch $nameRe) { return SendJson $s 400 @{ ok = $false; error = 'bad name' } }
  $file = Join-Path $savesDir "$name.json"

  if ($parts.Count -eq 1) {
    if ($m -eq 'GET') {
      if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return SendJson $s 404 @{ ok = $false } }
      return Send $s 200 'application/json; charset=utf-8' ([IO.File]::ReadAllBytes($file))
    }
    if ($m -eq 'PUT') {
      $text = $utf8.GetString($req.Body)
      # Только сохранения этой игры
      if ($text -notmatch '"game"\s*:\s*"zona-otchuzhdeniya"') { return SendJson $s 400 @{ ok = $false; error = 'not a save' } }
      [void][IO.Directory]::CreateDirectory($savesDir)
      if (Test-Path -LiteralPath $file -PathType Leaf) {
        $last = SlotBackups $name | Select-Object -First 1
        $due = ($null -eq $last) -or (((Get-Date) - $last.LastWriteTime).TotalMinutes -ge $backupIntervalMin) -or ($req.Query -match '(^|&)backup=1')
        if ($due) {
          [void][IO.Directory]::CreateDirectory($backupsDir)
          [IO.File]::WriteAllBytes((Join-Path $backupsDir "$($name)_$(Stamp).json"), [IO.File]::ReadAllBytes($file))
          SlotBackups $name | Select-Object -Skip $maxBackups | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force }
        }
      }
      # Атомарная запись: временный файл, затем подмена
      $tmp = "$file.tmp"
      [IO.File]::WriteAllBytes($tmp, $req.Body)
      if (Test-Path -LiteralPath $file -PathType Leaf) { [IO.File]::Replace($tmp, $file, [NullString]::Value) } else { [IO.File]::Move($tmp, $file) }
      return SendJson $s 200 @{ ok = $true }
    }
    if ($m -eq 'DELETE') {
      # Не стираем: переносим в saves\deleted
      if (Test-Path -LiteralPath $file -PathType Leaf) {
        [void][IO.Directory]::CreateDirectory($deletedDir)
        $dest = Join-Path $deletedDir "$($name)_$(Stamp).json"
        [IO.File]::Move($file, $dest)
        [IO.File]::SetLastWriteTime($dest, (Get-Date))
      }
      return SendJson $s 200 @{ ok = $true }
    }
    return SendJson $s 405 @{ ok = $false }
  }

  if ($parts[1] -eq 'backups' -and $m -eq 'GET') {
    if ($parts.Count -eq 2) {
      $list = @(SlotBackups $name | ForEach-Object { FileInfoJson $_ 'file' })
      return SendJson $s 200 @{ ok = $true; backups = $list }
    }
    $bf = $parts[2]
    if ($parts.Count -eq 3 -and $bf -match $backupRe -and $bf.StartsWith("$($name)_")) {
      $p = Join-Path $backupsDir $bf
      if (Test-Path -LiteralPath $p -PathType Leaf) { return Send $s 200 'application/json; charset=utf-8' ([IO.File]::ReadAllBytes($p)) }
    }
  }
  return SendJson $s 404 @{ ok = $false }
}

while ($true) {
  $client = $listener.AcceptTcpClient()
  try {
    $client.ReceiveTimeout = 5000
    $stream = $client.GetStream()
    $req = ReadRequest $stream
    if ($null -eq $req) { continue }
    if ($req.TooLarge) {
      SendJson $stream 413 @{ ok = $false }
      continue
    }
    $path = $req.Path
    if ($path -eq '/api/saves' -or $path.StartsWith('/api/saves/')) {
      try { HandleSaves $stream $req } catch { SendJson $stream 500 @{ ok = $false; error = "$($_.Exception.Message)" } }
      continue
    }
    if ($req.Method -ne 'GET' -and $req.Method -ne 'HEAD') {
      Send $stream 405 'text/plain' ([byte[]]@())
      continue
    }
    if ($path -eq '/') { $path = '/index.html' }
    $file = [IO.Path]::GetFullPath((Join-Path $root $path.TrimStart('/')))
    # Никаких файлов за пределами папки игры
    if (-not $file.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
      Send $stream 404 'text/plain' ($ascii.GetBytes('Not found'))
      continue
    }
    $ext = [IO.Path]::GetExtension($file).ToLowerInvariant()
    $type = if ($types.ContainsKey($ext)) { $types[$ext] } else { 'application/octet-stream' }
    $body = if ($req.Method -eq 'HEAD') { [byte[]]@() } else { [IO.File]::ReadAllBytes($file) }
    Send $stream 200 $type $body
  } catch {
    # обрыв соединения браузером — не страшно
  } finally {
    $client.Close()
  }
}
