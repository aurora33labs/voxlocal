"""Servidor web local (FastAPI): API con streaming (SSE + WebSocket) e interfaz."""

import asyncio
import json
import re
import shutil
import tempfile
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import __version__, config, formats, jobs, stt
from .stt.live import LiveSession


@asynccontextmanager
async def lifespan(_app):
    config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    stt.warmup_async()  # el modelo carga mientras el usuario elige archivo
    yield


app = FastAPI(title="VoxLocal", version=__version__, lifespan=lifespan)

# Seguridad: el servidor es local, pero el navegador del usuario también visita otras webs.
# - Host permitido: bloquea DNS rebinding (una web que apunta su dominio a 127.0.0.1 para leer el historial).
# - Origin permitido: bloquea que otra web abra el WebSocket o envíe POST/DELETE a la API local.
ALLOWED_HOSTS = {"localhost", "127.0.0.1", "[::1]", "::1"}
if config.HOST not in ("0.0.0.0", "::", ""):
    ALLOWED_HOSTS.add(config.HOST)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=sorted(ALLOWED_HOSTS))


def origin_allowed(origin: str | None) -> bool:
    """Sin Origin = cliente local que no es navegador (CLI, scripts): permitido."""
    if not origin:
        return True
    host = urlsplit(origin).hostname or ""
    return host in ALLOWED_HOSTS or f"[{host}]" in ALLOWED_HOSTS


@app.middleware("http")
async def check_origin(request: Request, call_next):
    if request.method not in ("GET", "HEAD", "OPTIONS") and not origin_allowed(request.headers.get("origin")):
        return JSONResponse({"detail": "Origen no permitido"}, status_code=403)
    return await call_next(request)


def _url(path: str | Path) -> str:
    return "/api/files/" + Path(path).resolve().relative_to(config.OUTPUT_DIR).as_posix()


def _public(result: dict) -> dict:
    """Sustituye rutas absolutas por URLs de descarga y añade el id de historial."""
    out = dict(result)
    if "files" in out:
        files = {k: Path(v) for k, v in out["files"].items()}
        out["id"] = next(iter(files.values())).parent.name
        out["files"] = {k: _url(v) for k, v in files.items()}
    return out


def _lang(value: str) -> str | None:
    value = (value or "").strip().lower()
    if not value or value == "auto":
        return None
    if not re.fullmatch(r"[a-z]{2,3}", value):
        raise HTTPException(400, "Idioma no válido")
    return value


# ---------- transcripción de archivos (streaming por SSE) ----------


@app.post("/api/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    language: str = Form(""),
    word_timestamps: bool = Form(False),
):
    lang = _lang(language)
    suffix = Path(file.filename or "audio").suffix.lower()[:10]
    tmp_dir = Path(tempfile.mkdtemp(prefix="voxlocal-upload-"))
    tmp = tmp_dir / f"upload{suffix}"
    with tmp.open("wb") as f:
        await asyncio.to_thread(shutil.copyfileobj, file.file, f, 4 << 20)

    name = Path(file.filename or tmp.name).name

    def work(job: jobs.Job):
        gen = stt.iter_transcribe(tmp, lang, word_timestamps, display_name=name)
        try:
            for ev in gen:
                if job.cancelled:
                    return None
                if ev["type"] == "done":
                    result = _public(ev["result"])
                    job.emit({"type": "done", "result": result})
                    return result
                job.emit(ev)
        finally:
            gen.close()

    job = jobs.submit(name, work, on_finish=lambda: shutil.rmtree(tmp_dir, ignore_errors=True))
    return {"job_id": job.id, "queue_position": job.position()}


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str):
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(404, "Trabajo no encontrado")
    return job.to_dict()


@app.get("/api/jobs/{job_id}/events")
def job_events(job_id: str, request: Request):
    """Server-Sent Events: cada segmento llega en cuanto Whisper lo produce."""
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(404, "Trabajo no encontrado")
    try:
        start = int(request.headers.get("last-event-id", "-1")) + 1
    except ValueError:
        start = 0

    def gen():
        if job.status == "pending":
            yield f"data: {json.dumps({'type': 'queued', 'position': job.position()})}\n\n"
        for i, ev in job.stream(start):
            if ev is None:
                yield ": ping\n\n"
            else:
                yield f"id: {i}\ndata: {json.dumps(ev, ensure_ascii=False)}\n\n"
        yield "event: end\ndata: {}\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/jobs/{job_id}/cancel")
def job_cancel(job_id: str):
    return {"cancelled": jobs.cancel(job_id)}


# ---------- estado e historial ----------


@app.get("/api/status")
def status():
    return {"version": __version__, "model": stt.info(), "languages": config.LANGUAGES, "profiles": config.MODEL_PROFILES}


def _history_dir(item_id: str) -> Path:
    d = (config.OUTPUT_DIR / item_id).resolve()
    if d.parent != config.OUTPUT_DIR or not d.is_dir():
        raise HTTPException(404, "No encontrado")
    return d


def _load_item(d: Path) -> dict | None:
    for j in d.glob("*.json"):
        try:
            data = json.loads(j.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if "segments" not in data:
            continue
        names = data.get("files") or {}
        data["files"] = {k: _url(d / n) for k, n in names.items() if (d / n).is_file()}
        data["id"] = d.name
        return data
    return None


@app.get("/api/history")
def history():
    items = []
    dirs = sorted((p for p in config.OUTPUT_DIR.iterdir() if p.is_dir()), key=lambda p: p.stat().st_mtime, reverse=True)
    for d in dirs[:200]:
        data = _load_item(d)
        if data:
            items.append({k: data.get(k) for k in ("id", "source", "language", "duration", "created", "has_video")}
                         | {"preview": (data.get("text") or "")[:140]})
    return {"items": items}


@app.get("/api/history/{item_id}")
def history_item(item_id: str):
    data = _load_item(_history_dir(item_id))
    if not data:
        raise HTTPException(404, "No encontrado")
    return data


@app.delete("/api/history/{item_id}")
def history_delete(item_id: str):
    shutil.rmtree(_history_dir(item_id))
    return {"deleted": item_id}


@app.get("/api/files/{rel_path:path}")
def download(rel_path: str):
    path = (config.OUTPUT_DIR / rel_path).resolve()
    if not path.is_relative_to(config.OUTPUT_DIR) or not path.is_file():
        raise HTTPException(404, "Archivo no encontrado")
    return FileResponse(path, filename=path.name)


# ---------- dictado en vivo (WebSocket) ----------


def _resample(pcm: np.ndarray, rate: int) -> np.ndarray:
    if rate == config.SAMPLE_RATE or len(pcm) == 0:
        return pcm
    ratio = rate / config.SAMPLE_RATE
    if ratio.is_integer():  # 48 kHz → 16 kHz: promedio por grupos (filtro anti-aliasing simple)
        k = int(ratio)
        n = len(pcm) // k * k
        return pcm[:n].reshape(-1, k).mean(axis=1)
    x = np.arange(0, len(pcm), ratio)
    return np.interp(x, np.arange(len(pcm)), pcm).astype(np.float32)


@app.websocket("/api/live")
async def live(ws: WebSocket):
    """Protocolo: 1) JSON {"language", "sample_rate"}; 2) binario Float32 PCM mono;
    3) JSON {"type": "stop"} → se cierra la frase, se guarda y se responde {"type": "saved"}."""
    if not origin_allowed(ws.headers.get("origin")):
        await ws.close(code=1008)  # otra web intentando usar el dictado local
        return
    await ws.accept()
    try:
        cfg = json.loads(await ws.receive_text())
    except (WebSocketDisconnect, ValueError):
        return
    rate = int(cfg.get("sample_rate") or config.SAMPLE_RATE)
    lang = str(cfg.get("language") or "").lower()
    session = LiveSession(stt.transcribe_array, lang if re.fullmatch(r"[a-z]{2,3}", lang) else None)
    rest = np.zeros(0, dtype=np.float32)  # sobrante de remuestreo entre mensajes

    if stt.status["state"] != "ready":
        await ws.send_json({"type": "loading", "model": stt.info()})
        await asyncio.to_thread(stt.get_engine)
    await ws.send_json({"type": "ready"})

    stop = asyncio.Event()

    async def worker():
        while not stop.is_set():
            try:
                events = await asyncio.to_thread(session.poll)
            except Exception as e:  # noqa: BLE001
                await ws.send_json({"type": "error", "error": str(e)})
                await asyncio.sleep(1)
                continue
            for ev in events:
                await ws.send_json(ev)
            if not events:
                await asyncio.sleep(0.15)

    task = asyncio.create_task(worker())
    try:
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
            if msg.get("bytes") is not None:
                pcm = np.concatenate([rest, np.frombuffer(msg["bytes"], dtype=np.float32)])
                ratio = rate / config.SAMPLE_RATE
                usable = int(len(pcm) // ratio * ratio) if ratio.is_integer() else len(pcm)
                rest = pcm[usable:]
                session.add(_resample(pcm[:usable], rate))
            elif msg.get("text"):
                if json.loads(msg["text"]).get("type") == "stop":
                    stop.set()
                    await task
                    for ev in await asyncio.to_thread(session.flush):
                        await ws.send_json(ev)
                    saved = _save_live(session)
                    await ws.send_json({"type": "saved", "result": saved})
                    break
    except WebSocketDisconnect:
        pass
    finally:
        stop.set()
        if not task.done():
            task.cancel()


def _save_live(session: LiveSession) -> dict | None:
    if not session.segments:
        return None
    stem = f"dictado-{datetime.now():%Y%m%d-%H%M%S}"
    out_dir = config.OUTPUT_DIR / stem
    spoken: dict[str, float] = {}  # idioma principal = el de más segundos hablados
    for s in session.segments:
        if s.get("language"):
            spoken[s["language"]] = spoken.get(s["language"], 0.0) + s["end"] - s["start"]
    result = {
        "source": stem,
        "engine": stt.info()["engine"],
        "language": session.language or (max(spoken, key=spoken.get) if spoken else session.detected),
        "duration": session.segments[-1]["end"],
        "has_video": False,
        "live": True,
        "created": datetime.now().isoformat(timespec="seconds"),
        "text": formats.to_txt(session.segments).strip(),
        "segments": session.segments,
    }
    files = formats.write_all(result, out_dir, stem)
    result["files"] = {k: str(v) for k, v in files.items()}
    return _public(result)


@app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def api_not_found(rest: str):
    """Rutas de API desconocidas: JSON, no la página 404 de la interfaz."""
    raise HTTPException(404, "Ruta de API no encontrada")


# html=True: sirve index.html en "/" y web/404.html (con marca) para cualquier ruta inexistente
app.mount("/", StaticFiles(directory=config.WEB_DIR, html=True), name="web")


def run(host: str = config.HOST, port: int = config.PORT, open_browser: bool = False):
    import uvicorn

    config.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    import socket
    import threading
    import webbrowser

    url = f"http://{'localhost' if host in ('127.0.0.1', '0.0.0.0') else host}:{port}"
    with socket.socket() as sock:
        sock.settimeout(0.5)
        if sock.connect_ex(("127.0.0.1" if host == "0.0.0.0" else host, port)) == 0:
            # Doble clic con la app ya abierta: solo abrir la pestaña
            print(f"VoxLocal ya está corriendo en {url}")
            if open_browser:
                webbrowser.open(url)
            return
    if open_browser:
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    print(f"VoxLocal {__version__} en {url}  (Ctrl+C para salir)", flush=True)
    uvicorn.run(app, host=host, port=port, log_level="warning")
