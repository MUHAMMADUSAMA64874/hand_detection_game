import { FilesetResolver, FaceDetector } from "@mediapipe/tasks-vision";

export async function loadDetector(base, inWorker, assets) {
  if (inWorker && !(await FilesetResolver.isSimdSupported())) throw new Error("Use the main thread");
  const files = await FilesetResolver.forVisionTasks(base + "wasm", inWorker);
  if (assets?.wasm && files.wasmBinaryPath === base + assets.path) files.wasmBinaryPath = assets.wasm;
  const detector = await FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: base + "models/blaze_face_short_range.tflite", delegate: "CPU" },
    runningMode: "IMAGE",
    minDetectionConfidence: 0.63,
  });
  return {
    detect(frame) {
      return detector
        .detect(frame)
        .detections.filter((item) => item.boundingBox)
        .map(({ boundingBox, keypoints }) => ({
          ...boundingBox,
          points: keypoints.slice(0, 4).map(({ x, y }) => ({ x, y })),
        }));
    },
    close() {
      detector.close();
    },
  };
}
