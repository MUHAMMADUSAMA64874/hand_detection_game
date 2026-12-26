import { loadDetector } from "./face-engine.js";

let detector;
self.onmessage = async ({ data: { base, assets, frame } }) => {
  try {
    if (base) {
      detector = await loadDetector(base, true, assets);
      self.postMessage({ ready: true });
    } else {
      self.postMessage({ boxes: detector.detect(frame) });
    }
  } catch {
    self.postMessage({ failed: true });
  } finally {
    frame?.close();
  }
};
