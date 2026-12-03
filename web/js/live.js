import { $, el, fmtTime, toast, copyText } from "./util.js";
import { t } from "./i18n.js";

// Procesador de audio: entrega bloques PCM float32 al hilo principal (se envían por WebSocket)
const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("tap", Tap);`;

let s = null; // sesión activa
let para = null; // párrafo actual
let partial = null; // <span> con el texto provisional

let onSaved = () => {}; // (id, abrir) → refresca historial o abre el dictado guardado

export function initLiveMode(cb) {
  onSaved = cb;
  const btn = $("#mic-btn");
  const box = $("#live-text");
  box.dataset.empty = t("liveEmpty");
  btn.addEventListener("click", () => (s ? stop() : start()));
  $("#live-copy").addEventListener("click", async () => {
    const text = [...box.querySelectorAll("p")]
      .map((p) => [...p.childNodes].filter((n) => !n.classList?.contains("partial")).map((n) => n.textContent).join("").replace(/\s+/g, " ").trim())
      .filter(Boolean).join("\n\n");
    await copyText(text);
    toast(t("copied"));
  });
  $("#live-clear").addEventListener("click", () => {
    box.replaceChildren();
    para = partial = null;
    $("#live-saved").hidden = true;
  });
}

function status(msg, error = false) {
  const st = $("#live-status");
  st.textContent = msg;
  st.classList.toggle("error", error);
}

async function start() {
  const btn = $("#mic-btn");
  btn.disabled = true;
  status(t("connecting"));
  $("#live-saved").hidden = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const ctx = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    await ctx.audioWorklet.addModule(url);
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "tap");
    src.connect(node).connect(ctx.destination); // el nodo emite silencio; conectado para que procese

    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`);
    ws.binaryType = "arraybuffer";
    s = { stream, ctx, node, ws, pending: [], pendingLen: 0, startedAt: performance.now() };

    ws.onopen = () => ws.send(JSON.stringify({ language: document.querySelector("input[name=live-language]:checked")?.value || "", sample_rate: ctx.sampleRate }));
    ws.onmessage = (m) => onMessage(JSON.parse(m.data));
    ws.onclose = () => { if (s?.ws === ws) cleanup(); };
    ws.onerror = () => status(`${t("error")}: WebSocket`, true);

    // Agrupa ~100 ms antes de enviar para no saturar el socket
    const batch = Math.round(ctx.sampleRate / 10);
    node.port.onmessage = (e) => {
      if (!s) return;
      s.pending.push(e.data);
      s.pendingLen += e.data.length;
      if (s.pendingLen < batch) return;
      const buf = new Float32Array(s.pendingLen);
      let o = 0;
      for (const p of s.pending) { buf.set(p, o); o += p.length; }
      s.pending = [];
      s.pendingLen = 0;
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      $("#mic-level").style.width = `${Math.min(100, Math.sqrt(sum / buf.length) * 700)}%`;
      if (ws.readyState === 1) ws.send(buf.buffer);
    };

    s.timer = setInterval(() => ($("#live-timer").textContent = fmtTime((performance.now() - s.startedAt) / 1000)), 500);
    btn.classList.add("recording");
    btn.setAttribute("aria-pressed", "true");
    $("#mic-label").textContent = t("micStop");
  } catch (err) {
    cleanup();
    status(`${t("micDenied")}: ${err.message}`, true);
  } finally {
    btn.disabled = false;
  }
}

function onMessage(ev) {
  const box = $("#live-text");
  switch (ev.type) {
    case "loading":
      status(ev.model?.cached ? t("loadingModel") : t("downloadingModel"));
      break;
    case "ready":
      status(t("listening"));
      break;
    case "partial":
      if (!para?.isConnected) para = box.appendChild(el("p", { contentEditable: "true" }));
      if (!partial?.isConnected) {
        partial = el("span", { className: "partial" });
        if (para.textContent.trim()) para.append(" ");
        para.append(partial);
      }
      partial.textContent = ev.text;
      box.scrollTop = box.scrollHeight;
      break;
    case "final": {
      const wasEmpty = partial && !partial.previousSibling;
      partial?.remove();
      partial = null;
      if (!ev.text) break;
      if (!para?.isConnected || (ev.paragraph && para.textContent.trim())) para = box.appendChild(el("p", { contentEditable: "true" }));
      if (para.textContent.trim() && !wasEmpty) para.append(" ");
      para.append(ev.text);
      para.normalize();
      box.scrollTop = box.scrollHeight;
      break;
    }
    case "saved":
      if (ev.result) {
        const link = $("#live-saved");
        link.hidden = false;
        const id = ev.result.id;
        link.href = "#";
        link.onclick = (e) => { e.preventDefault(); onSaved(id, true); };
        toast(t("liveSaved"));
        onSaved(id, false);
      }
      s?.ws.close();
      break;
    case "error":
      status(`${t("error")}: ${ev.error}`, true);
      break;
  }
}

function stop() {
  if (!s) return;
  const { ws } = s;
  if (ws.readyState === 1) ws.send(JSON.stringify({ type: "stop" }));
  stopAudio();
  status("…");
  // Si el servidor no responde, cerramos de todos modos
  setTimeout(() => { if (ws.readyState < 2) ws.close(); }, 15000);
}

function stopAudio() {
  if (!s || s.audioStopped) return;
  s.audioStopped = true;
  clearInterval(s.timer);
  s.stream.getTracks().forEach((tr) => tr.stop());
  s.ctx.close();
  $("#mic-level").style.width = "0";
  const btn = $("#mic-btn");
  btn.classList.remove("recording");
  btn.setAttribute("aria-pressed", "false");
  $("#mic-label").textContent = t("micStart");
}

function cleanup() {
  stopAudio();
  s = null;
  if (!$("#live-status").classList.contains("error")) status(t("liveHint"));
}
