"""python3 -m unittest real/test_real.py (no graphics card needed)"""
import copy, json, sys, tempfile, unittest
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
import render as real, shapes as G

CUBE = "o box\n" + "".join(f"v {x} {y} {z}\n" for x in (0, 1) for y in (0, 1) for z in (0, 1)) + "f 1 2 4 3\nf 5 7 8 6\nf 1 5 6 2\nf 3 4 8 7\nf 1 3 7 5\nf 2 6 8 4\n"
BASE = dict(duration=2, set=dict(type="room"), objects=[dict(model="a.obj")], camera=dict(keys=[dict(t=0, at=[0, 1.5, 1], look=[0, 1, 4])]))


class Real(unittest.TestCase):
    def setUp(self): self.t = tempfile.TemporaryDirectory(); self.d = Path(self.t.name); (self.d / "a.obj").write_text(CUBE)
    def tearDown(self): self.t.cleanup()
    def load(self, **k):
        s = copy.deepcopy(BASE); s.update(k); (self.d / "s.json").write_text(json.dumps(s)); return real.load(self.d / "s.json")
    def bad(self, text, **k):
        with self.assertRaises(real.Problem) as e: self.load(**k)
        self.assertIn(text, str(e.exception))

    def test_errors_name_the_field(self):
        self.bad('Did you mean "duration"', duratoin=3); self.bad("objects[0].material", objects=[dict(model="a.obj", material="gold")]); self.bad("objects[0].model: no file", objects=[dict(model="b.obj")])
        self.bad("camera.keys[0].look", camera=dict(keys=[dict(t=0, at=[0, 1, 1], look=[0, 1])])); self.bad("straight above", camera=dict(keys=[dict(t=0, at=[0, 1, 1], look=[0, 3, 1])]))
        self.bad("torch.keys[1]", torch=dict(keys=[[2, 1], [1, 1]])); self.bad("set.type", set=dict(type="castle")); self.bad("samples", samples=True); self.bad("even", width=1081)
    def test_objects_come_and_go(self):
        d = self.load(objects=[dict(model="a.obj", out=1), dict(model="a.obj", **{"in": 1})]); self.assertEqual([real.present(d, t) for t in (0, 23 / 24, 1, 1.9)], [[0], [0], [1], [1]])
    def test_camera_passes_its_keys_and_cuts(self):
        k = [dict(t=0, at=[0, 1, 0], look=[0, 1, 3]), dict(t=1, at=[1, 1, 0], look=[0, 1, 3]), dict(t=2, at=[2, 1, 0], look=[0, 1, 3], cut=True)]
        for t, x in ((-1, 0), (0, 0), (1, 1), (1.99, 1), (2, 2), (9, 2)): self.assertAlmostEqual(real.curve(k, t)[0], x)
    def test_pose_is_a_right_angled_frame(self):
        d = self.load()
        for t in (0, .7, 1.9): p = real.pose(d, t); m = np.array(p[1:4]); np.testing.assert_allclose(m @ m.T, np.eye(3), atol=1e-9)
    def test_torch_can_be_dark(self):
        d = self.load(torch=dict(power=50, keys=[[0, 1], [1, 0]])); self.assertEqual(real.record(d, 0, 64, 36)[43], 50); C = real.record(d, 1.5, 64, 36); self.assertEqual(C[43], 0); self.assertEqual(C[50:51].view(np.uint32)[0], 8)
    def test_model_keeps_sharp_edges_and_parts(self):
        P = G.read_obj(self.d / "a.obj"); self.assertEqual(len(P), 12); n = G.smooth(P); np.testing.assert_allclose(np.abs(n).max(-1), 1); self.assertEqual(len(set(G.pieces(P))), 1)
        with self.assertRaisesRegex(ValueError, "the model has box"): G.read_obj(self.d / "a.obj", ["lid"])
    def test_sets_are_finite_and_repeat(self):
        for f, k in ((G.room, dict(straw=20, rubble=20)), (G.yard, dict(grass=10))):
            a, b = G.Scene(3), G.Scene(3); f(a, **k); f(b, **k); a, b = a.data(), b.data(); self.assertTrue(np.isfinite(a).all()); self.assertTrue((a == b).all()); self.assertLess(np.abs(np.linalg.norm(a[:, 3:6], axis=1) - 1).max(), 1e-3)
    def test_develop_gives_a_picture(self):
        im = real.develop(np.full((36, 64, 3), .2), 1); self.assertEqual((im.shape, im.dtype), ((36, 64, 3), np.uint8)); self.assertLess(real.develop(np.zeros((36, 64, 3)), 1).mean(), 12)


if __name__ == "__main__": unittest.main()
