import { createEngine } from "./tracking-engine.js";

let engine;
self.onmessage = async ({ data: { base, assets, frame, time } }) => {
  try {
    if (base) {
      engine = await createEngine(base, true, assets);
      self.postMessage({ ready: true });
    } else {
      const hand = engine.detectForVideo(frame, time).landmarks[0];
      self.postMessage({ hand });
    }
  } catch (error) {
    self.postMessage({ error: error.message || "Hand detection failed" });
  } finally {
    frame?.close();
  }
};
