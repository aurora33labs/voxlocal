import { $, el, escapeRe, fmtTime } from "./util.js";
import { t } from "./i18n.js";

/** Lista de segmentos sincronizada con el reproductor; acepta segmentos que llegan en streaming. */
export class TranscriptView {
  constructor() {
    this.playerBox = $("#player");
    this.box = $("#segments");
    this.body = $(".ws-body");
    this.search = $("#search");
    this.count = $("#search-count");
    this.follow = $("#follow");
    this.attach = $("#attach");
    this.rows = [];
    this.media = null;
    this.track = null;
    this.query = "";
    this.userScrollAt = 0;
    this.lastCurrent = null;

    this.search.addEventListener("input", () => this.setQuery(this.search.value));
    this.search.addEventListener("keydown", (e) => {
      if (e.key === "Enter") this.jumpToMatch(e.shiftKey ? -1 : 1);
      if (e.key === "Escape") { this.search.value = ""; this.setQuery(""); }
    });
    for (const ev of ["wheel", "touchmove"]) this.box.addEventListener(ev, () => (this.userScrollAt = performance.now()), { passive: true });
    this.box.addEventListener("keydown", (e) => {
      if (e.key === " " && this.media) { e.preventDefault(); this.media.paused ? this.media.play().catch(() => {}) : this.media.pause(); }
    });
  }

  /** Muestra un elemento (trabajo en curso o del historial). */
  show(item) {
    this.item = item;
    this.rows = [];
    this.lastCurrent = null;
    this.box.replaceChildren();
    this.search.value = "";
    this.query = "";
    this.count.textContent = "";
    this.setMedia(item);
    for (const s of item.segments) this.append(s, false);
    this.placeholder();
  }

  setMedia(item) {
    this.playerBox.replaceChildren();
    this.media = null;
    this.track = null;
    const src = item.mediaUrl;
    this.attach.hidden = !!src || !item.historyId;
    if (!src) {
      this.body.classList.add("audio-only");
      return;
    }
    const isVideo = item.hasVideo ?? item.file?.type.startsWith("video");
    this.body.classList.toggle("audio-only", !isVideo);
    const media = el(isVideo ? "video" : "audio", { controls: true, preload: "metadata", src, playsInline: true });
    this.playerBox.append(media);
    this.media = media;
    if (isVideo) {
      // Subtítulos en vivo sobre el video: cada segmento nuevo se añade como cue
      this.track = media.addTextTrack("captions", "Transcript", item.language || "und");
      this.track.mode = "showing";
      for (const s of item.segments) this.addCue(s);
    }
    media.addEventListener("timeupdate", () => this.sync());
  }

  addCue(s) {
    if (!this.track || !window.VTTCue) return;
    try { this.track.addCue(new VTTCue(s.start, Math.max(s.end, s.start + 0.3), s.text)); } catch { /* cue inválida */ }
  }

  placeholder() {
    const ph = this.box.querySelector(".seg-placeholder");
    const busy = ["uploading", "queued", "processing"].includes(this.item?.status);
    if (this.rows.length || (!busy && this.item?.status !== "done")) return ph?.remove();
    const msg = busy ? t("waiting") : t("noSpeech");
    if (ph) ph.textContent = msg;
    else this.box.append(el("div", { className: "seg-placeholder", textContent: msg }));
  }

  /** Añade un segmento (llamado en streaming). */
  append(s, live = true) {
    this.box.querySelector(".seg-placeholder")?.remove();
    const txt = el("span", { className: "txt" });
    const row = el("div", { className: "seg", role: "button", tabIndex: -1 }, el("time", { textContent: fmtTime(s.start) }), txt);
    const entry = { row, s, txt };
    this.renderText(entry);
    row.addEventListener("click", () => {
      if (!this.media) return;
      this.media.currentTime = s.start + 0.01;
      this.media.play().catch(() => {});
      this.userScrollAt = 0;
    });
    this.rows.push(entry);
    if (live) this.addCue(s);
    const nearBottom = this.box.scrollHeight - this.box.scrollTop - this.box.clientHeight < 80;
    this.box.append(row);
    if (live && this.query) this.applyQuery(entry);
    // Mientras se procesa (sin reproducir) seguimos el final del texto, salvo que el usuario haya subido
    if (live && nearBottom && (!this.media || this.media.paused)) this.box.scrollTop = this.box.scrollHeight;
  }

  renderText(entry) {
    const { s, txt } = entry;
    txt.replaceChildren();
    if (this.query) {
      const parts = s.text.split(new RegExp(`(${escapeRe(this.query)})`, "ig"));
      parts.forEach((p, i) => txt.append(i % 2 ? el("mark", { textContent: p }) : p));
    } else if (s.words?.length) {
      s.words.forEach((w, i) => {
        const span = el("span", { className: "word", textContent: w.word });
        span.dataset.start = w.start;
        span.dataset.end = w.end;
        txt.append(i ? " " : "", span);
      });
    } else {
      txt.textContent = s.text;
    }
  }

  setQuery(q) {
    this.query = q.trim();
    let n = 0;
    for (const entry of this.rows) n += this.applyQuery(entry);
    this.count.textContent = this.query ? `${n} ${t("matches")}` : "";
  }

  applyQuery(entry) {
    const hit = !this.query || entry.s.text.toLowerCase().includes(this.query.toLowerCase());
    entry.row.classList.toggle("hidden-by-search", !hit);
    this.renderText(entry);
    return this.query && hit ? 1 : 0;
  }

  jumpToMatch(dir) {
    const visible = this.rows.filter((r) => !r.row.classList.contains("hidden-by-search"));
    if (!visible.length || !this.media) return;
    const now = this.media.currentTime;
    const next = dir > 0 ? visible.find((r) => r.s.start > now + 0.05) || visible[0]
                         : [...visible].reverse().find((r) => r.s.start < now - 0.5) || visible.at(-1);
    this.media.currentTime = next.s.start + 0.01;
  }

  sync() {
    const tNow = this.media.currentTime;
    let current = null;
    for (const entry of this.rows) {
      if (tNow >= entry.s.start && tNow < entry.s.end) { current = entry; break; }
    }
    if (current !== this.lastCurrent) {
      this.lastCurrent?.row.classList.remove("current");
      this.lastCurrent?.row.querySelectorAll(".word.current").forEach((w) => w.classList.remove("current"));
      current?.row.classList.add("current");
      const idle = performance.now() - this.userScrollAt > 4000;
      if (current && this.follow.checked && idle) current.row.scrollIntoView({ block: "center", behavior: "smooth" });
      this.lastCurrent = current;
    }
    if (current) {
      current.row.querySelectorAll(".word").forEach((w) => w.classList.toggle("current", tNow >= +w.dataset.start && tNow < +w.dataset.end));
    }
  }

  text() {
    return this.rows.map((r) => r.s.text).join("\n");
  }
}
