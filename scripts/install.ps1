# Instalador de VoxLocal para Windows (PowerShell).
#   powershell -ExecutionPolicy Bypass -c "irm https://raw.githubusercontent.com/aurora33labs/voxlocal/main/scripts/install.ps1 | iex"
# Opciones (variables de entorno): VOXLOCAL_DIR, VOXLOCAL_REPO, VOXLOCAL_MODEL (rapido | preciso | ligero), VOXLOCAL_NO_START=1
$ErrorActionPreference = "Stop"

$Repo  = if ($env:VOXLOCAL_REPO) { $env:VOXLOCAL_REPO } else { "https://github.com/aurora33labs/voxlocal.git" }
$Dir   = if ($env:VOXLOCAL_DIR)  { $env:VOXLOCAL_DIR }  else { Join-Path $HOME "VoxLocal" }
$ModelArgs = @()
if ($env:VOXLOCAL_MODEL) { $ModelArgs = @("--model", $env:VOXLOCAL_MODEL) }

function Say($msg) { Write-Host "`n-> $msg" -ForegroundColor Cyan }

# Si se ejecuta desde dentro del repo, instala ahí mismo
if ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot "..\pyproject.toml"))) {
  $Dir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}

if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
  Say "Instalando uv (gestor de Python)..."
  powershell -ExecutionPolicy Bypass -c "irm https://astral.sh/uv/install.ps1 | iex"
  $env:Path = "$HOME\.local\bin;$env:Path"
}

if (-not (Test-Path (Join-Path $Dir "pyproject.toml"))) {
  Say "Descargando VoxLocal en $Dir..."
  if (Get-Command git -ErrorAction SilentlyContinue) {
    git clone --depth 1 $Repo $Dir
  } else {
    $zip = Join-Path $env:TEMP "voxlocal.zip"
    Invoke-WebRequest "$($Repo -replace '\.git$','')/archive/refs/heads/main.zip" -OutFile $zip
    $tmp = Join-Path $env:TEMP "voxlocal-src"
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
    Expand-Archive $zip $tmp
    Move-Item (Get-ChildItem $tmp | Select-Object -First 1).FullName $Dir
  }
}
Set-Location $Dir

Say "Instalando dependencias (Python 3.12 incluido)..."
uv sync --no-dev

Say "Descargando el modelo de Whisper (solo la primera vez)..."
uv run voxlocal @ModelArgs setup

Say "Verificando..."
uv run voxlocal @ModelArgs doctor

Say "Creando acceso directo en el Escritorio..."
uv run voxlocal @ModelArgs install-launcher

if (-not $env:VOXLOCAL_NO_START) {
  Say "Abriendo VoxLocal en el navegador (Ctrl+C para cerrar)..."
  uv run voxlocal @ModelArgs serve --open
}
