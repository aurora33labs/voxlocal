export async function getJSON(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || `HTTP ${res.status}`);
  return res.json();
}

/** Sube con progreso (fetch no informa del progreso de subida). */
export function upload(file, fields, onProgress) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", file);
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    xhr.open("POST", "/api/transcribe");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve(xhr.response) : reject(new Error(xhr.response?.detail || `HTTP ${xhr.status}`)));
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.onabort = () => reject(new Error("abort"));
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}

/** Eventos del trabajo por SSE. EventSource reconecta solo y reenvía Last-Event-ID. */
export function jobEvents(jobId, onEvent) {
  const es = new EventSource(`/api/jobs/${jobId}/events`);
  es.onmessage = (m) => onEvent(JSON.parse(m.data));
  es.addEventListener("end", () => es.close());
  return es;
}
