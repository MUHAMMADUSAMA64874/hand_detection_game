import { newRun } from "./sky-world.js";
import { makeSky, flatView } from "./sky-paint.js";

export async function createGame({ canvas, avatar = null, sound }) {
  const state = newRun(sound),
    sky = makeSky();
  // Avoid downloading Three.js on 2D-only devices.
  const options = { antialias: true, alpha: false, powerPreference: "high-performance" };
  let gl;
  try {
    gl = canvas.getContext("webgl2", options);
  } catch {
    /* Canvas 2D is available separately. */
  }
  const view = gl
    ? (await import("./sky-renderer.js")).worldView(canvas, sky, avatar, state, gl, options)
    : flatView(canvas, sky, avatar);
  // Keep GPU memory bounded on large/HiDPI displays. Narrow phones still show
  // the island after the next gap, including its landing surface.
  const frame = {};
  let disposed = false;
  return {
    getState: state.getState,
    update(dt, input) {
      if (!disposed) state.step(dt, input);
    },
    render() {
      if (disposed) return;
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75, Math.sqrt(2100000 / (w * h)));
      frame.w = Math.round(w * dpr);
      frame.h = Math.round(h * dpr);
      frame.height = Math.max(h < 430 ? 11 : 9.65, (9.75 * h) / w);
      frame.width = (frame.height * w) / h;
      frame.cx = state.cx + state.shake * Math.sin(state.elapsed * 55);
      frame.cy = state.cy + frame.height * 0.113 + state.shake * Math.cos(state.elapsed * 77);
      view.render(state, frame);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      view.dispose();
      sky.width = sky.height = 1;
    },
  };
}
