# Instalación de VoxLocal (guía para agentes y personas)

Este documento está escrito para que un agente de IA (Claude Code, Claude Desktop, Cowork…) lo siga **al pie de la letra** y deje la app instalada y abierta. Cada paso tiene un comando de verificación. Si un paso falla, consulta [Problemas comunes](#problemas-comunes) antes de improvisar.

Resultado esperado: carpeta `~/VoxLocal` (o la que elija el usuario), modelo descargado, acceso directo **VoxLocal** en el Escritorio y la app abierta en `http://localhost:8765`.

Requisitos: macOS 12+ (Apple Silicon o Intel), Windows 10/11 o Linux x86_64/arm64; ~4 GB libres; conexión a internet solo durante la instalación.

> **Nota para el agente:** no pidas al usuario que instale Python, ffmpeg ni Homebrew: `uv` instala Python 3.12 por su cuenta y ffmpeg viene incluido (paquete `imageio-ffmpeg`). Ejecuta los comandos tú mismo; solo detente si un comando requiere una contraseña o aprobación del sistema.

---

## Opción rápida (un comando)

macOS / Linux:

```bash
curl -LsSf https://raw.githubusercontent.com/aurora33labs/voxlocal/main/scripts/install.sh | bash
```

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -c "irm https://raw.githubusercontent.com/aurora33labs/voxlocal/main/scripts/install.ps1 | iex"
```

El script hace exactamente los pasos 1–6 de abajo. Si ya clonaste el repo, ejecuta `bash scripts/install.sh` (o `.\scripts\install.ps1`) desde dentro.

---

## Paso a paso

### 1. Instalar `uv`

| Sistema | Comando |
|---|---|
| macOS / Linux | `curl -LsSf https://astral.sh/uv/install.sh \| sh` |
| Windows | `powershell -ExecutionPolicy Bypass -c "irm https://astral.sh/uv/install.ps1 \| iex"` |

Verifica: `uv --version`. Si responde "command not found", abre una terminal nueva o añade `~/.local/bin` (Windows: `%USERPROFILE%\.local\bin`) al `PATH` de esta sesión.

### 2. Descargar el proyecto

```bash
git clone https://github.com/aurora33labs/voxlocal.git ~/VoxLocal
cd ~/VoxLocal
```

Sin `git`: descarga el ZIP desde GitHub (botón *Code → Download ZIP*) y descomprímelo en `~/VoxLocal`. En macOS, si `git` abre un diálogo para instalar "Command Line Tools", acéptalo o usa el ZIP.

Verifica: existe `~/VoxLocal/pyproject.toml`.

### 3. Instalar dependencias

```bash
uv sync --no-dev
```

Tarda 1–3 minutos. En Mac con Apple Silicon instala `mlx-whisper` (usa la GPU del chip); en Windows, Linux y Mac Intel instala `faster-whisper`.

Verifica: `uv run voxlocal --help` muestra los comandos.

### 4. Descargar el modelo

```bash
uv run voxlocal setup
```

Descarga Whisper *large-v3-turbo* (~1.6 GB) a `~/.cache/huggingface`. Solo ocurre una vez.

- Computadora modesta (sin GPU NVIDIA y ≤ 8 GB de RAM): usa `uv run voxlocal --model ligero setup` (~480 MB, menos preciso). Usa también `--model ligero` en los pasos 5–6.
- Máxima precisión con buena GPU: `--model preciso` (~3 GB).

Verifica: termina con `Listo ✓`.

### 5. Verificar todo

```bash
uv run voxlocal doctor          # legible
uv run voxlocal doctor --json   # para agentes: "ok": true
```

Todas las líneas deben tener ✓. Si alguna tiene ✗, el detalle indica qué hacer.

### 6. Acceso directo y abrir

```bash
uv run voxlocal install-launcher   # crea VoxLocal.command / VoxLocal.bat / voxlocal.desktop en el Escritorio
```

Después **abre la app con ese acceso directo**, no con `voxlocal serve` desde tu propia sesión:

> **Nota para el agente:** si ejecutas `voxlocal serve` dentro de tu sesión, la app se apaga cuando la sesión termina. El acceso directo la arranca en una ventana de terminal propia, que sigue viva cuando terminas, y abre el navegador.

| Sistema | Comando para abrirla |
|---|---|
| macOS | `open ~/Desktop/VoxLocal.command` (usa la ruta exacta que imprimió `install-launcher`) |
| Windows | `start "" "<ruta impresa por install-launcher>\VoxLocal.bat"` |
| Linux | `gtk-launch voxlocal` o, si no existe, `nohup uv run voxlocal serve --open >/dev/null 2>&1 &` desde la carpeta del proyecto |

Verifica: `curl -s http://localhost:8765/api/status` devuelve `"state": "ready"` tras unos segundos. Dile al usuario que deje abierta esa ventana de terminal mientras use la app (cerrarla apaga el servidor) y que la próxima vez solo tiene que hacer **doble clic en VoxLocal** en su Escritorio.

---

## Primer uso (díselo al usuario)

- **Archivo:** arrastra un video o audio. Empieza a reproducirse al instante y el texto aparece mientras se procesa, con subtítulos sobre el video. Al terminar: Copiar o Exportar (TXT, SRT, VTT, Markdown, JSON).
- **En vivo:** pulsa *Empezar a dictar*; el navegador pedirá permiso para el micrófono.
- Todo se procesa en su computadora; las transcripciones se guardan en `~/VoxLocal/outputs/` y aparecen en el Historial.

## Opcional: conectar a Claude (MCP)

```bash
claude mcp add voxlocal -- uv --directory ~/VoxLocal run voxlocal mcp
```

Así Claude puede transcribir archivos locales con la herramienta `transcribe`.

## Problemas comunes

| Síntoma | Solución |
|---|---|
| `uv: command not found` tras instalarlo | Terminal nueva, o `export PATH="$HOME/.local/bin:$PATH"` (Windows: `$env:Path = "$HOME\.local\bin;$env:Path"`). |
| `doctor`: puerto 8765 ocupado | Otra app usa el puerto: `VOXLOCAL_PORT=8766 uv run voxlocal serve --open` (Windows: `$env:VOXLOCAL_PORT=8766`). |
| Descarga del modelo interrumpida | Repite `uv run voxlocal setup`; continúa donde se quedó. |
| Muy lento en Windows/Linux sin GPU | `--model ligero`. Con GPU NVIDIA se usa CUDA automáticamente; si faltan librerías CUDA, cae a CPU solo. Forzar CPU: `VOXLOCAL_DEVICE=cpu`. |
| Windows: el antivirus bloquea `ffmpeg.exe` o `uv.exe` | Permitirlos en el antivirus y repetir el paso que falló. |
| Windows: "la ejecución de scripts está deshabilitada" | Usa el comando con `powershell -ExecutionPolicy Bypass -c "..."` tal cual aparece arriba. |
| El micrófono no funciona en *En vivo* | Abre la app en `http://localhost:8765` (no por IP) y permite el micrófono en el navegador. En macOS: Ajustes → Privacidad → Micrófono → navegador. |
| Linux: `install-launcher` creó el archivo pero no aparece | Clic derecho en el icono del Escritorio → "Permitir ejecutar". |
| Actualizar a una versión nueva | `cd ~/VoxLocal && git pull && uv sync --no-dev`. |
| Desinstalar | Borrar `~/VoxLocal`, el acceso directo del Escritorio y, si se quiere liberar espacio, `~/.cache/huggingface/hub/models--*whisper*`. |
