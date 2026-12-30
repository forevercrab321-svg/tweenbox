import test from "node:test";
import assert from "node:assert/strict";

// A tiny canvas: every letter is 10 wide, and "w" after "T" is pulled 3 closer (kerning).
const width = (s) => s.length * 10 - 3 * (s.split("Tw").length - 1);
globalThis.document = { createElement: () => ({ getContext: () => ({ measureText: (s) => ({ width: width(s) }) }) }) };
const calls = [];
globalThis.Path2D = class { ellipse(...a) { calls.push(a); } };
const { layoutText, boundsOf } = await import("../src/render.js");

test("a kerned letter moves with its kerning, so the next one does not overlap it", () => {
  const { glyphs } = layoutText({ type: "text", text: "Twe", size: 10, tracking: 0, leading: 100 }, 0);
  const [T, w, e] = glyphs.map((g) => g.x);
  assert.equal(w - T, 7);
  assert.equal(e - w, 10);
});

test("an ellipse keeps its width and height, and starts at the top", () => {
  boundsOf({ type: "ellipse", width: 400, height: 100 }, 0);
  const [, , rx, ry, rotation, start, end] = calls.at(-1);
  assert.deepEqual([rx, ry, rotation], [200, 50, 0]);
  assert.equal(start, -Math.PI / 2);
  assert.ok(Math.abs(end - start - Math.PI * 2) < 1e-9);
});
