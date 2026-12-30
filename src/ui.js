import { validate, valueAt, isAnimated, get, propsFor, TYPES, COMMON, BLENDS, EASES, worldAt, invert, setKey, isLive, localMatrix, merge3, changes, carry, sameOrder, ORDER, same, copy } from "./engine.js";
import { renderFrame, loadImages, boundsOf } from "./render.js";
import { muxMp4 } from "./mp4.js";
import { DEMOS } from "./demos.js";

const $ = (id) => document.getElementById(id);
const clone = copy;
let doc = clone(DEMOS[0]), sel = null, t = 0, playing = false, started = 0, from = 0, tab = "P", past = [], future = [], dirty = true, keySel = null, exporting = false;
const view = $("view"), over = $("over"), lines = $("lines"), vctx = view.getContext("2d"), octx = over.getContext("2d"), lctx = lines.getContext("2d");
const layer = () => doc.layers.find((l) => l.id === sel), num = (v) => Math.round(v * 100) / 100;
const toast = (m) => { $("toast").textContent = m; $("toast").classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => $("toast").classList.remove("on"), 2600); };
let errorKind = "";
const showError = (e, kind = "") => { errorKind = e ? kind : ""; $("error").hidden = !e; $("error").textContent = e || ""; };
const listErrors = (es) => es.slice(0, 8).map((e) => `${e.path || "project"}: ${e.message}`).join("\n") + (es.length > 8 ? `\n…and ${es.length - 8} more` : "");

// --- document changes: everything goes through commit(), so undo and the live link see it
let group = null;
const remember = (d) => { past.push(d); if (past.length > 100) past.shift(); };
function commit(fn, tag) {
  // A document is never changed in place, so undo can keep the old ones as they are.
  const before = doc, next = clone(doc);
  fn(next);
  const errs = validate(next);
  if (errs.length) { toast(errs[0].message); refresh(); return false; }
  if (same(next, before)) return true;
  if (!tag || group !== tag) remember(before);
  group = tag || null; future = []; doc = next; refresh(); push();
  return true;
}
const editLayer = (fn, tag) => commit((d) => { const l = d.layers.find((x) => x.id === sel); if (l) fn(l, d); }, tag);
function load(d, { keep = false, send = true } = {}) {
  const errs = validate(d);
  if (errs.length) { showError("This project has problems, so the last good version stays on screen.\n" + listErrors(errs)); return false; }
  showError(""); remember(doc); future = []; group = null; doc = clone(d);
  if (!keep) { t = 0; sel = null; } t = Math.min(t, lastTime()); if (!layer()) sel = null; keySel = null;
  if (playing) { from = t; started = performance.now(); }
  loadImages(doc).then(() => (dirty = true)); fit(); refresh(); if (send) push();
  return true;
}
function undo(a, b) { if (!a.length) return; const now = doc; let d; do d = a.pop(); while (d && (validate(d).length || same(d, now))); if (!d) return refresh(); b.push(now); doc = d; group = null; keySel = null; if (!layer()) sel = null; t = Math.min(t, lastTime()); loadImages(doc).then(() => (dirty = true)); fit(); refresh(); push(); }
const lastTime = () => Math.max(0, doc.duration - 1 / doc.fps);
const seek = (x) => { t = Math.min(lastTime(), Math.max(0, Math.round(x * doc.fps) / doc.fps)); if (playing) { from = t; started = performance.now(); } dirty = true; if (!playing) panel(); };
function play(on) { playing = on; sndBlocked = false; from = t >= lastTime() - 1e-6 ? 0 : t; if (on) t = from; started = performance.now(); $("play").textContent = on ? "❚❚" : "▶"; dirty = true; if (!on) { t = Math.min(lastTime(), Math.round(t * doc.fps) / doc.fps); panel(); } }

// --- stage
let box = { x: 0, y: 0, s: 1 };
function fit() {
  const r = $("stage").getBoundingClientRect(), pad = 28, dpr = Math.min(2, devicePixelRatio || 1);
  const s = Math.max(0.02, Math.min((r.width - pad * 2) / doc.width, (r.height - pad * 2) / doc.height));
  box = { s, x: (r.width - doc.width * s) / 2, y: (r.height - doc.height * s) / 2, dpr };
  view.width = Math.round(doc.width * s * dpr); view.height = Math.round(doc.height * s * dpr);
  Object.assign(view.style, { left: box.x + "px", top: box.y + "px", width: doc.width * s + "px", height: doc.height * s + "px" });
  over.width = r.width * dpr; over.height = r.height * dpr; Object.assign(over.style, { left: 0, top: 0, width: r.width + "px", height: r.height + "px" });
  lines.style.width = $("tl").clientWidth + "px"; dirty = true;
}
function corners(l) {
  const m = worldAt(doc, l, t); if (!m) return null;
  const [a, b, c, d] = boundsOf(l, t);
  return [[a, b], [c, b], [c, d], [a, d]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
}
function hit(x, y) {
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const l = doc.layers[i]; if (l.hidden || l.locked || !isLive(l, t, doc) || ["camera", "particles"].includes(l.type) || get(l, "opacity", t) < 3 || get(l, "blur", t) > 80) continue;
    const m = worldAt(doc, l, t), n = m && invert(m); if (!n) continue;
    const px = n[0] * x + n[2] * y + n[4], py = n[1] * x + n[3] * y + n[5], b = boundsOf(l, t);
    if (px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3]) return l;
  }
}
function drawOver() {
  octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, over.width, over.height);
  const l = layer(); if (!l || playing || l.type === "camera" || !isLive(l, t, doc)) return;
  const c = corners(l); if (!c) return;
  octx.setTransform(box.s * box.dpr, 0, 0, box.s * box.dpr, box.x * box.dpr, box.y * box.dpr);
  octx.strokeStyle = "#ff6a3d"; octx.lineWidth = 1.5 / box.s; octx.beginPath(); c.forEach((p, i) => (i ? octx.lineTo(...p) : octx.moveTo(...p))); octx.closePath(); octx.stroke();
}
const at = (e) => { const r = over.getBoundingClientRect(); return [(e.clientX - r.left - box.x) / box.s, (e.clientY - r.top - box.y) / box.s]; };
const put = (l, k, v) => { l[k] = isAnimated(l[k]) && l[k].keys ? setKey(l[k], t, v, doc.fps) : isAnimated(l[k]) ? { ...l[k], value: v } : v; };
over.onpointerdown = (e) => {
  over.focus(); if (playing) play(false);
  const p = at(e), l = hit(...p); sel = l ? l.id : null; keySel = null; refresh(); if (!l) return;
  over.setPointerCapture(e.pointerId);
  const base = still(l, "x"), baseY = still(l, "y"), tag = "drag" + Date.now();
  // Screen movement to the parent's space
  const w = worldAt(doc, l, t), loc = localMatrix(l, t), li = invert(loc), par = li && w && invert([w[0] * li[0] + w[2] * li[1], w[1] * li[0] + w[3] * li[1], w[0] * li[2] + w[2] * li[3], w[1] * li[2] + w[3] * li[3], 0, 0]);
  if (!par) return;
  over.onpointermove = (m) => { const q = at(m), dx = q[0] - p[0], dy = q[1] - p[1]; if (Math.hypot(dx, dy) * box.s < 3 && group !== tag) return; editLayer((x) => { put(x, "x", num(base + par[0] * dx + par[2] * dy)); put(x, "y", num(baseY + par[1] * dx + par[3] * dy)); }, tag); };
  over.onpointerup = over.onpointercancel = () => { over.onpointermove = null; group = null; };
};
// The value without its wiggle, which is what an edit has to start from.
const still = (l, k) => get({ ...l, [k]: isAnimated(l[k]) ? { ...l[k], wiggle: undefined } : l[k] }, k, t);
const withoutKeys = (p, v) => (p.wiggle ? { value: v, wiggle: p.wiggle } : v);

// --- timeline
const ROW = 26, TOP = 26, LEFT = 210;
const tx = (time) => LEFT + (time / doc.duration) * (lines.clientWidth - LEFT - 16), xt = (x) => ((x - LEFT) / (lines.clientWidth - LEFT - 16)) * doc.duration;
function rows() { const out = []; for (let i = doc.layers.length - 1; i >= 0; i--) { const l = doc.layers[i]; out.push({ l }); if (l.id === sel) for (const [k, v] of Object.entries(l)) if (isAnimated(v) && v.keys) out.push({ l, k, keys: v.keys }); } return out; }
const HUE = { text: "#ff6a3d", rect: "#5b8cff", ellipse: "#38c6b4", star: "#e8b931", path: "#c77dff", particles: "#ff7eb6", image: "#8fd14f", light: "#ffd166", null: "#8b93a3", camera: "#e9ebf1" };
function drawLines() {
  const w = lines.clientWidth || $("tl").clientWidth, R = rows(), h = Math.max($("tl").clientHeight, TOP + R.length * ROW + 8), dpr = Math.min(2, devicePixelRatio || 1);
  if (lines.width !== Math.round(w * dpr) || lines.height !== Math.round(h * dpr)) { lines.width = Math.round(w * dpr); lines.height = Math.round(h * dpr); lines.style.height = h + "px"; }
  const c = lctx, top = $("tl").scrollTop; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h); c.font = "12px Inter,system-ui,sans-serif"; c.textBaseline = "middle";
  const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60].find((s) => (s / doc.duration) * (w - LEFT) > 56) || 120;
  c.fillStyle = "#1d2029"; for (let s = 0; s <= doc.duration + 1e-6; s += step) c.fillRect(tx(s), TOP, 1, h);
  R.forEach((r, i) => {
    const y = TOP + i * ROW, l = r.l;
    if (l.id === sel) { c.fillStyle = r.k ? "#181b23" : "#222735"; c.fillRect(0, y, LEFT, ROW); }
    if (r.k) {
      c.fillStyle = "#939bab"; c.fillText(r.k, 34, y + ROW / 2); c.fillStyle = "#2b303c"; c.fillRect(tx(r.keys[0].t), y + ROW / 2, tx(r.keys.at(-1).t) - tx(r.keys[0].t), 1);
      r.keys.forEach((k, j) => { const on = keySel && keySel.k === r.k && keySel.j === j; c.save(); c.translate(tx(k.t), y + ROW / 2); c.rotate(Math.PI / 4); c.fillStyle = on ? "#fff" : "#ffd23f"; c.fillRect(-5, -5, 10, 10); c.restore(); });
    } else {
      c.fillStyle = l.hidden ? "#4a5160" : HUE[l.type]; c.fillRect(12, y + 9, 8, 8); c.fillStyle = l.hidden ? "#5d6473" : "#e9ebf1"; c.save(); c.beginPath(); c.rect(0, y, LEFT - 8, ROW); c.clip(); c.fillText(l.name || l.id, 28, y + ROW / 2); c.restore();
      const a = tx(l.in ?? 0), b = tx(l.out ?? doc.duration); c.globalAlpha = l.hidden ? 0.25 : l.id === sel ? 1 : 0.62; c.fillStyle = HUE[l.type]; c.beginPath(); c.roundRect(a, y + 5, Math.max(4, b - a), ROW - 10, 4); c.fill(); c.globalAlpha = 1;
      if (l.id !== sel) { c.fillStyle = "#0009"; for (const v of Object.values(l)) if (isAnimated(v) && v.keys) for (const k of v.keys) c.fillRect(tx(k.t) - 1.5, y + ROW / 2 - 1.5, 3, 3); }
    }
  });
  c.fillStyle = "#14161c"; c.fillRect(0, top, w, TOP); c.fillStyle = "#939bab"; for (let s = 0; s <= doc.duration + 1e-6; s += step) c.fillText(num(s) + "s", tx(s) + 4, top + TOP / 2);
  const x = tx(t); c.fillStyle = "#ff6a3d"; c.fillRect(x - 0.75, top, 1.5, h); c.beginPath(); c.moveTo(x - 7, top + 4); c.lineTo(x + 7, top + 4); c.lineTo(x + 7, top + 13); c.lineTo(x, top + 21); c.lineTo(x - 7, top + 13); c.fill();
}
lines.onpointerdown = (e) => {
  lines.focus({ preventScroll: true });
  const r = lines.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, X = (m) => m.clientX - r.left;
  lines.setPointerCapture(e.pointerId); lines.onpointerup = lines.onpointercancel = () => { lines.onpointermove = null; group = null; };
  const scrub = () => { keySel = null; seek(xt(x)); lines.onpointermove = (m) => seek(xt(X(m))); };
  if (y - $("tl").scrollTop < TOP) return scrub();
  const row = rows()[Math.floor((y - TOP) / ROW)]; if (!row) { sel = null; keySel = null; refresh(); return x > LEFT ? scrub() : undefined; }
  const tag = "tl" + Date.now(), snap = (v) => Math.round(v * doc.fps) / doc.fps;
  if (row.k) {
    const j = row.keys.findLastIndex((k) => Math.abs(tx(k.t) - x) < 8); if (j < 0) return x > LEFT ? scrub() : undefined;
    keySel = { k: row.k, j }; seek(row.keys[j].t); refresh(); if (row.l.locked) return;
    const grab = tx(row.keys[j].t) - x;
    lines.onpointermove = (m) => { if (Math.abs(X(m) - x) < 3 && group !== tag) return; const ks = layer()?.[row.k]?.keys; if (!ks?.[j]) { lines.onpointermove = null; keySel = null; return; } const v = Math.min(ks[j + 1]?.t ?? doc.duration, Math.max(ks[j - 1]?.t ?? 0, snap(xt(X(m) + grab)))); editLayer((l) => { l[row.k].keys[j].t = num6(v); }, tag); seek(v); };
    return;
  }
  sel = row.l.id; keySel = null; refresh();
  if (row.l.locked || x < LEFT) return; // locked layers can be selected, not changed
  const a = row.l.in ?? 0, b = row.l.out ?? doc.duration, side = Math.abs(x - tx(a)) < 7 ? "in" : Math.abs(x - tx(b)) < 7 ? "out" : x > tx(a) && x < tx(b) ? "move" : null;
  if (!side) return scrub();
  const min = 1 / doc.fps; let done = 0;
  lines.onpointermove = (m) => { if (Math.abs(X(m) - x) < 3 && group !== tag) return; const d = snap(xt(X(m)) - xt(x)); editLayer((l) => {
    if (side === "in") l.in = num6(Math.min(b - min, Math.max(0, a + d))); else if (side === "out") l.out = num6(Math.max(a + min, Math.min(doc.duration, b + d)));
    else { const q = Math.max(-a, d), step = q - done; done = q; l.in = num6(a + q); l.out = num6(b + q); for (const v of Object.values(l)) if (isAnimated(v) && v.keys) for (const key of v.keys) key.t = num6(key.t + step); }
  }, tag); };
};
const num6 = (v) => Math.round(v * 1e6) / 1e6;
$("tl").onscroll = () => (dirty = true);

// --- side panel
const el = (tag, a = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(a)) k in n && k !== "list" ? (n[k] = v) : n.setAttribute(k, v); n.append(...kids); return n; };
const field = (label, input, key) => { input.id = "f-" + label.replace(/\W/g, ""); return el("div", { className: "row" }, key || el("span"), el("label", { textContent: label, htmlFor: input.id, title: label }), input.wrap || input); };
// The panel is rebuilt after every change. While someone is typing or has a colour picker open it has to wait.
let typing = false, stale = false, draft = null;
$("panel").addEventListener("input", (e) => { if (e.target.id !== "json") typing = true; }, true);
$("panel").addEventListener("change", () => (typing = false), true);
$("panel").addEventListener("change", (e) => { if (e.target.type === "color") panel(); });
$("panel").addEventListener("focusout", (e) => setTimeout(() => {
  if (document.activeElement === e.target) return; // only the window lost focus
  if (typing || stale) { typing = false; panel(); } }));
function panel() {
  if (typing) { stale = true; return; } stale = false;
  for (const k of "PJ") $("tab" + k).setAttribute("aria-selected", tab === k);
  const P = $("panel"), focus = P.contains(document.activeElement) ? document.activeElement.id : null;
  if (tab === "J") {
    if (draft && $("json")) return; // unapplied text stays
    const from = draft?.from || doc, a = el("textarea", { id: "json", spellcheck: false, value: draft?.text ?? JSON.stringify(doc, null, 2), oninput: () => (draft = { from, text: a.value }) }); a.setAttribute("aria-label", "Project JSON");
    const done = () => { draft = null; P.replaceChildren(); panel(); };
    P.replaceChildren(a, el("button", { textContent: "Apply JSON", onclick: () => {
      let d; try { d = JSON.parse(a.value); } catch (e) { return showError("This is not valid JSON.\n" + e.message); }
      const errs = validate(d); if (errs.length) return showError("Not applied.\n" + listErrors(errs));
      // The project may have changed since this text was made, so combine instead of overwriting.
      const m = merge3(from, d, doc); if (load(m.doc, { keep: true })) { done(); toast(m.conflicts.length ? "Applied. Your version was used for " + m.conflicts.slice(0, 3).join(", ") : "Applied"); }
    } }), el("button", { textContent: "Discard", onclick: () => { showError(""); done(); } }));
    if (focus === "json") a.focus({ preventScroll: true });
    return;
  }
  const l = layer(), top = P.scrollTop;
  if (!l) {
    const n = (k, label) => field(label, el("input", { type: "number", step: "any", value: doc[k], onchange: (e) => { if (commit((d) => (d[k] = +e.target.value))) { t = Math.min(t, lastTime()); fit(); } } }));
    P.replaceChildren(el("h3", { textContent: "Project" }), field("Name", el("input", { value: doc.name || "", onchange: (e) => commit((d) => (d.name = e.target.value)) })), n("width", "Width"), n("height", "Height"), n("fps", "Frame rate"), n("duration", "Seconds"), color("Background", doc.background ?? "#000000", (v) => commit((d) => (d.background = v), "bg")), el("p", { className: "empty", textContent: "Select a layer on the canvas or in the timeline to edit it." }));
  } else {
    const out = [el("h3", { textContent: `${l.name || l.id} (${l.type})` })], txt = (k, label, tagName = "input") => field(label, el(tagName, { value: l[k] ?? "", onchange: (e) => editLayer((x) => { if (e.target.value || k === "text") x[k] = e.target.value; else delete x[k]; }) }));
    const pick = (k, label, opts, def) => field(label, el("select", { onchange: (e) => editLayer((x) => { if (e.target.value === def) delete x[k]; else x[k] = e.target.value; }) }, ...opts.map(([v, n]) => el("option", { value: v, textContent: n ?? v, selected: v === (l[k] ?? def) }))));
    const bool = (k, label) => field(label, el("input", { type: "checkbox", checked: !!l[k], onchange: (e) => editLayer((x) => { if (e.target.checked) x[k] = true; else delete x[k]; }) }));
    out.push(txt("name", "Name")); if (l.type === "text") out.push(txt("text", "Text", "textarea"), txt("font", "Font"), pick("align", "Align", [["left"], ["center"], ["right"]], "center")); if (l.type === "path") out.push(txt("d", "SVG path", "textarea"));
    if (keySel && l[keySel.k]?.keys?.[keySel.j]) { const k = l[keySel.k].keys[keySel.j], cur = Array.isArray(k.ease) ? "custom" : k.ease ?? "inOut"; out.push(el("h3", { textContent: `Keyframe: ${keySel.k} at ${num(k.t)}s` }), field("Ease to next", el("select", { onchange: (e) => e.target.value !== "custom" && editLayer((x) => (x[keySel.k].keys[keySel.j].ease = e.target.value)) }, ...[...Object.keys(EASES), ...(cur === "custom" ? ["custom"] : [])].map((v) => el("option", { value: v, textContent: v, selected: v === cur }))))); }
    const prop = ([k, spec]) => {
      const p = l[k], v = still(l, k), keys = isAnimated(p) && p.keys, here = keys && keys.some((q) => Math.abs(q.t - t) < 0.5 / doc.fps);
      const b = el("button", { className: "key" + (keys ? " on" : "") + (here ? " at" : ""), textContent: here ? "◆" : "◇", title: here ? "Remove this keyframe" : "Add a keyframe here", onclick: () => editLayer((x) => { if (here) { const r = x[k].keys.filter((q) => Math.abs(q.t - t) >= 0.5 / doc.fps); if (r.length) x[k].keys = r; else x[k] = withoutKeys(p, v); keySel = null; } else x[k] = setKey(p, t, v ?? "#ffffff", doc.fps); }) }); b.setAttribute("aria-label", `${here ? "Remove" : "Add"} ${k} keyframe`);
      if (spec.kind === "color") return color(k, v, (c) => editLayer((x) => put(x, k, c), "c" + k), b, k === "fill" || k === "stroke" || k === "fill2" ? () => editLayer((x) => { delete x[k]; }) : null);
      return field(k, el("input", { type: "number", step: "any", value: num(v), min: spec.min ?? "", max: spec.max ?? "", onchange: (e) => e.target.value !== "" && editLayer((x) => put(x, k, +e.target.value)) }), b);
    };
    out.push(el("h3", { textContent: "Transform" }), ...Object.entries(COMMON).map(prop)); const own = Object.entries(TYPES[l.type]); if (own.length) out.push(el("h3", { textContent: "Look" }), ...own.map(prop));
    const others = doc.layers.filter((x) => x.id !== l.id).map((x) => [x.id, x.name || x.id]);
    out.push(el("h3", { textContent: "Layer" }), pick("blend", "Blend", BLENDS.map((b) => [b]), "normal"), pick("parent", "Parent", [["", "None"], ...others], ""), pick("matte", "Mask by", [["", "None"], ...others], ""), bool("motionBlur", "Motion blur"), bool("hidden", "Hidden"), bool("locked", "Locked"));
    const move = (n) => commit((d) => { const i = d.layers.findIndex((x) => x.id === sel), j = i + n; if (j >= 0 && j < d.layers.length) d.layers.splice(j, 0, ...d.layers.splice(i, 1)); });
    out.push(el("div", { className: "row", style: "display:flex;margin-top:10px;flex-wrap:wrap" }, el("button", { textContent: "Forward", onclick: () => move(1) }), el("button", { textContent: "Back", onclick: () => move(-1) }), el("button", { textContent: "Duplicate", onclick: duplicate }), el("button", { textContent: "Delete", onclick: removeLayer })));
    P.replaceChildren(...out);
  }
  P.scrollTop = top; if (focus) $(focus)?.focus({ preventScroll: true });
}
function color(label, v, set, key, clear) {
  const c = el("input", { type: "color", value: (v || "#000000").slice(0, 7), oninput: (e) => { hex.value = e.target.value; set(e.target.value); } }); c.setAttribute("aria-label", label + " picker");
  const hex = el("input", { value: v ?? "", placeholder: "none", onchange: (e) => (e.target.value ? set(e.target.value) : clear?.()) }); hex.wrap = el("div", { className: "col" }, c, hex);
  return field(label, hex, key);
}
const fresh = (base) => { let i = 1; while (doc.layers.some((l) => l.id === `${base}-${i}`)) i++; return `${base}-${i}`; };
const duplicate = () => { const l = layer(); if (!l) return; const id = fresh(l.id); if (commit((d) => { const i = d.layers.findIndex((x) => x.id === l.id); d.layers.splice(i + 1, 0, { ...clone(l), id, name: (l.name || l.id) + " copy" }); })) { sel = id; refresh(); } };
const removeLayer = () => { const id = sel; if (!id) return; if (layer()?.locked) return toast("This layer is locked."); if (commit((d) => { d.layers = d.layers.filter((l) => l.id !== id); for (const l of d.layers) for (const k of ["parent", "matte"]) if (l[k] === id) delete l[k]; })) { sel = null; keySel = null; refresh(); } };
const NEW = { text: { text: "Type here", size: 160, fill: "#ffffff" }, rect: { fill: "#5b8cff", radius: 24 }, ellipse: { fill: "#38c6b4" }, star: { fill: "#ffd23f" }, path: { d: "M-300 0 C-150 -200 150 200 300 0", stroke: "#c77dff", strokeWidth: 14 }, particles: { fill: "#ffffff" }, null: {}, camera: {} };
for (const type of [...Object.keys(NEW), "image"]) $("add").append(el("button", { textContent: type[0].toUpperCase() + type.slice(1), onclick: () => (type === "image" ? pickImage() : addLayer(type, NEW[type])) }));
function addLayer(type, extra) { const id = fresh(type); if (commit((d) => d.layers.push({ id, type, x: d.width / 2, y: d.height / 2, ...clone(extra) }))) { sel = id; loadImages(doc).then(() => (dirty = true)); refresh(); } }
function pickImage() { const i = el("input", { type: "file", accept: "image/png,image/jpeg,image/webp,image/gif,image/svg+xml", onchange: () => { const f = i.files[0]; if (!f) return; if (f.size > 8e6) return toast("Pick an image under 8 MB."); const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { const s = Math.min(1, (doc.width * 0.6) / im.width, (doc.height * 0.6) / im.height); addLayer("image", { src: r.result, width: Math.round((im.width || 400) * s), height: Math.round((im.height || 400) * s) }); }; im.onerror = () => toast("That file could not be read as an image."); im.src = r.result; }; r.readAsDataURL(f); } }); i.click(); }

$("add").append(el("button", { id: "sound", textContent: "Sound", onclick: () => { if (!doc.audio) return pickSound(); if (commit((d) => { delete d.audio; })) { refresh(); toast("Sound removed. Undo brings it back."); } } }));
function pickSound() { const i = el("input", { type: "file", accept: "audio/*", onchange: () => { const f = i.files[0]; if (!f) return; if (f.size > 20e6) return toast("Pick a sound under 20 MB."); const r = new FileReader(); r.onload = () => { if (commit((d) => { d.audio = { src: r.result }; })) refresh(); else toast("That file could not be read as sound."); }; r.readAsDataURL(f); } }); i.click(); }
// The sound follows the picture's clock while the film plays.
const snd = new Audio(); let sndSrc = "", sndBlocked = false;
function syncSound() {
  const src = doc.audio?.src || ""; if (src !== sndSrc) { sndSrc = src; sndBlocked = false; snd.pause(); if (src) snd.src = src; }
  if (!src || !playing || exporting || sndBlocked || t >= (snd.duration || Infinity)) { if (!snd.paused) snd.pause(); return; }
  if (snd.paused) { snd.currentTime = t; snd.play().catch((e) => { if (e.name !== "AbortError") sndBlocked = true; }); } else if (Math.abs(snd.currentTime - t) > 0.15) snd.currentTime = t;
}
function refresh() { $("sound").textContent = doc.audio ? "Remove sound" : "Sound"; $("name").textContent = `${doc.name || "Untitled"}, ${doc.width}×${doc.height}`; $("undo").disabled = !past.length; $("redo").disabled = !future.length; panel(); dirty = true; }

// --- export
// Browsers slow timers down to one a second in a hidden tab. Messages keep the export at full speed there.
const breathe = () => new Promise((done) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); done(); }; c.port2.postMessage(0); });
async function canEncode(cfg) {
  let E, bad = false, got = 0;
  try {
    if (!(await VideoEncoder.isConfigSupported(cfg)).supported) return false;
    const c = document.createElement("canvas"); c.width = cfg.width; c.height = cfg.height; c.getContext("2d").fillRect(0, 0, 1, 1);
    E = new VideoEncoder({ output: () => got++, error: () => (bad = true) }); E.configure(cfg);
    const f = new VideoFrame(c, { timestamp: 0 }); E.encode(f, { keyFrame: true }); f.close(); await E.flush();
    return !bad && got === 1;
  } catch { return false; } finally { if (E && E.state !== "closed") E.close(); }
}
const bytesOf = (url) => { const i = url.indexOf(","), body = url.slice(i + 1); return Uint8Array.from(/;base64$/i.test(url.slice(0, i)) ? atob(body) : decodeURIComponent(body), (c) => c.charCodeAt(0)).buffer; };
// The film's sound as AAC, cut or padded to the film's length. Null when the film has none.
async function encodeSound(film) {
  if (!film.audio?.src) return null;
  const rate = 48000, cfg = { codec: "mp4a.40.2", sampleRate: rate, numberOfChannels: 2, bitrate: 256000 }, length = Math.round(film.duration * rate);
  if (typeof AudioEncoder === "undefined" || !(await AudioEncoder.isConfigSupported(cfg).catch(() => null))?.supported) throw new Error("this browser cannot encode sound. Use Chrome or Edge, or remove the sound.");
  const off = new OfflineAudioContext(2, length, rate), node = off.createBufferSource();
  try { node.buffer = await off.decodeAudioData(bytesOf(film.audio.src)); } catch { throw new Error("the sound could not be read."); }
  node.connect(off.destination); node.start(); const pcm = await off.startRendering(), L = pcm.getChannelData(0), R = pcm.getChannelData(1), samples = []; let asc = null, fail = null;
  const E = new AudioEncoder({ output: (c, m) => { const d = m?.decoderConfig?.description; if (d) asc = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); const b = new Uint8Array(c.byteLength); c.copyTo(b); samples.push(b); }, error: (e) => (fail = e) });
  E.configure(cfg);
  for (let i = 0; i < length && !fail; i += 4800) { const n = Math.min(4800, length - i), data = new Float32Array(n * 2); data.set(L.subarray(i, i + n)); data.set(R.subarray(i, i + n), n); const a = new AudioData({ format: "f32-planar", sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / rate) * 1e6), data }); E.encode(a); a.close(); }
  if (!fail) await E.flush(); if (E.state !== "closed") E.close(); if (fail || !asc || !samples.length) throw fail || new Error("the sound could not be encoded.");
  // AAC encoders put a little silence first: 2112 samples in Chrome on a Mac (measured). Elsewhere it may differ by up to 25 ms.
  return { asc, rate, channels: 2, length, skip: 2112, samples };
}
async function exportMp4() {
  if (exporting) return; if (playing) play(false);
  if (typeof VideoEncoder === "undefined") return toast("This browser cannot encode video. Try a current Chrome, Edge or Safari.");
  exporting = true;
  const film = clone(doc), W = film.width & ~1, H = film.height & ~1, fps = film.fps, total = Math.max(1, Math.round(film.duration * fps));
  const cfg = { width: W, height: H, bitrate: Math.min(40e6, Math.max(2e6, W * H * fps * (film.layers.some((l) => l.type === "light") ? 0.3 : 0.12))), framerate: fps, avc: { format: "avc" }, bitrateMode: "variable" };
  // Browsers can claim support and still fail on the first frame (Firefox does with "realtime"), so encode one to find out.
  // "realtime" comes first because it never reorders frames.
  let codec = null; for (const latencyMode of ["realtime", "quality"]) { for (const c of ["avc1.640034", "avc1.640033", "avc1.64002a", "avc1.640028", "avc1.42e034"]) if (!codec && await canEncode({ ...cfg, latencyMode, codec: c })) codec = c; if (codec) { cfg.latencyMode = latencyMode; break; } }
  if (!codec) { exporting = false; return toast(`This browser cannot encode ${W}×${H} at ${fps} fps.`); }
  let stop = false, fail = null, avcC = null; const samples = [], began = performance.now();
  $("dlgT").textContent = "Exporting MP4"; $("dlgM").textContent = ""; $("prog").value = 0; $("cancel").onclick = () => (stop = true); $("dlg").oncancel = (e) => { e.preventDefault(); stop = true; }; $("dlg").showModal();
  const E = new VideoEncoder({ output: (c, m) => { if (m?.decoderConfig?.description) { const d = m.decoderConfig.description; avcC = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); } const b = new Uint8Array(c.byteLength); c.copyTo(b); samples.push({ data: b, key: c.type === "key", ts: c.timestamp }); }, error: (e) => (fail = e) });
  try {
    if (film.audio) { $("dlgM").textContent = "Reading the sound"; await breathe(); }
    const audio = await encodeSound(film);
    E.configure({ ...cfg, codec }); await loadImages(film, true); await document.fonts?.ready;
    const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d", { alpha: false });
    for (let i = 0; i < total && !stop && !fail; i++) {
      renderFrame(x, film, i / fps); const f = new VideoFrame(c, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) }); E.encode(f, { keyFrame: i % Math.round(fps * 2) === 0 }); f.close();
      while (E.encodeQueueSize > 4 && !fail) await breathe();
      if (i % 5 === 0) { $("prog").value = i / total; $("dlgM").textContent = `Frame ${i + 1} of ${total}`; await breathe(); }
    }
    if (fail) throw fail; if (stop) return toast("Export cancelled");
    await E.flush(); if (fail) throw fail;
    // Frame order must match time order, because the file stores no reordering table.
    if (samples.length !== total || !avcC) throw new Error(`The encoder returned ${samples.length} of ${total} frames.`);
    if (samples.some((s, i) => i && s.ts <= samples[i - 1].ts)) throw new Error("The encoder reordered frames.");
    const blob = new Blob([muxMp4({ width: W, height: H, fps, avcC, samples, audio })], { type: "video/mp4" }); window.lastExport = blob;
    save(blob, "mp4"); toast(`Exported ${total} frames in ${num((performance.now() - began) / 1000)}s`);
  } catch (e) { toast("Export failed: " + (e.message || e)); } finally { if (E.state !== "closed") E.close(); exporting = false; $("dlg").close(); loadImages(doc, false).then(() => (dirty = true)); }
}
function save(blob, ext) { const a = el("a", { href: URL.createObjectURL(blob), download: (doc.name || "tweenbox").replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase() + "." + ext }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

// --- keeping work: linked to a file by tweenbox.mjs, or saved in this browser
const token = new URLSearchParams(location.hash.slice(1)).get("t"), DRAFT = "tweenbox-draft-";
let rev = null, base = null, seq = -1, timer = null, sending = false, waiting = null, lastSent = null, linked = true, dead = false, badFile = false, draftSaved = true, draftKey = null, cameFrom = null;
const api = (p, o = {}) => fetch(p, { ...o, headers: { "x-tweenbox": token, "content-type": "application/json" } });
const unsaved = () => (token ? !!base && !same(base, doc) : !draftSaved);
function status() { if (!token) return; $("link").hidden = false; $("link").textContent = !linked ? "○ File link lost" + (unsaved() ? ", not saved" : "") : unsaved() ? "○ Not saved yet" : "● Live with file"; }
function push() {
  clearTimeout(timer);
  if (token) { status(); if (rev !== null && !dead) timer = setTimeout(send, 250); } else { draftSaved = false; timer = setTimeout(saveDraft, 400); }
}
// Each project worked on gets its own entry, so an example, another file or a second tab never replaces it. None is deleted without asking.
function drafts() {
  try { return Object.keys(localStorage).filter((k) => k.startsWith(DRAFT)).flatMap((key) => { try { const { at, doc: d } = JSON.parse(localStorage.getItem(key)); return d && !validate(d).length ? [{ key, at, doc: d }] : []; } catch { return []; } }).sort((a, b) => b.at - a.at); } catch { return []; }
}
function saveDraft() {
  clearTimeout(timer);
  try {
    draftKey ||= DRAFT + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const text = JSON.stringify({ at: Date.now(), doc }), older = cameFrom && localStorage.getItem(cameFrom.key) === cameFrom.text;
    try { localStorage.setItem(draftKey, text); if (older) localStorage.removeItem(cameFrom.key); }
    catch (e) { // full: make room by dropping the older version of this same project
      if (!older) throw e;
      localStorage.removeItem(cameFrom.key);
      try { localStorage.setItem(draftKey, text); } catch (e2) { localStorage.setItem(cameFrom.key, cameFrom.text); throw e2; }
    }
    cameFrom = null; draftSaved = true; if (fullShown) { fullShown = false; notice(); }
  } catch { storageFull(); }
}
let fullShown = false;
function storageFull() {
  fullShown = true; const own = [draftKey, cameFrom?.key], oldest = drafts().filter((d) => !own.includes(d.key)).at(-1);
  $("notice").hidden = false; $("notice").replaceChildren("Not saved: this browser has no room for the project. Use Save JSON to keep it.");
  if (oldest) { const name = `"${oldest.doc.name || "Untitled"}" from ${new Date(oldest.at).toLocaleString()}`; $("notice").append(el("button", { textContent: "Delete an old project", onclick: () => { if (confirm(`Delete ${name} from this browser? This cannot be undone.`)) { localStorage.removeItem(oldest.key); saveDraft(); } } })); }
}
function openDraft(d) { cameFrom = { key: d.key, text: localStorage.getItem(d.key) }; draftKey = null; }
// Swaps in another project, after the current one is safe.
function replaceProject(d, { send = true, from = null } = {}) {
  if (!token && !draftSaved) { saveDraft(); if (!draftSaved && !confirm("This browser could not store your current project. Replace it anyway?")) return refresh(); }
  if (validate(d).length) return load(d);
  draftKey = null; cameFrom = null; if (from) openDraft(from); clearTimeout(timer); draftSaved = true; notice();
  return load(d, { send: send || !!token });
}
// What this page saved lately, to notice when an agent writes back a copy it read before that.
let recent = [];
function rememberSaved(from, to) {
  const at = Date.now(); recent = recent.filter((e) => at - e.at < 600000);
  for (const c of changes(from, to)) { const e = recent.find((x) => x.id === c.id && x.key === c.key); if (e) { e.olds.push(c.from); e.to = c.to; e.at = at; } else recent.push({ id: c.id, key: c.key, olds: [c.from], to: c.to, at }); }
}
function undoneBy(from, to) {
  const hit = [], take = (id, key) => { const i = recent.findIndex((x) => x.id === id && x.key === key); return i < 0 ? null : recent.splice(i, 1)[0]; };
  for (const c of changes(from, to)) {
    const e = take(c.id, c.key); if (!e) continue;
    // A layer added or deleted here a moment ago counts whatever was edited in it since.
    if (c.key === null) { if (!e.to === !c.from) hit.push({ ...e, to: c.from }); }
    else if (c.key === ORDER) { if (e.olds.some((o) => sameOrder(o, c.to))) hit.push({ ...e, to: c.from }); }
    else if (same(e.to, c.from) && e.olds.some((o) => same(o, c.to))) hit.push(e);
  }
  return hit;
}
function notice(hit) {
  $("notice").hidden = !hit; if (!hit) return $("notice").replaceChildren();
  $("notice").replaceChildren("The new file version put back older values for " + hit.slice(0, 3).map((e) => [e.id, e.key].filter(Boolean).join(".")).join(", ") + (hit.length > 3 ? ` and ${hit.length - 3} more` : "") + ".",
    el("button", { textContent: "Use my edit", onclick: () => { notice(); commit((d) => { for (const e of hit) { const l = d.layers.find((x) => x.id === e.id); if (e.key === ORDER) { const rank = d.layers.filter((x) => e.to.includes(x.id)).sort((a, b) => e.to.indexOf(a.id) - e.to.indexOf(b.id)); d.layers = d.layers.map((x) => (e.to.includes(x.id) ? rank.shift() : x)); } else if (e.key === null) { if (e.to && !l) d.layers.push(clone(e.to)); else if (!e.to && l) d.layers = d.layers.filter((x) => x !== l); } else { const o = e.id === null ? d : l; if (o) { if (e.to === undefined) delete o[e.key]; else o[e.key] = clone(e.to); } } } }); loadImages(doc).then(() => (dirty = true)); } }), el("button", { textContent: "Keep the file", onclick: () => notice() }));
}
async function send() {
  if (sending || badFile || dead || !unsaved()) return status();
  sending = true; const sent = doc; lastSent = sent; let wait = 250;
  try {
    const r = await api("project", { method: "PUT", body: JSON.stringify({ rev, doc: sent }) }), j = await r.json();
    if (r.ok) { rememberSaved(base, sent); rev = j.rev; base = sent; lastSent = null; linked = true; seq = Math.max(seq, j.seq); if (errorKind === "save") showError(""); }
    else lastSent = null; // answered, so it was not saved
    if (r.ok) { /* done */ } else if (r.status === 409) incoming(j); else if (r.status === 403) lost(); else { wait = 2000; showError(j.error || "The file could not be saved.", "save"); }
  } catch { linked = false; wait = 1500; }
  sending = false; if (waiting) { const j = waiting; waiting = null; incoming(j); }
  status(); if (unsaved() && !dead) { clearTimeout(timer); timer = setTimeout(send, wait); }
}
function lost() { dead = true; linked = false; status(); showError("This link is out of date. Use Save JSON first if you have unsaved changes, then open the address printed by tweenbox serve again."); }
// A newer version of the file. Edits made here that are not in the file yet are combined with it.
function incoming(j) {
  if (j.seq < seq || !j.doc) return; seq = j.seq; if (j.rev === rev) return;
  if (lastSent && base && same(j.doc, lastSent) && !same(base, lastSent)) { rememberSaved(base, lastSent); rev = j.rev; base = lastSent; lastSent = null; return; } // our own save, whose answer never arrived
  const undone = base ? undoneBy(base, j.doc) : []; let next = j.doc, note = "", failed = false, renamed = {};
  if (unsaved()) {
    const m = merge3(base, doc, j.doc);
    if (validate(m.doc).length) { failed = true; note = "The file changed and could not be combined with your edit. Undo brings yours back."; }
    else { next = m.doc; renamed = m.renamed; sel = m.renamed[sel] ?? sel; if (m.conflicts.length) note = "Both of you changed " + m.conflicts.slice(0, 3).join(", ") + ". Yours was kept."; }
  }
  const was = doc; rev = j.rev; base = j.doc;
  if (!same(next, was)) {
    // Undo is for this person's own steps, so the other side's change is added to every step instead of becoming one.
    if (failed || !past.length && !future.length) { if (failed) remember(was); } else { const add = (d) => carry(d, was, next, renamed); past = past.map(add); future = future.map(add); }
    doc = clone(next); group = null; if (!layer()) sel = null; if (!layer()?.[keySel?.k]?.keys?.[keySel?.j]) keySel = null;
    t = Math.min(t, lastTime()); if (playing) { from = t; started = performance.now(); }
    loadImages(doc).then(() => (dirty = true)); fit(); refresh();
  }
  if (undone.length) notice(undone); if (note) toast(note); if (unsaved()) push();
}
async function listen() {
  let missing = 0, seen = "";
  while (!dead) {
    try {
      const r = await api("project?after=" + seen), j = await r.json();
      if (r.status === 403) return lost();
      if (!r.ok) throw new Error(j.error);
      linked = true; missing = 0; seen = j.rev;
      if (j.error) { badFile = true; seq = Math.max(seq, j.seq); showError("The file has a problem, so the last good version stays on screen.\n" + j.error, "file"); }
      else { if (badFile) { badFile = false; if (errorKind === "file") showError(""); } if (sending) waiting = j; else incoming(j); if (unsaved() && !sending) push(); }
      status();
    } catch { linked = false; status(); await new Promise((s) => setTimeout(s, Math.min(5000, 500 * ++missing))); }
  }
}
addEventListener("pagehide", () => { if (!token && !draftSaved) saveDraft(); });
addEventListener("beforeunload", (e) => { if (!token && !draftSaved) saveDraft(); if (unsaved()) e.preventDefault(); });
const mayReplace = () => !token || confirm("This replaces the project in the linked file. Undo brings it back while this page stays open. Continue?");

export const GUIDE = `You are editing a Tweenbox motion design project. It is one JSON file. Return or save the whole valid JSON.
Top level: version 1, name, width, height, fps, duration (seconds), background "#rrggbb", layers (first is at the back), and optional audio {"src":"data:audio/wav;base64,..."}, one sound that starts with the film.
Every layer: id (unique), type, optional name, in, out (seconds), parent (id), matte (id of a layer used as mask), matteInvert, blend (${BLENDS.join(", ")}), motionBlur, hidden.
Any number or color can be animated: {"keys":[{"t":0,"v":0,"ease":"out"},{"t":1,"v":100}],"loop":"cycle|pingpong","wiggle":{"freq":2,"amp":10}}. ease shapes the move to the next key: ${Object.keys(EASES).join(", ")} or [x1,y1,x2,y2].
All layers: ${Object.keys(COMMON).join(", ")}. x and y are the layer centre in pixels, scale and opacity are 0-100, z above 0 is further away.
${Object.entries(TYPES).filter(([, v]) => Object.keys(v).length).map(([k, v]) => `${k}: ${Object.keys(v).join(", ")}`).join("\n")}
text also has text, font, weight, align and animate: [{"by":"char|word|line","mode":"in|out","order":"forward|reverse|center|random","start":0,"duration":0.8,"stagger":0.05,"ease":"out","from":{"y":80,"opacity":0,"blur":10,"scale":50,"rotation":10}}].
path has d (SVG path). image has src (data URL only). camera moves the view: x, y, z, rotation. light draws GLSL on the graphics card with bloom: width, height, exposure, bloom, p1 to p8 (animatable, read as P[0] to P[7]), code (shared functions), textures (up to 4: {"text":"2027","count":20000} for points on letters, {"text":"2027","field":true} for the distance to the edge of the letters, {"data":[numbers]}, or {"src":"data:image/png..."}, all with y up, read as tex0 to tex3) and passes, drawn in order. A picture pass is {"code":"vec3 image(vec2 px){...}"} and can read what is below with prev; a sparks pass is {"code":"void spark(int id, float t, out vec2 pos, out float size, out vec3 color){...}","count":5000,"trail":0.05}. R is the size in pixels, T the time in seconds, y points up. repeat on any layer: {"count":12,"x":0,"y":0,"rotation":30,"scale":100,"opacity":-5,"delay":0.05}.
Limits: 1000 layers, repeat count 1-500, font weight 1-1000, under 15000 live particles (rate x life x repeat count) and 20000 letters per layer, and a total that the check command enforces.
Someone may be editing the same file. Read it again right before you write, and change only what you need.
Good motion: overlap moves, use out for entrances and in for exits, stagger letters 0.02-0.07s, and give the eye one main thing at a time.`;

// --- wiring
function fillMenu() {
  const mine = token ? [] : drafts().slice(0, 20), group = (label, list) => el("optgroup", { label }, ...list);
  $("demos").replaceChildren(el("option", { value: "", textContent: "Projects" }), group("Examples", DEMOS.map((d, i) => el("option", { value: i, textContent: d.name }))),
    ...(mine.length ? [group("Your recent work", mine.map((d) => el("option", { value: d.key, textContent: `${d.doc.name || "Untitled"}, ${new Date(d.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}` })))] : []));
}
fillMenu(); $("demos").onpointerdown = $("demos").onfocus = fillMenu;
$("demos").onchange = (e) => {
  const v = e.target.value; e.target.value = ""; if (v === "" || !mayReplace()) return;
  const d = drafts().find((x) => x.key === v), pick = d ? d.doc : DEMOS[+v]; if (!pick) return;
  replaceProject(pick, { send: false, from: d }); if (!d) play(true);
};
$("undo").onclick = () => undo(past, future); $("redo").onclick = () => undo(future, past); $("open").onclick = () => $("file").click();
const read = async (f) => { if (!f || !mayReplace()) return; try { if (replaceProject(JSON.parse(await f.text()))) toast("Opened " + f.name); } catch (e) { showError(`${f.name} is not valid JSON.\n${e.message}`); } };
$("file").onchange = (e) => { read(e.target.files[0]); e.target.value = ""; }; document.ondragover = (e) => e.preventDefault(); document.ondrop = (e) => { e.preventDefault(); read(e.dataTransfer.files[0]); };
$("save").onclick = () => save(new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" }), "json"); $("export").onclick = exportMp4;
$("agent").onclick = async () => { try { await navigator.clipboard.writeText(`${GUIDE}\n\nCurrent project:\n${JSON.stringify(doc)}\n\nWhat I want: `); toast("Copied. Paste it to your agent and say what you want."); } catch { toast("The browser blocked the clipboard."); } };
$("tabP").onclick = () => { tab = "P"; panel(); }; $("tabJ").onclick = () => { tab = "J"; panel(); }; $("play").onclick = () => play(!playing); $("home").onclick = () => seek(0);
$("hint").textContent = "Space plays. Drag bars and diamonds. Delete removes.";
document.onkeydown = (e) => {
  if ($("dlg").open) return; const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName), mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "z" && !inField) { e.preventDefault(); return e.shiftKey ? undo(future, past) : undo(past, future); }
  if (inField) return; if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); return duplicate(); } if (mod) return;
  if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); play(!playing); } else if (e.key === "Home") seek(0); else if (e.key === "End") seek(lastTime()); else if (e.key === "," || e.key === ".") { if (playing) play(false); seek(t + (e.key === "." ? 1 : -1) / doc.fps); }
  else if ((e.key === "Delete" || e.key === "Backspace") && sel) { e.preventDefault(); const k = keySel; if (k && layer().locked) return toast("This layer is locked."); if (k) { keySel = null; editLayer((l) => { const p = l[k.k], v = p.keys[k.j].v; p.keys.splice(k.j, 1); if (!p.keys.length) l[k.k] = withoutKeys(p, v); }); } else removeLayer(); }
  else if (e.key.startsWith("Arrow") && layer()) { e.preventDefault(); if (layer().locked) return toast("This layer is locked."); const s = e.shiftKey ? 10 : 1, h = e.key === "ArrowLeft" ? -s : e.key === "ArrowRight" ? s : 0, v = e.key === "ArrowUp" ? -s : e.key === "ArrowDown" ? s : 0; editLayer((l) => { if (h) put(l, "x", num(still(l, "x") + h)); if (v) put(l, "y", num(still(l, "y") + v)); }, "nudge"); }
};
function frame() {
  if (playing && !exporting) { t = from + (performance.now() - started) / 1000; if (t >= doc.duration) { t %= doc.duration; from = t; started = performance.now(); } dirty = true; }
  syncSound();
  if (dirty && !exporting) { dirty = false; try { renderFrame(vctx, doc, t, { scale: view.width / doc.width, motionBlur: !playing }); drawOver(); drawLines(); if (errorKind === "draw") showError(""); } catch (e) { showError("This frame could not be drawn: " + e.message, "draw"); if (e.reload) loadImages(doc).then(() => (dirty = true)); else if (e.reload === false && playing) play(false); } $("time").textContent = `${t.toFixed(2)}s / ${num(doc.duration)}s  f${Math.floor(t * doc.fps + 1e-6)}`; }
  requestAnimationFrame(frame);
}
new ResizeObserver(fit).observe($("stage")); new ResizeObserver(fit).observe($("tl"));
let restored = false;
const newest = token ? null : drafts()[0];
if (newest) { doc = newest.doc; openDraft(newest); restored = true; loadImages(doc).then(() => (dirty = true)); toast("Your last project was restored."); }
fit(); refresh(); frame(); if (token) listen(); else if (restored) seek(0); else if (matchMedia("(prefers-reduced-motion: reduce)").matches) seek(3); else play(true);
window.tweenbox = { get doc() { return doc; }, load, seek, exportMp4, renderFrame, play };
