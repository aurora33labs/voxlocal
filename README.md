# VoxLocal

Transcribe **video y audio en español e inglés, 100% en tu computadora**. Arrastras un archivo, empieza a reproducirse al instante y el texto aparece mientras se procesa (con subtítulos sobre el video). También dicta en vivo desde el micrófono. Nada se sube a internet.

- **Streaming:** el primer texto aparece ~1 s después de soltar el archivo; procesa a 10–25× tiempo real en Mac M-series.
- **Video primero:** reproductor con subtítulos en vivo, clic en una frase para saltar, resaltado palabra por palabra, búsqueda.
- **En vivo:** texto provisional mientras hablas, se fija al hacer una pausa; párrafos automáticos.
- **Exporta:** TXT, SRT, VTT, Markdown y JSON (con tiempos por segmento/palabra). Historial guardado en `outputs/`.
- **Español, inglés o detección automática** (también videos que mezclan ambos).
- **MCP:** Claude puede transcribir archivos locales con la herramienta `transcribe`.
- Motor: Whisper *large-v3-turbo* — [mlx-whisper](https://github.com/ml-explore/mlx-examples/tree/main/whisper) en Apple Silicon, [faster-whisper](https://github.com/SYSTRAN/faster-whisper) en Windows / Linux / Mac Intel (GPU NVIDIA si hay).

## Instalar con Claude (lo más fácil)

Abre Claude (Claude Code o la app de escritorio con acceso a tu computadora) y pega esto:

> Instala y deja corriendo la app VoxLocal: https://github.com/aurora33labs/voxlocal — clónala en mi carpeta de usuario como `VoxLocal`, sigue su archivo INSTALL.md al pie de la letra, verifica con `uv run voxlocal doctor`, crea el acceso directo en mi Escritorio y ábrela en el navegador. Al final dime cómo abrirla la próxima vez.

Claude instalará todo (unos 5–10 minutos, la mayor parte es descargar el modelo de ~1.6 GB) y te dejará un icono **VoxLocal** en el Escritorio.

## Instalar con un comando

macOS / Linux:

```bash
curl -LsSf https://raw.githubusercontent.com/aurora33labs/voxlocal/main/scripts/install.sh | bash
```

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -c "irm https://raw.githubusercontent.com/aurora33labs/voxlocal/main/scripts/install.ps1 | iex"
```

Detalles, opciones y solución de problemas: [INSTALL.md](INSTALL.md).

## Uso

```bash
uv run voxlocal serve --open                  # interfaz web en http://localhost:8765
uv run voxlocal transcribe video.mp4 nota.opus # CLI: imprime el texto según se transcribe
uv run voxlocal transcribe clase.mov -l es -w  # idioma fijo + tiempos por palabra
uv run voxlocal doctor                         # comprobar instalación
uv run voxlocal --model ligero serve           # equipos modestos (rapido | preciso | ligero)
```

### MCP

```bash
claude mcp add voxlocal -- uv --directory /ruta/a/VoxLocal run voxlocal mcp
```

| Tool | Qué hace |
|---|---|
| `transcribe(path, language?, word_timestamps?)` | Transcribe un archivo local. Devuelve texto, idioma, duración y rutas a txt/srt/vtt/md/json. |
| `status()` | Motor, modelo y dispositivo. |

## Configuración (variables de entorno)

| Variable | Default | |
|---|---|---|
| `VOXLOCAL_MODEL` | `rapido` | `rapido` (large-v3-turbo), `preciso` (large-v3), `ligero` (small) |
| `VOXLOCAL_OUTPUT_DIR` | `./outputs` | Dónde se guardan las transcripciones |
| `VOXLOCAL_PORT` / `VOXLOCAL_HOST` | `8765` / `127.0.0.1` | Servidor web (solo local) |
| `VOXLOCAL_STT_ENGINE` | auto | `mlx` o `faster` |
| `VOXLOCAL_DEVICE` | auto | `cpu` para no usar la GPU NVIDIA |
| `VOXLOCAL_STT_MODEL_MLX` / `_FASTER` | — | Repo/modelo exacto (sobrescribe el perfil) |

Una vez descargado el modelo, la app no hace ninguna conexión de red.

## Cómo funciona el streaming

- **Archivos:** ffmpeg decodifica a memoria; el audio se divide en ventanas de ≤28 s cortadas en silencios (la primera de ≤12 s para que el texto aparezca rápido). Cada ventana se transcribe y sus segmentos se envían al navegador por Server-Sent Events. Si Whisper omite el final de una ventana (p. ej. cambio de idioma), ese tramo se vuelve a procesar aislado. Con faster-whisper los segmentos salen directamente de su generador.
- **En vivo:** el navegador envía audio PCM por WebSocket (AudioWorklet). El servidor re-transcribe la frase en curso ~1 vez por segundo (texto provisional) y la fija al detectar una pausa de 0.7 s o a los 12 s.

## Estructura

```
src/voxlocal/
  media.py         ffmpeg → audio en memoria
  stt/             motores (mlx, faster), chunker, live (dictado), carga del modelo
  jobs.py          cola + eventos para SSE
  server.py        FastAPI (SSE, WebSocket, historial)
  cli.py           serve | transcribe | setup | doctor | install-launcher | mcp
  doctor.py        verificación de la instalación
  launcher.py      acceso directo en el Escritorio
  mcp_server.py    servidor MCP
web/               interfaz (HTML/CSS/JS sin build)
scripts/           instaladores (sh / ps1)
tests/             pytest (sin modelo)
```

App nativa (ventana propia en vez del navegador): ver [docs/NATIVE.md](docs/NATIVE.md).

## Licencia

[GNU AGPL-3.0](LICENSE) © Aurora33 Labs.

Puedes usar, estudiar, modificar y compartir VoxLocal libremente. Si distribuyes una versión modificada **o la ofreces como servicio a través de una red** (por ejemplo, una web de transcripción), estás obligado a publicar su código fuente completo bajo la misma licencia AGPL-3.0. Esto impide que terceros la conviertan en un producto cerrado.

Las fuentes incluidas en `web/fonts/` (Space Grotesk, Oxygen y Oxygen Mono) se distribuyen bajo la [SIL Open Font License 1.1](web/fonts/); sus licencias acompañan a los archivos.
