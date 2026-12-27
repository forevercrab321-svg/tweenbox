import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { request } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, symlinkSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEMOS } from "../src/demos.js";
import { validate } from "../src/engine.js";
import { muxMp4 } from "../src/mp4.js";
const cli = new URL("../tweenbox.mjs", import.meta.url).pathname;

test("the example films are valid", () => { for (const d of DEMOS) assert.deepEqual(validate(d), [], d.name); });
test("bridge", async (T) => {
  const dir = mkdtempSync(join(tmpdir(), "tweenbox-")), file = join(dir, "film.json"), link = join(dir, "link.json");
  writeFileSync(file, JSON.stringify(DEMOS[0])); symlinkSync(file, link);
  const p = spawn(process.execPath, [cli, "serve", link, "--port", "0"]);
  T.after(() => { p.kill(); rmSync(dir, { recursive: true }); });
  const out = await new Promise((r) => { let s = ""; p.stdout.on("data", (d) => { s += d; const m = s.match(/:(\d+)\/#t=(\S+)/); if (m) r(m); }); });
  const call = (method, path, { token = out[2], host, body } = {}) => new Promise((ok, no) => { const q = request({ port: +out[1], host: "127.0.0.1", method, path, headers: { "x-tweenbox": token, ...(host && { host }) } }, (s) => { let b = ""; s.on("data", (d) => (b += d)); s.on("end", () => ok({ status: s.statusCode, text: b })); }); q.on("error", no); q.end(body && JSON.stringify(body)); });
  assert.equal((await call("GET", "/project", { token: "nope" })).status, 403);
  assert.equal((await call("GET", "/project", { host: "evil.test" })).status, 403);
  assert.equal((await call("GET", "/../package.json")).status, 404);
  assert.equal((await call("GET", "//")).status, 400); assert.equal((await call("GET", "/project", { token: "\u00e9".repeat(24) })).status, 403);
  const a = JSON.parse((await call("GET", "/project")).text); assert.equal(a.doc.name, DEMOS[0].name);
  const w = call("GET", "/project?after=" + a.rev); setTimeout(() => writeFileSync(file, JSON.stringify({ ...a.doc, name: "By agent" })), 300);
  const b = JSON.parse((await w).text); assert.equal(b.doc.name, "By agent");
  const stale = await call("PUT", "/project", { body: { rev: a.rev, doc: a.doc } }); assert.equal(stale.status, 409); assert.equal(JSON.parse(readFileSync(file)).name, "By agent");
  assert.equal((await call("PUT", "/project", { body: { rev: b.rev, doc: { ...b.doc, fps: 0 } } })).status, 422);
  assert.equal((await call("PUT", "/project", { body: { rev: b.rev, doc: { ...b.doc, name: "By person" } } })).status, 200); assert.equal(JSON.parse(readFileSync(file)).name, "By person"); assert.ok(lstatSync(link).isSymbolicLink());
  writeFileSync(file, '{"half": '); assert.match(JSON.parse((await call("GET", "/project")).text).error, /Not valid JSON/);
  assert.equal(spawnSync(process.execPath, [cli, "check", file]).status, 1);
});
test("mp4 boxes add up", () => {
  const b = muxMp4({ width: 64, height: 64, fps: 30, avcC: new Uint8Array(8), samples: [{ data: new Uint8Array(10), key: true }, { data: new Uint8Array(5), key: false }] }), d = new DataView(b.buffer);
  let o = 0; const names = []; while (o < b.length) { names.push(String.fromCharCode(...b.slice(o + 4, o + 8))); o += d.getUint32(o); }
  assert.equal(o, b.length); assert.deepEqual(names, ["ftyp", "moov", "mdat"]);
});
