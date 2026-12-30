// Joins src/ into one file. No bundler: each module's exports become plain declarations in one shared scope.
import { readFileSync as r, writeFileSync } from "node:fs";
const at = (f) => new URL("./src/" + f, import.meta.url);
const seen = new Map();
const js = ["engine.js", "mp4.js", "light.js", "render.js", "demos.js", "ui.js"].map((f) => {
  const s = r(at(f), "utf8").replace(/^import .*?from "\.\/.*?";\n/gm, "").replace(/^export /gm, "");
  for (const m of s.matchAll(/^(?:async )?(?:const|let|function) ([\w$]+)|^let (.+);$/gm)) { const n = m[1]; if (n && seen.has(n)) throw new Error(`"${n}" is declared in both ${seen.get(n)} and ${f}`); if (n) seen.set(n, f); }
  return s;
}).join("\n");
const html = r(at("index.html"), "utf8").replace("/*STYLE*/", () => r(at("style.css"), "utf8")).replace("/*SCRIPT*/", () => js.replaceAll("</script", "<\\/script"));
writeFileSync(new URL("./tweenbox.html", import.meta.url), html);
console.log(`tweenbox.html ${(html.length / 1024).toFixed(1)} KB`);

// AGENTS.md is the same guide the "Copy for agent" button gives, so the two cannot drift apart.
const src = r(at("ui.js"), "utf8"), guide = src.slice(src.indexOf("GUIDE = `") + 8, src.indexOf("`;", src.indexOf("GUIDE = `")) + 1);
const { TYPES, COMMON, BLENDS, EASES } = await import("./src/engine.js");
writeFileSync(new URL("./AGENTS.md", import.meta.url), "# Tweenbox project format\n\n" + new Function("TYPES", "COMMON", "BLENDS", "EASES", "return " + guide)(TYPES, COMMON, BLENDS, EASES) + "\n\nCheck your work with `node tweenbox.mjs check film.json`.\n\nFor shots that look filmed at night, see real/README.md: a separate scene file rendered to MP4, with a Tweenbox film on top as titles.\n");
