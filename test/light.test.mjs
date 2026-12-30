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
