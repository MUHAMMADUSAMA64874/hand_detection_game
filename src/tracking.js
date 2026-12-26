import { classifyPose } from "./pose-model.js";
import { handShape, predictPersonal } from "./hand-motion.js";
const clamp = (value) => Math.max(0, Math.min(1, value));
const noHand = Object.freeze({
  active: false,
  x: 0.5,
  y: 0.5,
  palm: false,
  victory: false,
  breakStroke: true,
});

// Suppress small oscillations while letting a real swipe through in the
// current frame. Use accumulated displacement so a slow drag still moves.
function smooth(previous, current, elapsed, noise, steady = 0) {
  if (!previous || elapsed > 165 || elapsed <= 0) return current;
  const dx = current.x - previous.x,
    dy = current.y - previous.y;
  const distance = Math.hypot(dx, dy);
  const dead = 0.0026 + noise * 0.35;
  const t = clamp((distance - dead) / (0.018 + 0.055 * steady + noise * 0.42));
  let blend = t * t * (3 - 2 * t);
  const rest = 1 - Math.exp(-Math.min(elapsed, 30) / (124 + 90 * steady));
  blend += rest * (1 - blend) * clamp((distance - 0.00065) / dead);
  return { x: previous.x + dx * blend, y: previous.y + dy * blend };
}

export function createGestureFilter({ tool = "index", profile = null, shortReach = false } = {}) {
  let moved,
    previous,
    aim,
    palm,
    lastRaw,
    badTip = false;
  function lost() {
    previous = aim = palm = lastRaw = undefined;
    badTip = false;
    return noHand;
  }
  return function read(points, time, aspect = 1) {
    if (
      !Number.isFinite(time) ||
      !Number.isFinite(aspect) ||
      aspect <= 0 ||
      points?.length !== 21 ||
      points.some((p) => !Number.isFinite(p?.x) || !Number.isFinite(p?.y))
    )
      return lost();
    const dist = (a, b) => Math.hypot((points[a].x - points[b].x) * aspect, points[a].y - points[b].y);
    const size = Math.max(dist(0, 9), dist(5, 17));
    if (size < 0.035) return lost();
    const mean = (k) => (points[0][k] * 2 + points[5][k] + points[9][k] + points[13][k] + points[17][k]) / 6;
    const px = 1 - mean("x"),
      py = mean("y");
    const tipX = 1 - points[8].x,
      tipY = points[8].y;
    if (px < -0.04 || px > 1.04 || py < -0.04 || py > 1.04) return lost();
    const elapsed = time - previous;
    let breakStroke = !lastRaw || elapsed > 165 || elapsed <= 0;
    const shape = handShape(points, aspect);
    // Let the trained model distinguish a palm from a curled or three-finger
    // pose. Short transitions are handled by steering's time-based grace period.
    const pose = predictPersonal(profile, shape, classifyPose(points, aspect));
    const sidePalm = tool === "palm";
    // An occluded or folded index often snaps back onto the wrist. Stop
    // the blade here so reacquisition can't cut across the board.
    if (shortReach && !sidePalm && shape[0] < 0.15) return lost();
    const origin = profile?.origin;
    const radiusX = sidePalm ? 0.27 : 0.32,
      radiusY = sidePalm ? 0.255 : 0.31;
    const centreX = origin?.[sidePalm ? 0 : 2] ?? 0.5;
    const centreY = origin?.[sidePalm ? 1 : 3] ?? (sidePalm ? 0.55 : 0.425);
    // Ignore isolated index glitches relative to a stable knuckle. A fast
    // whole-hand swipe translates both together and is never rate-limited.
    if (!sidePalm && !breakStroke) {
      const jump = Math.hypot((tipX - lastRaw.tx) * aspect, tipY - lastRaw.ty);
      const body = Math.hypot((px - lastRaw.x) * aspect, py - lastRaw.y);
      if (jump > Math.max(0.17, size * 0.86) && body < jump * 0.24 && !badTip) {
        badTip = true;
        return { ...noHand, palmX: px, palmY: py, tipX, tipY };
      }
      if (badTip) breakStroke = true;
    }
    badTip = false;
    const mx = sidePalm ? px : tipX,
      my = sidePalm ? py : tipY;
    const target =
      shortReach || sidePalm || profile
        ? { x: clamp(0.5 + (mx - centreX) / (2 * radiusX)), y: clamp(0.5 + (my - centreY) / (2 * radiusY)) }
        : { x: clamp((mx - 0.11) / 0.78), y: clamp((my - 0.085) / 0.78) };
    const noise = profile?.noise ?? 0.003;
    // A stationary fingertip is noisier than a palm. Keep extra damping
    // during a hold, releasing it immediately for a swipe and through turns.
    if (breakStroke || Math.hypot(target.x - aim.x, target.y - aim.y) > 0.036) moved = time;
    const steady = shortReach ? clamp((time - moved - 150) / 100) : 0;
    aim = smooth(breakStroke ? null : aim, target, elapsed, noise, steady);
    palm = smooth(breakStroke ? null : palm, { x: px, y: py }, elapsed, 0.002);
    previous = time;
    lastRaw = { x: px, y: py, tx: tipX, ty: tipY };
    return {
      active: true,
      ...aim,
      palmX: palm.x,
      palmY: palm.y,
      tipX,
      tipY,
      shape,
      palm: pose === "palm",
      victory: pose === "victory",
      breakStroke,
    };
  };
}

function aborted() {
  return new DOMException("Tracking cancelled", "AbortError");
}

// Keep one timestamp, never a queue of video buffers. When inference takes
// longer than a frame period, sample the current video immediately on return.
export function createFramePump(processFrame, fps, now = () => performance.now()) {
  let busy = false;
  let latest = -Infinity;
  let due = -Infinity;
  let freshUntil;
  return async function offer(time) {
    if (!Number.isFinite(time) || time <= latest || time < due - 2) return;
    // Allow about a third of a camera period for a busy worker to finish.
    // Beyond that, waiting for a fresh frame avoids tracing a stale swipe.
    freshUntil = time + Math.max(10, Math.min(40, (time - latest) * 0.32));
    latest = time;
    if (busy) return;
    busy = true;
    try {
      let sample;
      do {
        sample = latest;
        const period = 1000 / fps();
        due = Math.max(sample - 2, due) + period;
        await processFrame(sample);
      } while (latest > sample && now() <= freshUntil);
    } finally {
      busy = false;
    }
  };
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
    init: (base, assets) => send({ base, assets }, [], 60000),
    read: (frame, time) => send({ frame, time }, [frame], 5000),
    close() {
      settle(aborted());
      worker.terminate();
    },
  };
}

// The caller owns camera permission, playback and track cleanup. The model
// and worker are only fetched when the player opts into hand controls.
// frame.time is the video callback timestamp in the performance.now() clock.
export async function startTracking(video, { onFrame, onError, signal, assets, options }) {
  if (signal?.aborted) throw aborted();
  const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
  const read = createGestureFilter(options);
  const byVideo = typeof video.requestVideoFrameCallback === "function";
  let worker,
    engine,
    callback,
    stopped = false;
  let previousVideoTime = -1;
  let directFrames = typeof VideoFrame === "function";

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
    const local = await createEngine(base, false, assets);
    if (stopped) {
      local.close();
      throw aborted();
    }
    engine = local;
  }

  async function detect(time) {
    if (worker) {
      try {
        // Transfer the decoded frame directly where WebCodecs is available.
        // Some browser/codec pairs expose VideoFrame but reject video sources.
        let frame;
        if (directFrames) {
          try {
            frame = new VideoFrame(video);
          } catch {
            directFrames = false;
          }
        }
        frame ??= await createImageBitmap(video);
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

  const offer = createFramePump(
    async (time) => {
      if (stopped || document.hidden || video.readyState < 2 || !video.videoWidth) return;
      const aspect = video.videoWidth / video.videoHeight;
      try {
        const points = await detect(time);
        if (!stopped) onFrame({ ...read(points, time, aspect), time });
      } catch (error) {
        if (!stopped) {
          stop();
          onError(error);
        }
      }
    },
    () => (worker ? 60 : 30),
  );

  function tick(time) {
    if (stopped) return;
    schedule();
    // requestVideoFrameCallback already identifies new frames, including
    // browsers with coarsened currentTime. Only RAF needs deduplication.
    if (!byVideo) {
      if (video.currentTime === previousVideoTime) return;
      previousVideoTime = video.currentTime;
    }
    offer(time);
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
        await worker.init(base, assets);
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
