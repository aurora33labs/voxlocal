"""`voxlocal doctor`: verifica la instalación. Pensado para personas y para agentes (--json)."""

import json
import platform
import shutil
import socket
import subprocess
import sys

from . import config


def _check(name, fn):
    try:
        ok, detail = fn()
        return {"check": name, "ok": ok, "detail": detail}
    except Exception as e:  # noqa: BLE001
        return {"check": name, "ok": False, "detail": str(e)}


def _python():
    v = sys.version_info
    return (3, 10) <= v[:2] < (3, 13), f"Python {platform.python_version()} ({sys.executable})"


def _ffmpeg():
    from .media import ffmpeg_bin

    exe = ffmpeg_bin()
    out = subprocess.run([exe, "-version"], capture_output=True, text=True)
    return out.returncode == 0, f"{out.stdout.splitlines()[0] if out.stdout else '?'} ({exe})"


def _engine():
    from . import stt

    name = stt.engine_name()
    if name == "mlx":
        import mlx.core as mx  # noqa: F401

        return True, f"mlx-whisper · Apple Silicon · modelo {config.model_for('mlx')}"
    import ctranslate2

    gpu = ctranslate2.get_cuda_device_count()
    dev = f"GPU NVIDIA ×{gpu}" if gpu else "CPU (sin GPU NVIDIA: más lento; considera --model ligero en equipos modestos)"
    return True, f"faster-whisper · {dev} · modelo {config.model_for('faster')}"


def _model():
    from . import stt

    cached = stt.model_cached()
    return cached, "descargado" if cached else "falta descargar: ejecuta `uv run voxlocal setup`"


def _outputs():
    config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    probe = config.OUTPUT_DIR / ".write-test"
    probe.write_text("ok")
    probe.unlink()
    return True, str(config.OUTPUT_DIR)


def _disk():
    free = shutil.disk_usage(config.ROOT).free / 1e9
    return free > 4, f"{free:.1f} GB libres"


def _port():
    with socket.socket() as s:
        s.settimeout(0.5)
        busy = s.connect_ex((config.HOST, config.PORT)) == 0
    if not busy:
        return True, f"{config.PORT} libre"
    import urllib.request

    try:
        with urllib.request.urlopen(f"http://{config.HOST}:{config.PORT}/api/status", timeout=2) as r:
            json.load(r)
        return True, f"VoxLocal ya está corriendo en http://localhost:{config.PORT}"
    except Exception:
        return False, f"El puerto {config.PORT} lo usa otra app: usa VOXLOCAL_PORT=8766"


CHECKS = [
    ("python", _python),
    ("ffmpeg", _ffmpeg),
    ("motor", _engine),
    ("modelo", _model),
    ("carpeta de salida", _outputs),
    ("disco", _disk),
    ("puerto", _port),
]


def run(as_json: bool = False) -> int:
    results = [_check(n, f) for n, f in CHECKS]
    ok = all(r["ok"] for r in results)
    if as_json:
        print(json.dumps({"ok": ok, "platform": platform.platform(), "checks": results}, ensure_ascii=False, indent=2))
    else:
        print(f"VoxLocal · {platform.system()} {platform.machine()}")
        for r in results:
            print(f"  {'✓' if r['ok'] else '✗'} {r['check']:<18} {r['detail']}")
        print("\nTodo listo. Abre la app con: uv run voxlocal serve --open" if ok else "\nHay puntos por resolver (✗).")
    return 0 if ok else 1
