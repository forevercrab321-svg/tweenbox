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

test("mp4 with sound: every chunk offset points at its own data", () => {
  const V = Array.from({ length: 70 }, (_, i) => ({ data: new Uint8Array(9).fill(i + 1), key: i % 60 === 0 })), A = Array.from({ length: 110 }, (_, i) => new Uint8Array(5).fill(i + 101));
  const b = muxMp4({ width: 64, height: 64, fps: 30, avcC: new Uint8Array(8), samples: V, audio: { asc: new Uint8Array([0x11, 0x90]), rate: 48000, channels: 2, skip: 0, length: 112000, samples: A } }), d = new DataView(b.buffer);
  const find = (type) => { const at = []; for (let i = 0; i < b.length - 4; i++) if (String.fromCharCode(...b.slice(i, i + 4)) === type) at.push(i + 4); return at; };
  const read = (n) => { const [sc, sz, co] = ["stsc", "stsz", "stco"].map((k) => find(k)[n] + 4), runs = Array.from({ length: d.getUint32(sc) }, (_, i) => [d.getUint32(sc + 4 + i * 12), d.getUint32(sc + 8 + i * 12)]), got = []; let s = 0;
    for (let c = 1; c <= d.getUint32(co); c++) { let o = d.getUint32(co + c * 4); const m = runs.filter(([f]) => f <= c).pop()[1]; for (let k = 0; k < m; k++) { const z = d.getUint32(sz + 8 + s++ * 4); got.push([z, b[o], b[o + z - 1]]); o += z; } } return got; };
  assert.deepEqual(read(0), V.map((v) => [9, v.data[0], v.data[0]])); assert.deepEqual(read(1), A.map((a) => [5, a[0], a[0]]));
  let o = 0; while (o < b.length) o += d.getUint32(o); assert.equal(o, b.length);
});
test("audio must be embedded", () => {
  const film = (audio) => ({ version: 1, name: "x", width: 64, height: 64, fps: 30, duration: 1, layers: [], audio });
  assert.deepEqual(validate(film({ src: "data:audio/wav;base64,AAAA" })), []); assert.equal(validate(film({ src: "https://example.com/a.mp3" }))[0].path, "audio.src");
});
