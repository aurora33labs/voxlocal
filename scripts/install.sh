#!/usr/bin/env bash
# Instalador de VoxLocal para macOS y Linux.
#   curl -LsSf https://raw.githubusercontent.com/aurora33labs/voxlocal/main/scripts/install.sh | bash
# Opciones (variables de entorno): VOXLOCAL_DIR (carpeta destino), VOXLOCAL_REPO (URL git),
# VOXLOCAL_MODEL (rapido | preciso | ligero), VOXLOCAL_NO_START=1 (no abrir al terminar).
set -euo pipefail

REPO="${VOXLOCAL_REPO:-https://github.com/aurora33labs/voxlocal.git}"
DIR="${VOXLOCAL_DIR:-$HOME/VoxLocal}"
MODEL="${VOXLOCAL_MODEL:-}"

say() { printf '\n\033[1m→ %s\033[0m\n' "$*"; }

# Si se ejecuta desde dentro del repo, instala ahí mismo
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/../pyproject.toml" ] && grep -q 'name = "voxlocal"' "$SCRIPT_DIR/../pyproject.toml"; then
  DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
fi

if ! command -v uv >/dev/null 2>&1; then
  say "Instalando uv (gestor de Python)…"
  curl -LsSf https://astral.sh/uv/install.sh | sh
  export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
fi

if [ ! -f "$DIR/pyproject.toml" ]; then
  say "Descargando VoxLocal en $DIR…"
  if command -v git >/dev/null 2>&1; then
    git clone --depth 1 "$REPO" "$DIR"
  else
    mkdir -p "$DIR"
    curl -L "${REPO%.git}/archive/refs/heads/main.tar.gz" | tar -xz --strip-components=1 -C "$DIR"
  fi
fi
cd "$DIR"

say "Instalando dependencias (Python 3.12 incluido)…"
uv sync --no-dev

ARGS=()
[ -n "$MODEL" ] && ARGS=(--model "$MODEL")

say "Descargando el modelo de Whisper (solo la primera vez)…"
uv run voxlocal ${ARGS[@]+"${ARGS[@]}"} setup

say "Verificando…"
uv run voxlocal ${ARGS[@]+"${ARGS[@]}"} doctor || true

say "Creando acceso directo en el Escritorio…"
uv run voxlocal ${ARGS[@]+"${ARGS[@]}"} install-launcher

if [ -z "${VOXLOCAL_NO_START:-}" ]; then
  say "Abriendo VoxLocal en el navegador (Ctrl+C para cerrar)…"
  exec uv run voxlocal ${ARGS[@]+"${ARGS[@]}"} serve --open
fi
