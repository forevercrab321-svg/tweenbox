import test from "node:test";
import assert from "node:assert/strict";
import { validate } from "../src/engine.js";
const film = (l) => ({ version: 1, name: "x", width: 640, height: 360, fps: 30, duration: 1, layers: [{ id: "a", type: "light", ...l }] });
const paths = (l) => JSON.stringify(validate(film(l)));
test("a light layer with GLSL passes is accepted", () => {
  const ok = paths({ code: "", passes: [{ code: "vec3 image(vec2 p){ return vec3(1.); }" }, { code: "void spark(){}", count: 1000, trail: 0.05 }], textures: [{ text: "2027", count: 500 }], p1: { keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] } });
  const plain = JSON.stringify(validate({ ...film({}), layers: [{ id: "a", type: "null" }] }));
  assert.equal(ok, plain);
});
test("a light layer needs passes, sane counts and embedded textures", () => {
  assert.match(paths({}), /passes/);
  assert.match(paths({ passes: [{ code: "x", count: 9e9 }] }), /count/);
  assert.match(paths({ passes: [{ code: "x" }], textures: [{ src: "https://example.com/a.png" }] }), /textures/);
});
test("texture settings are checked, so a bad one cannot freeze the page", () => {
  const tex = (x) => paths({ passes: [{ code: "x" }], textures: [x] });
  for (const [x, at] of [[{ text: "a".repeat(61), field: true }, "text"], [{ data: [1], field: true, text: ["a".repeat(900)] }, "text"], [{ text: "a", count: 2e7 }, "count"], [{ text: "a", leading: "x" }, "leading"], [{ data: ["a"] }, "data"], [{ data: Array(70000).fill(0) }, "data"], [{ text: "a", field: "yes" }, "field"]]) assert.match(tex(x), new RegExp(`textures\\[0\\]\\.${at}`));
  assert.match(paths({ passes: [{ code: "x" }], width: 1e6 }), /width/);
  assert.match(paths({ passes: Array(3).fill({ code: "x", count: 500000 }) }), /1000000/);
});
