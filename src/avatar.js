import { Camera, ImagePlus, CameraOff, createElement } from "lucide";
import { createCameraSession } from "./camera-session.js";
import "./avatar.css";

const limit = (value, min, max) => Math.max(min, Math.min(value, max));

export function mountEditor(root, { onSave, onCancel }) {
  root.innerHTML = `
    <div class="editor stack">
      <div class="editor-preview">
        <svg viewBox="0 0 160 160" aria-hidden="true" class="editor-mascot">
          <path d="M0 146 73 78 10 0H0M72 0l9 71L126 0m34 27L96 74l64 3m0 26L99 92l55 68h6M53 160l25-58-53 58" fill="#fff" opacity=".21"/>
          <g stroke="#092951" stroke-width="5" stroke-linejoin="round">
            <path fill="#ff832a" d="M39 165v-26l16-13h50l16 13v26"/>
            <path fill="#ef344c" d="M48 118h65l12 18-45 8-38-9-18 13-11-20 34-5Z"/>
            <rect x="27" y="28" width="106" height="99" rx="25" fill="#ff8925"/>
            <path d="M46 33h27v27m41-27H87v27" fill="none" stroke="#ffe782" stroke-width="7"/>
            <rect x="36" y="52" width="88" height="59" rx="16" fill="#153559"/>
            <path d="M61 73v18m38-18v18" stroke="#53fff5" stroke-width="10" stroke-linecap="round"/>
          </g>
          <path d="m27 8 4 9 10 3-10 4-4 9-4-9-9-4 9-3zm105 10 3 7 9 4-9 2-3 8-3-8-8-2 8-4z" fill="#ffec76"/>
        </svg>
        <video hidden muted playsinline aria-label="Selfie preview"></video>
        <canvas hidden tabindex="0" role="img" aria-label="Photo crop. Drag or use arrow keys to reposition." width="320" height="320"></canvas>
      </div>
      <p class="fine editor-status" role="status">Choose a photo or selfie to make a cartoon.</p>
      <label class="editor-zoom" hidden>Zoom <input type="range" min="1" max="4" step="0.01" value="1"></label>
      <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden aria-label="Local photo">
      <div class="editor-sources">
        <button type="button" class="secondary" data-source="file">Choose photo</button>
        <button type="button" class="secondary" data-source="camera"></button>
      </div>
      <button type="button" class="yellow editor-action" hidden></button>
      <p class="fine editor-note">Only the cartoon settings are saved here.</p>
      <button type="button" class="link editor-cancel">Cancel</button>
    </div>`;

  const editor = root.firstElementChild;
  const find = (selector) => editor.querySelector(selector);
  const preview = find("canvas");
  const video = find("video");
  const file = find('[type="file"]');
  const zoom = find('[type="range"]');
  const pick = find('[data-source="file"]');
  const camera = find('[data-source="camera"]');
  const action = find(".editor-action");
  const status = find(".editor-status");
  const session = createCameraSession(video, (c) => navigator.mediaDevices.getUserMedia(c));
  const listeners = new AbortController();
  const listen = (target, event, fn) => target.addEventListener(event, fn, { signal: listeners.signal });
  const initial = status.textContent;
  const hint = "Center your face in the square, with eyes just above the middle.";
  let mode, source, centerX, centerY, drag, pendingURL;
  let generation = 0;
  let closed = false;

  function icon(shape) {
    const svg = createElement(shape);
    svg.setAttribute("aria-hidden", "true");
    return svg;
  }
  pick.prepend(icon(ImagePlus));

  function show(next, message, error = false) {
    mode = next;
    const capturing = mode === "live" || mode === "request";
    camera.replaceChildren(icon(capturing ? CameraOff : Camera), capturing ? "Stop camera" : "Use camera");
    video.hidden = mode !== "live";
    preview.hidden = mode !== "crop";
    find(".editor-mascot").toggleAttribute("hidden", !video.hidden || !preview.hidden);
    zoom.parentElement.hidden = preview.hidden;
    action.hidden = video.hidden && preview.hidden;
    action.textContent = mode === "live" ? "Take selfie" : "Save avatar";
    status.textContent = message;
    status.classList.toggle("editor-error", error);
  }

  function stop() {
    generation++;
    drag = null;
    session.stop();
    if (pendingURL) URL.revokeObjectURL(pendingURL);
    pendingURL = null;
  }

  function restore(error) {
    stop();
    show(source ? "crop" : "empty", error || (source ? hint : initial), Boolean(error));
  }

  function cropSize() {
    return Math.min(source.width, source.height) / Number(zoom.value);
  }

  function draw(target = preview) {
    const side = cropSize();
    const half = side / 2;
    centerX = limit(centerX, half, source.width - half);
    centerY = limit(centerY, half, source.height - half);
    const ctx = target.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, centerX - half, centerY - half, side, side, 0, 0, target.width, target.height);
  }

  function load(frame, width, height, mirror = false) {
    if (!width || !height) throw new Error("Empty photo");
    const factor = Math.min(1, 2048 / Math.max(width, height));
    const buffer = document.createElement("canvas");
    buffer.width = Math.max(1, Math.round(width * factor));
    buffer.height = Math.max(1, Math.round(height * factor));
    const ctx = buffer.getContext("2d");
    ctx.fillStyle = "#93e7ff";
    ctx.fillRect(0, 0, buffer.width, buffer.height);
    if (mirror) ctx.setTransform(-1, 0, 0, 1, buffer.width, 0);
    ctx.drawImage(frame, 0, 0, buffer.width, buffer.height);
    stop();
    source = buffer;
    centerX = source.width / 2;
    centerY = source.height / 2;
    zoom.value = "1";
    show("crop", hint);
    draw();
  }

  listen(pick, "click", () => {
    restore();
    file.click();
  });
  listen(file, "change", async () => {
    const photo = file.files[0];
    file.value = "";
    if (!photo) return;
    stop();
    const id = generation;
    if (!/^image\/(jpeg|png|webp|avif)$/i.test(photo.type)) {
      restore("Try a JPG, PNG, WebP or AVIF photo.");
      return;
    }
    show("loading", "Opening photo…");
    try {
      const image = new Image();
      pendingURL = URL.createObjectURL(photo);
      image.src = pendingURL;
      await image.decode();
      if (id === generation) load(image, image.naturalWidth, image.naturalHeight);
    } catch {
      if (id === generation) restore("Couldn’t read this photo. Try another one.");
    }
  });

  listen(camera, "click", async () => {
    if (mode === "request" || mode === "live") return restore();
    if (!navigator.mediaDevices?.getUserMedia) {
      restore("Camera unavailable. Choose a photo instead.");
      return;
    }
    stop();
    const id = generation;
    show("request", "Allow camera access to take a selfie.");
    try {
      if (!(await session.start(640, 480)) || generation !== id) return;
      const track = video.srcObject.getVideoTracks()[0];
      if (!track || track.readyState === "ended") throw new Error("No camera");
      listen(track, "ended", () => {
        if (id === generation) restore("Camera disconnected. Choose a photo or try again.");
      });
      show("live", "Center your face in the square.");
    } catch (error) {
      if (id === generation)
        restore(
          error.name === "NotAllowedError"
            ? "Camera blocked. Choose a photo instead."
            : "Couldn’t start the camera. Try a photo instead.",
        );
    }
  });

  listen(preview, "pointerdown", (e) => {
    if (drag || e.button !== 0) return;
    preview.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  listen(preview, "pointermove", (e) => {
    if (drag?.id !== e.pointerId) return;
    const scale = cropSize() / preview.getBoundingClientRect().width;
    centerX -= (e.clientX - drag.x) * scale;
    centerY -= (e.clientY - drag.y) * scale;
    drag.x = e.clientX;
    drag.y = e.clientY;
    draw();
  });
  listen(preview, "lostpointercapture", (e) => {
    if (drag?.id === e.pointerId) drag = null;
  });
  listen(preview, "keydown", (e) => {
    const move = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (!move) return;
    e.preventDefault();
    const step = cropSize() / 25;
    centerX -= step * move[0];
    centerY -= step * move[1];
    draw();
  });
  listen(zoom, "input", () => draw());

  function cleanup() {
    if (closed) return;
    closed = true;
    listeners.abort();
    stop();
    source = null;
    preview.width = preview.height = 0;
    editor.remove();
  }

  listen(action, "click", () => {
    if (mode === "live") {
      try {
        load(video, video.videoWidth, video.videoHeight, true);
      } catch {
        restore("Couldn’t capture a frame. Try a photo instead.");
      }
    } else if (mode === "crop") {
      const output = document.createElement("canvas");
      output.width = output.height = 160;
      draw(output);
      cleanup();
      onSave(output);
    }
  });
  listen(find(".editor-cancel"), "click", () => {
    cleanup();
    onCancel();
  });
  const modal = root.closest("dialog");
  if (modal) listen(modal, "close", cleanup);
  // A native photo picker can hide the tab without ending the edit.
  listen(document, "visibilitychange", () => {
    if (document.hidden && (mode === "live" || mode === "request")) restore();
  });
  listen(window, "pagehide", cleanup);
  show("empty", initial);
  return cleanup;
}
