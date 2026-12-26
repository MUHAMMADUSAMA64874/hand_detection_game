import test from "node:test";
import assert from "node:assert/strict";
import { classifyPose, poseFeatures } from "../src/pose-model.js";

// Bits represent index, middle, ring and little finger. Thumb deliberately
// rests close to the index fingertip to reproduce the old palm rejection.
function hand(mask, spread = 0) {
  const p = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.75 }));
  for (let f = 0; f < 4; f++) {
    const extended = mask & (1 << f);
    for (let j = 0; j < 4; j++) {
      p[5 + 4 * f + j] = {
        x: 0.6 - f * 0.064 + (extended ? (1.5 - f) * j * spread : 0),
        y: extended ? 0.54 - j * 0.074 : [0.54, 0.47, 0.53, 0.56][j],
      };
    }
  }
  p[4] = { x: p[8].x + 0.03, y: p[8].y + 0.02 };
  return p;
}
test("Exhaustive extension patterns distinguish a victory gesture from a point, three fingers or a fist", () => {
  for (let mask = 0; mask < 16; mask++) {
    const expected = mask === 3 ? "victory" : mask === 15 ? "palm" : "other";
    for (const spread of [0, 0.015]) {
      const p = hand(mask, spread);
      assert.equal(classifyPose(p, 4 / 3), expected, "mask " + mask);
      p[4] = { x: 0.88, y: 0.55 };
      assert.equal(classifyPose(p, 4 / 3), expected, "extended thumb for mask " + mask);
    }
  }
});

test("Rotation, reflection, camera aspect and scale preserve the pose", () => {
  for (const mask of [0, 1, 3, 7, 15]) {
    const p = hand(mask, 0.012);
    const features = poseFeatures(p);
    for (const aspect of [0.5625, 1, 4 / 3, 16 / 9])
      for (const side of [-1, 1])
        for (const r of [-1.15, 0.035, 1.8]) {
          const transformed = p.map(({ x, y }) => ({
            x: 0.5 + (side * 0.63 * ((x - 0.5) * Math.cos(r) - (y - 0.5) * Math.sin(r))) / aspect,
            y: 0.5 + 0.63 * ((x - 0.5) * Math.sin(r) + (y - 0.5) * Math.cos(r)),
          }));
          assert.equal(classifyPose(transformed, aspect), classifyPose(p));
          poseFeatures(transformed, aspect).forEach((v, i) => assert.ok(Math.abs(v - features[i]) < 1e-9));
        }
  }
});

test("Missing, degenerate or implausible landmarks cannot issue a game action", () => {
  const collapsed = hand(3),
    spike = hand(15),
    invalid = hand(15);
  collapsed[19] = collapsed[20] = collapsed[18];
  spike[16].x = 32;
  invalid[9].x = NaN;
  for (const p of [[], null, collapsed, spike, invalid, Array(21).fill({ x: 0.5, y: 0.5 })]) {
    assert.equal(classifyPose(p), "other");
  }
  for (const aspect of [0, NaN, Infinity, -1]) assert.equal(classifyPose(hand(3), aspect), "other");
});
