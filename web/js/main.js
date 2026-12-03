import { $, $$ } from "./util.js";
import { applyI18n, t, toggleLang, uiLang } from "./i18n.js";
import { getJSON } from "./api.js";
import { bindModeSwitch, initFileMode, openHistory, refreshHistory } from "./file.js";
import { initLiveMode } from "./live.js";

applyI18n();
$("#ui-lang").textContent = uiLang() === "es" ? "EN" : "ES";
$("#ui-lang").addEventListener("click", () => {
  $("#ui-lang").textContent = toggleLang() === "es" ? "EN" : "ES";
  $("#live-text").dataset.empty = t("liveEmpty");
  pollStatus();
});

function setMode(mode) {
  document.body.dataset.mode = mode;
  $$(".mode").forEach((b) => {
    const on = b.dataset.mode === mode;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on);
  });
  $$(".mode-panel").forEach((p) => p.classList.toggle("active", p.id === `mode-${mode}`));
}
$$(".mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
setMode("file");
bindModeSwitch(setMode);

// Barra lateral en móvil
$("#menu-btn").addEventListener("click", () => {
  $("#sidebar").classList.add("open");
  $("#scrim").hidden = false;
});
$("#scrim").addEventListener("click", () => {
  $("#sidebar").classList.remove("open");
  $("#scrim").hidden = true;
});

initFileMode();
initLiveMode((id, open) => (open ? openHistory(id) : refreshHistory()));

// Estado del modelo (se precarga al arrancar el servidor)
let statusTimer;
async function pollStatus() {
  clearTimeout(statusTimer);
  try {
    const { model } = await getJSON("/api/status");
    const pill = $("#model-pill");
    pill.className = `pill ${model.state}`;
    const label = { ready: "modelReady", loading: "modelLoading", downloading: "modelDownloading", error: "modelError", idle: "modelIdle" }[model.state];
    $("#model-text").textContent = t(label);
    pill.title = [model.model, model.device, model.error].filter(Boolean).join(" · ");
    if (model.state !== "ready") statusTimer = setTimeout(pollStatus, 1500);
  } catch {
    statusTimer = setTimeout(pollStatus, 3000);
  }
}
pollStatus();
