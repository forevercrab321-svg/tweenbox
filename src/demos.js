const k = (...a) => ({ keys: a.map(([t, v, ease]) => (ease ? { t, v, ease } : { t, v })) });
const launch = {
  version: 1, name: "Launch title", width: 1920, height: 1080, fps: 60, duration: 6, background: "#07070c",
  layers: [
    { id: "cam", type: "camera", x: k([0, 900, "inOut"], [6, 1010]), y: 540, z: k([0, -260, "out"], [2.4, 0, "inOut"], [6, 160]), rotation: k([0, -3, "out"], [2.6, 0]) },
    { id: "wash-a", type: "ellipse", x: k([0, 420, "inOut"], [6, 760]), y: 860, z: 700, width: 1700, height: 900, fill: "#ff3d2e", opacity: 34, blur: 170, blend: "screen" },
    { id: "wash-b", type: "ellipse", x: k([0, 1620, "inOut"], [6, 1300]), y: 180, z: 700, width: 1500, height: 900, fill: "#2b3cff", opacity: 42, blur: 190, blend: "screen" },
    { id: "rays", type: "rect", x: 960, y: 540, z: 420, width: 3, height: k([0, 0, "out"], [1.8, 620]), anchorY: 520, fill: "#ffb199", opacity: 26, rotation: k([0, -40, "linear"], [6, 20]), repeat: { count: 72, rotation: 5 }, blend: "screen" },
    { id: "dust-far", type: "particles", x: 960, y: 620, z: 300, rate: 90, life: 4, speed: 60, spread: 360, gravity: -14, particleSize: 5, areaWidth: 2400, areaHeight: 1200, fill: "#ffd9c7", opacity: 60, blend: "add" },
    { id: "ring", type: "ellipse", x: 960, y: 540, width: 760, height: 760, stroke: "#ff6a3d", strokeWidth: k([0.2, 26, "out"], [2.2, 3]), trimStart: 0, trimEnd: k([0.2, 0, "inOut"], [1.7, 100]), rotation: k([0, -140, "out"], [3, 0]), glow: 46, scale: k([4.9, 100, "in"], [5.7, 420]), opacity: k([5, 100], [5.6, 0]) },
    { id: "ticks", type: "rect", x: 960, y: 540, width: 3, height: 26, anchorY: 440, fill: "#ffffff", opacity: k([0.8, 0], [1.4, 55], [4.9, 55], [5.3, 0]), scale: k([0.8, 88, "out"], [2, 100]), rotation: k([0, 0, "linear"], [6, 24]), repeat: { count: 60, rotation: 6 } },
    { id: "title", type: "text", text: "MOTION", size: 330, weight: 900, tracking: -25, x: 960, y: 520, z: -40, fill: "#ffffff", fill2: "#ffc9b3", gradientAngle: 90, motionBlur: true,
      animate: [{ by: "char", order: "center", start: 0.55, duration: 1.1, stagger: 0.07, ease: "out", from: { y: 260, scale: 40, rotation: 14, opacity: 0, blur: 26 } }, { by: "char", mode: "out", order: "center", start: 4.7, duration: 0.6, stagger: 0.04, ease: "in", from: { scale: 260, opacity: 0, blur: 30 } }] },
    { id: "sub", type: "text", text: "in one HTML file", size: 64, weight: 500, tracking: 10, x: 960, y: 745, z: -90, fill: "#ffffff",
      animate: [{ by: "char", start: 1.5, duration: 0.7, stagger: 0.025, ease: "out", from: { y: 40, opacity: 0, blur: 10 } }, { by: "char", mode: "out", start: 4.6, duration: 0.4, stagger: 0.01, ease: "in", from: { y: -30, opacity: 0 } }] },
    { id: "sparks", type: "particles", x: 960, y: 540, z: -200, in: 0.6, rate: 60, life: 1.8, speed: 620, spread: 360, gravity: 180, particleSize: 7, fill: "#ffb08a", glow: 14, blend: "add" },
  ],
};
const bars = [38, 52, 47, 71, 66, 88, 124];
const chart = {
  version: 1, name: "Data story", width: 1920, height: 1080, fps: 60, duration: 6, background: "#f3efe6",
  layers: [
    { id: "disc", type: "ellipse", x: k([0, 1500, "out"], [6, 1420]), y: 330, width: 900, height: 900, fill: "#ffd23f", scale: k([0, 0, "spring"], [1.4, 100]) },
    { id: "grid", type: "rect", x: 1010, y: 860, width: k([0.2, 0, "out"], [1.3, 1500]), height: 2, fill: "#1b1a17", opacity: 18, repeat: { count: 6, y: -120, delay: 0.06 } },
    ...bars.map((b, i) => ({ id: "bar-" + (i + 1), type: "rect", x: 380 + i * 205, y: 860, anchorY: 0.5 * b * 5, width: 128, height: b * 5, radius: 14, fill: i === 6 ? "#ff4b2b" : "#1b1a17", scaleY: k([0.5 + i * 0.09, 0, "back"], [1.5 + i * 0.09, 100]) })),
    { id: "peak-line", type: "path", d: "M380 645 L585 575 L790 600 L995 480 L1200 505 L1405 395 L1610 215", stroke: "#2b46ff", strokeWidth: 12, trimEnd: k([1.9, 0, "inOut"], [3.3, 100]) },
    { id: "dot", type: "ellipse", x: 1610, y: 215, width: 46, height: 46, fill: "#2b46ff", scale: k([3.2, 0, "spring"], [4.2, 100]) },
    { id: "pulse", type: "ellipse", x: 1610, y: 215, in: 3.3, width: 46, height: 46, stroke: "#2b46ff", strokeWidth: 5, scale: { keys: [{ t: 3.3, v: 100, ease: "out" }, { t: 4.5, v: 420 }], loop: "cycle" }, opacity: { keys: [{ t: 3.3, v: 90, ease: "out" }, { t: 4.5, v: 0 }], loop: "cycle" } },
    { id: "head", type: "text", text: "Seven weeks.\nOne curve.", align: "left", size: 128, weight: 900, tracking: -30, leading: 100, x: 690, y: 210, fill: "#1b1a17", animate: [{ by: "word", start: 0.2, duration: 0.9, stagger: 0.12, ease: "back", from: { y: 120, rotation: 8, opacity: 0 } }] },
    { id: "note", type: "text", text: "sample data", align: "left", size: 34, weight: 600, x: 380, y: 925, fill: "#1b1a17", opacity: 60 },
  ],
};
const logo = {
  version: 1, name: "Logo reveal", width: 1080, height: 1080, fps: 60, duration: 5, background: "#101418",
  layers: [
    { id: "glow", type: "ellipse", x: 540, y: 560, width: 900, height: 700, fill: "#14e0a1", opacity: k([0, 0], [1.6, 26]), blur: 160, blend: "screen" },
    { id: "rig", type: "null", x: 540, y: 470, rotation: k([0, -180, "out"], [2, 0]), scale: k([0, 30, "spring"], [1.8, 100]) },
    { id: "petals", type: "ellipse", parent: "rig", width: 170, height: 330, anchorY: 150, fill: "#14e0a1", fill2: "#2f6bff", opacity: 72, blend: "screen", scaleY: k([0.2, 0, "back"], [1.5, 100]), repeat: { count: 8, rotation: 45, delay: 0.05 } },
    { id: "core", type: "star", parent: "rig", points: 8, outer: k([1, 0, "spring"], [2.2, 74]), inner: k([1, 0, "spring"], [2.2, 44]), fill: "#ffffff", glow: 30 },
    { id: "orbit", type: "ellipse", x: 540, y: 470, width: 720, height: 720, stroke: "#ffffff", strokeWidth: 3, opacity: 45, trimStart: k([0.4, 0, "inOut"], [2.4, 62]), trimEnd: k([0.4, 0, "inOut"], [2, 92]), rotation: k([0, 0, "linear"], [5, 160]) },
    { id: "plate", type: "rect", x: 540, y: 930, width: 900, height: 150, fill: "#ffffff" },
    { id: "word", type: "text", text: "northbloom", size: 132, weight: 800, tracking: -30, x: 540, y: 930, fill: "#ffffff", matte: "plate", animate: [{ by: "char", start: 1.5, duration: 0.9, stagger: 0.045, ease: "out", from: { y: 170 } }] },
    { id: "bits", type: "particles", x: 540, y: 470, in: 1.1, rate: 45, life: 1.7, speed: 420, particleSize: 9, fill: "#9dffdf", blend: "add" },
  ],
};
export const DEMOS = [launch, chart, logo];
