// "light" layers: GLSL passes drawn on the graphics card in high dynamic range, then bloom and film-like tone mapping.
const LIGHT_HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform vec2 R; uniform float T; uniform float P[8]; uniform sampler2D tex0, tex1, tex2, tex3, prev;
`;
const FULL_VERT = `#version 300 es
void main(){ gl_Position = vec4(vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.), 0., 1.); }`;
const SPARK_MAIN = `
uniform float trail; out vec2 q; flat out vec3 col; flat out vec2 seg;
void main(){
  vec2 a, b; float s = 0., s2 = 0.; vec3 c = vec3(0.), c2; a = b = vec2(0.);
  spark(gl_InstanceID, T, a, s, c); gl_Position = vec4(2., 2., 2., 1.);
  if (s <= 0.) return;
  b = a; if (trail > 0.) { spark(gl_InstanceID, T - trail, b, s2, c2); if (s2 <= 0.) b = a; }
  vec2 d = a - b; float n = length(d); vec2 u = n > .001 ? d / n : vec2(1., 0.), v = vec2(-u.y, u.x); float r = max(s, .6) * 2.6;
  float x = (gl_VertexID & 1) == 0 ? -r : n + r, y = (gl_VertexID & 2) == 0 ? -r : r;
  q = vec2(x, y); seg = vec2(n, max(s, .6)); float dim = min(1., s / .6); col = c * dim * dim / sqrt(1. + n / (3. * seg.y));
  vec2 p = b + u * x + v * y; gl_Position = vec4(p / R * 2. - 1., 0., 1.);
}`;
const SPARK_FRAG = `#version 300 es
precision highp float; in vec2 q; flat in vec3 col; flat in vec2 seg; out vec4 o;
void main(){ float x = clamp(q.x, 0., seg.x), d = length(q - vec2(x, 0.)) / seg.y, k = seg.x > .5 ? x / seg.x : 1.; o = vec4(col * exp(-d * d * 1.6) * mix(.04, 1., k * k), 1.); }`;
const DOWN = `out vec4 o; void main(){ vec2 u = gl_FragCoord.xy / R, h = P[0] / R * .5; vec3 c = texture(tex0, u).rgb * 4.;
  c += texture(tex0, u + h * vec2(1., 1.)).rgb + texture(tex0, u + h * vec2(-1., 1.)).rgb + texture(tex0, u + h * vec2(1., -1.)).rgb + texture(tex0, u - h).rgb; o = vec4(min(c / 8., vec3(400.)), 1.); }`;
const UP = `out vec4 o; void main(){ vec2 u = gl_FragCoord.xy / R, h = 1. / R; vec3 c = vec3(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(tex0, u + h * vec2(x, y) * 1.6).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); o = vec4(c / 16. * P[0], 1.); }`;
const FINISH = `out vec4 o; float n(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main(){ vec2 u = gl_FragCoord.xy / R; vec3 c = (texture(tex0, u).rgb + texture(tex1, u).rgb * P[1]) * P[0];
  c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14); c = pow(clamp(c, 0., 1.), vec3(1. / 2.2)); o = vec4(c + (n(gl_FragCoord.xy) - .5) / 255., 1.); }`;
let glx = null;
const glProgs = new Map(), glTex = new Map(), glLoading = new Map();
let resets = []; // when the card was reset: after three times in ten seconds, the layer is not tried again by itself
function lightGL() {
  if (glx?.gl.isContextLost()) { glx = null; glProgs.clear(); glTex.clear(); const e = new Error("The graphics card was reset. Try again."); const now = performance.now(); resets = [...resets.filter((x) => now - x < 10000), now]; e.reload = resets.length <= 3; throw e; }
  if (glx) return glx;
  const canvas = document.createElement("canvas"), gl = canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  if (!gl || !gl.getExtension("EXT_color_buffer_float")) throw new Error("Light layers need WebGL 2 with float colour.");
  gl.getExtension("OES_texture_float_linear"); gl.getExtension("EXT_float_blend");
  return (glx = { canvas, gl, W: 0, H: 0, sizes: new Map() });
}
function glProgram(vert, frag) {
  const key = vert + "\0" + frag; const known = glProgs.get(key); if (known instanceof Error) throw known; if (known) return known;
  const { gl } = lightGL(), p = gl.createProgram(), made = [], fail = (log) => { for (const s of made) gl.deleteShader(s); gl.deleteProgram(p); lightGL(); const e = new Error("Light layer code: " + log); glProgs.set(key, e); throw e; };
  if (glProgs.size > 200) { for (const x of glProgs.values()) if (x.p) gl.deleteProgram(x.p); glProgs.clear(); }
  for (const [kind, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(kind); made.push(s); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) fail(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) fail(gl.getProgramInfoLog(p));
  for (const s of made) gl.deleteShader(s);
  const at = {}; for (const n of ["R", "T", "P", "trail", "tex0", "tex1", "tex2", "tex3", "prev"]) at[n] = gl.getUniformLocation(p, n);
  const out = { p, at }; glProgs.set(key, out); return out;
}
function glTexture(w, h, data, f32) {
  const { gl } = lightGL(), t = gl.createTexture(); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, f32 ? gl.RGBA32F : gl.RGBA16F, w, h, 0, gl.RGBA, f32 ? gl.FLOAT : gl.HALF_FLOAT, data);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, f32 ? gl.NEAREST : gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  return t;
}
// How far each point is from the edge of the letters, in units of the letter size: positive inside. For letters with depth.
function textField(spec) {
  const { c, px } = letters(spec), W = c.width, H = c.height, INF = 1e12;
  const line = (n, get, set) => { const v = [0], z = [-INF, INF]; let k = 0; const q = Float64Array.from({ length: n }, (_, i) => get(i)); for (let i = 1; i < n; i++) { let s; do { const r = v[k]; s = (q[i] + i * i - q[r] - r * r) / (2 * i - 2 * r); } while (s <= z[k] && --k > -1); k++; v[k] = i; z[k] = s; z[k + 1] = INF; } k = 0; for (let i = 0; i < n; i++) { while (z[k + 1] < i) k++; set(i, (i - v[k]) ** 2 + q[v[k]]); } };
  const dist = (inside) => { const g = new Float64Array(W * H); for (let i = 0; i < g.length; i++) { const a = px[i * 4 + 3] / 255, on = inside ? 1 - a : a; g[i] = on >= 1 ? 0 : on <= 0 ? INF : Math.max(0, 0.5 - on) ** 2; }
    for (let x = 0; x < W; x++) line(H, (i) => g[i * W + x], (i, v) => (g[i * W + x] = v)); for (let y = 0; y < H; y++) line(W, (i) => g[y * W + i], (i, v) => (g[y * W + i] = v)); return g; };
  const inn = dist(true), out = dist(false), d = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d[((H - 1 - y) * W + x) * 4] = (Math.sqrt(inn[y * W + x]) - Math.sqrt(out[y * W + x])) / 200;
  // A light blur takes the pixel steps out, so edges and bevels come out clean.
  for (let pass = 0; pass < 3; pass++) for (const step of [4, W * 4]) { const o = d.slice(); for (let i = step; i < d.length - step; i += 4) d[i] = o[i] * 0.5 + (o[i - step] + o[i + step]) * 0.25; }
  const { gl } = lightGL(), smooth = !!gl.getExtension("OES_texture_float_linear"), t = glTexture(W, H, d, true);
  if (smooth) for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  return t;
}
function letters(spec) {
  const c = document.createElement("canvas"), S = 200, x = c.getContext("2d", { willReadFrequently: true }), font = `${spec.weight ?? 800} ${S}px ${spec.font ? JSON.stringify(spec.font) + "," : ""}Inter,"Helvetica Neue",Arial,sans-serif`;
  const lines = String(spec.text).split("\n"); x.font = font; const w = Math.max(...lines.map((s) => x.measureText(s).width)) + 40, lead = S * (spec.leading ?? 0.95), h = lead * lines.length + S * 0.4;
  c.width = Math.ceil(w); c.height = Math.ceil(h); x.font = font; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#fff"; lines.forEach((s, i) => x.fillText(s, w / 2, h / 2 + (i - (lines.length - 1) / 2) * lead));
  return { c, w, h, S, px: x.getImageData(0, 0, c.width, c.height).data };
}
// Points spread evenly over the letters of a text: x and y in units of the letter size, centred, y up.
function textPoints(spec) {
  const { c, w, h, S, px } = letters(spec), on = [], edge = [], lit = (X, Y) => px[(Y * c.width + X) * 4 + 3] > 127;
  for (let Y = 2; Y < c.height - 2; Y++) for (let X = 2; X < c.width - 2; X++) if (lit(X, Y)) { on.push([X, Y]); if (!lit(X - 2, Y) || !lit(X + 2, Y) || !lit(X, Y - 2) || !lit(X, Y + 2)) edge.push([X, Y]); }
  const n = spec.count ?? 20000, W = 512, H = Math.ceil(n / W), d = new Float32Array(W * H * 4); let s = 1234567; const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < W * H; i++) { const e = r() < (spec.edge ?? 0.35), from = e ? edge : on, q = from[Math.floor(r() * from.length)] || [w / 2, h / 2]; d.set([(q[0] + r() - 0.5 - c.width / 2) / S, (c.height / 2 - q[1] + r() - 0.5) / S, e ? 1 : 0, r()], i * 4); }
  return glTexture(W, H, d, true);
}
const texKeys = new WeakMap(); // projects are never changed in place, so a texture's key can be kept
const texKey = (x) => { let k = texKeys.get(x); if (!k) texKeys.set(x, (k = JSON.stringify(x))); return k; };
// Frees the textures that none of these layers use.
export function keepLight(layers) {
  const used = new Set(layers.flatMap((l) => (l.textures || []).map(texKey)));
  for (const [key, t] of glTex) if (!used.has(key)) { if (glx && !(t instanceof Error)) glx.gl.deleteTexture(t); glTex.delete(key); }
}
// Never rejects: a texture that cannot be made is remembered as its error, and drawing the layer reports it.
export function loadLight(layer) {
  return Promise.all((layer.textures || []).map((x) => {
    const key = texKey(x); if (glTex.has(key)) return; if (glLoading.has(key)) return glLoading.get(key);
    const job = makeTexture(x).catch((e) => { if (e.reload) return makeTexture(x); throw e; }).catch((e) => { glTex.set(key, new Error("Light layer texture: " + (e.message || e))); }).finally(() => glLoading.delete(key));
    glLoading.set(key, job); return job;
  }));
}
async function makeTexture(x) {
  const key = texKey(x);
  if (x.text !== undefined) return void glTex.set(key, x.field ? textField(x) : textPoints(x));
  if (x.data) { const n = Math.ceil(x.data.length / 4), d = new Float32Array(n * 4); d.set(x.data); return void glTex.set(key, glTexture(n, 1, d, true)); }
  const im = new Image(); im.src = x.src; await im.decode(); const { gl } = lightGL(), t = gl.createTexture(); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); glTex.set(key, t);
}
export function drawLight(layer, time, W, H, { params, bloom, exposure }) {
  const X = lightGL(), { gl, canvas } = X;
  if (X.W !== W || X.H !== H) { canvas.width = X.W = W; canvas.height = X.H = H; }
  // Buffers for the last few sizes are kept, so layers of different sizes do not rebuild them on every frame.
  const size = W + "x" + H; let bufs = X.sizes.get(size); X.sizes.delete(size);
  if (!bufs) {
    for (const [k, old] of X.sizes) if (X.sizes.size > 2) { for (const b of old) { gl.deleteTexture(b.t); gl.deleteFramebuffer(b.f); } X.sizes.delete(k); }
    const make = (w, h) => { const t = glTexture(w, h, null), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; };
    bufs = [make(W, H), make(W, H)]; for (let i = 1; i <= 7; i++) bufs.push(make(Math.max(1, W >> i), Math.max(1, H >> i)));
  }
  X.sizes.set(size, bufs);
  const [A, Z, ...mips] = bufs, tex = (layer.textures || []).map((x) => { const t = glTex.get(texKey(x)); if (t instanceof Error) throw t; if (!t && !glLoading.has(texKey(x))) { const e = new Error("A light layer texture is loading."); e.reload = true; throw e; } return t; });
  const run = (pr, to, { t = [], p = params, prev, add, count, trail = 0 }) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, to ? to.w : W, to ? to.h : H); gl.useProgram(pr.p);
    gl.uniform2f(pr.at.R, to ? to.w : W, to ? to.h : H); gl.uniform1f(pr.at.T, time); gl.uniform1fv(pr.at.P, p); gl.uniform1f(pr.at.trail, trail);
    [...t.slice(0, 4), ...Array(4)].slice(0, 4).concat(prev).forEach((x, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x || null); gl.uniform1i(pr.at[i < 4 ? "tex" + i : "prev"], i); });
    if (add) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); } else gl.disable(gl.BLEND);
    if (count) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); else gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  gl.bindFramebuffer(gl.FRAMEBUFFER, A.f); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  const own = [...params, ...Array(8).fill(0)].slice(0, 8), lib = layer.code || "";
  for (const s of layer.passes) {
    if (s.count) run(glProgram(LIGHT_HEAD + lib + s.code + SPARK_MAIN, SPARK_FRAG), A, { t: tex, p: own, add: true, count: s.count, trail: s.trail ?? 0 });
    else {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, A.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, Z.f); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      run(glProgram(FULL_VERT, LIGHT_HEAD + lib + s.code + "\nout vec4 lightOut; void main(){ lightOut = vec4(image(gl_FragCoord.xy), 1.); }"), A, { t: tex, p: own, prev: Z.t });
    }
  }
  const eight = (a, b = 0) => [a, b, 0, 0, 0, 0, 0, 0], head = LIGHT_HEAD;
  mips.forEach((m, i) => run(glProgram(FULL_VERT, head + DOWN), m, { t: [i ? mips[i - 1].t : A.t], p: eight(1) }));
  for (let i = mips.length - 1; i > 0; i--) run(glProgram(FULL_VERT, head + UP), mips[i - 1], { t: [mips[i].t], p: eight(0.92), add: true });
  run(glProgram(FULL_VERT, head + FINISH), null, { t: [A.t, mips[0].t], p: eight(exposure, bloom / 700) });
  lightGL(); // throws if the graphics card was reset while drawing
  return canvas;
}
