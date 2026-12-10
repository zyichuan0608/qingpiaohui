$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$webRoot = Join-Path $root 'web'
$ocrScript = Join-Path $PSScriptRoot 'ocr.ps1'
if (-not (Test-Path (Join-Path $webRoot 'index.html'))) {
  Write-Host '未找到 web\index.html，请确认已将整个压缩包完整解压后再双击启动。' -ForegroundColor Red
  exit 1
}

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
$url = "http://127.0.0.1:$port/"

Write-Host "轻票汇 V1.1 本地离线服务（含离线OCR识图）已启动 -> $url" -ForegroundColor Green
Write-Host "100% 本机离线运行，发票绝不上传云端。使用期间请保持本窗口开启。"
Start-Process $url

$mime = @{
  '.html' = 'text/html; charset=utf-8'
  '.js' = 'application/javascript; charset=utf-8'
  '.mjs' = 'application/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json; charset=utf-8'
  '.svg' = 'image/svg+xml'
  '.png' = 'image/png'
  '.jpg' = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.webp' = 'image/webp'
  '.bmp' = 'image/bmp'
  '.wasm' = 'application/wasm'
}

function Escape-JsonStr([string]$s) {
  if ([string]::IsNullOrEmpty($s)) { return '' }
  return $s.Replace('\', '\\').Replace('"', '\"').Replace("`r", '\r').Replace("`n", '\n').Replace("`t", '\t')
}

try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
    try {
      $client.ReceiveTimeout = 15000
      $stream = $client.GetStream()
      $ms = New-Object System.IO.MemoryStream
      $chunk = New-Object byte[] 16384
      $hdrEnd = -1
      while ($ms.Length -lt 65536) {
        $n = $stream.Read($chunk, 0, $chunk.Length)
        if ($n -le 0) { break }
        $ms.Write($chunk, 0, $n)
        $arr = $ms.GetBuffer()
        for ($i = 0; $i -le $ms.Length - 4; $i++) {
          if ($arr[$i] -eq 13 -and $arr[$i+1] -eq 10 -and $arr[$i+2] -eq 13 -and $arr[$i+3] -eq 10) {
            $hdrEnd = $i; break
          }
        }
        if ($hdrEnd -ge 0) { break }
      }
      if ($hdrEnd -ge 0) {
        $hdrText = [System.Text.Encoding]::ASCII.GetString($ms.GetBuffer(), 0, $hdrEnd)
        $hdrLines = $hdrText -split "`r`n"
        $parts = $hdrLines[0].Trim() -split ' '
        $method = if ($parts.Length -ge 1) { $parts[0].ToUpperInvariant() } else { 'GET' }
        $rawPath = if ($parts.Length -ge 2) { ($parts[1] -split '\?')[0] } else { '/' }
        $decodedPath = [System.Uri]::UnescapeDataString($rawPath)

        $contentLength = 0
        foreach ($line in $hdrLines[1..($hdrLines.Length - 1)]) {
          if ($line -match '^Content-Length:\s*(\d+)') { $contentLength = [int]$matches[1] }
        }

        if ($decodedPath -eq '/__health') {
          $okBody = [System.Text.Encoding]::UTF8.GetBytes('{"ok":true,"ocr":true}')
          $hdr = [System.Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($okBody.Length)`r`nConnection: close`r`n`r`n")
          $stream.Write($hdr, 0, $hdr.Length); $stream.Write($okBody, 0, $okBody.Length)
        } elseif ($decodedPath -eq '/__ocr' -and $method -eq 'POST') {
          $bodyStart = $hdrEnd + 4
          $already = [int]$ms.Length - $bodyStart
          $bodyBytes = New-Object byte[] $contentLength
          if ($already -gt 0 -and $contentLength -gt 0) {
            [System.Buffer]::BlockCopy($ms.GetBuffer(), $bodyStart, $bodyBytes, 0, [Math]::Min($already, $contentLength))
          }
          $off = [Math]::Min($already, $contentLength)
          while ($off -lt $contentLength) {
            $n = $stream.Read($bodyBytes, $off, $contentLength - $off)
            if ($n -le 0) { break }
            $off += $n
          }
          $tmpImg = Join-Path ([System.IO.Path]::GetTempPath()) ("invoice_kit_ocr_" + [System.Guid]::NewGuid().ToString('N') + '.png')
          try {
            [System.IO.File]::WriteAllBytes($tmpImg, $bodyBytes)
            $ocrOut = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $ocrScript $tmpImg) -join "`n"
            $json = '{"ok":true,"text":"' + (Escape-JsonStr $ocrOut.Trim()) + '"}'
          } catch {
            $json = '{"ok":false,"error":"' + (Escape-JsonStr $_.Exception.Message) + '"}'
          } finally {
            Remove-Item $tmpImg -Force -ErrorAction SilentlyContinue
          }
          $respBytes = [System.Text.Encoding]::UTF8.GetBytes($json)
          $hdr = [System.Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($respBytes.Length)`r`nConnection: close`r`n`r`n")
          $stream.Write($hdr, 0, $hdr.Length); $stream.Write($respBytes, 0, $respBytes.Length)
        } else {
          $rel = $decodedPath.TrimStart('/')
          if ([string]::IsNullOrEmpty($rel)) { $rel = 'index.html' }
          $file = [System.IO.Path]::GetFullPath((Join-Path $webRoot ($rel -replace '/', '\')))
          if (-not $file.StartsWith($webRoot, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $file -PathType Leaf)) {
            $file = Join-Path $webRoot 'index.html'
          }
          $ext = [System.IO.Path]::GetExtension($file).ToLowerInvariant()
          $ct = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
          $body = [System.IO.File]::ReadAllBytes($file)
          $hdr = [System.Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: $ct`r`nContent-Length: $($body.Length)`r`nCache-Control: no-cache`r`nConnection: close`r`n`r`n")
          $stream.Write($hdr, 0, $hdr.Length); $stream.Write($body, 0, $body.Length)
        }
      }
      $ms.Dispose()
    } catch {
    } finally {
      $client.Close()
    }
  }
} finally {
  $listener.Stop()
}
