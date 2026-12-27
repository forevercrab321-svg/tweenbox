#!/usr/bin/env node
// check: validate a project. serve: open the editor linked to a file, so an agent and a person can edit it together.
import { readFileSync, writeFileSync, renameSync, existsSync, statSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import { validate } from "./src/engine.js";
import { DEMOS } from "./src/demos.js";

const [cmd, file, ...rest] = process.argv.slice(2);
const usage = "Usage:\n  node tweenbox.mjs check film.json\n  node tweenbox.mjs serve film.json [--port 4321]";
const readDoc = (p) => {
  const text = readFileSync(p, "utf8"), rev = createHash("sha256").update(text).digest("hex").slice(0, 16);
  let doc; try { doc = JSON.parse(text); } catch (e) { return { rev, error: `Not valid JSON: ${e.message}` }; }
  const errs = validate(doc);
  return errs.length ? { rev, error: errs.slice(0, 20).map((e) => `${e.path || "project"}: ${e.message}`).join("\n") } : { rev, doc };
};
if (cmd === "check" && file) {
  let r; try { r = readDoc(file); } catch (e) { console.error(e.message); process.exit(2); }
  if (r.error) { console.error(r.error); process.exit(1); }
  console.log(`OK: ${r.doc.layers.length} layers, ${r.doc.duration}s, ${r.doc.width}x${r.doc.height}`);
} else if (cmd === "serve" && file) {
  let path = resolve(file); const i = rest.indexOf("--port"), port = i >= 0 ? Number(rest[i + 1]) : 4321;
  if (!Number.isInteger(port) || port < 0 || port > 65535) { console.error("--port needs a number from 0 to 65535."); process.exit(2); }
  if (!existsSync(path)) writeFileSync(path, JSON.stringify(DEMOS[0], null, 2) + "\n");
  path = realpathSync(path); // write to the real file, not over a link to it
  // Reads the file again only when it changed. seq grows with every version seen, so the page can tell old answers from new ones.
  let last = null, stamp = "", seq = 0;
  const current = () => {
    const s = statSync(path, { bigint: true }), now = `${s.ino} ${s.size} ${s.mtimeNs} ${s.ctimeNs}`;
    if (now !== stamp) { const r = readDoc(path); if (r.rev !== last?.rev) seq++; last = { ...r, seq }; stamp = now; }
    return last;
  };
  const token = randomBytes(18).toString("base64url"), html = readFileSync(new URL("./tweenbox.html", import.meta.url));
  const okToken = (x) => { const a = Buffer.from(String(x)), b = Buffer.from(token); return a.length === b.length && timingSafeEqual(a, b); };
  const server = createServer(async (q, s) => {
    const send = (code, body) => { s.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); s.end(JSON.stringify(body)); };
    try {
    // The Host check stops other websites from reaching this server through DNS tricks.
    if (!["127.0.0.1", "localhost"].includes((q.headers.host || "").replace(/:\d+$/, ""))) return send(403, { error: "Wrong host." });
    const url = new URL(q.url, "http://x");
    if (q.method === "GET" && url.pathname === "/") { s.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "no-referrer" }); return s.end(html); }
    if (url.pathname !== "/project") return send(404, { error: "Not found." });
    if (!okToken(q.headers["x-tweenbox"])) return send(403, { error: "Wrong token." });
      if (q.method === "GET") {
        const after = url.searchParams.get("after"), end = Date.now() + 20000; let r = current(), gone = false; s.on("close", () => (gone = true));
        while (after && r.rev === after && Date.now() < end && !gone) { await new Promise((w) => setTimeout(w, 200)); try { r = current(); } catch { /* being replaced */ } }
        return gone ? undefined : send(200, r);
      }
      if (q.method === "PUT") {
        let n = 0; const parts = []; for await (const c of q) { n += c.length; if (n > 64e6) { send(413, { error: "The project is over 64 MB." }); return q.destroy(); } parts.push(c); }
        const b = JSON.parse(Buffer.concat(parts).toString("utf8")), cur = current(), errs = validate(b.doc);
        if (cur.rev !== b.rev) return cur.error ? send(422, { error: "The file on disk has an error, so your change was not saved.\n" + cur.error }) : send(409, cur);
        if (errs.length) return send(422, { error: errs[0].path + ": " + errs[0].message });
        const tmp = `${path}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(b.doc, null, 2) + "\n", { mode: statSync(path).mode }); renameSync(tmp, path);
        { const { rev, seq } = current(); return send(200, { rev, seq }); }
      }
      send(405, { error: "Use GET or PUT." });
    } catch (e) { if (!s.headersSent) send(400, { error: e.message }); }
  });
  server.on("error", (e) => { console.error(e.code === "EADDRINUSE" ? `Port ${port} is in use. Try --port ${port + 1}.` : e.message); process.exit(1); });
  server.listen(port, "127.0.0.1", () => console.log(`Editing ${path}\nOpen http://127.0.0.1:${server.address().port}/#t=${token}\nEdits to the file show up in the page, and edits in the page are saved to the file.`));
} else { console.error(usage); process.exit(2); }
