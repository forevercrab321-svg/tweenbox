# Tweenbox project format

You are editing a Tweenbox motion design project. It is one JSON file. Return or save the whole valid JSON.
Top level: version 1, name, width, height, fps, duration (seconds), background "#rrggbb", layers (first is at the back).
Every layer: id (unique), type, optional name, in, out (seconds), parent (id), matte (id of a layer used as mask), matteInvert, blend (normal, add, screen, multiply, overlay, difference, exclusion, color-dodge, soft-light, hard-light, lighten, darken), motionBlur, hidden.
Any number or color can be animated: {"keys":[{"t":0,"v":0,"ease":"out"},{"t":1,"v":100}],"loop":"cycle|pingpong","wiggle":{"freq":2,"amp":10}}. ease shapes the move to the next key: linear, hold, in, out, inOut, back, spring, bounce or [x1,y1,x2,y2].
All layers: x, y, z, anchorX, anchorY, scale, scaleX, scaleY, rotation, opacity, blur, glow. x and y are the layer centre in pixels, scale and opacity are 0-100, z above 0 is further away.
text: fill, fill2, gradientAngle, stroke, strokeWidth, size, tracking, leading
rect: fill, fill2, gradientAngle, stroke, strokeWidth, trimStart, trimEnd, trimOffset, width, height, radius
ellipse: fill, fill2, gradientAngle, stroke, strokeWidth, trimStart, trimEnd, trimOffset, width, height
star: fill, fill2, gradientAngle, stroke, strokeWidth, trimStart, trimEnd, trimOffset, points, outer, inner
path: fill, fill2, gradientAngle, stroke, strokeWidth, trimStart, trimEnd, trimOffset
particles: fill, rate, life, speed, spread, direction, gravity, particleSize, areaWidth, areaHeight
image: width, height
text also has text, font, weight, align and animate: [{"by":"char|word|line","mode":"in|out","order":"forward|reverse|center|random","start":0,"duration":0.8,"stagger":0.05,"ease":"out","from":{"y":80,"opacity":0,"blur":10,"scale":50,"rotation":10}}].
path has d (SVG path). image has src (data URL only). camera moves the view: x, y, z, rotation. repeat on any layer: {"count":12,"x":0,"y":0,"rotation":30,"scale":100,"opacity":-5,"delay":0.05}.
Limits: 1000 layers, repeat count 1-500, font weight 1-1000, under 15000 live particles (rate x life x repeat count) and 20000 letters per layer, and a total that the check command enforces.
Someone may be editing the same file. Read it again right before you write, and change only what you need.
Good motion: overlap moves, use out for entrances and in for exits, stagger letters 0.02-0.07s, and give the eye one main thing at a time.

Check your work with `node tweenbox.mjs check film.json`.
