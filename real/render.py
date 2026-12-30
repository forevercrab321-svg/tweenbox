#!/usr/bin/env python3
"""Realistic night shots from a scene file: Sculta builds the props, a path tracer lights them.

  python3 real/render.py check scene.json
  python3 real/render.py still scene.json 0.5,2 out.jpg
  python3 real/render.py render scene.json out.mp4 [--draft]
"""
import json, os, shutil, subprocess, sys, tempfile, threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
import shapes as G

HERE = Path(__file__).resolve().parent
CACHE = HERE / ".cache"


class Problem(Exception): pass


FIELDS = {
    "": dict(width=int, height=int, fps=(int, float), duration=(int, float), samples=int, scale=(int, float), seed=int, set=dict, objects=list, camera=dict, torch=dict, moon=(int, float), haze=(int, float), audio=str, titles=str),
    "set": dict(type=str, width=(int, float), height=(int, float), depth=(int, float), window=bool, straw=int, rubble=int, papers=bool, opening=(int, float), tree=bool, grass=int, tile=str),
    "object": {"model": str, "parts": list, "material": str, "at": list, "yaw": (int, float), "pitch": (int, float), "roll": (int, float), "size": (int, float), "in": (int, float), "out": (int, float)},
    "camera": dict(keys=list, shake=(int, float), lens=(int, float), aperture=(int, float)), "key": dict(t=(int, float), at=list, look=list, focus=(int, float), cut=bool), "torch": dict(power=(int, float), keys=list)}


def fields(o, kind, where):
    import difflib
    if not isinstance(o, dict): raise Problem(f"{where or 'scene'}: must be an object")
    for k, v in o.items():
        if k not in FIELDS[kind]:
            near = difflib.get_close_matches(k, FIELDS[kind], 1); raise Problem(f'{where + "." if where else ""}{k}: there is no "{k}".' + (f' Did you mean "{near[0]}"?' if near else f" Use {', '.join(FIELDS[kind])}."))
        want = FIELDS[kind][k]; ok = isinstance(v, want) and (want is bool or not isinstance(v, bool))
        if ok and isinstance(v, float) and not np.isfinite(v): ok = False
        if not ok: raise Problem(f"{where + '.' if where else ''}{k}: wrong kind of value ({json.dumps(v)[:40]})")


def triple(v, where):
    if not (isinstance(v, list) and len(v) == 3 and all(isinstance(a, (int, float)) and not isinstance(a, bool) and np.isfinite(a) for a in v)): raise Problem(f"{where}: must be [x, y, z] in metres")


def load(path):
    try: d = json.loads(Path(path).read_text())
    except FileNotFoundError: raise Problem(f"{path}: no such file")
    except ValueError as e: raise Problem(f"{path}: not valid JSON ({e})")
    fields(d, "", ""); d = {**dict(width=1920, height=1080, fps=24, samples=48, scale=.5334, seed=5, objects=[], moon=1., haze=.15), **d}
    if "duration" not in d or "camera" not in d: raise Problem("scene: needs duration and camera")
    for k, a, b in (("width", 64, 3840), ("height", 64, 3840), ("fps", 1, 60), ("duration", .01, 600), ("samples", 8, 4096), ("scale", .05, 1), ("moon", 0, 20), ("haze", 0, 20)):
        if not a <= d[k] <= b: raise Problem(f"{k}: must be from {a} to {b}")
    if d["width"] % 2 or d["height"] % 2: raise Problem("width and height: must be even")
    st = d.setdefault("set", {"type": "room"}); fields(st, "set", "set")
    if st.get("type") not in G.SETS: raise Problem(f"set.type: use {' or '.join(G.SETS)}")
    base = Path(path).resolve().parent; d["base"] = base
    def file(p, where):
        if not (base / p).is_file(): raise Problem(f"{where}: no file {p}")
    if "tile" in st: file(st["tile"], "set.tile")
    for i, o in enumerate(d["objects"]):
        w = f"objects[{i}]"; fields(o, "object", w)
        if "model" not in o: raise Problem(f"{w}: needs a model")
        file(o["model"], f"{w}.model")
        if Path(o["model"]).suffix not in (".sculta", ".obj"): raise Problem(f"{w}.model: must be a .sculta or .obj file")
        if o.get("material", "wood") not in G.MATERIALS: raise Problem(f"{w}.material: use {', '.join(G.MATERIALS)}")
        triple(o.get("at", [0, 0, 0]), f"{w}.at")
        if o.get("size", 1) <= 0: raise Problem(f"{w}.size: must be above 0")
    c = d["camera"]; fields(c, "camera", "camera")
    if not c.get("keys"): raise Problem("camera.keys: needs at least one key")
    for i, k in enumerate(c["keys"]):
        w = f"camera.keys[{i}]"; fields(k, "key", w)
        if "t" not in k: raise Problem(f"{w}: needs t")
        triple(k.get("at"), f"{w}.at"); triple(k.get("look"), f"{w}.look")
        if np.linalg.norm(np.subtract(k["look"], k["at"])[[0, 2]]) < 1e-3: raise Problem(f"{w}: look must not be straight above, below or at the camera")
        if k.get("focus", 1) <= 0: raise Problem(f"{w}.focus: must be above 0")
        if i and k["t"] <= c["keys"][i - 1]["t"]: raise Problem(f"{w}.t: keys must go forward in time")
    t = d.setdefault("torch", {}); fields(t, "torch", "torch")
    for i, k in enumerate(t.get("keys", [])):
        if not (isinstance(k, list) and len(k) == 2 and all(isinstance(a, (int, float)) and not isinstance(a, bool) for a in k) and k[1] >= 0): raise Problem(f"torch.keys[{i}]: must be [time, brightness]")
        if i and k[0] < t["keys"][i - 1][0]: raise Problem(f"torch.keys[{i}]: keys must go forward in time")
    for k in ("audio", "titles"):
        if k in d: file(d[k], k)
    return d


def tool(name, hint):
    p = os.environ.get(name.upper()) or shutil.which(name)
    if not p: raise Problem(f"{name} is missing. {hint}")
    return p


def run(cmd, what):
    r = subprocess.run([str(c) for c in cmd], capture_output=True, text=True)
    if r.returncode: raise Problem(f"{what}: {(r.stderr or r.stdout).strip()[:800]}")
    return r.stdout


def mesh(d, name, parts=None, where="model"):
    src = d["base"] / name; obj = src
    if src.suffix == ".sculta":
        CACHE.mkdir(exist_ok=True); fd, tmp = tempfile.mkstemp(".obj", dir=CACHE); os.close(fd); obj = Path(tmp)
        try:
            run([tool("sculta", "Get it from github.com/wrong-nebula/sculta/releases and put it on your PATH, or set SCULTA to its path."), "eval", "--scene", "--out", obj, src], name)
            return G.read_obj(obj, parts)
        except ValueError as e: raise Problem(f"{where}: {e}")
        finally: obj.unlink(missing_ok=True)
    try: return G.read_obj(obj, parts)
    except (ValueError, IndexError) as e: raise Problem(f"{where}: {e}")


def spans(d, n):
    """Frame ranges in which the same objects are present."""
    f = d["fps"]; cut = {0, n}
    for o in d["objects"]: cut |= {min(n, max(0, int(np.ceil(o[k] * f - 1e-6)))) for k in ("in", "out") if k in o}
    c = sorted(cut); return list(zip(c[:-1], c[1:]))


def present(d, t):
    return [i for i, o in enumerate(d["objects"]) if o.get("in", -1) - 1e-6 <= t < o.get("out", 1e9) - 1e-6]


class Builder:
    """The set is built once; objects are added for each span."""
    def __init__(self, d):
        self.d = d; st = d["set"]; S = G.Scene(d["seed"]); kw = {k: v for k, v in st.items() if k not in ("type", "tile")}
        if st["type"] == "yard" and "tile" in st: kw["tile"] = mesh(d, st["tile"], None, "set.tile")
        G.SETS[st["type"]](S, **kw); self.set = S.data(); self.parts = []
        for i, o in enumerate(d["objects"]):
            S = G.Scene(d["seed"] + 100 + i); S.model(mesh(d, o["model"], o.get("parts"), f"objects[{i}]"), o.get("material", "wood"), o.get("at", [0, 0, 0]), G.turn(o.get("yaw", 0), o.get("pitch", 0), o.get("roll", 0)), o.get("size", 1)); self.parts.append(S.data())

    def write(self, t, path):
        with open(path, "wb") as f:
            for a in [self.set] + [self.parts[i] for i in present(self.d, t)]: a.tofile(f)


def noise(t, s, f):
    ph = np.random.default_rng(s).random(6) * 6.28; return sum(np.sin(2 * np.pi * f * (1 + k * .73) * t + ph[k]) / (1 + k * .9) for k in range(6)) / 2.2


def curve(keys, t):
    """at, look and focus at time t: a smooth path through the keys, with jumps at keys marked cut."""
    runs = [[]]
    for k in keys:
        if k.get("cut") and runs[-1]: runs.append([])
        runs[-1].append(k)
    r = next((r for r in reversed(runs) if t >= r[0]["t"] - 1e-6), runs[0]); T = np.array([k["t"] for k in r], float); V = np.array([[*k["at"], *k["look"], k.get("focus", np.linalg.norm(np.subtract(k["look"], k["at"])))] for k in r], float)
    if len(r) == 1 or t <= T[0]: return V[0]
    if t >= T[-1]: return V[-1]
    i = int(np.searchsorted(T, t, "right")) - 1; h = T[i + 1] - T[i]; s = (t - T[i]) / h; m = np.gradient(V, T, axis=0); m[0] = m[-1] = 0
    return (2 * s**3 - 3 * s**2 + 1) * V[i] + (s**3 - 2 * s**2 + s) * h * m[i] + (3 * s**2 - 2 * s**3) * V[i + 1] + (s**3 - s**2) * h * m[i + 1]


def pose(d, t):
    c = d["camera"]; k = c.get("shake", 1.); v = curve(c["keys"], t); n = lambda s, f: k * noise(t, s, f); at = v[:3] + [.035 * n(1, .35), .020 * n(2, .5), 0]; look = v[3:6] + [.10 * n(3, .45), .05 * n(4, .5) + .008 * n(7, 2.6), 0]
    f = G.unit(look - at); ro = .02 * n(5, .4); r = G.unit(np.cross([np.sin(ro), np.cos(ro), 0], f)); lag = k * np.array([.10 * noise(t + .12, 6, .5), .06 * noise(t + .1, 8, .6), 0])
    return at, r, np.cross(f, r), f, G.unit(look + lag - at), max(.05, v[6])


def light(d, t):
    k = d["torch"].get("keys"); return float(np.interp(t, [a[0] for a in k], [a[1] for a in k])) if k else 1.


def record(d, t, w, h):
    a, b = pose(d, t), pose(d, t + .5 / d["fps"]); C = np.zeros(52, np.float32); lit = light(d, t)
    for i in range(5): C[8 * i:8 * i + 3] = a[i]; C[8 * i + 4:8 * i + 7] = b[i]
    C[40:44] = [d["camera"].get("lens", 1.12), d["camera"].get("aperture", .0045), a[5], d["torch"].get("power", 60.) * lit]; C[44], C[47] = d["haze"], d["moon"]
    C[48:52] = np.array([w, h, d["samples"] if lit else 8, 0], np.uint32).view(np.float32); return C


def develop(x, seed):
    """Lens glow, vignette, film curve and sensor noise: linear light in, 8-bit picture out."""
    h, w, _ = x.shape; q = min(w, h) / 720; F = np.fft; f2 = F.fftfreq(h)[:, None]**2 + F.rfftfreq(w)[None]**2; g = lambda s: np.exp(-2 * (np.pi * s)**2 * f2); size = min(w, h)
    k = .060 * g(size / 110) + .030 * g(size / 26) + .90 * g(.55 * q); x = np.maximum(np.stack([F.irfft2(F.rfft2(x[..., c]) * k, (h, w)) for c in range(3)], -1), 0)
    yy, xx = np.mgrid[0:h, 0:w]; x = x * (1.12 - .616 * np.clip((xx / w - .5)**2 * 3.2 + (yy / h - .5)**2, 0, 1))[..., None]; x = np.clip(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0, 1)**(1 / 2.2)
    L = x.mean(-1, keepdims=True); x = (L + (x - L) * .86) * [1., 1.005, .985]; r = np.random.default_rng(seed)
    def grain(s, c): n = np.stack([F.irfft2(F.rfft2(r.normal(size=(h, w))) * g(s), (h, w)) for _ in range(c)], -1); return n / n.std()
    a = .007 + .011 * (1 - L); x = x + grain(.62 * q, 1) * a + grain(1.8 * q, 3) * a * .55; return (np.clip(x * .985 + .008, 0, 1) * 255).astype(np.uint8)


def tracer():
    exe, src = CACHE / "trace", HERE / "trace.swift"
    if sys.platform != "darwin": raise Problem("Realistic shots need a Mac with Apple silicon.")
    if not exe.exists() or exe.stat().st_mtime < src.stat().st_mtime: CACHE.mkdir(exist_ok=True); run([tool("swiftc", "Install Apple's command line tools: xcode-select --install"), "-O", src, "-o", exe], "trace.swift")
    return exe


def frames(d, times, tell=lambda i, n: None):
    """Finished pictures for these times, in order."""
    w, h = (max(16, int(round(d[k] * d["scale"] / 2)) * 2) for k in ("width", "height")); exe = tracer(); build = Builder(d); groups = []
    for t in times:
        p = present(d, t)
        if groups and groups[-1][0] == p: groups[-1][1].append(t)
        else: groups.append((p, [t]))
    i = 0; CACHE.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp, ThreadPoolExecutor(max(2, (os.cpu_count() or 4) // 2)) as pool:
        for _, ts in groups:
            build.write(ts[0], f"{tmp}/scene.bin"); np.concatenate([record(d, t, w, h) for t in ts]).tofile(f"{tmp}/cam.bin")
            with open(f"{tmp}/err", "w+") as err:
                p = subprocess.Popen([exe, HERE / "trace.metal", f"{tmp}/scene.bin", f"{tmp}/cam.bin"], stdout=subprocess.PIPE, stderr=err); wait = []
                try:
                    for _ in ts:
                        b = p.stdout.read(w * h * 16)
                        if len(b) < w * h * 16: p.wait(); err.seek(0); raise Problem("The renderer stopped: " + err.read()[:800])
                        wait.append(pool.submit(develop, np.frombuffer(b, np.float32).reshape(h, w, 4)[..., :3].astype(float), i)); i += 1; tell(i, len(times))
                        while len(wait) > 12: yield wait.pop(0).result()
                    for f in wait: yield f.result()
                finally: p.kill(); p.stdout.close(); p.wait()


def titles(d, tmp):
    """A Tweenbox film laid over the shot: exported on black and on white, which gives its transparency."""
    film = json.loads((d["base"] / d["titles"]).read_text()); jobs = []
    for k in ("width", "height"):
        if film.get(k) != d[k]: raise Problem(f"titles: {k} must be {d[k]}, like the scene")
    for n, c in (("b", "#000000"), ("w", "#ffffff")): film["background"] = c; film["duration"] = d["duration"]; film["fps"] = d["fps"]; film.pop("audio", None); Path(f"{tmp}/{n}.json").write_text(json.dumps(film)); jobs.append((f"{tmp}/{n}.json", f"{tmp}/{n}.mp4"))
    with ThreadPoolExecutor(2) as ex: list(ex.map(lambda j: run([tool("node", "Install Node 22 or later."), HERE / "export.mjs", *j], "titles"), jobs))
    return [j[1] for j in jobs]


def render(d, out):
    n = max(1, round(d["duration"] * d["fps"])); W, H = d["width"], d["height"]; ff = tool("ffmpeg", "Install ffmpeg."); raw = lambda w, h: ["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}"]
    out = Path(out).resolve(); part = out.with_name(out.stem + ".part.mp4"); procs = []
    if out.suffix != ".mp4" or not out.parent.is_dir(): raise Problem("The output must be an .mp4 in a folder that exists.")
    CACHE.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        try:
            over = titles(d, tmp) if "titles" in d else []; inputs, chain = [], "[0]scale=%d:%d:flags=lanczos,unsharp=5:5:.5[v]" % (W, H)
            for o in over: inputs += ["-i", o]
            if over: # alpha = 1 - (white - black); shot * (1 - alpha) + black
                chain += f";[1]fps={d['fps']},format=gbrp,split[b][b2];[2]fps={d['fps']},format=gbrp[w];[w][b]blend=all_expr='clip(A-B,0,255)'[k];[v]format=gbrp[s];[s][k]blend=all_mode=multiply[m];[m][b2]blend=all_expr='min(255,A+B)'[v2]"
            snd = ["-i", str(d["base"] / d["audio"])] if "audio" in d else []; maps = ["-map", "[v2]" if over else "[v]"] + (["-map", f"{1 + len(over)}:a", "-af", "apad", "-c:a", "aac", "-b:a", "192k"] if snd else [])
            enc = None
            for i, f in enumerate(frames(d, [i / d["fps"] for i in range(n)], lambda i, n: print(f"\r{i}/{n} frames", end="", file=sys.stderr, flush=True))):
                if enc is None: h, w, _ = f.shape; log = open(f"{tmp}/ff", "w+"); enc = subprocess.Popen([ff, "-v", "error", "-y", *raw(w, h), "-r", str(d["fps"]), "-i", "-", *inputs, *snd, "-filter_complex", chain, *maps, "-frames:v", str(n), "-t", str(n / d["fps"]), "-c:v", "libx264", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(part)], stdin=subprocess.PIPE, stderr=log); procs.append(enc)
                try: enc.stdin.write(f.tobytes())
                except BrokenPipeError: break
            try: enc.stdin.close()
            except BrokenPipeError: pass
            print(file=sys.stderr)
            if enc.wait(): log.seek(0); raise Problem("ffmpeg: " + log.read()[:800])
            part.replace(out)
        finally:
            for p in procs: p.poll() is None and p.kill()
            part.unlink(missing_ok=True)


def main(a):
    draft = "--draft" in a; a = [x for x in a if x != "--draft"]
    if len(a) < 2 or a[0] not in ("check", "still", "render") or len(a) != dict(check=2, still=4, render=3)[a[0]]: print(__doc__); return 2
    d = load(a[1])
    if draft: d["samples"] = 16; d["scale"] = d["scale"] / 2
    if a[0] == "check":
        B = Builder(d); print(f"OK: {len(d['objects'])} objects, {(len(B.set) + sum(map(len, B.parts))) // 3:,} triangles, {round(d['duration'] * d['fps'])} frames"); return 0
    if a[0] == "render": render(d, a[2]); print(a[2]); return 0
    ts = [float(t) for t in a[2].split(",")]; im = list(frames(d, ts)); im += [im[0] * 0] * (len(im) % 2 if len(im) > 1 else 0); s = np.vstack([np.hstack(im[i:i + 2]) for i in range(0, len(im), 2)])
    subprocess.run([tool("ffmpeg", "Install ffmpeg."), "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{s.shape[1]}x{s.shape[0]}", "-i", "-", "-frames:v", "1", "-q:v", "2", a[3]], input=s.tobytes(), check=True); print(a[3]); return 0


if __name__ == "__main__":
    try: sys.exit(main(sys.argv[1:]))
    except Problem as e: sys.exit(f"{e}")
