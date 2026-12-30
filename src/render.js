import { get, parseColor, isLive, worldAt, cameraAt, ease, rng, hash } from "./engine.js";
import { loadLight, keepLight, drawLight } from "./light.js";

const OPS = { normal: "source-over", add: "lighter" };
const pool = [];
let used = 0;
function surface(w, h) {
  const c = pool[used] || (pool[used] = document.createElement("canvas"));
  used++;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const x = c.getContext("2d");
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = "source-over"; x.filter = "none";
  x.clearRect(0, 0, w, h);
  return x;
}
// Safari has no canvas filters. There, layers are blurred with plain draws and letters with canvas shadows.
const FILTERS = typeof CanvasRenderingContext2D !== "undefined" && "filter" in CanvasRenderingContext2D.prototype;
function drawBlurred(ctx, src, r) {
  if (FILTERS) { ctx.filter = r >= 0.2 ? `blur(${r}px)` : "none"; ctx.drawImage(src, 0, 0); ctx.filter = "none"; return; }
  if (r < 0.2) { ctx.drawImage(src, 0, 0); return; }
  // Shrink until the radius is at most 2 pixels, blur across and then down, and stretch the result back.
  const keep = used, W = src.width, H = src.height, pad = Math.ceil(r * 3);
  let f = 1; while (r / f > 2) f *= 2;
  const w = Math.ceil((W + pad * 2) / f), h = Math.ceil((H + pad * 2) / f);
  let a = surface(w * f, h * f); a.drawImage(src, pad, pad);
  for (let k = f; k > 1; k /= 2) { const b = surface((w * k) / 2, (h * k) / 2); b.drawImage(a.canvas, 0, 0, b.canvas.width, b.canvas.height); a = b; }
  // Shrinking and stretching blur a little by themselves, so take that off the radius.
  const q = Math.sqrt(Math.max(0.09, (r / f) ** 2 - (f > 1 ? 0.25 : 0))), n = Math.ceil(q * 3), weight = [];
  for (let i = -n; i <= n; i++) weight.push(Math.exp((-i * i) / (2 * q * q)));
  const sum = weight.reduce((x, y) => x + y);
  for (const [dx, dy] of [[1, 0], [0, 1]]) { const b = surface(w, h); b.globalCompositeOperation = "lighter"; weight.forEach((v, i) => { b.globalAlpha = v / sum; b.drawImage(a.canvas, dx * (i - n), dy * (i - n)); }); a = b; }
  ctx.drawImage(a.canvas, 0, 0, w, h, -pad, -pad, w * f, h * f);
  used = keep;
}
const images = new Map();
let pinned = []; // the light layers of a film being exported, whose textures must stay
export function loadImages(doc, pin) {
  const lights = doc.layers.filter((l) => l.type === "light"); if (pin !== undefined) pinned = pin ? lights : []; keepLight([...lights, ...pinned]);
  return Promise.all([...lights.map(loadLight), ...doc.layers.filter((l) => l.type === "image" && l.src && !images.has(l.src)).map((l) => {
    const im = new Image(); im.src = l.src;
    return im.decode().then(() => images.set(l.src, im), () => {});
  })]);
}
const FONT = '"Inter","SF Pro Display","Helvetica Neue",Arial,sans-serif';
let mctx;
const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter() : null;
const split = (s) => (segmenter ? [...segmenter.segment(s)].map((x) => x.segment) : [...s]);

// Position of every letter, relative to the block centre
const layouts = new Map();
export function layoutText(l, t) {
  mctx ||= document.createElement("canvas").getContext("2d");
  const size = get(l, "size", t), track = (get(l, "tracking", t) / 1000) * size, lead = (get(l, "leading", t) / 100) * size;
  const font = `${l.weight ?? 700} ${size}px ${l.font ? JSON.stringify(l.font) + "," : ""}${FONT}`;
  const key = [font, track, lead, l.align, l.text].join("|");
  if (layouts.has(key)) return layouts.get(key);
  if (layouts.size > 300) layouts.clear();
  mctx.font = font;
  const lines = l.text.split("\n"), glyphs = [];
  let word = 0, W = 0;
  const rows = lines.map((s) => {
    const cs = split(s), long = cs.length > 400; let str = "", sum = 0;
    const row = cs.map((c, i) => { const w = mctx.measureText(c).width, x = (long ? sum : mctx.measureText(str + c).width - w) + i * track; if (long) sum += w; else str += c; return { c, x, w }; });
    const w = (long ? sum : mctx.measureText(str).width) + Math.max(0, cs.length - 1) * track;
    W = Math.max(W, w);
    return { row, w };
  });
  const H = lead * (lines.length - 1) + size;
  rows.forEach(({ row, w }, line) => {
    const off = l.align === "left" ? -W / 2 : l.align === "right" ? W / 2 - w : -w / 2;
    let gap = true;
    for (const g of row) {
      if (/\s/.test(g.c)) { gap = true; continue; }
      if (gap) { word++; gap = false; }
      glyphs.push({ c: g.c, x: off + g.x + g.w / 2, y: -H / 2 + size * 0.5 + line * lead, char: glyphs.length, word: word - 1, line });
    }
  });
  const out = { font, glyphs, W, H, size, counts: { char: glyphs.length, word, line: lines.length } };
  layouts.set(key, out);
  return out;
}
const shuffles = new Map();
function order(i, n, how, seed) {
  if (how === "reverse") return n - 1 - i;
  if (how === "center") return Math.abs(i - (n - 1) / 2);
  if (how === "random") {
    const key = n + ":" + seed;
    if (!shuffles.has(key)) {
      if (shuffles.size > 200) shuffles.clear();
      const r = rng(seed), a = [...Array(n).keys()];
      for (let k = n - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; }
      shuffles.set(key, a);
    }
    return shuffles.get(key)[i];
  }
  return i;
}
function paintStyle(ctx, l, t, w, h) {
  const a = get(l, "fill", t), b = get(l, "fill2", t);
  if (!a || !b) return a;
  const r = (get(l, "gradientAngle", t) * Math.PI) / 180, dx = (Math.cos(r) * w) / 2, dy = (Math.sin(r) * h) / 2;
  const g = ctx.createLinearGradient(-dx, -dy, dx, dy);
  g.addColorStop(0, a); g.addColorStop(1, b);
  return g;
}
const pathCache = new Map();
function svgPath(d) {
  if (!pathCache.has(d)) {
    if (pathCache.size > 500) pathCache.clear();
    const el = document.createElementNS("http://www.w3.org/2000/svg", "path"); el.setAttribute("d", d);
    let len = 0, box = null;
    try { len = el.getTotalLength(); const pts = []; for (let i = 0; i <= 64 && len; i++) pts.push(el.getPointAtLength((len * i) / 64)); if (pts.length) { const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y); box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; } } catch { /* not a usable path */ }
    pathCache.set(d, { path: new Path2D(d), len, box });
  }
  return pathCache.get(d);
}
function shape(l, t) {
  const g = (k) => get(l, k, t);
  if (l.type === "path") return svgPath(l.d);
  const p = new Path2D();
  let len = 0, w, h;
  if (l.type === "rect") {
    w = g("width"); h = g("height"); const r = Math.min(g("radius"), w / 2, h / 2);
    p.roundRect(-w / 2, -h / 2, w, h, r); len = 2 * (w + h) - 8 * r + 2 * Math.PI * r;
  } else if (l.type === "ellipse") {
    w = g("width"); h = g("height"); p.ellipse(0, 0, w / 2, h / 2, 0, -Math.PI / 2, Math.PI * 1.5);
    const a = w / 2, b = h / 2; len = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  } else {
    const n = Math.round(g("points")), R = g("outer"), r = g("inner"); w = h = R * 2; let q = null;
    for (let i = 0; i <= n * 2; i++) { const a = (i * Math.PI) / n - Math.PI / 2, k = i % 2 ? r : R, pt = [Math.cos(a) * k, Math.sin(a) * k]; if (q) { p.lineTo(...pt); len += Math.hypot(pt[0] - q[0], pt[1] - q[1]); } else p.moveTo(...pt); q = pt; }
    p.closePath();
  }
  return { path: p, len, box: [-w / 2, -h / 2, w / 2, h / 2] };
}
export function boundsOf(l, t) {
  if (l.type === "text") { const m = layoutText(l, t); return [-m.W / 2, -m.H / 2, m.W / 2, m.H / 2]; }
  if (l.type === "image" || l.type === "light") { const w = get(l, "width", t), h = get(l, "height", t); return [-w / 2, -h / 2, w / 2, h / 2]; }
  if (l.type === "null" || l.type === "camera") return [-40, -40, 40, 40];
  if (l.type === "particles") { const w = Math.max(80, get(l, "areaWidth", t)), h = Math.max(80, get(l, "areaHeight", t)); return [-w / 2, -h / 2, w / 2, h / 2]; }
  return shape(l, t).box || [-40, -40, 40, 40];
}

function drawText(ctx, l, t) {
  const m = layoutText(l, t), fill = paintStyle(ctx, l, t, m.W, m.H) ?? "#ffffff", sw = get(l, "strokeWidth", t), stroke = get(l, "stroke", t);
  ctx.font = m.font; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  const base = ctx.globalAlpha, start = l.in ?? 0;
  for (const g of m.glyphs) {
    let x = 0, y = 0, s = 1, r = 0, o = 1, b = 0;
    for (const a of l.animate || []) {
      const i = order(g[a.by], m.counts[a.by], a.order, hash(l.id));
      let k = ease(a.ease ?? "out", a.duration ? (t - start - a.start - i * a.stagger) / a.duration : t - start - a.start - i * a.stagger >= 0 ? 1 : 0);
      if (a.mode !== "out") k = 1 - k;
      const f = a.from;
      x += (f.x || 0) * k; y += (f.y || 0) * k; r += (f.rotation || 0) * k; b += (f.blur || 0) * Math.max(0, k);
      if (f.scale !== undefined) s *= 1 + (f.scale / 100 - 1) * k;
      if (f.opacity !== undefined) o *= Math.min(1, Math.max(0, 1 + (f.opacity / 100 - 1) * k));
    }
    if (o <= 0.002 || s === 0) continue;
    ctx.save();
    ctx.globalAlpha = base * o;
    // Canvas filters work in device pixels, so scale the blur with the current matrix.
    const q = b > 0.2 && ctx.getTransform(), soft = q ? b * Math.hypot(q.a, q.b) : 0;
    if (soft && FILTERS) ctx.filter = `blur(${soft}px)`;
    const plain = x === 0 && y === 0 && s === 1 && r === 0;
    if (!plain) { ctx.translate(g.x + x, g.y + y); ctx.rotate((r * Math.PI) / 180); ctx.scale(s, s); ctx.translate(-g.x, -g.y); }
    // Safari's shadows ignore the canvas opacity, so a shadow's own color carries all of it and the letter is drawn solid.
    const ink = (x, c) => { if (!x.shadowBlur) return c; const [r, g, b, a] = parseColor(c); x.shadowColor = `rgba(${r},${g},${b},${(a / 255) * base * o})`; return "#000"; };
    const letter = (x) => {
      if (stroke && sw) { x.strokeStyle = ink(x, stroke); x.lineWidth = sw; x.strokeText(g.c, g.x, g.y); }
      if (get(l, "fill", t) !== null || !stroke) { x.fillStyle = ink(x, fill); x.fillText(g.c, g.x, g.y); }
    };
    if (!soft || FILTERS) letter(ctx);
    else if (typeof fill === "string") {
      // Only the shadow lands on the canvas: the letter itself is drawn far off its left edge.
      const far = ctx.canvas.width * 4, m0 = ctx.getTransform();
      ctx.globalAlpha = 1; ctx.shadowBlur = soft * 2; ctx.shadowOffsetX = far; ctx.shadowOffsetY = 0;
      ctx.setTransform(m0.a, m0.b, m0.c, m0.d, m0.e - far, m0.f); letter(ctx);
    } else {
      const keep = used, s0 = surface(ctx.canvas.width, ctx.canvas.height);
      s0.font = ctx.font; s0.textAlign = ctx.textAlign; s0.textBaseline = ctx.textBaseline; s0.lineJoin = ctx.lineJoin; s0.setTransform(ctx.getTransform()); letter(s0);
      ctx.setTransform(1, 0, 0, 1, 0, 0); drawBlurred(ctx, s0.canvas, soft); used = keep;
    }
    ctx.restore();
  }
}
function drawParticles(ctx, l, t) {
  const g = (k) => get(l, k, t), start = l.in ?? 0, rate = g("rate"), life = g("life"), age0 = t - start;
  if (rate <= 0) return;
  const last = Math.floor(age0 * rate), first = Math.max(0, last - 20000, Math.ceil((age0 - life * 1.3) * rate));
  const base = ctx.globalAlpha, seed = hash(l.id + (l.seed ?? 0));
  const dir = g("direction"), spread = g("spread"), speed = g("speed"), grav = g("gravity"), size = g("particleSize"), aw = g("areaWidth"), ah = g("areaHeight");
  ctx.fillStyle = g("fill");
  for (let i = first; i <= last; i++) {
    const r = rng(seed + i * 7919), L = life * (0.7 + r() * 0.6), a = age0 - i / rate;
    const an = ((dir + (r() - 0.5) * spread) * Math.PI) / 180, v = speed * (0.4 + r() * 0.6), px = (r() - 0.5) * aw, py = (r() - 0.5) * ah, sz = size * (0.4 + r() * 0.9);
    if (a < 0 || a >= L) continue;
    const k = a / L;
    ctx.globalAlpha = base * Math.min(1, k * 8) * (1 - k);
    ctx.beginPath(); ctx.arc(px + Math.cos(an) * v * a, py + Math.sin(an) * v * a + 0.5 * grav * a * a, Math.max(0, (sz / 2) * (1 - k * 0.5)), 0, 7); ctx.fill();
  }
  ctx.globalAlpha = base;
}
function drawContent(ctx, l, t) {
  if (l.type === "text") return drawText(ctx, l, t);
  if (l.type === "particles") return drawParticles(ctx, l, t);
  if (l.type === "image") { const im = images.get(l.src), w = get(l, "width", t), h = get(l, "height", t); if (im) ctx.drawImage(im, -w / 2, -h / 2, w, h); return; }
  if (l.type === "light") {
    const w = get(l, "width", t), h = get(l, "height", t); // always drawn at full size, so the preview matches the export
    ctx.drawImage(drawLight(l, t - (l.in ?? 0), Math.max(2, Math.min(7680, Math.round(w))), Math.max(2, Math.min(7680, Math.round(h))), { params: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => get(l, "p" + i, t)), bloom: get(l, "bloom", t), exposure: get(l, "exposure", t) }), -w / 2, -h / 2, w, h); return;
  }
  if (l.type === "null" || l.type === "camera") return;
  const { path, len, box } = shape(l, t);
  const fill = paintStyle(ctx, l, t, box ? box[2] - box[0] : 1, box ? box[3] - box[1] : 1), stroke = get(l, "stroke", t), sw = get(l, "strokeWidth", t);
  if (fill) { ctx.fillStyle = fill; ctx.fill(path); }
  if (stroke && sw) {
    const a = get(l, "trimStart", t) / 100, b = get(l, "trimEnd", t) / 100, on = Math.max(0, b - a) * len;
    if (on <= 0) return;
    ctx.save();
    if (on < len) {
      const f = a + get(l, "trimOffset", t) / 100, from = (f - Math.floor(f)) * len;
      // The long gap keeps the pattern from starting again at the end of the path, which would leave a dot there.
      ctx.setLineDash([on, from + on <= len + 1e-6 ? len * 2 : len - on]); ctx.lineDashOffset = -from;
    }
    ctx.strokeStyle = stroke; ctx.lineWidth = sw; ctx.lineCap = l.cap === "butt" ? "butt" : "round"; ctx.lineJoin = "round"; ctx.stroke(path);
    ctx.restore();
  }
}
function drawLayer(ctx, doc, l, t, scale, alpha = 1) {
  const n = l.repeat?.count ?? 1, R = l.repeat || {};
  for (let i = n - 1; i >= 0; i--) {
    const q = t - i * (R.delay || 0), m = worldAt(doc, l, q, cameraAt(doc, t));
    if (!m) continue;
    const o = (get(l, "opacity", q) / 100) * Math.max(0, 1 + (i * (R.opacity || 0)) / 100);
    if (o <= 0) continue;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0); ctx.transform(...m);
    if (i) { const ax = get(l, "anchorX", q), ay = get(l, "anchorY", q); ctx.translate(ax + i * (R.x || 0), ay + i * (R.y || 0)); ctx.rotate((i * (R.rotation || 0) * Math.PI) / 180); const s = Math.pow((R.scale ?? 100) / 100, i); ctx.scale(s, s); ctx.translate(-ax, -ay); }
    ctx.globalAlpha = alpha * o;
    drawContent(ctx, l, q);
    ctx.restore();
  }
}
// Motion blur: averages 8 moments in pairs. Adding all of them at 1/8 strength would lose colour steps to rounding.
function blurred(draw, W, H, from, step, n) {
  const slot = used;
  if (n === 1) { const s = surface(W, H); draw(s, from); return s; }
  const a = blurred(draw, W, H, from, step, n / 2); used = slot + 1;
  const b = blurred(draw, W, H, from + (step * n) / 2, step, n / 2); used = slot + 1;
  a.setTransform(1, 0, 0, 1, 0, 0); a.globalAlpha = 1; a.filter = "none";
  a.globalCompositeOperation = "destination-in"; a.fillStyle = "rgba(0,0,0,0.5)"; a.fillRect(0, 0, W, H);
  a.globalCompositeOperation = "lighter"; a.globalAlpha = 0.5; a.drawImage(b.canvas, 0, 0);
  a.globalAlpha = 1; a.globalCompositeOperation = "source-over";
  return a;
}
export function renderFrame(ctx, doc, t, { scale = 1, motionBlur = true, transparent = false } = {}) {
  const W = Math.round(doc.width * scale), H = Math.round(doc.height * scale);
  used = 0;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; ctx.filter = "none";
  ctx.clearRect(0, 0, W, H);
  if (!transparent) { ctx.fillStyle = doc.background ?? "#000000"; ctx.fillRect(0, 0, W, H); }
  const byId = new Map(doc.layers.map((l) => [l.id, l])), mattes = new Set(doc.layers.map((l) => l.matte).filter(Boolean));
  for (const l of doc.layers) {
    if (l.hidden || mattes.has(l.id) || !isLive(l, t, doc)) continue;
    const keep = used, blur = get(l, "blur", t) * scale, glow = get(l, "glow", t) * scale, op = OPS[l.blend ?? "normal"] ?? l.blend;
    const mb = motionBlur && l.motionBlur, matte = l.matte && byId.get(l.matte);
    if (!mb && !matte && blur < 0.2 && glow < 0.2 && op === "source-over") { drawLayer(ctx, doc, l, t, scale); continue; }
    const draw = (x, at) => drawLayer(x, doc, l, at, scale), shutter = 0.5 / doc.fps;
    const s = mb ? blurred(draw, W, H, t - shutter / 2, shutter / 8, 8) : surface(W, H);
    if (!mb) draw(s, t);
    if (matte) { const m = surface(W, H); if (isLive(matte, t, doc)) drawLayer(m, doc, matte, t, scale); s.globalCompositeOperation = l.matteInvert ? "destination-out" : "destination-in"; s.drawImage(m.canvas, 0, 0); s.globalCompositeOperation = "source-over"; }
    ctx.globalCompositeOperation = op;
    drawBlurred(ctx, s.canvas, blur);
    if (glow >= 0.2) { ctx.globalCompositeOperation = "lighter"; for (const [k, a] of [[0.35, 0.7], [1, 0.6], [2.2, 0.45]]) { ctx.globalAlpha = a; drawBlurred(ctx, s.canvas, blur + glow * k); } }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    used = keep;
  }
}
