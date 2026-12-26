import test from "node:test";
import assert from "node:assert/strict";
import { createCameraSession } from "../src/camera-session.js";

function fakeStream() {
  const stops = [0, 0];
  const tracks = stops.map((_, index) => ({ stop() { stops[index]++; } }));
  return { getTracks: () => tracks, stops };
}

test("start requests video only and stop releases every track once", async () => {
  const stream = fakeStream();
  const video = { play: async () => {} };
  const camera = createCameraSession(video, async (constraints) => {
    assert.equal(constraints.audio, false);
    assert.equal(constraints.video.width.ideal, 640);
    return stream;
  });
  assert.equal(await camera.start(640, 480), true);
  assert.equal(video.srcObject, stream);
  camera.stop();
  camera.stop();
  assert.deepEqual(stream.stops, [1, 1]);
  assert.equal(video.srcObject, null);
});

test("a play rejection releases the stream before reporting the failure", async () => {
  const stream = fakeStream();
  const video = { play: async () => { throw new Error("play failed"); } };
  const camera = createCameraSession(video, async () => stream);
  await assert.rejects(camera.start(640, 480), /play failed/);
  assert.deepEqual(stream.stops, [1, 1]);
  assert.equal(video.srcObject, null);
});

test("late permission after cancellation cannot replace a newer stream", async () => {
  const stale = fakeStream();
  const active = fakeStream();
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const video = { play: async () => {} };
  const requests = [pending, active];
  const camera = createCameraSession(video, () => requests.shift());
  const first = camera.start(640, 480);
  camera.stop();
  assert.equal(await camera.start(640, 480), true);
  resolve(stale);
  assert.equal(await first, false);
  assert.deepEqual(stale.stops, [1, 1]);
  assert.deepEqual(active.stops, [0, 0]);
  assert.equal(video.srcObject, active);
  camera.stop();
});

test("cancelling during video.play prevents the round from starting", async () => {
  const stream = fakeStream();
  let resume;
  const video = { play: () => new Promise(resolve => { resume = resolve; }) };
  const camera = createCameraSession(video, async () => stream);
  const started = camera.start(640, 480);
  await Promise.resolve();
  camera.stop();
  resume();
  assert.equal(await started, false);
  assert.deepEqual(stream.stops, [1, 1]);
});

test("a denial allows a later user-initiated retry", async () => {
  const video = { play: async () => {} };
  let denied = true;
  const camera = createCameraSession(video, async () => {
    if (denied) throw new Error("permission denied");
    return fakeStream();
  });
  await assert.rejects(camera.start(640, 480), /permission denied/);
  denied = false;
  assert.equal(await camera.start(640, 480), true);
  camera.stop();
});
