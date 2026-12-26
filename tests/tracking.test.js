import test from "node:test";
import assert from "node:assert/strict";
import { createGestureFilter, startTracking } from "../src/tracking.js";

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

test("mirrors the fingertip, reaches the corners and recognizes an open palm", () => {
  const read = createGestureFilter();
  assert.equal(read(hand(0.92), 10, 4 / 3).x, 0);
  const frame = read(hand(0.08), 340, 4 / 3);
  assert.equal(frame.x, 1);
  assert.equal(frame.active, true);
  assert.equal(frame.palm, true);
  assert.equal(frame.pinch, false);
});

test("pinch uses the size of the palm, compensates for aspect and requires a wider release", () => {
  for (const ratio of [0.75, 1, 4 / 3, 16 / 9]) {
    const read = createGestureFilter();
    const scale = Math.max(0.12 * ratio, Math.hypot(0.04 * ratio, 0.19)) / ratio;
    const pose = (gap, time) => read(hand(0.5, gap * scale), time, ratio);
    assert.equal(pose(0.4, 0).pinch, false);
    assert.equal(pose(0.18, 40).pinch, true);
    assert.equal(pose(0.4, 80).pinch, true);
    assert.equal(pose(0.4, 120).palm, false);
    assert.equal(pose(0.8, 160).pinch, false);
  }
});

test("filters small jitter but tracks a fast swipe without trailing behind", () => {
  const read = createGestureFilter();
  read(hand(), 0, 1);
  const still = read(hand(0.502), 30, 1);
  assert.ok(Math.abs(still.x - 0.5) < 0.002);
  assert.ok(read(hand(0.18), 60, 1).x > 0.83);
});

test("tracking loss resets the pointer, rejects malformed hands and prevents repeat pinches", () => {
  const read = createGestureFilter();
  assert.ok(read(hand(0.3, 0.01), 0, 1).pinch);
  assert.equal(read(null, 40, 1).active, false);
  assert.equal(read(hand(0.7, 0.01), 80, 1).pinch, false);
  assert.equal(read(hand(0.7), 120, 1).pinch, false);
  assert.ok(read(hand(0.4, 0.01), 160, 1).pinch);
  for (const p of [[], hand(NaN), Array(21).fill({ x: 0, y: 0 })]) {
    const result = read(p, 200, 1);
    assert.equal(result.active, false);
    assert.equal(result.pinch, false);
    assert.equal(result.palm, false);
  }
  assert.equal(read(hand(0.05), 240, 1).x, 1);
});

test("an aborted start never requests the vision model", async () => {
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(startTracking({}, { signal: ctrl.signal }), { name: "AbortError" });
});
