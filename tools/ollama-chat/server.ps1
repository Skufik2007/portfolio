# Local web server for Ollama Chat: serves index.html and proxies /api/* to Ollama.
param([int]$Port = 8765, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$Ollama = 'http://127.0.0.1:11434'
$Root = $PSScriptRoot

function Test-Ollama {
    try { Invoke-WebRequest "$Ollama/api/version" -UseBasicParsing -TimeoutSec 2 | Out-Null; $true } catch { $false }
}

if (-not (Test-Ollama)) {
    $exe = (Get-Command ollama -ErrorAction SilentlyContinue).Source
    if (-not $exe) {
        $p = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
        if (Test-Path $p) { $exe = $p }
    }
    if ($exe) {
        Write-Host 'Starting Ollama...'
        Start-Process $exe -ArgumentList 'serve' -WindowStyle Hidden
        for ($i = 0; $i -lt 30 -and -not (Test-Ollama); $i++) { Start-Sleep -Milliseconds 500 }
    } else {
        Write-Host 'Ollama is not installed. Download it from https://ollama.com/download' -ForegroundColor Yellow
    }
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Ollama Chat is running at http://localhost:$Port/"
Write-Host 'Close this window to stop the server.'
if (-not $NoBrowser) { Start-Process "http://localhost:$Port/" }

function Copy-Stream($in, $out) {
    $buf = New-Object byte[] 16384
    while (($n = $in.Read($buf, 0, $buf.Length)) -gt 0) {
        $out.Write($buf, 0, $n)
        $out.Flush()
    }
}

function Send-Bytes($rs, [int]$status, [string]$type, [byte[]]$bytes) {
    $rs.StatusCode = $status
    $rs.ContentType = $type
    $rs.ContentLength64 = $bytes.Length
    $rs.OutputStream.Write($bytes, 0, $bytes.Length)
}

while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $rq = $ctx.Request
    $rs = $ctx.Response
    try {
        $path = $rq.Url.AbsolutePath
        if ($path.StartsWith('/api/')) {
            $up = [System.Net.HttpWebRequest]::Create($Ollama + $rq.Url.PathAndQuery)
            $up.Method = $rq.HttpMethod
            $up.Proxy = $null  # skip system proxy auto-detection, it adds seconds of latency
            $up.Timeout = [System.Threading.Timeout]::Infinite
            $up.ReadWriteTimeout = [System.Threading.Timeout]::Infinite
            if ($rq.HasEntityBody) {
                $up.ContentType = 'application/json'
                $s = $up.GetRequestStream()
                $rq.InputStream.CopyTo($s)
                $s.Close()
            }
            try {
                $resp = $up.GetResponse()
            } catch {
                # Ollama answered with an error status (e.g. 404 model not found): relay it as is
                $e = $_.Exception
                while ($e -and -not ($e -is [System.Net.WebException])) { $e = $e.InnerException }
                if (-not $e -or -not $e.Response) { throw }
                $resp = $e.Response
            }
            $rs.StatusCode = [int]$resp.StatusCode
            $rs.ContentType = $resp.ContentType
            $rs.SendChunked = $true
            $src = $resp.GetResponseStream()
            try { Copy-Stream $src $rs.OutputStream } finally { $src.Close(); $resp.Close() }
        } elseif ($path -eq '/' -or $path -eq '/index.html') {
            Send-Bytes $rs 200 'text/html; charset=utf-8' ([IO.File]::ReadAllBytes((Join-Path $Root 'index.html')))
        } else {
            Send-Bytes $rs 404 'text/plain' ([Text.Encoding]::UTF8.GetBytes('Not found'))
        }
    } catch {
        # Ollama unreachable, or the browser aborted the stream (Stop button)
        try { Send-Bytes $rs 502 'application/json' ([Text.Encoding]::UTF8.GetBytes('{"error":"ollama_unreachable"}')) } catch {}
    } finally {
        try { $rs.Close() } catch {}
    }
}
