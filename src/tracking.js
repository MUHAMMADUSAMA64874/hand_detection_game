const clamp = (value) => Math.max(0, Math.min(1, value));
const noHand = Object.freeze({ active: false, x: 0.5, y: 0.5, palm: false, pinch: false });

// Coordinates use the displayed (mirrored) camera orientation. Leave reach
// margins so the player can hit the screen edges without losing the hand.
export function createGestureFilter() {
  let x,
    y,
    previous,
    pinched = false,
    waitForRelease = false;

  function lost() {
    previous = undefined;
    if (pinched) waitForRelease = true;
    pinched = false;
    return noHand;
  }

  return function read(points, time, aspect = 1) {
    if (points?.length !== 21 || !Number.isFinite(aspect) || aspect <= 0) return lost();
    for (const point of points) {
      if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return lost();
    }
    const dist = (a, b) => Math.hypot((points[a].x - points[b].x) * aspect, points[a].y - points[b].y);
    const size = Math.max(dist(0, 9), dist(5, 17));
    if (size < 0.035) return lost();

    const gap = dist(4, 8) / size;
    // Separate entry/release thresholds prevent a held pinch from generating
    // extra jumps due to landmark jitter or a brief tracking dropout.
    if (gap >= 0.5) waitForRelease = false;
    pinched = !waitForRelease && gap < (pinched ? 0.5 : 0.31);
    const palm =
      gap >= 0.5 &&
      [8, 12, 16, 20].every(
        (i) => dist(i, 0) > dist(i - 2, 0) * 1.12 && dist(i, i - 3) > dist(i - 2, i - 3) * 1.34,
      );
    const targetX = clamp((0.89 - points[8].x) / 0.78);
    const targetY = clamp((points[8].y - 0.085) / 0.78);
    const elapsed = time - previous;
    if (previous === undefined || elapsed > 160 || elapsed <= 0) {
      x = targetX;
      y = targetY;
    } else {
      // Low-pass filter slow hand tremor and follow deliberate swipes closely.
      const speed = (Math.hypot(targetX - x, targetY - y) * 1000) / elapsed;
      const tau = 50 / (1 + Math.min(5, speed * 2.4));
      const blend = 1 - Math.exp(-elapsed / tau);
      x += (targetX - x) * blend;
      y += (targetY - y) * blend;
    }
    previous = time;
    return { active: true, x, y, pinch: pinched, palm };
  };
}

function aborted() {
  return new DOMException("Tracking cancelled", "AbortError");
}

// One in-flight frame, no queue. Disposing also releases a pending request.
function makeWorker() {
  const worker = new Worker(new URL("./tracking-worker.js", import.meta.url), { type: "module" });
  let pending;
  function settle(error, hand) {
    if (!pending) return;
    clearTimeout(pending.timeout);
    const { resolve, reject } = pending;
    pending = null;
    if (error) reject(error);
    else resolve(hand);
  }
  worker.onmessage = ({ data }) => settle(data.error ? new Error(data.error) : null, data.hand);
  worker.onerror = (event) => {
    event.preventDefault();
    settle(new Error(event.message || "Tracking worker failed"));
  };
  worker.onmessageerror = () => settle(new Error("Unable to transfer camera frame"));
  function send(message, transfer, timeout) {
    return new Promise((resolve, reject) => {
      pending = {
        resolve,
        reject,
        timeout: setTimeout(() => settle(new Error("Tracking worker timed out")), timeout),
      };
      try {
        worker.postMessage(message, transfer);
      } catch (error) {
        message.frame?.close();
        settle(error);
      }
    });
  }
  return {
    init: (base) => send({ base }, [], 45000),
    read: (frame, time) => send({ frame, time }, [frame], 5000),
    close() {
      settle(aborted());
      worker.terminate();
    },
  };
}

// The caller owns camera permission, playback and track cleanup. The model
// and worker are only fetched when the player opts into hand controls.
export async function startTracking(video, { onFrame, onError, signal }) {
  if (signal?.aborted) throw aborted();
  const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
  const read = createGestureFilter();
  const byVideo = typeof video.requestVideoFrameCallback === "function";
  let worker,
    engine,
    callback,
    stopped = false,
    busy = false;
  let previousTime = -Infinity,
    previousVideoTime = -1;

  function stop() {
    if (stopped) return;
    stopped = true;
    signal?.removeEventListener("abort", stop);
    if (byVideo) video.cancelVideoFrameCallback(callback);
    else cancelAnimationFrame(callback);
    worker?.close();
    engine?.close();
  }

  async function fallback() {
    worker?.close();
    worker = null;
    const { createEngine } = await import("./tracking-engine.js");
    if (stopped) throw aborted();
    const local = await createEngine(base);
    if (stopped) {
      local.close();
      throw aborted();
    }
    engine = local;
  }

  async function detect(time) {
    if (worker) {
      try {
        const frame = await createImageBitmap(video);
        if (stopped) {
          frame.close();
          return;
        }
        return await worker.read(frame, time);
      } catch (error) {
        if (stopped) throw error;
        await fallback();
        return;
      }
    }
    return engine.detectForVideo(video, time).landmarks[0];
  }

  function schedule() {
    callback = byVideo ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
  }

  async function tick(time) {
    if (stopped) return;
    schedule();
    // Inference has its own budget. Render and physics stay independent.
    const interval = worker ? 1000 / 30 : 1000 / 20;
    if (
      busy ||
      document.hidden ||
      video.readyState < 2 ||
      !video.videoWidth ||
      video.currentTime === previousVideoTime ||
      time - previousTime < interval - 2
    )
      return;
    previousVideoTime = video.currentTime;
    previousTime = time;
    busy = true;
    try {
      const points = await detect(time);
      if (!stopped) onFrame(read(points, time, video.videoWidth / video.videoHeight));
    } catch (error) {
      if (!stopped) {
        stop();
        onError(error);
      }
    } finally {
      busy = false;
    }
  }

  signal?.addEventListener("abort", stop, { once: true });
  try {
    if (
      typeof Worker !== "undefined" &&
      typeof OffscreenCanvas !== "undefined" &&
      typeof createImageBitmap === "function"
    ) {
      try {
        worker = makeWorker();
        await worker.init(base);
      } catch (error) {
        if (stopped) throw error;
        await fallback();
      }
    } else {
      await fallback();
    }
    if (stopped) throw aborted();
    schedule();
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}
