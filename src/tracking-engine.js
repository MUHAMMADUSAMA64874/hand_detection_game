import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

export async function createEngine(base, moduleWorker = false, assets) {
  // MediaPipe's ES module loader only ships a SIMD build. Older browsers
  // can still use the ordinary loader and its non-SIMD binary on the page.
  if (moduleWorker && !(await FilesetResolver.isSimdSupported())) {
    throw new Error("Non-SIMD engine needs the main thread");
  }
  const files = await FilesetResolver.forVisionTasks(base + "wasm", moduleWorker);
  if (assets?.wasm && files.wasmBinaryPath === base + assets.path) files.wasmBinaryPath = assets.wasm;
  return HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: assets?.model || base + "models/hand_landmarker.task", delegate: "CPU" },
    runningMode: "VIDEO",
    numHands: 1,
    // A fast lateral swipe reduces overlap between successive palm boxes.
    // Keep reacquisition possible while the palm is partly motion blurred.
    minHandDetectionConfidence: 0.46,
    minHandPresenceConfidence: 0.45,
    minTrackingConfidence: 0.4,
  });
}
