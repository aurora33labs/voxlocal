import { $, el, fmtDate, fmtTime, toast, copyText } from "./util.js";
import { t } from "./i18n.js";
import { getJSON, jobEvents, upload } from "./api.js";
import { TranscriptView } from "./transcript.js";

const BUSY = ["uploading", "queued", "processing"];
const session = []; // trabajos de esta sesión (más reciente primero)
const cache = new Map(); // elementos del historial ya cargados
let historyItems = [];
let current = null;
let view;

export function initFileMode() {
  view = new TranscriptView();
  const drop = $("#drop");
  const input = $("#file-input");

  // Soltar en cualquier parte de la ventana inicia una transcripción
  ["dragover", "drop"].forEach((ev) => window.addEventListener(ev, (e) => e.preventDefault()));
  let depth = 0;
  window.addEventListener("dragenter", () => { depth++; document.body.classList.add("dragging"); });
  window.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; document.body.classList.remove("dragging"); } });
  window.addEventListener("drop", (e) => {
    depth = 0;
    document.body.classList.remove("dragging");
    drop.classList.remove("over");
    if (e.dataTransfer?.files?.length && document.body.dataset.mode === "file") handleFiles(e.dataTransfer.files);
  });
  drop.addEventListener("dragover", () => drop.classList.add("over"));
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  input.addEventListener("change", () => { handleFiles(input.files); input.value = ""; });

  $("#new-btn").addEventListener("click", showStart);
  $("#ws-copy").addEventListener("click", async () => { await copyText(view.text()); toast(t("copied")); });
  $("#ws-cancel").addEventListener("click", () => cancel(current));
  $("#ws-delete").addEventListener("click", onDelete);
  const expBtn = $("#ws-export-btn"), menu = $("#ws-export");
  expBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
    expBtn.setAttribute("aria-expanded", !menu.hidden);
  });
  document.addEventListener("click", () => { menu.hidden = true; expBtn.setAttribute("aria-expanded", "false"); });
  $("#attach-input").addEventListener("change", (e) => {
    const f = e.target.files[0];
    if (!f || !current) return;
    current.file = f;
    current.mediaUrl = URL.createObjectURL(f);
    current.hasVideo = f.type.startsWith("video") || current.hasVideo;
    view.setMedia(current);
    e.target.value = "";
  });

  refreshHistory();
}

/* ---------- trabajos ---------- */

function handleFiles(list) {
  const files = [...list];
  files.forEach((f, i) => start(f, i === 0));
}

function start(file, focus) {
  const item = {
    key: `s${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
    name: file.name, file, mediaUrl: URL.createObjectURL(file),
    hasVideo: file.type.startsWith("video") ? true : file.type.startsWith("audio") ? false : undefined,
    status: "uploading", progress: 0, indeterminate: false, stage: `${t("uploading")} 0%`,
    segments: [], created: new Date().toISOString(),
  };
  session.unshift(item);
  if (focus) open(item);
  renderSidebar();

  item.upload = upload(file, { language: $("#language").value, word_timestamps: $("#words").checked }, (frac) => {
    item.progress = frac;
    item.stage = `${t("uploading")} ${Math.round(frac * 100)}%`;
    update(item);
  });
  item.upload.promise
    .then(({ job_id, queue_position }) => {
      item.jobId = job_id;
      item.status = "queued";
      item.indeterminate = true;
      item.stage = queue_position > 0 ? `${t("queuedPos")} ${queue_position + 1}` : t("decoding");
      update(item);
      item.es = jobEvents(job_id, (ev) => onEvent(item, ev));
    })
    .catch((err) => fail(item, err.message === "abort" ? t("cancelled") : err.message, err.message === "abort"));
}

function onEvent(item, ev) {
  switch (ev.type) {
    case "queued":
      item.stage = ev.position > 0 ? `${t("queuedPos")} ${ev.position + 1}` : t("decoding");
      break;
    case "status":
      item.status = "processing";
      item.stage = t("decoding");
      break;
    case "info":
      item.status = "processing";
      item.duration = ev.duration;
      if (ev.has_video !== undefined && item.hasVideo !== ev.has_video) {
        item.hasVideo = ev.has_video;
        if (item === current) view.setMedia(item);
      }
      item.indeterminate = ev.stage !== "transcribing";
      item.stage = { decoding: t("decoding"), loading: t("loadingModel"), downloading: t("downloadingModel") }[ev.stage] || `${t("transcribing")}…`;
      break;
    case "language":
      item.language = item.language || ev.language;
      break;
    case "segment": {
      const { type, ...s } = ev;
      item.segments.push(s);
      if (item === current) view.append(s);
      break;
    }
    case "progress": {
      const frac = ev.duration ? Math.min(1, ev.position / ev.duration) : 0;
      item.progress = frac;
      item.indeterminate = false;
      let txt = `${t("transcribing")} ${Math.round(frac * 100)}%`;
      if (ev.speed) {
        txt += ` · ${ev.speed}${t("realtime")}`;
        const left = (ev.duration - ev.position) / ev.speed;
        if (left > 2) txt += ` · ${t("remaining")} ~${fmtTime(left)}`;
      }
      item.stage = txt;
      break;
    }
    case "done":
      Object.assign(item, {
        status: "done", progress: 1, result: ev.result, historyId: ev.result.id, files: ev.result.files,
        language: ev.result.language, duration: ev.result.duration, segments: ev.result.segments,
      });
      item.es?.close();
      if (item === current) { view.item = item; view.placeholder(); }
      refreshHistory();
      break;
    case "error":
      fail(item, ev.error);
      return;
    case "cancelled":
      fail(item, t("cancelled"), true);
      return;
  }
  update(item);
}

function fail(item, msg, cancelled = false) {
  item.status = cancelled ? "cancelled" : "error";
  item.stage = cancelled ? msg : `${t("error")}: ${msg}`;
  item.es?.close();
  if (!cancelled) toast(`${item.name}: ${msg}`, true);
  update(item);
}

async function cancel(item) {
  if (!item || !BUSY.includes(item.status)) return;
  if (item.status === "uploading") return item.upload.abort();
  await fetch(`/api/jobs/${item.jobId}/cancel`, { method: "POST" });
}

/* ---------- historial ---------- */

export async function refreshHistory() {
  try {
    historyItems = (await getJSON("/api/history")).items;
  } catch { historyItems = []; }
  renderSidebar();
}

export async function openHistory(id) {
  let item = session.find((s) => s.historyId === id) || cache.get(id);
  if (!item) {
    const data = await getJSON(`/api/history/${encodeURIComponent(id)}`);
    item = {
      key: `h:${id}`, historyId: id, name: data.source, status: "done", segments: data.segments,
      language: data.language, duration: data.duration, hasVideo: data.has_video, files: data.files,
      result: data, created: data.created, live: data.live,
    };
    cache.set(id, item);
  }
  setMode("file");
  open(item);
}

async function onDelete() {
  const btn = $("#ws-delete");
  if (!current?.historyId) return;
  if (!btn.dataset.armed) {
    btn.dataset.armed = "1";
    btn.textContent = t("confirmDelete");
    setTimeout(() => { delete btn.dataset.armed; btn.textContent = t("delete"); }, 3000);
    return;
  }
  delete btn.dataset.armed;
  btn.textContent = t("delete");
  await fetch(`/api/history/${encodeURIComponent(current.historyId)}`, { method: "DELETE" });
  cache.delete(current.historyId);
  const i = session.indexOf(current);
  if (i >= 0) session.splice(i, 1);
  toast(t("deleted"));
  showStart();
  refreshHistory();
}

/* ---------- vistas ---------- */

let setMode = () => {};
export function bindModeSwitch(fn) { setMode = fn; }

function showStart() {
  current = null;
  $("#start").hidden = false;
  $("#workspace").hidden = true;
  view.media?.pause();
  renderSidebar();
  closeSidebar();
}

function open(item) {
  view.media?.pause();
  current = item;
  $("#start").hidden = true;
  $("#workspace").hidden = false;
  view.show(item);
  renderHeader(item);
  renderSidebar();
  closeSidebar();
}

function update(item) {
  if (item === current) {
    renderHeader(item);
    view.placeholder();
  }
  renderSidebarItem(item);
}

function renderHeader(item) {
  $("#ws-name").textContent = item.live ? `${t("dictation")} · ${fmtDate(item.created)}` : item.name;
  const r = item.result;
  const meta = [];
  if (item.language) meta.push(item.language.toUpperCase());
  if (item.duration) meta.push(fmtTime(item.duration));
  if (r?.processing_seconds) meta.push(`${t("processedIn")} ${r.processing_seconds}s (${Math.round(r.duration / r.processing_seconds)}${t("realtime")})`);
  if (r?.model) meta.push(r.model.split("/").pop());
  else if (item.created && item.status === "done") meta.push(fmtDate(item.created));
  $("#ws-meta").textContent = meta.join(" · ");

  const busy = BUSY.includes(item.status);
  const prog = $("#ws-progress");
  prog.hidden = !(busy || item.status === "error" || item.status === "cancelled");
  $("#ws-stage").replaceChildren(...(busy ? [el("span", { className: "spinner" }), " "] : []), item.stage || "");
  $("#ws-stage").style.color = item.status === "error" ? "var(--error)" : "";
  $(".bar", prog).classList.toggle("indeterminate", busy && item.indeterminate);
  $("#ws-bar").style.width = `${Math.round((item.progress || 0) * 100)}%`;
  $("#ws-cancel").hidden = !busy;

  const hasFiles = item.files && Object.keys(item.files).length;
  $("#ws-export-btn").disabled = !hasFiles;
  $("#ws-copy").disabled = !item.segments.length && !busy;
  $("#ws-delete").hidden = !item.historyId;
  const labels = { txt: t("exportTxt"), srt: t("exportSrt"), vtt: t("exportVtt"), md: t("exportMd"), json: t("exportJson") };
  $("#ws-export").replaceChildren(...Object.entries(item.files || {}).map(([fmt, url]) =>
    el("a", { href: url, download: "", role: "menuitem" }, el("span", { textContent: labels[fmt] || fmt }), el("small", { textContent: `.${fmt}` }))));
}

/* ---------- barra lateral ---------- */

const sideNodes = new Map();

function sideEntry(item, isHistory) {
  const key = isHistory ? `h:${item.id}` : item.key;
  const name = isHistory ? (item.source?.startsWith("dictado-") ? `${t("dictation")}` : item.source) : item.name;
  const btn = el("button", {}, el("span", { className: "h-name", textContent: name }), el("span", { className: "h-meta" }));
  const li = el("li", {}, btn);
  li.dataset.key = key;
  btn.addEventListener("click", () => (isHistory ? openHistory(item.id) : open(item)));
  const metaBox = btn.querySelector(".h-meta");
  if (isHistory) {
    metaBox.textContent = [item.language?.toUpperCase(), fmtTime(item.duration), fmtDate(item.created)].filter(Boolean).join(" · ");
    btn.title = item.preview || "";
  } else {
    btn.append(el("span", { className: "h-bar" }, el("span")));
  }
  return li;
}

function renderSidebarItem(item) {
  const li = sideNodes.get(item.key);
  if (!li) return;
  const busy = BUSY.includes(item.status);
  const meta = li.querySelector(".h-meta");
  meta.replaceChildren(...(busy ? [el("span", { className: "spinner" })] : []),
    busy ? t("inProgress") : item.status === "done" ? [item.language?.toUpperCase(), fmtTime(item.duration)].filter(Boolean).join(" · ") : item.stage);
  const bar = li.querySelector(".h-bar");
  if (bar) {
    bar.hidden = !busy;
    bar.firstChild.style.width = `${Math.round((item.progress || 0) * 100)}%`;
  }
}

function renderSidebar() {
  const ul = $("#history");
  sideNodes.clear();
  const sessionIds = new Set(session.map((s) => s.historyId).filter(Boolean));
  const nodes = [];
  for (const item of session) {
    const li = sideEntry(item, false);
    sideNodes.set(item.key, li);
    nodes.push(li);
  }
  for (const h of historyItems) {
    if (!sessionIds.has(h.id)) nodes.push(sideEntry(h, true));
  }
  ul.replaceChildren(...nodes);
  session.forEach(renderSidebarItem);
  const activeKey = current?.key;
  for (const li of nodes) li.classList.toggle("active", li.dataset.key === activeKey);
  $("#history-empty").hidden = nodes.length > 0;
}

function closeSidebar() {
  $("#sidebar").classList.remove("open");
  $("#scrim").hidden = true;
}
