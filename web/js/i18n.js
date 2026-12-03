const STRINGS = {
  es: {
    modeFile: "Archivo", modeLive: "En vivo", history: "Historial", new: "+ Nuevo",
    historyEmpty: "Tus transcripciones aparecerán aquí.",
    dropTitle: "Arrastra un video o audio aquí",
    dropSub: "o haz clic para elegir · MP4, MOV, MKV, WebM, MP3, M4A, WAV, notas de WhatsApp…",
    private: "100% local · nada sale de tu computadora",
    language: "Idioma", auto: "Detectar automáticamente", wordTs: "Resaltar palabra por palabra",
    copy: "Copiar", copied: "Copiado", export: "Exportar ▾", delete: "Eliminar", confirmDelete: "¿Eliminar? Clic otra vez",
    deleted: "Eliminado", cancel: "Cancelar", cancelled: "Cancelado",
    attach: "Vincula el archivo original para reproducirlo junto al texto",
    search: "Buscar en la transcripción", follow: "Seguir reproducción",
    micStart: "Empezar a dictar", micStop: "Detener",
    liveHint: "El texto aparece mientras hablas. Una pausa larga empieza un párrafo nuevo; puedes editar el texto.",
    clear: "Limpiar", openSaved: "Ver en historial", liveSaved: "Dictado guardado en el historial",
    liveEmpty: "Pulsa «Empezar a dictar» y habla con normalidad…",
    listening: "Escuchando…", connecting: "Conectando…", micDenied: "No se pudo usar el micrófono",
    uploading: "Subiendo", queued: "En cola", queuedPos: "En cola · posición", decoding: "Preparando audio…",
    loadingModel: "Cargando el modelo…", downloadingModel: "Descargando el modelo (solo la primera vez, ~1.6 GB)…",
    transcribing: "Transcribiendo", realtime: "× tiempo real", remaining: "quedan", done: "Listo",
    processedIn: "procesado en", error: "Error",
    waiting: "El texto irá apareciendo aquí mientras se procesa…", noSpeech: "No se detectó voz.",
    modelReady: "Modelo listo", modelLoading: "Cargando modelo", modelDownloading: "Descargando modelo",
    modelError: "Error del modelo", modelIdle: "Modelo en espera",
    exportTxt: "Texto", exportSrt: "Subtítulos", exportVtt: "Subtítulos web", exportMd: "Markdown", exportJson: "Datos + tiempos",
    matches: "resultados", inProgress: "en proceso", dictation: "Dictado",
  },
  en: {
    modeFile: "File", modeLive: "Live", history: "History", new: "+ New",
    historyEmpty: "Your transcripts will show up here.",
    dropTitle: "Drop a video or audio file here",
    dropSub: "or click to choose · MP4, MOV, MKV, WebM, MP3, M4A, WAV, WhatsApp voice notes…",
    private: "100% local · nothing leaves your computer",
    language: "Language", auto: "Detect automatically", wordTs: "Highlight word by word",
    copy: "Copy", copied: "Copied", export: "Export ▾", delete: "Delete", confirmDelete: "Delete? Click again",
    deleted: "Deleted", cancel: "Cancel", cancelled: "Cancelled",
    attach: "Attach the original file to play it alongside the text",
    search: "Search the transcript", follow: "Follow playback",
    micStart: "Start dictating", micStop: "Stop",
    liveHint: "Text appears as you speak. A long pause starts a new paragraph; you can edit the text.",
    clear: "Clear", openSaved: "Open in history", liveSaved: "Dictation saved to history",
    liveEmpty: "Press “Start dictating” and speak normally…",
    listening: "Listening…", connecting: "Connecting…", micDenied: "Could not use the microphone",
    uploading: "Uploading", queued: "Queued", queuedPos: "Queued · position", decoding: "Preparing audio…",
    loadingModel: "Loading the model…", downloadingModel: "Downloading the model (first time only, ~1.6 GB)…",
    transcribing: "Transcribing", realtime: "× real time", remaining: "left", done: "Done",
    processedIn: "processed in", error: "Error",
    waiting: "Text will appear here as it is processed…", noSpeech: "No speech detected.",
    modelReady: "Model ready", modelLoading: "Loading model", modelDownloading: "Downloading model",
    modelError: "Model error", modelIdle: "Model idle",
    exportTxt: "Text", exportSrt: "Subtitles", exportVtt: "Web subtitles", exportMd: "Markdown", exportJson: "Data + timings",
    matches: "matches", inProgress: "in progress", dictation: "Dictation",
  },
};

let lang = localStorage.getItem("uiLang") || (navigator.language || "es").slice(0, 2);
if (!STRINGS[lang]) lang = "en";

export const t = (key) => STRINGS[lang][key] ?? STRINGS.es[key] ?? key;
export const uiLang = () => lang;

export function applyI18n(root = document) {
  document.documentElement.lang = lang;
  root.querySelectorAll("[data-i18n]").forEach((n) => (n.textContent = t(n.dataset.i18n)));
  root.querySelectorAll("[data-i18n-ph]").forEach((n) => (n.placeholder = t(n.dataset.i18nPh)));
  root.querySelectorAll("[data-i18n-aria]").forEach((n) => n.setAttribute("aria-label", t(n.dataset.i18nAria)));
}

export function toggleLang() {
  lang = lang === "es" ? "en" : "es";
  localStorage.setItem("uiLang", lang);
  applyI18n();
  return lang;
}
