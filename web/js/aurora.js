/**
 * Aurora: la única luz con degradado. Un solo matiz
 * #0B0A13 → #160E40 → #5B2EF5 → #A28FFF → #D1C7FF, chispas lima en la cresta (umbral de ruido azul),
 * grano por hash fijo a pantalla que salta a 12 Hz, anti-banding ±1/255 y bordes que se deshacen
 * en dither estocástico de 1px (sin gradiente de fundido).
 */

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
uniform vec2 res;
uniform float t;
uniform float tick;   // floor(tiempo * 12): el grano salta como película
uniform vec2 edge;    // banda de disolución (px): x lados/arriba, y abajo
uniform float energy; // 1 en reposo; sube al pasar el cursor y al arrastrar un archivo
uniform vec2 pointer; // x del cursor (0–1), fuerza

float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); } // ruido azul
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }

vec3 ramp(float x){
  vec3 c0 = vec3(0.043, 0.039, 0.075); // #0B0A13
  vec3 c1 = vec3(0.086, 0.055, 0.251); // #160E40
  vec3 c2 = vec3(0.357, 0.180, 0.961); // #5B2EF5
  vec3 c3 = vec3(0.635, 0.561, 1.000); // #A28FFF
  vec3 c4 = vec3(0.820, 0.780, 1.000); // #D1C7FF
  x = clamp(x, 0.0, 1.0) * 4.0;
  if (x < 1.0) return mix(c0, c1, x);
  if (x < 2.0) return mix(c1, c2, x - 1.0);
  if (x < 3.0) return mix(c2, c3, x - 2.0);
  return mix(c3, c4, x - 3.0);
}

void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 uv = fc / res;
  float asp = res.x / res.y;
  float x = uv.x * asp;

  // Cortinas en perspectiva: tres capas a distinta profundidad. Cada una es una línea base
  // ondulante (el borde inferior, más brillante) de la que suben rayos verticales que se apagan.
  float I = 0.0;
  for (int k = 0; k < 3; k++){
    float fk = float(k);
    float depth = 1.0 + fk * 0.7;                 // las capas lejanas son más planas y tenues
    float sx = x / depth;
    float drift = t * (0.012 + 0.006 * fk);
    float fold = 0.08 * sin(sx * 1.6 + drift * 6.0 + fk * 2.1) + 0.12 * (fbm(vec2(sx * 0.7 + drift, fk * 5.1)) - 0.5);
    float lift = max(0.0, (440.0 - res.y) / 440.0) * 0.28;   // escenarios bajos: la luz sube para no tapar el texto
    float base = 0.60 + lift + fk * 0.08 + fold / depth - (energy - 1.0) * 0.06;
    float d = uv.y - base;
    // rayos: ruido muy estirado en vertical, afilado para que sean finos
    float rays = fbm(vec2(sx * 14.0 + drift * 8.0, uv.y * 0.35 - drift));
    rays = pow(smoothstep(0.25, 0.85, rays), 1.6);
    float edgeGlow = exp(-abs(d) * 38.0);         // borde inferior intenso
    float rise = exp(-max(d, 0.0) * (2.0 + fk * 0.8)) * smoothstep(-0.015, 0.0, d);
    I += (rise * (0.35 + 0.9 * rays) + edgeGlow * 0.55) * (1.0 - fk * 0.28);
  }
  I *= 0.55 * energy;
  // el cursor enciende la cortina a su alrededor
  I *= 1.0 + 0.45 * pointer.y * exp(-pow((uv.x - pointer.x) * asp * 2.4, 2.0));

  vec3 col = ramp(pow(I, 1.15));

  // Chispas lima en la cresta (≈6 % de los píxeles más altos), umbral de ruido azul
  float crest = smoothstep(0.86, 1.05, I);
  if (crest > 0.0 && ign(fc + tick * 7.0) > 1.0 - crest * 0.12) col = mix(col, vec3(0.831, 0.973, 0.290), 0.85); // #D4F84A

  // Grano por hash, fijo a pantalla, 12 Hz; fuerza según luminancia (48 % negros, máx. medios, 40 % claros)
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float s = lum < 0.5 ? mix(0.48, 1.0, lum / 0.5) : mix(1.0, 0.40, (lum - 0.5) / 0.5);
  col += (hash(fc + tick * 13.17) - 0.5) * 0.085 * s;
  col += (hash(fc * 1.7 + 3.1) - 0.5) / 255.0; // anti-banding

  // Bordes: dither estocástico 1px (ruido azul), sin fundido
  float dl = min(min(fc.x, res.x - fc.x), res.y - fc.y) / edge.x;
  float db = fc.y / edge.y;
  float keep = smoothstep(0.0, 1.0, min(dl, db));
  if (ign(fc) > keep) discard;

  gl_FragColor = vec4(col, 1.0);
}`;

export function mountAurora(canvas) {
  const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: true, alpha: true, powerPreference: "low-power" });
  if (!gl) return { pause() {}, resume() {}, setEnergy() {}, setPointer() {} };

  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(prog, n);
  const uRes = u("res"), uT = u("t"), uTick = u("tick"), uEdge = u("edge"), uEnergy = u("energy"), uPointer = u("pointer");
  // valores suavizados hacia su objetivo en cada cuadro
  const st = { energy: 1, energyTo: 1, px: 0.5, pxTo: 0.5, pw: 0, pwTo: 0 };

  // 1 px de lienzo = 1 px CSS: el grano y el dither quedan fijos a la pantalla
  const fit = () => {
    const w = Math.max(1, Math.round(canvas.clientWidth)), h = Math.max(1, Math.round(canvas.clientHeight));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
  };
  new ResizeObserver(() => { fit(); if (!running) draw(performance.now()); }).observe(canvas);

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const t0 = performance.now() - 40000;
  let running = false, raf = 0, last = 0, visible = true;

  function draw(now) {
    const sec = reduced ? 48 : (now - t0) / 1000;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uT, sec);
    gl.uniform1f(uTick, Math.floor(sec * 12));
    gl.uniform2f(uEdge, Math.min(110, canvas.width * 0.1), Math.min(160, canvas.height * 0.3));
    const k = reduced ? 1 : 0.08;
    st.energy += (st.energyTo - st.energy) * k;
    st.px += (st.pxTo - st.px) * (reduced ? 1 : 0.12);
    st.pw += (st.pwTo - st.pw) * k;
    gl.uniform1f(uEnergy, st.energy);
    gl.uniform2f(uPointer, st.px, st.pw);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / 30) return; // 30 fps bastan: el grano va a 12 Hz
    last = now;
    draw(now);
  }
  const start = () => {
    if (running || reduced || !visible || document.hidden) return;
    running = true;
    raf = requestAnimationFrame(loop);
  };
  const stop = () => { running = false; cancelAnimationFrame(raf); };

  new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? start() : stop(); }).observe(canvas);
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  fit();
  draw(performance.now());
  start();
  return {
    pause: stop,
    resume: start,
    /** 1 = reposo, ~1.25 hover, ~1.7 arrastrando un archivo */
    setEnergy(v) { st.energyTo = v; if (reduced) draw(performance.now()); },
    /** x en 0–1 relativo al lienzo, o null para soltar */
    setPointer(x) { if (x == null) st.pwTo = 0; else { st.pxTo = x; st.pwTo = 1; } },
  };
}
