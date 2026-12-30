# Realistic night shots

A Tweenbox add-on for shots that look filmed: torchlight, dust, handheld camera, sensor noise. [Sculta](https://github.com/wrong-nebula/sculta) builds the props from short text files, a path tracer in this folder lights them, and a Tweenbox film can go on top as titles.

The editor does not need any of this.

## You need

- A Mac with Apple silicon (tested on one M1 Pro, macOS 27) and Apple's command line tools
- Python 3 with NumPy, and ffmpeg
- Sculta 0.6.0 from its [GitHub releases](https://github.com/wrong-nebula/sculta/releases), on your PATH or named in `SCULTA`
- For titles only: Node 22, Google Chrome, and `playwright-core` (or its `index.mjs` named in `PLAYWRIGHT_CORE`)

## Use it

```bash
python3 real/render.py check real/examples/old-house.json
python3 real/render.py still real/examples/old-house.json 1,3.1 look.jpg --draft
python3 real/render.py render real/examples/old-house.json old-house.mp4
```

`--draft` is quarter size with fewer samples. Look at stills before a full render: on an M1 Pro one frame takes about 2 to 5 seconds, so 5 seconds of film takes 5 to 10 minutes.

## Scene file

Units are metres, seconds and degrees. x goes right, y up, z away from the camera.

- `width`, `height`, `fps`, `duration`, `samples` (48), `scale` (0.5334, the size it is traced at before it is enlarged), `seed`
- `set`: `{"type":"room"}` is an abandoned mud-brick room: `width`, `height`, `depth`, `window`, `papers`, `straw`, `rubble`. `{"type":"yard"}` is a stone house front with a path: `depth`, `opening`, `tree`, `grass`, `tile` (a model for the roof tiles)
- `objects`: `model` (`.sculta` or `.obj`, z up, front facing -y), `parts` (use only these named parts), `material`, `at`, `yaw`, `pitch`, `roll`, `size`, and `in` and `out` to make it appear or vanish
- `material`: plaster, floor, lacquer, wood, glaze, straw, rubble, iron, redpaper, paper, stone, tile, grass
- `camera`: `keys` of `{"t","at","look","focus","cut"}`, `shake` (1 is handheld, 0 is a tripod), `lens`, `aperture`
- `torch`: `power` and `keys` of `[time, brightness]`. Zero is darkness
- `moon`, `haze`, `audio` (a sound file), `titles` (a Tweenbox film of the same size)

## Writing props

Sculta exports named parts, not lists: wrap a list in `union([...])`. Bevel every edge (`| bevel(sharp, 0.004, segs=2)`), because sharp edges are what makes a prop look computer-made. `examples/models` has a chair, a door, a jar, a stool, a lamp, a door ring and a roof tile.

## Limits

Night scenes with one torch and moonlight only. No people, no moving objects apart from appearing and vanishing, no picture textures. Two sets. It does not run on Windows or Linux.

```bash
python3 -m unittest real/test_real.py
```
