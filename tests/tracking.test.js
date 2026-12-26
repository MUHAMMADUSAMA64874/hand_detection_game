import test from "node:test";
import assert from "node:assert/strict";
import { createFramePump, createGestureFilter, startTracking } from "../src/tracking.js";

function hand(x = 0.5, gap = 0.14) {
  const points = Array.from({ length: 21 }, () => ({ x, y: 0.65 }));
  points[0] = { x, y: 0.74 };
  for (let i = 0; i < 4; i++) {
    const finger = x - i * 0.04;
    for (let j = 0; j < 4; j++) points[5 + 4 * i + j] = { x: finger, y: 0.55 - j * 0.08 };
  }
  points[4] = { x: x + gap, y: points[8].y };
  return points;
}

function fold(points, ...tips) {
  for (const tip of tips) {
    points[tip - 1].y = 0.53;
    points[tip].y = 0.58;
  }
  return points;
}

test("mirrors the fingertip, reaches the corners and recognizes an open palm", () => {
  const read = createGestureFilter();
  assert.equal(read(hand(0.92), 10, 4 / 3).x, 0);
  const frame = read(hand(0.08), 340, 4 / 3);
  assert.equal(frame.x, 1);
  assert.equal(frame.active, true);
  assert.equal(frame.palm, true);
  assert.equal(frame.victory, false);
});

test("a resting thumb does not prevent steering and cannot trigger a jump", () => {
  for (const aspect of [0.75, 1, 4 / 3, 16 / 9]) {
    const read = createGestureFilter();
    for (const [i, gap] of [0.14, 0.02, 0, 0.14].entries()) {
      const frame = read(hand(0.5, gap), i * 33, aspect);
      assert.equal(frame.palm, true);
      assert.equal(frame.victory, false);
    }
    const v = read(fold(hand(0.5, 0.02), 16, 20), 150, aspect);
    assert.equal(v.palm, false);
    assert.equal(v.victory, true);
  }
});

test("filters small jitter but tracks a fast swipe without trailing behind", () => {
  const read = createGestureFilter();
  read(hand(), 0, 1);
  const still = read(hand(0.502), 30, 1);
  assert.ok(Math.abs(still.x - 0.5) < 0.002);
  assert.ok(read(hand(0.18), 60, 1).x > 0.83);
});

test("loss and malformed frames break a swipe and clear both gestures", () => {
  const read = createGestureFilter();
  let t = 0;
  for (const p of [null, [], hand(NaN), Array(21).fill({ x: 0, y: 0 }), hand(-0.3)]) {
    assert.equal(read(hand(0.3), (t += 20)).palm, true);
    const result = read(p, (t += 20));
    assert.equal(result.active, false);
    assert.equal(result.breakStroke, true);
    assert.equal(result.victory, false);
    assert.equal(result.palm, false);
    const fresh = read(hand(0.05), (t += 20));
    assert.equal(fresh.x, 1);
    assert.equal(fresh.breakStroke, true);
    assert.equal(read(hand(0.05), (t += 20)).breakStroke, false);
  }
  assert.equal(read(hand(), NaN).active, false);
  assert.equal(read(hand(), (t += 20), Infinity).active, false);
  assert.equal(read(hand(), (t += 500)).breakStroke, true);
  assert.equal(read(hand(), (t += 500)).breakStroke, true);
});

test("an aborted start never requests the vision model", async () => {
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(startTracking({}, { signal: ctrl.signal }), { name: "AbortError" });
});

test("a point, three fingers and a closed fist cannot trigger a two-finger jump", () => {
  for (const tips of [[12, 16, 20], [20], [16], [12], [8, 12, 16, 20]]) {
    const frame = createGestureFilter()(fold(hand(), ...tips), 0);
    assert.equal(frame.victory, false);
    assert.equal(frame.palm, false);
  }
});

test("a bad fingertip sample cannot draw a line across the playfield", () => {
  const read = createGestureFilter({ shortReach: true });
  const spike = hand();
  spike[8].x = 0.12;
  read(hand(), 0);
  const glitch = read(spike, 33);
  assert.equal(glitch.active, false);
  assert.equal(glitch.breakStroke, true);
  const recovered = read(hand(), 66);
  assert.equal(recovered.active, true);
  assert.equal(recovered.breakStroke, true);
  assert.equal(recovered.x, 0.5);
  const swipe = read(hand(0.18), 99);
  assert.equal(swipe.x, 1);
  assert.equal(swipe.breakStroke, false);
});

test("short reach index slicing stops on a fist, but the trainer can still sample it", () => {
  const read = createGestureFilter({ shortReach: true });
  const fist = fold(hand(), 8, 12, 16, 20);
  const point = fold(hand(), 12, 16, 20);
  assert.equal(read(point, 0).active, true);
  assert.equal(read(fist, 30).active, false);
  assert.equal(read(fist, 60).active, false);
  assert.equal(read(point, 90).breakStroke, true);
  assert.equal(createGestureFilter()(fist, 0).active, true);
  assert.equal(createGestureFilter({ tool: "palm", shortReach: true })(fist, 0).active, true);
});

test("settled index filters alternating camera noise but the first fast cut is immediate", () => {
  const read = createGestureFilter({ shortReach: true });
  let worst = 0;
  for (let i = 0; i < 40; i++) {
    const delta = i < 10 ? 0 : i % 2 ? 0.006 : -0.006;
    const sample = read(hand(0.5 + delta), i * 33);
    worst = Math.max(worst, Math.abs(sample.x - 0.5) * 1280);
  }
  assert.ok(worst < 2.8, "Cursor shifted " + worst + " pixels");
  assert.equal(read(hand(0.15), 40 * 33).x, 1);
  assert.equal(read(hand(0.85), 41 * 33).x, 0);
});

test("a short, slow movement accumulates despite the jitter filter", () => {
  const read = createGestureFilter({ shortReach: true });
  read(hand(), 0);
  let x = 0.5;
  for (let i = 1; i <= 60; i++) {
    const next = read(hand(0.5 - i * 0.001), i * 33).x;
    assert.ok(next >= x);
    x = next;
  }
  assert.ok(x > 0.58 && x < 0.6);
});

test("damps still-hand noise at low FPS and follows swipes and reversals in one frame", () => {
  for (const dt of [16, 33, 67, 100, 150]) {
    const read = createGestureFilter();
    read(hand(), 0);
    for (let i = 1; i <= 20; i++) {
      const { x } = read(hand(i % 2 ? 0.503 : 0.497), i * dt);
      assert.ok(Math.abs(x - 0.5) < 0.0017, `jitter at ${dt} ms`);
    }
    for (const [i, position] of [0.2, 0.8, 0.45].entries()) {
      const { x } = read(hand(position), (21 + i) * dt);
      assert.ok(Math.abs(x - (0.89 - position) / 0.78) < 1e-6, `swipe at ${dt} ms`);
    }
  }
});

test("while inference is busy only the newest frame is sampled on completion", async () => {
  const samples = [];
  let resume;
  const pending = new Promise((resolve) => {
    resume = resolve;
  });
  const offer = createFramePump(
    async (time) => {
      samples.push(time);
      if (!time) await pending;
    },
    () => 60,
    () => 72,
  );
  const first = offer(0);
  for (const time of [17, 34, 50, 67, 67, 40]) await offer(time);
  assert.deepEqual(samples, [0]);
  resume();
  await first;
  assert.deepEqual(samples, [0, 67]);
  await offer(84);
  assert.deepEqual(samples, [0, 67, 84]);
});

test("sampling keeps up at 60 Hz, caps faster sources and adapts to the fallback budget", async () => {
  for (const fps of [60, 30]) {
    const samples = [];
    const offer = createFramePump(
      (time) => samples.push(time),
      () => fps,
    );
    for (let i = 0; i < 120; i++) await offer((i * 1000) / 120);
    assert.equal(samples.length, fps);
    await offer(2500);
    assert.equal(samples.at(-1), 2500);
  }
});

test("stale samples are skipped after a stall and a new video frame resumes detection", async () => {
  const samples = [];
  const offer = createFramePump(
    (time) => samples.push(time),
    () => 60,
    () => 150,
  );
  const first = offer(0);
  offer(33);
  await first;
  await offer(Number.NaN);
  await offer(167);
  assert.deepEqual(samples, [0, 167]);
});
