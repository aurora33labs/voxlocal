/**
 * Texturas generadas al vuelo (sin binarios en el repo):
 * - Grano: losetas monocromas 256px (se muestran a 320px) con background-blend-mode: overlay.
 *   La amplitud se calcula para lograr ±2.4 % sobre la noche y ±4.5 % sobre medios tonos.
 * - Bayer 8×8: máscaras para los revelados (texto que aparece).
 * - Trama FM: escalera de densidades 12 → 25 → 50 → 75 % (+ violeta lleno en CSS).
 */

const ign = (x, y) => (52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1)) % 1; // ruido de gradiente intercalado (azul)

function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Ruido monocromo de paso alto (aprox. ruido azul): blanco − desenfoque 3×3. */
function grainTile(amplitude, seed) {
  const N = 256;
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const white = new Float32Array(N * N).map(rnd);
  const hp = new Float32Array(N * N);
  let max = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) sum += white[((y + dy + N) % N) * N + ((x + dx + N) % N)];
      const v = white[y * N + x] - sum / 9;
      hp[y * N + x] = v;
      max = Math.max(max, Math.abs(v));
    }
  }
  const c = canvas(N, N);
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(N, N);
  for (let i = 0; i < N * N; i++) {
    const g = Math.round(255 * (0.5 + (hp[i] / max) * amplitude));
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = g;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

const BAYER8 = (() => {
  const m = [[0, 2], [3, 1]];
  let b = m;
  for (let n = 2; n < 8; n *= 2) {
    const nb = [];
    for (let y = 0; y < n * 2; y++) {
      nb.push([]);
      for (let x = 0; x < n * 2; x++) nb[y].push(4 * b[y % n][x % n] + m[Math.floor(y / n)][Math.floor(x / n)]);
    }
    b = nb;
  }
  return b;
})();

function bayerMask(level) {
  const c = canvas(8, 8);
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(8, 8);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const on = BAYER8[y][x] / 64 < level;
      img.data[(y * 8 + x) * 4 + 3] = on ? 255 : 0;
    }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

function fmTile(density, rgb) {
  const N = 48;
  const c = canvas(N, N);
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (ign(x + 0.5, y + 0.5) < density) {
        const i = (y * N + x) * 4;
        [img.data[i], img.data[i + 1], img.data[i + 2]] = rgb;
        img.data[i + 3] = 255;
      }
    }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

export function installTextures() {
  const root = document.documentElement.style;
  // superficie de noche ≈ 9 % de luminancia → ±2.4 %; medios tonos ≈ 20 % → ±4.5 %
  root.setProperty("--grain-night", `url(${grainTile(0.024 / (2 * 0.09), 7)})`);
  root.setProperty("--grain-mid", `url(${grainTile(0.045 / (2 * 0.2), 13)})`);
  [0.25, 0.5, 0.75, 1].forEach((l, i) => root.setProperty(`--bayer-${i + 1}`, `url(${bayerMask(l)})`));
  [0.12, 0.25, 0.5, 0.75].forEach((d, i) => root.setProperty(`--fm-${i + 1}`, `url(${fmTile(d, [91, 46, 245])})`));
  document.documentElement.classList.add("textured");
}
