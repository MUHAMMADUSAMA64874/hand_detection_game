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
    if (points?.length !== 21 || !Number.isFinite(time) || !Number.isFinite(aspect) || aspect <= 0) {
      return lost();
    }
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
    // A foreshortened little finger often disappears on a tilted palm.
    // Require the index and at least two other extended fingers.
    const extended = (tip) =>
      dist(tip, 0) > dist(tip - 2, 0) * 1.12 && dist(tip, tip - 3) > dist(tip - 2, tip - 3) * 1.34;
    const palm =
      gap >= 0.5 && extended(8) && Number(extended(12)) + Number(extended(16)) + Number(extended(20)) >= 2;
    const targetX = clamp((0.89 - points[8].x) / 0.78);
    const targetY = clamp((points[8].y - 0.085) / 0.78);
    const elapsed = time - previous;
    if (previous === undefined || elapsed > 160 || elapsed <= 0) {
      x = targetX;
      y = targetY;
    } else {
      // At rest, even slow cameras need a little damping. Ramp smoothly to
      // the measured tip on a swipe, including the first frame of a reversal.
      const distance = Math.hypot(targetX - x, targetY - y);
      const ramp = Math.max(0.014, Math.min(0.028, elapsed * 0.00065));
      const motion = clamp((distance - 0.004) / ramp);
      const follow = motion * motion * (3 - 2 * motion);
      const blend = 1 - (1 - follow) * Math.exp(-Math.min(elapsed, 42) / 78);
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
export async function startTracking(video, { onFrame, onError, signal, assets }) {
  if (signal?.aborted) throw aborted();
  const base = new URL(import.meta.env.BASE_URL, document.baseURI).href;
  const read = createGestureFilter();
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
