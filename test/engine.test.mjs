import test from "node:test";
import assert from "node:assert/strict";
import { valueAt, validate, ease, EASES, worldAt, invert, mul, setKey, rng, noise, merge3, changes, carry, isLive } from "../src/engine.js";
const doc = (layers, extra) => ({ width: 1920, height: 1080, fps: 30, duration: 5, layers, ...extra });

test("every ease starts at 0 and ends at 1", () => { for (const e of Object.keys(EASES)) { assert.equal(ease(e, 0), 0, e); assert.ok(Math.abs(ease(e, 1) - 1) < 1e-9, e); } });
test("values between keys, before and after", () => {
  const p = { keys: [{ t: 1, v: 0, ease: "linear" }, { t: 3, v: 100 }] };
  assert.equal(valueAt(p, 0), 0); assert.equal(valueAt(p, 2), 50); assert.equal(valueAt(p, 9), 100);
});
test("two keys at the same time jump, never NaN", () => {
  const p = { keys: [{ t: 0, v: 0, ease: "linear" }, { t: 1, v: 10 }, { t: 1, v: 90, ease: "linear" }, { t: 2, v: 100 }] };
  for (const t of [0, 0.999, 1, 1.001, 2]) assert.ok(Number.isFinite(valueAt(p, t)));
  assert.equal(valueAt(p, 1), 90);
});
test("colors mix", () => assert.equal(valueAt({ keys: [{ t: 0, v: "#000000", ease: "linear" }, { t: 1, v: "#ffffff" }] }, 0.5), "#808080ff"));
test("loops", () => {
  const k = [{ t: 0, v: 0, ease: "linear" }, { t: 1, v: 10 }];
  assert.ok(Math.abs(valueAt({ keys: k, loop: "cycle" }, 2.25) - 2.5) < 1e-9);
  assert.ok(Math.abs(valueAt({ keys: k, loop: "pingpong" }, 1.25) - 7.5) < 1e-9);
});
test("random is repeatable", () => { assert.equal(rng(5)(), rng(5)()); assert.equal(noise(1.37, "a"), noise(1.37, "a")); assert.notEqual(noise(1.37, "a"), noise(1.37, "b")); });
test("a good document has no errors", () => assert.deepEqual(validate(doc([{ id: "a", type: "text", text: "Hi", x: 960, y: { keys: [{ t: 0, v: 1 }] } }])), []));
test("errors name the field and suggest the fix", () => {
  const e = validate(doc([{ id: "a", type: "rect", opactiy: 50 }, { id: "a", type: "rect" }, { id: "c", type: "rect", x: { keys: [{ t: 2, v: 0 }, { t: 1, v: 0 }] } }]));
  const by = Object.fromEntries(e.map((x) => [x.path, x.message]));
  assert.match(by["layers[0].opactiy"], /Did you mean "opacity"/); assert.match(by["layers[1].id"], /already used/); assert.match(by["layers[2].x.keys[1].t"], /time order/);
});
test("parent loops and missing parents are caught", () => {
  assert.ok(validate(doc([{ id: "a", type: "null", parent: "b" }, { id: "b", type: "null", parent: "a" }])).some((e) => /loop/.test(e.message)));
  assert.ok(validate(doc([{ id: "a", type: "null", parent: "zz" }])).some((e) => /no layer/.test(e.message)));
});
test("bad input never throws", () => { for (const x of [null, 1, "x", [], {}, doc(null), doc([null, 1, []]), doc([{ id: "a", type: "constructor" }]), doc([{ id: "a", type: "rect", x: { keys: [null] } }]), doc([{ id: "a", type: "text", text: "x", animate: [null] }])]) assert.ok(validate(x).length); });
test("remote images are refused", () => assert.ok(validate(doc([{ id: "a", type: "image", src: "https://x.test/a.png" }])).length));
test("children follow the parent, and the centre stays put under perspective", () => {
  const d = doc([{ id: "p", type: "null", x: 100, y: 50 }, { id: "c", type: "rect", parent: "p", x: 10, y: 5 }, { id: "z", type: "rect", x: 960, y: 540, z: 1200 }]);
  const near = (m, x, y) => { assert.ok(Math.abs(m[4] - x) < 1e-9); assert.ok(Math.abs(m[5] - y) < 1e-9); };
  near(worldAt(d, d.layers[1], 0), 110, 55); near(worldAt(d, d.layers[2], 0), 960, 540);
  assert.equal(worldAt(d, d.layers[2], 0)[0], 0.5);
});
test("invert undoes a matrix", () => { const m = [2, 1, -1, 3, 40, 50]; mul(m, invert(m)).forEach((v, i) => assert.ok(Math.abs(v - [1, 0, 0, 1, 0, 0][i]) < 1e-9)); assert.equal(invert([0, 0, 0, 0, 1, 1]), null); });
test("setKey replaces a key on the same frame and keeps order", () => {
  let p = setKey(5, 1, 10); p = setKey(p, 0, 3); p = setKey(p, 1.001, 20);
  assert.deepEqual(p.keys, [{ t: 0, v: 3 }, { t: 1, v: 20 }]);
});

test("merge keeps both people's edits, and names real conflicts", () => {
  const b = doc([{ id: "a", type: "rect", x: 1, y: 1 }, { id: "b", type: "rect" }, { id: "c", type: "rect" }]), m = structuredClone(b), t = structuredClone(b);
  m.layers[0].y = 280; m.layers.push({ id: "mine", type: "rect" }); m.layers.splice(1, 1);
  t.layers[0].x = 777; t.layers.unshift({ id: "theirs", type: "rect" }); t.fps = 60;
  let r = merge3(b, m, t);
  assert.deepEqual(r.doc.layers.map((l) => l.id), ["theirs", "a", "c", "mine"]); assert.equal(r.doc.layers[1].x, 777); assert.equal(r.doc.layers[1].y, 280); assert.equal(r.doc.fps, 60); assert.deepEqual(r.conflicts, []);
  t.layers[1].y = 5; r = merge3(b, m, t); assert.equal(r.doc.layers[1].y, 280); assert.deepEqual(r.conflicts, ["a.y"]);
});
test("merge: a layer one side deleted and the other changed is kept, and dead parents are dropped", () => {
  const b = doc([{ id: "p", type: "null" }, { id: "k", type: "rect", x: 1 }]), m = doc([{ id: "p", type: "null" }, { id: "k", type: "rect", x: 1, parent: "p" }]), t = doc([]);
  const r = merge3(b, m, t); assert.deepEqual(r.doc.layers, [{ id: "k", type: "rect", x: 1 }]); assert.deepEqual(r.conflicts, ["k"]); assert.deepEqual(validate(r.doc), []);
});
test("a key or an in point set on a frame takes effect on that frame", () => {
  for (const fps of [24, 30, 60, 29.97]) for (let f = 1; f < 600; f++) {
    const t = f / fps, p = setKey({ keys: [{ t: 0, v: 1, ease: "hold" }] }, t, 2, fps);
    assert.equal(valueAt(p, t), 2); assert.equal(isLive({ in: Math.round(t * 1000) / 1000 }, t, { duration: 99 }), true); assert.equal(valueAt(p, t - 1 / fps), 1);
  }
});
test("projects that would break or freeze the page are refused", () => {
  const e = (l, x) => assert.ok(validate(doc([{ id: "a", ...l }], x)).length);
  e({ type: "rect" }, { name: 5 }); e({ type: "text", text: "a", weight: 5000 }); e({ type: "rect", repeat: { count: 2.5 } }); e({ type: "particles", rate: 2000, life: 15 }); e({ type: "particles", repeat: { count: 500 } }); e({ type: "text", text: "x".repeat(30000) });
  const t0 = Date.now(); validate(doc(Array.from({ length: 300 }, (_, i) => ({ id: i + "q".repeat(200), type: "rect", parent: "z".repeat(230) })))); assert.ok(Date.now() - t0 < 500);
});

test("merge: reordering survives an added layer, and two new layers with one id are both kept", () => {
  const b = doc([{ id: "a", type: "rect" }, { id: "b", type: "rect" }]), m = structuredClone(b), t = structuredClone(b);
  m.layers.reverse(); t.layers.push({ id: "c", type: "rect" });
  assert.deepEqual(merge3(b, m, t).doc.layers.map((l) => l.id).filter((x) => x !== "c"), ["b", "a"]);
  const m2 = structuredClone(b), t2 = structuredClone(b);
  m2.layers.push({ id: "text-1", type: "text", text: "mine" }, { id: "k", type: "rect", parent: "text-1" }); t2.layers.push({ id: "text-1", type: "text", text: "agent" });
  const r = merge3(b, m2, t2), by = Object.fromEntries(r.doc.layers.map((l) => [l.id, l]));
  assert.equal(by["text-1"].text, "agent"); assert.equal(by["text-1-2"].text, "mine"); assert.equal(by.k.parent, "text-1-2"); assert.deepEqual(validate(r.doc), []);
});
test("changes lists fields, and layers that came or went", () => {
  const a = doc([{ id: "a", type: "rect", x: 1 }, { id: "b", type: "rect" }]), b = doc([{ id: "a", type: "rect", x: 2 }], { fps: 60 });
  assert.deepEqual(changes(a, b).map((c) => [c.id, c.key]), [[null, "fps"], ["a", "x"], ["b", null]]);
});
test("a project that is too heavy as a whole is refused", () => {
  const many = Array.from({ length: 200 }, (_, i) => ({ id: "p" + i, type: "particles", rate: 1000, life: 10, motionBlur: true }));
  assert.ok(validate(doc(many)).some((e) => e.path === "layers"));
});

test("undo steps take in the other side's change without losing their own meaning", () => {
  const was = doc([{ id: "a", type: "rect", x: 1 }, { id: "n", type: "rect" }]), step = doc([{ id: "a", type: "rect", x: 0 }]);
  const next = doc([{ id: "a", type: "rect", x: 1, y: 9 }, { id: "n", type: "rect", x: 5 }]);
  assert.deepEqual(carry(step, was, next).layers, [{ id: "a", type: "rect", x: 0, y: 9 }]);
  const w2 = doc([{ id: "t", type: "rect", x: 2 }]), s2 = doc([{ id: "t", type: "rect", x: 1 }]), n2 = doc([{ id: "t", type: "rect", x: 50 }, { id: "t-2", type: "rect", x: 2 }]);
  assert.deepEqual(Object.fromEntries(carry(s2, w2, n2, { t: "t-2" }).layers.map((l) => [l.id, l.x])), { t: 50, "t-2": 1 });
});
test("changes reports a new layer order", () => {
  const a = doc([{ id: "a", type: "rect" }, { id: "b", type: "rect" }]), b = doc([...a.layers].reverse());
  assert.deepEqual(changes(a, b).map((c) => c.key), ["layer order"]);
});
