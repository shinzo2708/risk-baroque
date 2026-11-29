# Arranca Risk Baroque en este PC: túnel de Cloudflare + servidor.
# Se ejecuta solo al iniciar sesión en Windows (acceso directo en la carpeta Inicio)
# y también se puede lanzar a mano: clic derecho → "Ejecutar con PowerShell".
#
# Con el túnel gratuito (trycloudflare) la dirección cambia en cada arranque:
# este script la pone en .env, la guarda en URL-ACTUAL.txt y avisa de que hay
# que actualizar el Redirect en el portal de Discord.

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force logs | Out-Null

$cloudflared = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'
$npm = 'C:\Program Files\nodejs\npm.cmd'

# 1) Parar copias anteriores (servidor en el puerto 3000 y túneles).
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force
$old = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($old) { Stop-Process -Id $old.OwningProcess -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1

# 2) Túnel nuevo y su dirección pública.
Remove-Item logs\tunnel.log, logs\tunnel.out.log -ErrorAction SilentlyContinue
Start-Process -FilePath $cloudflared -ArgumentList 'tunnel', '--no-autoupdate', '--url', 'http://localhost:3000' `
  -WindowStyle Hidden -RedirectStandardOutput logs\tunnel.out.log -RedirectStandardError logs\tunnel.log
$url = $null
for ($i = 0; $i -lt 120 -and -not $url; $i++) {
  Start-Sleep -Seconds 1
  $m = Select-String -Path logs\tunnel.log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($m) { $url = $m.Matches[0].Value }
}
if (-not $url) { throw 'El túnel no ha dado dirección en 2 minutos. Mira logs\tunnel.log (¿hay internet?).' }

# 3) PUBLIC_URL en .env (sin BOM, para que dotenv lo lea bien).
$envPath = Join-Path $PSScriptRoot '.env'
$text = [IO.File]::ReadAllText($envPath)
$text = [regex]::Replace($text, '(?m)^PUBLIC_URL=.*$', "PUBLIC_URL=$url")
[IO.File]::WriteAllText($envPath, $text, (New-Object Text.UTF8Encoding $false))

# 3b) IA local de la Mesa del Máster: si el .env pide Ollama y no está en marcha, se arranca.
if ((Get-Content (Join-Path $PSScriptRoot '.env') -ErrorAction SilentlyContinue) -match '^RB_AI_PROVIDER=ollama') {
  $ollama = Join-Path $env:LOCALAPPDATA 'ProgramsOllamaollama.exe'
  $up = $false
  try { Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 3 | Out-Null; $up = $true } catch {}
  if (-not $up -and (Test-Path $ollama)) {
    Start-Process -FilePath $ollama -ArgumentList 'serve' -WindowStyle Hidden
    Start-Sleep -Seconds 3
  }
}

# 4) Servidor.
Start-Process -FilePath $npm -ArgumentList 'start' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden `
  -RedirectStandardOutput logs\server.log -RedirectStandardError logs\server.err.log

# 4b) Página fija de GitHub Pages: publica la dirección del día en current.json
#     (solo si existe la copia de la rama gh-pages en .gh-pages).
$pagesDir = Join-Path $PSScriptRoot '.gh-pages'
if (Test-Path (Join-Path $pagesDir '.git')) {
  try {
    Copy-Item -Recurse -Force (Join-Path $PSScriptRoot 'pages\*') $pagesDir
    $json = '{"url":"' + $url + '","updated":"' + (Get-Date).ToUniversalTime().ToString('o') + '"}'
    [IO.File]::WriteAllText((Join-Path $pagesDir 'current.json'), $json, (New-Object Text.UTF8Encoding $false))
    git -C $pagesDir add -A | Out-Null
    git -C $pagesDir commit -q -m "Dirección del servidor: $url" | Out-Null
    git -C $pagesDir push -q origin gh-pages 2>&1 | Out-File -Append logs\pages.log
  } catch {
    "$(Get-Date -Format o) No se pudo publicar current.json: $_" | Out-File -Append logs\pages.log
  }
}

# 5) Guardar y enseñar la dirección.
$redirect = "$url/auth/discord/callback"
@"
Risk Baroque está en: $url
Arrancado: $(Get-Date -Format 'dd/MM/yyyy HH:mm')

Pon este Redirect en Discord (Developer Portal -> tu app -> OAuth2 -> Redirects):
$redirect
"@ | Set-Content -Path URL-ACTUAL.txt -Encoding utf8
Write-Host "Risk Baroque: $url"
Write-Host "Redirect de Discord: $redirect"
