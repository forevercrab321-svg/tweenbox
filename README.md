# Tweenbox

**Motion design in one HTML file. You drag the keyframes, your coding agent edits the same project.**

![Three films made in Tweenbox](docs/hero.gif)

**[Try it in your browser](https://forevercrab321-svg.github.io/tweenbox/tweenbox.html)**, or **[download tweenbox.html](https://github.com/forevercrab321-svg/tweenbox/releases/latest/download/tweenbox.html)** and open it. There is nothing to install and no account. Once it is open, the page makes no requests to other sites. The whole editor is about 118 KB.

[中文说明](README.zh-CN.md)

## Work on it with your agent

Clone this repository first. This part needs Node 22 or later.

```bash
node tweenbox.mjs serve film.json
```

This opens a project file for both of you. When Claude Code, Codex or Cursor changes `film.json`, the page updates while you watch. When you drag a layer or a keyframe, the change is saved back to the file.

Tell your agent:

> Edit film.json. Read AGENTS.md for the format, and run `node tweenbox.mjs check film.json` after each change.

No terminal? Press **Copy for agent** in the editor, paste into any chat, and paste the JSON it gives you into the JSON tab.

## What it does

- Text that animates by letter, word or line; shapes, SVG paths, images, particles
- Keyframes on almost every number and color, with eases, springs, loops and wiggle
- Light layers: GLSL drawn on your graphics card with bloom, for glow, fire, water, particles by the ten thousand and solid 3D letters
- One soundtrack per film, played in the editor and written into the MP4
- Camera with depth, parenting, masks, blend modes, blur, glow, motion blur, repeaters
- Timeline with draggable bars and keyframes, undo, and a live JSON view
- MP4 export in the browser, on your machine
- The same project gives the same frame every time on the same machine
- Error messages that name the exact field: `layers[2].opactiy: A rect layer has no "opactiy". Did you mean "opacity"?`

## A project is plain JSON

```json
{
  "width": 1920, "height": 1080, "fps": 60, "duration": 3, "background": "#0b0b10",
  "layers": [
    { "id": "hi", "type": "text", "text": "Hello", "size": 280, "x": 960, "y": 540, "fill": "#ffffff",
      "animate": [{ "by": "char", "start": 0.2, "duration": 0.9, "stagger": 0.06, "ease": "back",
                    "from": { "y": 160, "opacity": 0, "blur": 20 } }] }
  ]
}
```

The full format is in [AGENTS.md](AGENTS.md).

## Realistic shots

[real/](real/README.md) is an add-on for shots that look filmed at night. [Sculta](https://github.com/wrong-nebula/sculta) builds the props from text files, a path tracer lights them, and your Tweenbox film goes on top as titles. It needs a Mac with Apple silicon and a few tools; the editor itself still needs nothing.

## Limits

One sound per film and no sound editing, no video footage layers, and no import of After Effects projects. Export needs a browser that can encode H.264 with WebCodecs; it has been tested on a Mac in Chrome, Firefox and WebKit, the engine Safari uses. Chrome is the fastest: a 6-second 1080p film took about 5 seconds there and 45 in WebKit, and one second of film took about 23 seconds in Firefox. Safari has no canvas filters, so blur and glow are drawn another way there: they look close to Chrome, but not identical. Sound and light layers have been tested in Chrome on a Mac only. Light layers need WebGL 2, and a project's GLSL runs on your graphics card, so open projects from people you trust. Text uses the fonts on your computer, so another computer can draw it differently.

## Develop

No dependencies. Node 22 or later.

```bash
npm test
npm run build
```

MIT license. Not affiliated with Adobe. "After Effects" is a trademark of Adobe.
