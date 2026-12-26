import test from "node:test";
import assert from "node:assert/strict";
import { createSteering, poses, predictPersonal, trainer, validProfile } from "../src/hand-motion.js";
import { createGestureFilter } from "../src/tracking.js";

// Camera space: increasing X moves the player's hand towards screen left.
// The four knuckles and the wrist share the requested palm centre.
function landmarks(mask, x = 0.5, y = 0.5) {
  const p = Array.from({ length: 21 }, () => ({ x, y: y + 0.12 }));
  for (let i = 0; i < 4; i++) {
    const offsets = mask & (1 << i) ? [-0.06, -0.135, -0.21, -0.285] : [-0.06, -0.135, -0.085, -0.04];
    for (let j = 0; j < 4; j++) p[5 + i * 4 + j] = { x: x + 0.075 - 0.05 * i, y: y + offsets[j] };
  }
  return p;
}
const shapes = [
  [0.94, 0.97, 0.99, 0.92],
  [0.91, 0.95, -0.03, 0.03],
  [-0.12, -0.13, -0.12, -0.11],
  [0.95, -0.13, -0.12, -0.11],
];
const profile = { centres: shapes, origin: [0.56, 0.49, 0.46, 0.48], noise: 0.005 };

test("training on four landmark sequences produces just the local gesture prototypes, origins and noise", () => {
  assert.deepEqual(
    poses.map((s) => s.pose),
    ["palm", "victory", "fist", "point"],
  );
  const learn = trainer();
  const read = createGestureFilter({ tool: "palm" });
  let time = 0,
    result;
  for (const [i, mask] of [15, 3, 0, 1].entries()) {
    for (let n = 0; n < 30; n++) {
      const wobble = [0.004, 0, -0.004][n % 3];
      const points = i === 3 ? landmarks(mask, 0.465 + wobble, 0.765) : landmarks(mask, 0.44, 0.49);
      const frame = read(points, time);
      result = learn({ ...frame, time });
      time += 33;
      if (result.i > i) break;
    }
    assert.equal(result.i, i + 1);
  }
  const saved = JSON.parse(JSON.stringify(result.profile));
  assert.equal(validProfile(saved), true);
  assert.deepEqual(Object.keys(saved).sort(), ["centres", "noise", "origin"]);
  assert.deepEqual(saved.origin, [0.56, 0.49, 0.46, 0.48]);
  assert.equal(saved.noise, 0.004);
  assert.equal(result.progress, 1);
  assert.equal(learn({ time }), undefined);
  for (const [i, expected] of ["palm", "victory", "other", "other"].entries()) {
    assert.equal(predictPersonal(saved, saved.centres[i], "unclassified"), expected);
  }
  // Use the saved centring in both games, including after a JSON round-trip.
  for (const tool of ["index", "palm"]) {
    const filter = createGestureFilter({ tool, profile: saved, shortReach: true });
    const neutral = tool === "index" ? landmarks(1, 0.465, 0.765) : landmarks(15, 0.44, 0.49);
    const frame = filter(neutral, 0);
    assert.ok(Math.abs(frame.x - 0.5) < 1e-6);
    assert.ok(Math.abs(frame.y - 0.5) < 1e-6);
    if (tool === "palm") assert.equal(createSteering(saved.origin[0])({ ...frame, time: 0 }).axis, 0);
  }
});

test("training requires the correct pose, centred, held steady over distinct camera frames", () => {
  const learn = trainer();
  const sample = (time, overrides = {}) =>
    learn({ active: true, palmX: 0.5, palmY: 0.5, time, shape: shapes[0], ...overrides });
  let t = 0;
  for (const invalid of [
    { active: false },
    { palmX: 0.7 },
    { shape: [] },
    { shape: [1, 1, 1, NaN] },
    { shape: shapes[1] },
    { shape: [0.5301, 1, 1, 1] },
  ]) {
    for (let i = 0; i < 14; i++) {
      const result = sample((t += 50), invalid);
      assert.equal(result.i, 0);
      assert.equal(result.progress, 0);
    }
  }
  for (let i = 0; i < 20; i++) assert.equal(sample(t).progress, 0);
  assert.ok(sample((t += 50)).progress > 0);
  assert.equal(sample((t += 50), { palmX: 0.59 }).progress, 0);
  assert.equal(sample((t += 450)).progress, 0);
  for (let i = 0; i < 7; i++) assert.equal(sample((t += 80)).i, 0);
  assert.equal(sample((t += 200), { active: false }).progress, 0);
  assert.equal(sample((t += 33)).progress, 0);
});

test("invalid or corrupted persisted profiles are rejected", () => {
  assert.equal(validProfile(profile), true);
  const invalid = [
    null,
    {},
    { ...profile, centres: shapes.slice(1) },
    { ...profile, centres: [...shapes].reverse() },
    ...[
      [0.6, 1, 1],
      [Infinity, 1, 1, 1],
      [NaN, 1, 1, 1],
      [0.32, 1, 1, 1],
      [1.01, 1, 1, 1],
    ].map((first) => ({ ...profile, centres: [first, ...shapes.slice(1)] })),
    ...[[0.5, 0.5, 0.5], [0.5, 0.5, 0.5, NaN], [0.5, 0.5, 0.5, 0.9], null].map((origin) => ({
      ...profile,
      origin,
    })),
    ...[-1, 0.016, Infinity, NaN, "0"].map((noise) => ({ ...profile, noise })),
  ];
  for (const value of invalid) assert.equal(validProfile(value), false);
});

test("personal classification defers ambiguous, distant and non-two-finger poses to the base model", () => {
  assert.equal(predictPersonal(null, shapes[0], "palm"), "palm");
  assert.equal(predictPersonal(profile, [0.89, 0.76, 0.73, 0.85], "other"), "other");
  assert.equal(predictPersonal(profile, [0.95, 0.96, 0.98, 0.95], "other"), "palm");
  assert.equal(predictPersonal(profile, [0.95, 0.48, -0.1, -0.1], "other"), "other");
  assert.equal(predictPersonal(profile, [-0.24, 1, 1, -0.24], "other"), "other");
  assert.equal(predictPersonal(profile, [0.91, 0.95, 0.51, 0.02], "other"), "other");
  assert.equal(predictPersonal(profile, [0.91, 0.95, 0.04, 0.02], "other"), "victory");
});

test("mirrored palm motion steers with small movements, hysteresis and a neutral zone", () => {
  const read = createGestureFilter({ tool: "palm" });
  const steer = createSteering();
  let time = 0;
  const move = (x) => steer({ ...read(landmarks(15, x), (time += 33)), time }).axis;
  assert.equal(move(0.5), 0);
  assert.equal(move(0.455), 0);
  assert.ok(move(0.43) > 0.5);
  assert.ok(move(0.455) > 0.5);
  assert.equal(move(0.48), 0);
  assert.ok(move(0.57) < -0.5);
  assert.equal(move(0.7), -1);
  assert.equal(move(0.3), 1);
  assert.equal(move(0.5), 0);
});

test("a deliberate V jumps once, remains steerable and requires a fresh palm to rearm", () => {
  const read = createGestureFilter({ tool: "palm" });
  const steer = createSteering();
  let time = 0;
  function show(mask, x = 0.5) {
    time += 33;
    return steer({ ...read(landmarks(mask, x), time), time });
  }
  for (let n = 0; n < 8; n++) assert.equal(show(3).jump, false);
  show(15);
  show(15);
  assert.equal(show(3).jump, false);
  assert.equal(show(1).jump, false);
  assert.equal(show(3, 0.4).jump, false);
  const leap = show(3, 0.4);
  assert.equal(leap.jump, true);
  assert.ok(leap.axis > 0.5);
  for (let n = 0; n < 24; n++) assert.equal(show(3).jump, false);
  show(15);
  assert.equal(show(3).jump, false);
  assert.equal(show(3).jump, false);
  show(15);
  show(15);
  assert.equal(show(3).jump, false);
  assert.equal(show(3).jump, true);
});

test("losing tracking cannot leave the player running or turn a stale V into a jump", () => {
  const steer = createSteering();
  const frame = (time, pose) =>
    steer({ active: Boolean(pose), palmX: 0.63, time, palm: pose === "palm", victory: pose === "v" });
  frame(0, "palm");
  frame(40, "palm");
  assert.ok(frame(80, "v").axis > 0);
  assert.equal(frame(220, null).axis, 0);
  assert.equal(frame(460, "v").jump, false);
  assert.equal(frame(510, "v").jump, false);
  assert.equal(frame(610, "point").axis, 0);
});
