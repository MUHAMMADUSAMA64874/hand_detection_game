import { FilesetResolver, FaceDetector } from "@mediapipe/tasks-vision";

export async function loadDetector(base, inWorker) {
  if (inWorker && !(await FilesetResolver.isSimdSupported())) throw new Error("Use the main thread");
  const files = await FilesetResolver.forVisionTasks(base + "wasm", inWorker);
  const detector = await FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: base + "models/blaze_face_short_range.tflite", delegate: "CPU" },
    runningMode: "IMAGE",
    minDetectionConfidence: 0.63,
  });
  return {
    detect(frame) {
      return detector
        .detect(frame)
        .detections.map((item) => item.boundingBox)
        .filter(Boolean);
    },
    close() {
      detector.close();
    },
  };
}
