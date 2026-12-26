import test from "node:test";
import assert from "node:assert/strict";
import { faceSquare, hasPicture } from "../src/portrait.js";
import { createPath } from "../src/swipe-path.js";
import { createRound } from "../src/fruit.js";

const face = { originX: 260, originY: 100, width: 120, height: 140 };
test("Automatic portraits keep the complete square inside the source frame", () => {
  for (const [w, h, box] of [
    [640, 480, face],
    [380, 720, { ...face, originX: 20 }],
    [1920, 1080, { ...face, width: 380, height: 370, originX: 1420, originY: 620 }],
  ]) {
    const crop = faceSquare([box], w, h);
    assert.ok(crop.side >= Math.max(box.width, box.height));
    assert.ok(crop.x >= 0 && crop.x + crop.side <= w && crop.y >= 0 && crop.y + crop.side <= h);
  }
});
test("Ambiguous, small, off-screen and invalid faces keep the default character", () => {
  for (const frames of [
    [],
    [face, face],
    [{ ...face, width: 20 }],
    [{ ...face, originX: -50 }],
    [{ ...face, height: NaN }],
  ]) {
    assert.equal(faceSquare(frames, 640, 480), null);
  }
});
test("A whole back-and-forth cut can happen between two render frames", () => {
  const path = createPath();
  const round = createRound();
  round.resize(1200, 720);
  for (const [time, x] of [
    [0, 0.05],
    [8, 0.44],
    [14, 0.05],
  ])
    path.add({ active: true, x, y: 0.55 }, time);
  round.update(1 / 60, { hand: true, x: 0.05, y: 0.55, active: true, samples: path.samples });
  assert.equal(round.state().score, 10);
  path.consume();
  assert.equal(path.samples.length, 0);
});
test("A timing break, missing tip and buffer limit never join distant endpoints", () => {
  const path = createPath(6);
  path.add({ active: true, x: 0, y: 0 }, 0);
  path.consume();
  path.add({ active: true, x: 1, y: 1 }, 190);
  assert.equal(path.samples[0].active, false);
  path.add({ active: false }, 210);
  assert.equal(path.samples.at(-1).active, false);
  for (let i = 0; i < 66; i++) path.add({ active: true, x: i / 66, y: 0.5 }, 230 + i);
  assert.equal(path.samples[0].active, false);
  assert.ok(path.samples.length <= 6);
  path.reset();
  assert.deepEqual(path.samples, []);
});

test("The avatar guard rejects empty and flat textures", () => {
  const data = new Uint8ClampedArray(160 * 160 * 4);
  assert.equal(hasPicture(data), false);
  data.fill(255);
  assert.equal(hasPicture(data), false);
  data[0] = data[1] = data[2] = 80;
  assert.equal(hasPicture(data), true);
});

test("camera timing preserves a fast turn within a slow display frame", () => {
  const path = createPath();
  const game = createRound();
  game.resize(1000, 700);
  for (const [time, x] of [
    [500, 0.1],
    [502, 0.27],
    [548, 0.46],
  ]) {
    path.add({ active: true, x, y: 0.1 }, time);
  }
  game.update(0.05, { active: true, hand: true, x: 0.46, y: 0.1, samples: path.samples });
  const [a, b, c] = game.trail;
  assert.ok(Math.abs(b.at - a.at - 0.002) < 1e-8);
  assert.ok(Math.abs(c.at - b.at - 0.046) < 1e-8);
});

test("a reset or restarted video clock does not join reacquired positions", () => {
  for (const [time, breakStroke] of [
    [140, true],
    [90, false],
  ]) {
    const path = createPath();
    const game = createRound();
    game.resize(1000, 700);
    const from = { active: true, x: 0.1, y: 0.53 };
    const to = { active: true, x: 0.36, y: 0.53 };
    path.add(from, 100);
    game.update(0.01, { ...from, hand: true, samples: path.samples });
    path.consume();
    path.add({ ...to, breakStroke }, time);
    game.update(0.01, { ...to, hand: true, samples: path.samples });
    assert.equal(game.state().score, 0);
    assert.equal(game.trail.length, 1);
    path.consume();
    path.add(from, time + 17);
    game.update(0.017, { ...from, hand: true, samples: path.samples });
    assert.equal(game.state().score, 10);
  }
});
