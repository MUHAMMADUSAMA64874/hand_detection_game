import { pilotStyle } from "./pilot.js";

// Work in source pixels so that a portrait camera and a landscape webcam
// both produce a square, undistorted headshot. Avoid choosing a bystander.
export function faceSquare(boxes, w, h) {
  if (boxes.length !== 1 || !(w > 0 && h > 0)) return null;
  const { originX: x, originY: y, width, height } = boxes[0];
  if (![x, y, width, height].every(Number.isFinite) || Math.min(width, height) < Math.min(w, h) * 0.13)
    return null;
  const cx = x + width / 2,
    cy = y + height * 0.45;
  if (cx < w * 0.16 || cx > w * 0.84 || cy < h * 0.12 || cy > h * 0.88) return null;
  const side = Math.min(w, h, Math.max(width, height) * 1.34);
  return {
    x: Math.min(w - side, Math.max(0, cx - side / 2)),
    y: Math.min(h - side, Math.max(0, cy - side / 2)),
    side,
  };
}

function crop(image, box, points = []) {
  const avatar = document.createElement("canvas");
  avatar.width = avatar.height = 160;
  const ctx = avatar.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.setTransform(-1, 0, 0, 1, 160, 0);
  ctx.drawImage(image, box.x, box.y, box.side, box.side, 0, 0, 160, 160);
  // Flush before releasing the camera frame. A lost canvas can otherwise
  // produce a transparent or uniform texture despite a valid detection.
  const pixels = ctx.getImageData(0, 0, 160, 160).data;
  avatar.width = avatar.height = 0;
  if (!hasPicture(pixels)) return null;
  const mirrored = points.map(({ x, y }) => ({
    x: 1 - (x * image.width - box.x) / box.side,
    y: (y * image.height - box.y) / box.side,
  }));
  return pilotStyle(pixels, mirrored);
}

export function hasPicture(pixels) {
  let low = 255,
    high = 0;
  for (let i = 0; i < pixels.length; i += 16) {
    if (pixels[i + 3] < 200) continue;
    const value = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
    low = Math.min(value, low);
    high = Math.max(value, high);
    if (high - low > 12) return true;
  }
  return false;
}

function cancelled() {
  return new DOMException("Portrait capture cancelled", "AbortError");
}

// Use a short-lived worker during calibration only. The main thread keeps the
// precise image that was inspected, so movement can't shift the resulting crop.
function detectorWorker(base, signal, assets) {
  const worker = new Worker(new URL("./portrait-worker.js", import.meta.url), { type: "module" });
  let rejectPending;
  const close = () => {
    worker.terminate();
    rejectPending?.(cancelled());
    signal.removeEventListener("abort", close);
  };
  signal.addEventListener("abort", close, { once: true });
  function send(message, transfer = []) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        message.frame?.close();
        reject(cancelled());
        return;
      }
      rejectPending = reject;
      worker.onerror = (event) => {
        event.preventDefault();
        reject(new Error("Worker unavailable"));
      };
      worker.onmessage = ({ data }) => {
        rejectPending = undefined;
        if (data.failed) reject(new Error("Detector unavailable"));
        else resolve(data.boxes);
      };
      worker.postMessage(message, transfer);
    });
  }
  return {
    close,
    start: () => send({ base, assets }),
    async detect(canvas) {
      const snapshot = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      const frame = await createImageBitmap(snapshot);
      return send({ frame }, [frame]);
    },
  };
}

async function createDetector(base, signal, assets) {
  if (
    typeof Worker === "function" &&
    typeof OffscreenCanvas === "function" &&
    typeof createImageBitmap === "function"
  ) {
    let thread;
    try {
      thread = detectorWorker(base, signal, assets);
      await thread.start();
      return thread;
    } catch {
      thread?.close();
    }
  }
  if (signal.aborted) throw cancelled();
  const { loadDetector } = await import("./face-engine.js");
  if (signal.aborted) throw cancelled();
  return loadDetector(base, false, assets);
}

export async function gameFace(video, signal, notify, assets) {
  const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
  const captured = document.createElement("canvas");
  const ctx = captured.getContext("2d", { willReadFrequently: true });
  const detector = await createDetector(base, signal, assets);
  try {
    for (let n = 0; n < 16 && !signal.aborted; n++) {
      const width = video.videoWidth,
        height = video.videoHeight;
      if (!width || !height || video.readyState < 2) break;
      captured.width = width;
      captured.height = height;
      ctx.drawImage(video, 0, 0, width, height);
      const boxes = await detector.detect(captured);
      if (signal.aborted) return;
      const box = faceSquare(boxes, width, height);
      const style = box && crop(captured, box, boxes[0].points);
      if (style) return style;
      notify(
        boxes.length > 1 ? "Only one person in frame, please." : "Look at the camera to make your cartoon.",
      );
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
  } finally {
    detector.close();
    captured.width = captured.height = 0;
  }
}
