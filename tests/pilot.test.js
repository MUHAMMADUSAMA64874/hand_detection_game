import test from "node:test";
import assert from "node:assert/strict";
import { pilotStyle, saveStyle, loadStyle, validateStyle } from "../src/pilot.js";
const portrait = (luma) => {
  const pixels = new Uint8ClampedArray(160 * 160 * 4);
  pixels.fill(luma);
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  return pixels;
};
test("The cartoon uses the crop and saves a bounded palette instead of samples", () => {
  const plain = portrait(158);
  const before = pilotStyle(plain);
  for (let i = 160 * 4 * 108; i < plain.length; i += 4) plain.fill(33, i, i + 3);
  const after = pilotStyle(plain);
  assert.equal(before.beard, 0);
  assert.equal(after.beard, 2);
  assert.notEqual(before.tone, pilotStyle(portrait(230)).tone);
  assert.ok(Object.values(after).every((x) => Number.isInteger(x) && x <= 6));
  assert.equal(validateStyle(after), after);
  for (const invalid of [
    null,
    {},
    { ...after, raw: "photo" },
    { ...after, tone: -1 },
    { ...after, color: 7 },
    { ...after, cut: 1.5 },
  ]) {
    assert.equal(validateStyle(invalid), null);
  }
});
test("Only finite, clipped style choices can leave the sampling step", () => {
  const pixels = portrait(5);
  for (const pts of [[], Array(4).fill({ x: 2, y: 0 }), Array(4).fill({ x: NaN, y: 0 })]) {
    const style = pilotStyle(pixels, pts);
    assert.ok(validateStyle(style));
  }
  assert.throws(() => pilotStyle(new Uint8Array(5)), RangeError);
});
test("A blocked storage API never prevents a player from using the current tab", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new Error("Blocked");
    },
  });
  try {
    assert.equal(loadStyle(), null);
    assert.equal(saveStyle(pilotStyle(portrait(80))), false);
    assert.equal(saveStyle(null), false);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  }
});
