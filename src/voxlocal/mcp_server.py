"""Servidor MCP (stdio) para que un agente transcriba audio y video localmente.

Registro en Claude Code:
    claude mcp add voxlocal -- uv --directory /ruta/a/VoxLocal run voxlocal mcp
"""

import json

from mcp.server.mcpserver import MCPServer

from . import stt

# Si la transcripción es más larga, solo se devuelve el texto y las rutas (el JSON completo queda en disco)
MAX_INLINE_SEGMENTS = 60

server = MCPServer(
    name="voxlocal",
    instructions=(
        "Transcripción 100% local (Whisper) de audio y video en español e inglés. "
        "Usa `transcribe` con rutas absolutas (mp4, mov, mkv, webm, opus de WhatsApp, m4a, mp3, wav…). "
        "Devuelve texto y rutas a .txt/.srt/.vtt/.md/.json; usa word_timestamps=True para subtítulos animados."
    ),
)


@server.tool()
def transcribe(path: str, language: str | None = None, word_timestamps: bool = False) -> str:
    """Transcribe un archivo local de audio o video.

    Args:
        path: Ruta absoluta al archivo.
        language: "es" o "en". Vacío = autodetectar.
        word_timestamps: Incluir tiempos por palabra (útil para subtítulos animados).

    Devuelve JSON con el texto, idioma, duración, rutas a .txt/.srt/.vtt/.md/.json y, si es corta, los segmentos.
    """
    result = stt.transcribe_file(path, language, word_timestamps)
    if len(result["segments"]) > MAX_INLINE_SEGMENTS:
        result.pop("segments")
        result["note"] = "Segmentos omitidos por longitud; están en files.json."
    return json.dumps(result, ensure_ascii=False)


@server.tool()
def status() -> str:
    """Estado del motor de transcripción (modelo, dispositivo, si está descargado)."""
    return json.dumps(stt.info(), ensure_ascii=False)


def run():
    # mcp 2.x reclama el fd 1 y desvía cualquier print de librerías, así no rompen el protocolo
    server.run("stdio")
