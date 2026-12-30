"""Triangles for render.py: noise, Sculta OBJ files, walls, floors, wood, paper, plants.
World axes in metres: x to the right, y up, z away from the camera. A vertex is 12 floats:
position, normal, local position, material, a value from 0 to 1, grain axis."""
import numpy as np

X, Y, Z = np.eye(3)
MATERIALS = dict(plaster=0, floor=1, lacquer=2, wood=3, glaze=4, straw=5, rubble=6, iron=7, redpaper=8, paper=9, stone=10, tile=11, grass=12)


def vn(x, y, s=0):
    t = np.random.default_rng(s).random((256, 256)); i, j = np.floor(x).astype(int), np.floor(y).astype(int); f, g = x - i, y - j
    f = f**3 * (f * (f * 6 - 15) + 10); g = g**3 * (g * (g * 6 - 15) + 10); a = lambda p, q: t[p & 255, q & 255]
    return (a(i, j) * (1 - f) + a(i + 1, j) * f) * (1 - g) + (a(i, j + 1) * (1 - f) + a(i + 1, j + 1) * f) * g


def fbm(x, y, n=5, s=0):
    return sum(.5 ** (k + 1) * vn(x * 2**k + k * 17.3, y * 2**k + k * 9.1, s + k) for k in range(n)) / (1 - .5**n)


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def turn(yaw=0, pitch=0, roll=0):
    a, b, c = np.radians([yaw, pitch, roll]); s, k = np.sin, np.cos
    return np.array([[k(a), 0, s(a)], [0, 1, 0], [-s(a), 0, k(a)]]) @ np.array([[1, 0, 0], [0, k(b), -s(b)], [0, s(b), k(b)]]) @ np.array([[k(c), -s(c), 0], [s(c), k(c), 0], [0, 0, 1]])


def unit(n):
    return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-12)


def quads(I, keep=None):
    q = np.stack([I[:-1, :-1], I[1:, :-1], I[1:, 1:], I[:-1, 1:]], -1).reshape(-1, 4)
    if keep is not None: q = q[keep(q)]
    return np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])


def weld(P):
    return np.unique(np.round(P.reshape(-1, 3) * 2e4).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1, 3)


def smooth(P, angle=38):
    """Normals that stay sharp where two faces meet at more than `angle` degrees."""
    fn = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); u = unit(fn); key = weld(P).reshape(-1); o = np.argsort(key, kind="stable")
    cuts = np.r_[0, np.flatnonzero(np.diff(key[o])) + 1, len(o)]; N = np.repeat(u, 3, 0); c = np.cos(np.radians(angle))
    for a, b in zip(cuts[:-1], cuts[1:]):
        q = o[a:b]; f = q // 3; N[q] = unit((u[f] @ u[f].T > c).astype(float) @ fn[f])
    return N.reshape(-1, 3, 3)


def pieces(P):
    """Which separate solid each triangle belongs to."""
    key = weld(P); par = list(range(key.max() + 1))
    def root(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    for a, b, c in key.tolist(): r = root(a); par[root(b)] = r; par[root(c)] = r
    return np.array([root(a) for a in key[:, 0].tolist()])


def read_obj(path, parts=None):
    v, T, G, names = [], [], [], []
    for l in open(path):
        if l.startswith("o "): names.append(l[2:].strip())
        elif l.startswith("v "): v.append([float(a) for a in l.split()[1:4]])
        elif l.startswith("f "):
            i = [int(a.split("/")[0]) - 1 for a in l.split()[1:]]
            for k in range(1, len(i) - 1): T.append((i[0], i[k], i[k + 1])); G.append(len(names) - 1)
    if not T: raise ValueError(f"{path} has no faces")
    if parts:
        for p in parts:
            if p not in names: raise ValueError(f'no part "{p}"; the model has {", ".join(names)}')
        keep = np.isin(G, [i for i, n in enumerate(names) if n in parts]); T = np.array(T)[keep]
    return np.array(v)[np.array(T)][..., [0, 2, 1]]  # Sculta is z-up


class Scene:
    def __init__(self, seed=5): self.out = []; self.rng = np.random.default_rng(seed)

    def add(self, P, N, L, m, at=.5, ax=1.):
        n = len(P); V = np.zeros((n, 3, 12), np.float32); V[..., 0:3] = P; V[..., 3:6] = N; V[..., 6:9] = L; V[..., 9] = MATERIALS[m]
        V[..., 10] = at if np.ndim(at) else np.full((n, 3), at); V[..., 11] = ax; self.out.append(V.reshape(-1, 12))

    def flat(self, P, m, at=.5): self.add(P, np.repeat(unit(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]))[:, None], 3, 1), P, m, at)

    def data(self): return np.concatenate(self.out)

    def model(self, P, m, at=(0, 0, 0), M=np.eye(3), scale=1.):
        P = P * scale; N = smooth(P); L = P.copy(); g = pieces(P); ax = np.zeros(len(P)); v = np.zeros(len(P))
        for k in np.unique(g):  # wood grain follows the long side of each piece
            s = g == k; b = P[s].reshape(-1, 3); ax[s] = np.argmax(np.ptp(b, 0)); v[s] = self.rng.random(); L[s] += self.rng.random() * 7 if m in ("wood", "lacquer") else 0
        self.add(P @ M.T + np.array(at), N @ M.T, L, m, np.repeat(v[:, None], 3, 1), ax[:, None])

    def sheet(self, o, u, v, U, V, step, height, m, hole=None):
        """A bumpy surface. height(a, b) gives the offset along u x v and the material value."""
        nu, nv = int(U / step), int(V / step); a, b = np.meshgrid(np.linspace(0, U, nu + 1), np.linspace(0, V, nv + 1), indexing="ij"); h, at = height(a, b)
        P = np.array(o) + a[..., None] * u + b[..., None] * v + h[..., None] * np.cross(u, v); N = unit(np.cross(np.gradient(P, axis=0), np.gradient(P, axis=1)))
        def keep(q): x, y = a.ravel()[q[:, 0]], b.ravel()[q[:, 0]]; return ~((x > hole[0]) & (x < hole[1]) & (y > hole[2]) & (y < hole[3]))
        t = quads(np.arange(a.size).reshape(a.shape), keep if hole else None); P, N = P.reshape(-1, 3)[t], N.reshape(-1, 3)[t]; self.add(P, N, P, m, at.reshape(-1)[t])

    def tube(self, p0, p1, r0, r1=None, m="wood", rough=0., k=14, L=20, s=0.):
        p0, p1 = np.array(p0, float), np.array(p1, float); d = p1 - p0; ln = np.linalg.norm(d); d = d / ln; a = unit(np.cross(d, [.3, 1, .2])); b = np.cross(d, a); r1 = r0 if r1 is None else r1
        t, g = np.meshgrid(np.linspace(0, 1, L + 1), np.linspace(0, 2 * np.pi, k + 1), indexing="ij"); R = r0 + (r1 - r0) * t; bend = 0
        if rough: R = R * (1 + rough * (fbm(t * 5 + s, np.sin(g / 2) * 2 + 3, 4, int(s)) - .5)); bend = .03 * np.sin(t * 3 + s) * ln / 4
        n = np.cos(g)[..., None] * a + np.sin(g)[..., None] * b; P = p0 + (t * ln)[..., None] * d + R[..., None] * n + np.multiply(bend, np.ones_like(t))[..., None] * a
        Lc = np.stack([R * np.cos(g) + s, t * ln + s, R * np.sin(g)], -1); T = quads(np.arange(t.size).reshape(t.shape)); self.add(*(q.reshape(-1, 3)[T] for q in (P, n, Lc)), m, self.rng.random(), 1.)

    def box(self, c, half, m, M=np.eye(3), ax=0, at=None):
        s = np.array([[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]) * np.array(half)
        P = s[np.array([t for f in [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (3, 7, 6, 2), (0, 4, 7, 3), (1, 2, 6, 5)] for t in ((f[0], f[1], f[2]), (f[0], f[2], f[3]))])]
        n = unit(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])); self.add(P @ M.T + np.array(c), np.repeat(n[:, None], 3, 1) @ M.T, P + self.rng.random(3) * 9, m, self.rng.random() if at is None else at, float(ax))

    def paper(self, c, u, v, U, V, m="redpaper", curl=.05, s=3):
        """A torn sheet, U by V metres from its centre, with a curled corner."""
        a, b = np.meshgrid(np.linspace(-1, 1, 141), np.linspace(-1, 1, 141), indexing="ij"); h = .004 + curl * ss(.35, 1.1, b * .8 + a * .5 + .25 * vn(a * 2 + 3, b * 2, s))**1.6 + .004 * fbm(a * 3 + 4, b * 3 + 4, 4, s)
        P = np.array(c) + a[..., None] * u * U + b[..., None] * v * V + h[..., None] * np.cross(u, v); N = unit(np.cross(np.gradient(P, axis=0), np.gradient(P, axis=1)))
        edge = fbm(a * 2.2 + s, b * 2.2 + 5, 5, s + 1) - .55 * ss(.72, 1., np.maximum(abs(a), abs(b))); T = quads(np.arange(a.size).reshape(a.shape), lambda q: edge.ravel()[q].mean(1) > .30)
        self.add(*(q.reshape(-1, 3)[T] for q in (P, N, np.stack([a, b, a * 0 + s], -1))), m, self.rng.random())

    def rocks(self, n, where, size, m):
        from itertools import combinations
        if not hasattr(self, "lib"):
            self.lib = []
            for _ in range(5):  # convex hulls of 13 points
                p = unit(self.rng.normal(size=(13, 3))) * [1, .62, .85] * self.rng.uniform(.75, 1.1, (13, 1)); i = np.array(list(combinations(range(13), 3))); k = np.cross(p[i[:, 1]] - p[i[:, 0]], p[i[:, 2]] - p[i[:, 0]])
                q = k @ p.T - np.einsum("ij,ij->i", k, p[i[:, 0]])[:, None]; self.lib.append(p[np.concatenate([i[(q <= 1e-9).all(1)], i[(q >= -1e-9).all(1)][:, [0, 2, 1]]])])
        for _ in range(n):
            x, z = where(); r = size(); self.flat((self.lib[self.rng.integers(5)] * r * self.rng.uniform(.7, 1.3, 3)) @ turn(self.rng.random() * 360).T + [x, .012 + r * .3, z], m, .2 + .8 * self.rng.random())


def room(S, width=4.2, height=2.85, depth=5.2, window=True, straw=1500, rubble=260, papers=True, **_):
    """An abandoned mud-brick room. The back wall is at z = depth, the camera stands near z = 1."""
    W, H, D, rng = width / 2, height, depth, S.rng
    def wall(s):
        def f(a, b):
            loss = fbm(a * 1.5 + 3, b * 1.5 + s, 6, s + 9) + .16 * ss(.9, 0, b) + .10 * ss(H - .65, H, b); bare = ss(.575, .592, loss); wob = .22 * vn(a * 1.4, b * 0 + s, 3); row = np.floor(b / .105 + wob)
            c = a / (.27 + .05 * np.random.default_rng(s).random(400)[row.astype(int) % 400]) + .5 * (row % 2) + .13 * vn(row * 7.7, a * 0 + 1, 4); joint = np.minimum(ss(1., .86, abs(c % 1 - .5) * 2), ss(1., .72, abs((b / .105 + wob) % 1 - .5) * 2))
            brick = -.030 + .016 * joint + .010 * (vn(np.floor(c) * 3.3, row * 5.1, 7) - .5) + .010 * (fbm(a * 14, b * 14, 4, s + 3) - .5)
            mud = .035 * (fbm(a * .9 + s, b * .9, 4, s) - .5) + .006 * (fbm(a * 7, b * 7, 5, s + 2) - .5) + .0016 * (fbm(a * 60, b * 60, 3, s + 5) - .5) - .006 * ss(.012, 0., abs(fbm(a * 1.8 + 7, b * 1.8, 5, s + 20) - .5)) + .006 * ss(.50, .575, loss)
            return mud * (1 - bare) + brick * bare, bare
        return f
    def floor(a, b):
        q = .36; c = a / q + .5 * (np.floor(b / q) % 2); joint = np.minimum(ss(1., .95, abs(c % 1 - .5) * 2), ss(1., .95, abs(b / q % 1 - .5) * 2)); dirt = ss(.42, .62, fbm(a * 1.1, b * 1.1, 5, 40) + .18 * ss(.5, 0, np.minimum(a, 2 * W - a)) + .25 * ss(.45, 0, b))
        return (joint * .010 + .012 * (vn(np.floor(c) * 3.1, np.floor(b / q) * 4.7, 41) - .5)) * (1 - dirt) + dirt * (.012 + .030 * (fbm(a * 3, b * 3, 5, 42) - .35)) + .004 * (fbm(a * 25, b * 25, 4, 43) - .5), dirt
    S.sheet((W + .12, 0, D), -X, Y, 2 * W + .24, H, .0075, wall(1), "plaster"); S.sheet((-W, 0, D + .12), -Z, Y, D + 1.62, H, .012, wall(2), "plaster", (2.07, 2.87, 1.05, 1.95) if window else None)
    S.sheet((W, 0, -1.5), Z, Y, D + 1.62, H, .012, wall(3), "plaster"); S.sheet((-W, 0, D), X, -Z, 2 * W, D + 1.5, .011, floor, "floor")
    for i, z in enumerate(np.linspace(.4, D - .65, 3)): S.tube((-W - .1, H - .3, z), (W + .1, H - .27, z + .05), .105, rough=.2, s=i + 1, k=26, L=70)
    for i, x in enumerate(np.arange(-W + .1, W, .36)): S.tube((x, H - .11, -1.5), (x, H - .09, D + .1), .042, rough=.2, s=i + 11, L=60)
    z = -1.5
    while z < D + .1: w = rng.uniform(.13, .22); S.box((0, H - .035, z + w / 2), (W + .2, .010, w / 2 - .004), "wood"); z += w
    if window:
        c = D - 2.35
        for d in (-.42, .42): S.box((-W, 1.5, c + d), (.05, .50, .035), "wood", ax=1)
        for d in (-.47, .47): S.box((-W, 1.5 + d, c), (.05, .035, .42), "wood", ax=2)
        for i in (0, 1, 2, 4): S.box((-W, 1.5, c - .28 + i * .14), (.012, .46, .011), "wood", ax=1)
        for i in range(4): S.box((-W, 1.22 + i * .19, c), (.010, .010, .41), "wood", turn(0, 7 if i == 2 else 0), ax=2)
    if papers:
        for x, y, u, v, k, s in ((-.98, 1.52, .13, .42, .05, 3), (1.08, 1.50, .13, .44, .09, 8), (.05, 1.78, .21, .21, .03, 5)): S.paper((x, y, D - .022), -X, Y, u, v, "redpaper", k, s)
    edge = lambda: (rng.uniform(-W, W), D - abs(rng.normal()) * .28) if rng.random() < .6 else ((W - abs(rng.normal()) * .25) * rng.choice([-1, 1]), rng.uniform(.8, D))
    S.rocks(rubble, edge, lambda: .008 + .035 * rng.random()**3, "rubble"); S.rocks(rubble * 3, lambda: (rng.uniform(-W, W), rng.uniform(.6, D)), lambda: .003 + .009 * rng.random()**2, "rubble")
    for _ in range(straw):
        x, z = (rng.normal() * .45 - W * .52, D - 1.5 + rng.normal() * .5) if rng.random() < .6 else (rng.uniform(-W, W), rng.uniform(.6, D))
        if abs(x) < W - .02 and z < D - .03: S.box((x, .018 + rng.random() * .012, z), (rng.uniform(.02, .11), .0011, .0014), "straw", turn(rng.random() * 360, 0, rng.normal() * 6))


def yard(S, depth=5., opening=1.6, tree=True, grass=620, tile=None, **_):
    """A stone house front at z = depth with an opening for a door, a path, side walls, eaves and a dead tree."""
    W, D, rng = 4.6, depth, S.rng
    def stone(s, sc=1.):
        def f(a, b):
            wy = b / (.215 * sc) + .55 * vn(a * .9, b * 0 + s, s) + .30 * vn(a * 2.6, b * 1.5, s + 1); row = np.floor(wy); r = np.random.default_rng(s).random((64, 512)); R = row.astype(int) % 64; w = (.27 + .30 * r[R, 7]) * sc
            c = a / w + r[R, 3] * 9 + .35 * vn(a * 2.1, row * 3.3, s + 2); rid = r[R, np.floor(c).astype(int) % 512]; fx = np.clip(1 - (1 - abs(c % 1 - .5) * 2) * w / .24, 0, 1); fy = abs(wy % 1 - .5) * 2
            e = np.clip(np.maximum(fx**3, fy**3) + .35 * fx**2 * fy**2, 0, 1); k = ss(1., .72, e + .10 * (fbm(a * 16, b * 16, 4, s + 4) - .5))
            return -.055 + .055 * k * (1 - .35 * e) + .040 * (rid - .5) * k + .020 * (fbm(a * 9, b * 9, 5, s + 5) - .5) * k + .005 * (fbm(a * 45, b * 45, 3, s + 6) - .5), np.where(k > .35, .12 + .88 * rid, 0.)
        return f
    def ground(a, b):
        x, z = a - W, D - b; u = a / .52 + .35 * vn(b * 1.3, a * 0 + 1, 50); v = b / .44 + .30 * vn(a * 1.1, b * 0 + 1, 51) + .5 * (np.floor(u) % 2); e = np.maximum(abs(u % 1 - .5), abs(v % 1 - .5)) * 2 + .12 * (fbm(a * 9, b * 9, 4, 52) - .5)
        rid = np.random.default_rng(50).random((128, 128))[np.floor(u).astype(int) % 128, np.floor(v).astype(int) % 128]; k = ss(.96, .80, e) * ss(1.05, .75, abs(x - .15 * np.sin(z * .9)) + .5 * (fbm(a * 1.7, b * 1.7, 4, 53) - .5)) * (rid > .12)
        return .030 * k + .018 * (rid - .5) * k + .055 * (fbm(a * 1.6, b * 1.6, 5, 54) - .5) + .010 * (fbm(a * 17, b * 17, 4, 55) - .5) + .05 * ss(1.2, 2.4, abs(x)), 1 - k
    S.sheet((W, 0, D), -X, Y, 2 * W, 2.9, .0085, stone(1), "stone", (W - opening / 2, W + opening / 2, -1, 2.29) if opening else None)
    S.sheet((-2.35, 0, D), -Z, Y, 6.4, 1.55, .012, stone(2, 1.1), "stone"); S.sheet((2.9, 0, -1.4), Z, Y, 6.4, 2.4, .013, stone(3, 1.15), "stone"); S.sheet((-W, -.01, D), X, -Z, 2 * W, 6.6, .0125, ground, "floor")
    S.box((0, 1.3, D + 6), (2.2, 2., .02), "wood"); S.box((0, 2.85, D + 3), (3, .02, 3.4), "wood")
    for x in (-1.8, 1.8): S.box((x, 1.3, D + 3), (.02, 1.6, 3), "wood")
    th = .42; z0 = D - .62
    for i, x in enumerate(np.arange(-W, W, .31)): S.tube((x, 2.42, z0 + .05), (x, 2.42 + np.tan(th) * 1.5, z0 + 1.55), .040, rough=.2, s=i + 31)
    if tile is None: S.box((0, 2.5, z0 + .7), (W, .03, .8), "tile", turn(0, -np.degrees(th)))
    else:
        N = smooth(tile); up = np.array([0, np.cos(th), -np.sin(th)]); down = np.array([0, np.sin(th), np.cos(th)])
        for flip in (1, -1):
            for x in np.arange(-W, W, .176) + (0 if flip > 0 else .088):
                for j in range(9):
                    if rng.random() > .03: M = np.stack([X, up * .10 - down, up * flip], 1) @ turn(0, 0, rng.normal() * 3); S.add(tile @ M.T + [x + rng.normal() * .006, 2.545, z0] + down * (j * .165 + rng.normal() * .008) + up * (.030 if flip > 0 else .045), N @ M.T, tile + rng.random(3) * 9, "tile", rng.random())
    def branch(p, d, r, ln, n):
        for k in range(3): d = unit(d + rng.normal(size=3) * .13 + [0, .03, 0]); q = p + d * ln / 3; S.tube(p, q, r * (1 - .09 * k), r * (1 - .09 * (k + 1)), k=10 if n < 2 else 6, L=2, s=rng.random() * 5); p = q
        for _ in range(2 + (rng.random() < .35) if n < 7 else 0): v = rng.normal(size=3); v = unit(v - v @ d * d); branch(p, d * .80 + v * rng.uniform(.35, .75), r * rng.uniform(.55, .72), ln * rng.uniform(.68, .86), n + 1)
    if tree: S.rng, keep = np.random.default_rng(12), S.rng; rng = S.rng; branch(np.array([2.15, -.05, D - .9]), np.array([.06, 1, -.05]), .095, .80, 0); S.rng = rng = keep
    B, A = [], []
    for _ in range(grass):
        c = rng.random(); x, z = (rng.uniform(-2.3, 2.8), D - .05 - abs(rng.normal()) * .18) if c < .4 else (-2.25 + abs(rng.normal()) * .35, rng.uniform(-.8, D)) if c < .65 else (2.75 - abs(rng.normal()) * .4, rng.uniform(-.8, D)) if c < .85 else (rng.uniform(-2, 2.6), rng.uniform(0, D))
        if abs(x) < .8 and z > D - 1.1: continue
        for _ in range(rng.integers(8, 26)):
            h = (.10 + .34 * rng.random()**2 if abs(x) > 1 else .10) * rng.uniform(.4, 1.2); g = rng.random() * 6.28; ln = np.array([np.cos(g), 0, np.sin(g)]); sd = np.array([-ln[2], 0, ln[0]]) * rng.uniform(.0012, .0026); bd = rng.uniform(.1, .9)
            pt = [np.array([x, -.02, z]) + Y * h * (t - .35 * t * t * bd) + ln * bd * h * t * t for t in (0, .4, .75, 1.)]; w = (1, .85, .5, .05); u = rng.random()
            for k in range(3): a, b, d, e = pt[k] - sd * w[k], pt[k] + sd * w[k], pt[k + 1] + sd * w[k + 1], pt[k + 1] - sd * w[k + 1]; B += [(a, b, d), (a, d, e)]; A += [u, u]
    if B: S.flat(np.array(B), "grass", np.repeat(np.array(A)[:, None], 3, 1))
    S.rocks(700, lambda: (rng.uniform(-2.3, 2.8), rng.uniform(-.6, D - .1)), lambda: .006 + .05 * rng.random()**5, "stone")


SETS = dict(room=room, yard=yard)
