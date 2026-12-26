// The only personal data stored by the trainer is a small set of rounded
// gesture prototypes and the comfortable midpoints of the play area.
const clip = (v, a, b) => Math.max(a, Math.min(b, v));
const sequence = ["palm", "victory", "fist", "point"];
const names = ["Open your palm", "Show two fingers", "Close your fist", "Point up"];
const tips = [
  "Hold the centre of your palm at the dot.",
  "Index and middle up. Fold the other two.",
  "Fold all four fingers. Keep your wrist visible.",
  "Put your index fingertip on the dot.",
];
const codes = [
  [1, 1, 1, 1],
  [1, 1, 0, 0],
  [0, 0, 0, 0],
  [1, 0, 0, 0],
];
export const poses = sequence.map((pose, i) => ({ pose, title: names[i], hint: tips[i] }));

export function handShape(points, aspect) {
  const dist = (i, j) => Math.hypot((points[i].x - points[j].x) * aspect, points[i].y - points[j].y);
  // Reach from the knuckle, discounted when the finger folds back toward
  // the wrist. Ratios are invariant to camera resolution and left/right.
  return [8, 12, 16, 20].map((tip) => {
    const mcp = tip - 3;
    const reach = dist(tip, 0) - dist(mcp, 0);
    const full = dist(mcp, mcp + 1) + dist(mcp + 1, tip - 1) + dist(tip - 1, tip);
    return clip(reach / Math.max(0.001, full), -0.25, 1);
  });
}
function matches(shape, index) {
  return (
    Array.isArray(shape) &&
    shape.length === 4 &&
    shape.every(
      (v, i) => Number.isFinite(v) && v >= -0.25 && v <= 1 && (codes[index][i] ? v >= 0.531 : v <= 0.419),
    )
  );
}
const median = (rows, get) => rows.map(get).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
const round = (v) => Math.round(v * 1000) / 1000;
export function validProfile(p) {
  return Boolean(
    p &&
      Array.isArray(p.centres) &&
      p.centres.length === 4 &&
      p.centres.every(
        (s, i) =>
          Array.isArray(s) &&
          s.length === 4 &&
          s.every((x) => Number.isFinite(x) && x >= -0.25 && x <= 1) &&
          matches(s, i),
      ) &&
      Array.isArray(p.origin) &&
      p.origin.length === 4 &&
      p.origin.every((x) => Number.isFinite(x) && x >= 0.35 && x <= 0.65) &&
      Number.isFinite(p.noise) &&
      p.noise >= 0 &&
      p.noise <= 0.015,
  );
}
export function trainer() {
  let i = 0,
    rows = [],
    groups = [],
    last = -Infinity;
  return function learn(frame) {
    if (i === poses.length) return;
    const step = poses[i];
    const { time, shape } = frame;
    const x = i === 3 ? frame.tipX : frame.palmX;
    const y = i === 3 ? frame.tipY : frame.palmY;
    const aligned = i === 1 || i === 2 || Math.hypot(x - 0.5, y - 0.5) < 0.14;
    if (
      !frame.active ||
      !Number.isFinite(time) ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !matches(shape, i) ||
      !aligned
    ) {
      if (time - last > 125) rows = [];
      return {
        i,
        progress: 0,
        hint: !frame.active ? "Keep one hand in view" : !aligned ? "Move to the centre dot" : step.hint,
      };
    }
    if (
      time - last > 380 ||
      time <= last ||
      (rows.length && Math.hypot(x - rows[0].x, y - rows[0].y) > 0.075)
    )
      rows = [];
    last = time;
    rows.push({ time, x, y, shape });
    const progress = Math.min(1, rows.length / 10, (time - rows[0].time) / 530);
    if (progress < 1) return { i, progress, hint: "Hold steady…" };
    groups.push(rows);
    rows = [];
    i++;
    if (i < poses.length) return { i, progress: 0, hint: poses[i].hint };
    // Median centroids give the nearest-prototype classifier resistance to
    // a few poorly tracked frames. Do not persist any input frames.
    const centres = groups.map((group) => codes[0].map((_, j) => round(median(group, (r) => r.shape[j]))));
    const origin = [groups[0], groups[3]].flatMap((g) => [
      round(median(g, (r) => r.x)),
      round(median(g, (r) => r.y)),
    ]);
    const jitter = median(groups[3], (r) => Math.hypot(r.x - origin[2], r.y - origin[3]));
    const profile = { centres, origin, noise: round(clip(jitter, 0, 0.015)) };
    return { i, profile, progress: 1 };
  };
}
export function predictPersonal(profile, shape, fallback) {
  if (!profile) return fallback;
  const d = profile.centres.map((c) => c.reduce((sum, x, i) => sum + (x - shape[i]) ** 2, 0));
  const best = Math.min(...d);
  const i = d.indexOf(best);
  // A curved hand can have almost as much reach as an open one. Only
  // override the base model for a palm within 0.10 RMS of its prototype.
  if (i === 0 && best > 0.04) return fallback;
  if (best > 0.45 || d.some((v, k) => k !== i && v - best < 0.16)) return fallback;
  if (i === 1 && !(shape[0] > 0.45 && shape[1] > 0.45 && shape[2] < 0.5 && shape[3] < 0.5)) return fallback;
  return i > 1 ? "other" : sequence[i];
}

// Skybound uses the palm position, never the fingertip. Require a second
// observation for jump, and a fresh open palm before another jump.
export function createSteering(centre = 0.5) {
  let axis = 0,
    armed = false,
    votes = 0,
    open = 0,
    last = -Infinity,
    lastPose = -Infinity,
    leap = -Infinity;
  return function steer(frame) {
    const time = frame.time;
    if (!frame.active || !Number.isFinite(time) || !Number.isFinite(frame.palmX)) {
      votes = open = 0;
      if (!Number.isFinite(time) || time - last > 100) axis = 0;
      return { axis, jump: false };
    }
    if (time - last > 180 || time <= last) {
      axis = votes = open = 0;
      armed = false;
      leap = lastPose = -Infinity;
    }
    last = time;
    let jump = false;
    if (frame.palm || frame.victory) {
      lastPose = time;
      const shift = frame.palmX - centre;
      // Wider entry than exit prevents rapid direction changes at rest.
      const enter = Math.sign(axis) === Math.sign(shift) && axis !== 0 ? 0.033 : 0.059;
      if (Math.abs(shift) > enter) axis = Math.sign(shift) * clip(Math.abs(shift) * 9.6, 0.62, 1);
      else if (frame.palm || time - leap > 220) axis = 0;
    } else if (time - lastPose > 92) axis = 0;
    if (frame.palm) {
      open++;
      votes = 0;
      if (open >= 2 && time - leap > 180) armed = true;
    } else {
      open = 0;
      if (frame.victory) {
        votes++;
        if (armed && votes >= 2 && time - leap > 300) {
          jump = true;
          armed = false;
          leap = time;
        }
      } else votes = 0;
    }
    return { axis, jump };
  };
}
