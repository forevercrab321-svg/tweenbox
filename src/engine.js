// Pure functions: no DOM, no clock, no Math.random. Same document and time in, same values out.
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

function bezier(x1, y1, x2, y2) {
  const f = (a, b, s) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0, hi = 1, s = x;
    for (let i = 0; i < 24; i++) { if (f(x1, x2, s) < x) lo = s; else hi = s; s = (lo + hi) / 2; }
    return f(y1, y2, s);
  };
}
export const EASES = {
  linear: (x) => x,
  hold: (x) => (x >= 1 ? 1 : 0),
  in: bezier(0.55, 0, 1, 0.45),
  out: bezier(0.16, 1, 0.3, 1),
  inOut: bezier(0.76, 0, 0.24, 1),
  back: bezier(0.34, 1.56, 0.64, 1),
  spring: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.exp(-6.5 * x) * Math.cos(13 * x) * (1 - x ** 6)),
  bounce: (x) => {
    const n = 7.5625, d = 2.75;
    if (x < 1 / d) return n * x * x;
    if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
    if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
    return n * (x -= 2.625 / d) * x + 0.984375;
  },
};
const bezCache = new Map();
export function ease(e, x) {
  x = clamp(x);
  if (Array.isArray(e)) {
    const k = e.join();
    if (!bezCache.has(k)) bezCache.set(k, bezier(...e));
    return bezCache.get(k)(x);
  }
  return (EASES[e] || EASES.out)(x);
}

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Smooth 1D noise in -1..1
export function noise(x, seed) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  const at = (n) => rng(hash(seed + ":" + n))() * 2 - 1;
  return at(i) * (1 - u) + at(i + 1) * u;
}

export function parseColor(c) {
  let h = String(c).slice(1);
  if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join("");
  return [0, 2, 4, 6].map((i) => (i < h.length ? parseInt(h.slice(i, i + 2), 16) : 255));
}
const isColor = (c) => typeof c === "string" && /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c);
function mix(a, b, k) {
  if (typeof a === "number") return a + (b - a) * k;
  const A = parseColor(a), B = parseColor(b);
  return "#" + A.map((v, i) => Math.round(clamp(v + (B[i] - v) * k, 0, 255)).toString(16).padStart(2, "0")).join("");
}
// Written times are rounded, so a time this close to a key or a layer edge counts as on it.
export const EPS = 6e-4;
export const isAnimated = (p) => !!p && typeof p === "object" && !Array.isArray(p);

export function valueAt(p, t, seed = "") {
  if (!isAnimated(p)) return p;
  const ks = p.keys;
  let v = p.value;
  if (ks && ks.length) {
    const a = ks[0].t, b = ks[ks.length - 1].t, len = b - a;
    let q = t;
    if (p.loop && len > 0 && t > b) {
      const n = Math.floor((t - a) / len), r = (t - a) - n * len;
      q = p.loop === "pingpong" && n % 2 ? b - r : a + r;
    }
    if (q <= a) v = ks[0].v;
    else if (q >= b - EPS) v = ks[ks.length - 1].v;
    else {
      let i = 0;
      while (i < ks.length - 2 && ks[i + 1].t <= q + EPS) i++;
      const k0 = ks[i], k1 = ks[i + 1];
      v = k1.t === k0.t ? k1.v : mix(k0.v, k1.v, ease(k0.ease ?? "inOut", (q - k0.t) / (k1.t - k0.t)));
    }
  }
  if (p.wiggle && typeof v === "number") v += noise(t * p.wiggle.freq, seed) * p.wiggle.amp;
  return v;
}

const N = (def, min, max) => ({ kind: "number", def, min, max });
const C = (def) => ({ kind: "color", def });
export const COMMON = {
  x: N(0), y: N(0), z: N(0), anchorX: N(0), anchorY: N(0), scale: N(100), scaleX: N(100), scaleY: N(100),
  rotation: N(0), opacity: N(100, 0, 100), blur: N(0, 0, 400), glow: N(0, 0, 400),
};
const PAINT = { fill: C(null), fill2: C(null), gradientAngle: N(90), stroke: C(null), strokeWidth: N(0, 0) };
const TRIM = { trimStart: N(0, 0, 100), trimEnd: N(100, 0, 100), trimOffset: N(0) };
export const TYPES = {
  text: { ...PAINT, size: N(120, 1), tracking: N(0), leading: N(110) },
  rect: { ...PAINT, ...TRIM, width: N(400, 0), height: N(240, 0), radius: N(0, 0) },
  ellipse: { ...PAINT, ...TRIM, width: N(240, 0), height: N(240, 0) },
  star: { ...PAINT, ...TRIM, points: N(5, 2, 200), outer: N(140, 0), inner: N(60, 0) },
  path: { ...PAINT, ...TRIM },
  particles: { fill: C("#ffffff"), rate: N(60, 0, 2000), life: N(2, 0.05, 30), speed: N(200), spread: N(360), direction: N(-90), gravity: N(0), particleSize: N(6, 0), areaWidth: N(0, 0), areaHeight: N(0, 0) },
  image: { width: N(400, 0), height: N(400, 0) },
  light: { width: N(1920, 1, 7680), height: N(1080, 1, 7680), exposure: N(1, 0), bloom: N(100, 0), p1: N(0), p2: N(0), p3: N(0), p4: N(0), p5: N(0), p6: N(0), p7: N(0), p8: N(0) },
  null: {},
  camera: {},
};
const PLAIN = {
  id: "string", name: "string", type: "string", in: "number", out: "number", parent: "string", matte: "string", matteInvert: "boolean",
  blend: "string", motionBlur: "boolean", hidden: "boolean", locked: "boolean", repeat: "object",
  text: "string", font: "string", weight: "number", align: "string", animate: "array", d: "string", src: "string", cap: "string", seed: "number", passes: "array", textures: "array", code: "string",
};
export const BLENDS = ["normal", "add", "screen", "multiply", "overlay", "difference", "exclusion", "color-dodge", "soft-light", "hard-light", "lighten", "darken"];
export const ANIM_KEYS = ["x", "y", "scale", "rotation", "opacity", "blur"];

export function propsFor(type) { return { ...COMMON, ...(TYPES[type] || {}) }; }
export function get(layer, name, t) {
  const v = valueAt(layer[name], t, layer.id + "." + name);
  return v === undefined ? propsFor(layer.type)[name]?.def : v;
}

const near = (w, list) => {
  const d = (a, b) => {
    const m = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) { let p = m[0]; m[0] = i; for (let j = 1; j <= b.length; j++) { const q = m[j]; m[j] = Math.min(m[j] + 1, m[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } }
    return m[b.length];
  };
  const s = list.map((x) => [d(String(w).toLowerCase(), x.toLowerCase()), x]).sort((a, b) => a[0] - b[0])[0];
  return s && s[0] <= Math.max(2, String(w).length / 3) ? ` Did you mean "${s[1]}"?` : "";
};

export function validate(doc) {
  const errs = [], bad = (path, message) => { if (errs.length < 200) errs.push({ path, message }); };
  // Suggestions are slow on long names and big files, so only the first few short ones get them.
  const hint = (w, list) => (errs.length < 20 && String(w).length <= 40 ? near(w, list.slice(0, 200)) : "");
  const num = (v) => typeof v === "number" && Number.isFinite(v);
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return [{ path: "", message: "The project must be a JSON object." }];
  const range = (k, a, b) => { if (!num(doc[k]) || doc[k] < a || doc[k] > b) bad(k, `Must be a number from ${a} to ${b}.`); };
  range("width", 16, 7680); range("height", 16, 7680); range("fps", 1, 120); range("duration", 0.05, 600);
  if (doc.background !== undefined && !isColor(doc.background)) bad("background", 'Must be a hex color such as "#0b0b10".');
  for (const k of Object.keys(doc)) if (!["version", "name", "width", "height", "fps", "duration", "background", "layers", "audio"].includes(k)) bad(k, "Unknown field." + hint(k, ["version", "name", "width", "height", "fps", "duration", "background", "layers", "audio"]));
  if (doc.audio !== undefined && !(typeof doc.audio?.src === "string" && /^data:audio\/[\w.+-]+[;,]/.test(doc.audio.src))) bad("audio.src", "Must be a sound data URL (data:audio/wav;base64,...). Remote links are not loaded.");
  if (doc.name !== undefined && typeof doc.name !== "string") bad("name", "Must be text.");
  if (!Array.isArray(doc.layers)) { bad("layers", "Must be a list of layers. The first one is drawn at the back."); return errs; }
  if (doc.layers.length > 1000) { bad("layers", "At most 1000 layers."); return errs; }
  const checkEase = (e, p) => {
    if (e === undefined) return;
    if (Array.isArray(e)) { if (e.length !== 4 || !e.every(num) || e[0] < 0 || e[0] > 1 || e[2] < 0 || e[2] > 1) bad(p, "A bezier ease is 4 numbers [x1,y1,x2,y2], with x1 and x2 from 0 to 1."); }
    else if (!Object.hasOwn(EASES, e)) bad(p, `Unknown ease. Use one of ${Object.keys(EASES).join(", ")} or [x1,y1,x2,y2].`);
  };
  const checkVal = (v, spec, p) => {
    if (spec.kind === "color") { if (!isColor(v)) bad(p, 'Must be a hex color such as "#ff5a36".'); }
    else if (!num(v)) bad(p, "Must be a number.");
    else if (spec.min !== undefined && v < spec.min) bad(p, `Must be ${spec.min} or more.`);
    else if (spec.max !== undefined && v > spec.max) bad(p, `Must be ${spec.max} or less.`);
  };
  const ids = new Map();
  let work = 0;
  doc.layers.forEach((l, i) => {
    const at = `layers[${i}]`;
    if (!l || typeof l !== "object" || Array.isArray(l)) return bad(at, "A layer must be an object.");
    if (typeof l.id !== "string" || !l.id) bad(at + ".id", "Every layer needs a unique text id.");
    else if (ids.has(l.id)) bad(at + ".id", `"${l.id}" is already used by layers[${ids.get(l.id)}]. Ids must be unique.`);
    else ids.set(l.id, i);
    if (typeof l.type !== "string" || !Object.hasOwn(TYPES, l.type)) return bad(at + ".type", `Must be one of ${Object.keys(TYPES).join(", ")}.` + hint(l.type, Object.keys(TYPES)));
    const specs = propsFor(l.type);
    for (const [k, v] of Object.entries(l)) {
      const p = `${at}.${k}`;
      if (Object.hasOwn(specs, k)) {
        if (!isAnimated(v)) { checkVal(v, specs[k], p); continue; }
        for (const q of Object.keys(v)) if (!["keys", "value", "loop", "wiggle"].includes(q)) bad(`${p}.${q}`, "Unknown field. An animated value has keys or value, and optional loop and wiggle.");
        if (v.keys === undefined && v.value === undefined) bad(p, 'Needs "keys": [{"t": seconds, "v": value}] or "value".');
        if (v.value !== undefined) checkVal(v.value, specs[k], p + ".value");
        if (v.keys !== undefined) {
          if (!Array.isArray(v.keys) || !v.keys.length) bad(p + ".keys", "Must be a list with at least one key.");
          else v.keys.forEach((key, j) => {
            const kp = `${p}.keys[${j}]`;
            if (!key || typeof key !== "object") return bad(kp, 'Must look like {"t": 0.5, "v": 100}.');
            if (!num(key.t)) bad(kp + ".t", "Must be a time in seconds.");
            else if (j && num(v.keys[j - 1]?.t) && key.t < v.keys[j - 1].t) bad(kp + ".t", `Keys must be in time order, but ${key.t} comes after ${v.keys[j - 1].t}.`);
            checkVal(key.v, specs[k], kp + ".v"); checkEase(key.ease, kp + ".ease");
          });
        }
        if (v.loop !== undefined && !["cycle", "pingpong"].includes(v.loop)) bad(p + ".loop", 'Must be "cycle" or "pingpong".');
        if (v.wiggle !== undefined && (!v.wiggle || !num(v.wiggle.freq) || !num(v.wiggle.amp))) bad(p + ".wiggle", 'Must look like {"freq": 2, "amp": 20}.');
      } else if (Object.hasOwn(PLAIN, k)) {
        const w = PLAIN[k], ok = w === "array" ? Array.isArray(v) : w === "object" ? isAnimated(v) : w === "number" ? num(v) : typeof v === w;
        if (!ok) bad(p, `Must be ${w === "array" ? "a list" : w === "object" ? "an object" : "a " + w}.`);
      } else bad(p, `A ${l.type} layer has no "${k}".` + hint(k, [...Object.keys(specs), ...Object.keys(PLAIN)]));
    }
    if (num(l.in) && num(l.out) && l.out <= l.in) bad(at + ".out", "Must be later than in.");
    if (num(l.weight) && (l.weight < 1 || l.weight > 1000)) bad(at + ".weight", "Must be from 1 to 1000.");
    const most = (k) => { const v = l[k], def = specs[k].def; return !isAnimated(v) ? (num(v) ? v : def) : Array.isArray(v.keys) ? Math.max(0, ...v.keys.slice(0, 5000).map((q) => (num(q?.v) ? q.v : 0))) : num(v.value) ? v.value : def; };
    const copies = num(l.repeat?.count) ? l.repeat.count : 1;
    if (l.type === "particles" && most("rate") * most("life") * 1.3 * copies > 20000) bad(at + ".rate", "Too many particles at once. Keep rate x life x repeat count under 15000.");
    if (l.type === "text" && typeof l.text === "string" && l.text.length * copies > 20000) bad(at + ".text", "Too much text to draw. Keep letters x repeat count under 20000.");
    const each = l.type === "particles" ? most("rate") * most("life") * 1.3 : l.type === "text" ? String(l.text).length : 1, set = (k) => l[k] !== undefined && l[k] !== 0;
    work += (each * copies + 1) * (l.motionBlur ? 8 : 1) + (set("blur") || set("glow") || l.motionBlur || l.matte || (l.blend && l.blend !== "normal") ? 500 : 0);
    if (l.blend !== undefined && !BLENDS.includes(l.blend)) bad(at + ".blend", `Must be one of ${BLENDS.join(", ")}.`);
    if (l.type === "text" && typeof l.text !== "string") bad(at + ".text", "A text layer needs text.");
    if (l.type === "path" && typeof l.d !== "string") bad(at + ".d", "A path layer needs d, an SVG path string.");
    if (l.type === "light") {
      if (!Array.isArray(l.passes) || !l.passes.length || l.passes.length > 12) bad(at + ".passes", "Must be a list of 1 to 12 passes, each with GLSL code.");
      else l.passes.forEach((p, i) => { if (!p || typeof p.code !== "string") bad(`${at}.passes[${i}].code`, "Must be GLSL code."); if (p?.count !== undefined && !(Number.isInteger(p.count) && p.count >= 1 && p.count <= 500000)) bad(`${at}.passes[${i}].count`, "Must be a whole number from 1 to 500000."); });
      (Array.isArray(l.textures) ? l.textures : []).forEach((x, i) => { if (i > 3) bad(at + ".textures", "At most 4 textures."); const q = `${at}.textures[${i}]`;
        if (!x || typeof x !== "object" || !(typeof x.text === "string" || Array.isArray(x.data) || (typeof x.src === "string" && /^data:image\/(png|jpeg|webp)[;,]/.test(x.src)))) return bad(q, "Must have text, data (numbers) or src (an image data URL).");
        if (x.text !== undefined && (typeof x.text !== "string" || !x.text.trim() || x.text.length > 60)) bad(q + ".text", "Must be 1 to 60 letters.");
        if (Array.isArray(x.data) && (!x.data.length || x.data.length > 65536 || !x.data.every(num))) bad(q + ".data", "Must be 1 to 65536 numbers.");
        for (const [k, a, b] of [["count", 1, 1000000], ["weight", 1, 1000], ["edge", 0, 1], ["leading", 0.1, 5]]) if (x[k] !== undefined && (!num(x[k]) || x[k] < a || x[k] > b || (k === "count" && !Number.isInteger(x[k])))) bad(`${q}.${k}`, `Must be a ${k === "count" ? "whole " : ""}number from ${a} to ${b}.`);
        if (x.font !== undefined && typeof x.font !== "string") bad(q + ".font", "Must be text."); if (x.field !== undefined && typeof x.field !== "boolean") bad(q + ".field", "Must be true or false."); });
      if (Array.isArray(l.passes) && l.passes.reduce((s, p) => s + (num(p?.count) ? p.count : 0), 0) > 1000000) bad(at + ".passes", "At most 1000000 sparks in one layer.");
      if (Array.isArray(l.passes)) l.passes.forEach((p, i) => { if (p?.trail !== undefined && !num(p.trail)) bad(`${at}.passes[${i}].trail`, "Must be a number of seconds."); });
    }
    if (l.type === "image" && !/^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/.test(l.src || "")) bad(at + ".src", "Must be an image data URL (data:image/png;base64,...). Remote links are not loaded.");
    if (isAnimated(l.repeat)) for (const [k, v] of Object.entries(l.repeat)) {
      if (!["count", "x", "y", "rotation", "scale", "opacity", "delay"].includes(k)) bad(`${at}.repeat.${k}`, "Unknown field. Use count, x, y, rotation, scale, opacity, delay.");
      else if (!num(v) || (k === "count" && (v < 1 || v > 500 || !Number.isInteger(v)))) bad(`${at}.repeat.${k}`, k === "count" ? "Must be a whole number from 1 to 500." : "Must be a number.");
    }
    if (Array.isArray(l.animate)) {
      if (l.type !== "text") bad(at + ".animate", "Only text layers can animate by letter, word or line.");
      l.animate.forEach((a, j) => {
        const p = `${at}.animate[${j}]`;
        if (!isAnimated(a)) return bad(p, "Must be an object.");
        if (!["char", "word", "line"].includes(a.by)) bad(p + ".by", 'Must be "char", "word" or "line".');
        if (a.mode !== undefined && !["in", "out"].includes(a.mode)) bad(p + ".mode", 'Must be "in" or "out".');
        if (a.order !== undefined && !["forward", "reverse", "center", "random"].includes(a.order)) bad(p + ".order", "Must be forward, reverse, center or random.");
        for (const k of ["start", "duration", "stagger"]) if (!num(a[k]) || (k !== "start" && a[k] < 0)) bad(`${p}.${k}`, "Must be a number of seconds.");
        checkEase(a.ease, p + ".ease");
        if (!isAnimated(a.from)) bad(p + ".from", 'Must look like {"y": 80, "opacity": 0}.');
        else for (const [k, v] of Object.entries(a.from)) if (!ANIM_KEYS.includes(k) || !num(v)) bad(`${p}.from.${k}`, `Use numbers for ${ANIM_KEYS.join(", ")}.`);
      });
    }
  });
  if (work > 200000) bad("layers", "The whole project is too heavy to draw. Use fewer particles, letters, copies, or layers with motion blur, blur, glow, masks or blend modes.");
  doc.layers.forEach((l, i) => {
    if (!l || typeof l !== "object") return;
    for (const k of ["parent", "matte"]) if (typeof l[k] === "string") {
      if (l[k] === l.id) bad(`layers[${i}].${k}`, "A layer cannot point to itself.");
      else if (!ids.has(l[k])) bad(`layers[${i}].${k}`, `There is no layer with id "${l[k]}".` + hint(l[k], [...ids.keys()]));
    }
    const seen = new Set([l.id]); let c = l;
    while (c && typeof c.parent === "string" && ids.has(c.parent)) { if (seen.has(c.parent)) { if (c.parent !== l.id || l.parent !== l.id) bad(`layers[${i}].parent`, "Parents form a loop."); break; } seen.add(c.parent); c = doc.layers[ids.get(c.parent)]; }
  });
  return errs;
}

// 2D affine matrices [a,b,c,d,e,f]
export const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const invert = (m) => { const d = m[0] * m[3] - m[1] * m[2]; return d ? [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d] : null; };
export function localMatrix(l, t) {
  const g = (k) => get(l, k, t), r = (g("rotation") * Math.PI) / 180, s = g("scale") / 100, sx = (g("scaleX") / 100) * s, sy = (g("scaleY") / 100) * s;
  const c = Math.cos(r), n = Math.sin(r);
  return mul([c * sx, n * sx, -n * sy, c * sy, g("x"), g("y")], [1, 0, 0, 1, -g("anchorX"), -g("anchorY")]);
}
const FOCAL = 1200;
export function cameraAt(doc, t) {
  const c = doc.layers.find((l) => l.type === "camera" && !l.hidden && isLive(l, t, doc));
  return c && { x: get(c, "x", t), y: get(c, "y", t), z: get(c, "z", t), r: (get(c, "rotation", t) * Math.PI) / 180 };
}
export const isLive = (l, t, doc) => t + EPS >= (l.in ?? 0) && t + EPS < (l.out ?? doc.duration);
// Matrix from layer space to composition pixels, or null when the layer is behind the camera.
export function worldAt(doc, layer, t, cam = cameraAt(doc, t)) {
  let m = localMatrix(layer, t), z = get(layer, "z", t), p = layer;
  for (let i = 0; i < 64 && p.parent; i++) { p = doc.layers.find((l) => l.id === p.parent); if (!p) break; m = mul(localMatrix(p, t), m); z += get(p, "z", t); }
  const cx = doc.width / 2, cy = doc.height / 2, c = cam || { x: cx, y: cy, z: 0, r: 0 };
  const depth = FOCAL + z - c.z;
  if (depth < 10) return null;
  const s = FOCAL / depth, co = Math.cos(-c.r) * s, si = Math.sin(-c.r) * s;
  return mul(mul([co, si, -si, co, cx, cy], [1, 0, 0, 1, -c.x, -c.y]), m);
}

export function setKey(prop, t, v, fps = 60) {
  const p = isAnimated(prop) ? structuredClone(prop) : { keys: [] };
  p.keys ||= []; delete p.value;
  const i = p.keys.findIndex((k) => Math.abs(k.t - t) < 0.5 / fps);
  if (i >= 0) p.keys[i].v = v; else p.keys.push({ t: Math.round(t * 1e6) / 1e6, v });
  p.keys.sort((a, b) => a.t - b.t);
  return p;
}

export function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && same(a[x], b[x]));
}
// Copies the structure but shares strings, so snapshots of a project with large images stay small.
export const copy = (v) => (Array.isArray(v) ? v.map(copy) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v);

const renameIds = (d, names) => (Object.keys(names).length ? { ...d, layers: d.layers.map((l) => { const c = { ...l }; for (const k of ["id", "parent", "matte"]) if (Object.hasOwn(names, c[k])) c[k] = names[c[k]]; return c; }) } : d);
const dropDead = (layers) => { const ids = new Set(layers.map((l) => l.id)); return layers.map((l) => { const c = { ...l }; for (const k of ["parent", "matte"]) if (c[k] && !ids.has(c[k])) delete c[k]; return c; }); };
// An older undo step with the other side's change (was -> next) added. Layers that did not exist in that step stay out.
export function carry(step, was, next, renamed = {}) {
  step = renameIds(step, renamed); was = renameIds(was, renamed);
  const d = merge3(was, step, next).doc, old = new Set(step.layers.map((l) => l.id)), gone = new Set(was.layers.map((l) => l.id).filter((id) => !old.has(id)));
  return { ...d, layers: dropDead(d.layers.filter((l) => !gone.has(l.id))) };
}

// Combines two edits of the same starting project, field by field. Where both changed one field, mine wins and it is listed in conflicts.
export function merge3(base, mine, theirs) {
  const conflicts = [], renamed = {}, has = (d, id) => d.layers.find((l) => l.id === id);
  // Two different new layers that happen to share an id are both kept, and mine gets a new id.
  for (const l of mine.layers) { const t = has(theirs, l.id); if (t && !has(base, l.id) && !same(l, t)) { let n = 2; while (has(mine, `${l.id}-${n}`) || has(theirs, `${l.id}-${n}`)) n++; renamed[l.id] = `${l.id}-${n}`; } }
  mine = renameIds(mine, renamed);
  const fields = (b, m, t, at) => {
    const out = {};
    for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) {
      if (k === "layers") continue;
      let v = m[k];
      if (same(m[k], b[k])) v = t[k];
      else if (!same(t[k], b[k]) && !same(t[k], m[k])) conflicts.push(at + k);
      if (v !== undefined) out[k] = v;
    }
    return out;
  };
  const [B, M, T] = [base, mine, theirs].map((d) => new Map(d.layers.map((l) => [l.id, l]))), kept = new Map();
  for (const id of new Set([...T.keys(), ...M.keys()])) {
    const b = B.get(id), m = M.get(id), t = T.get(id);
    if (m && t) kept.set(id, fields(b || {}, m, t, id + "."));
    else if (!b) kept.set(id, m || t);
    else if (!same(m || t, b)) { kept.set(id, m || t); conflicts.push(id); }
  }
  const order = (x) => [...x.keys()], common = (x, y) => order(x).filter((id) => y.has(id)), moved = !same(common(T, B), common(B, T)), [first, second] = moved ? [order(T), order(M)] : [order(M), order(T)];
  const ids = first.filter((id) => kept.has(id));
  second.forEach((id, i) => { if (kept.has(id) && !ids.includes(id)) ids.splice(i ? ids.indexOf(second.slice(0, i).findLast((x) => ids.includes(x))) + 1 : 0, 0, id); });
  const doc = fields(base, mine, theirs, "");
  doc.layers = dropDead(ids.map((id) => kept.get(id)));
  return { doc: copy(doc), conflicts, renamed };
}
export const ORDER = "layer order";
export const sameOrder = (a, b) => same(a.filter((x) => b.includes(x)), b.filter((x) => a.includes(x)));
// Every field that differs: id is null for project fields, key is null when a whole layer came or went.
export function changes(a, b) {
  const out = [], put = (id, x, y) => { for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) if (key !== "layers" && !same(x[key], y[key])) out.push({ id, key, from: x[key], to: y[key] }); };
  put(null, a, b);
  const A = new Map(a.layers.map((l) => [l.id, l])), B = new Map(b.layers.map((l) => [l.id, l]));
  for (const id of new Set([...A.keys(), ...B.keys()])) { const x = A.get(id), y = B.get(id); if (x && y) put(id, x, y); else out.push({ id, key: null, from: x, to: y }); }
  const from = [...A.keys()], to = [...B.keys()];
  if (!sameOrder(from, to)) out.push({ id: null, key: ORDER, from, to });
  return out;
}
