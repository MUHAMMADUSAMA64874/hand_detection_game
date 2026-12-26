import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

export async function createEngine(base, moduleWorker = false) {
  // MediaPipe's ES module loader only ships a SIMD build. Older browsers
  // can still use the ordinary loader and its non-SIMD binary on the page.
  if (moduleWorker && !(await FilesetResolver.isSimdSupported())) {
    throw new Error("Non-SIMD engine needs the main thread");
  }
  const files = await FilesetResolver.forVisionTasks(base + "wasm", moduleWorker);
  return HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: base + "models/hand_landmarker.task", delegate: "CPU" },
    runningMode: "VIDEO",
    numHands: 1,
    minHandDetectionConfidence: 0.52,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
}
