import { $ } from "./ui.js";

export function controls({ isPlaying, isSky, useHand, pause }) {
  const keys = new Set(),
    held = new Map();
  const input = { x: 0.5, y: 0.5, active: false, axis: 0, jump: false };
  let pinched = false,
    seen = 0;
  function reset() {
    keys.clear();
    held.clear();
    input.active = input.jump = pinched = false;
    input.axis = 0;
    seen = performance.now();
  }
  function point(e) {
    if (useHand() || !isPlaying() || !e.isPrimary) return;
    if (e.pointerType === "touch" && isSky()) return;
    input.active = true;
    input.x = e.clientX / innerWidth;
    input.y = e.clientY / innerHeight;
  }
  const surface = $("#surface");
  surface.onpointermove = point;
  surface.onpointerdown = (e) => {
    point(e);
    if (isPlaying() && isSky() && !useHand()) input.jump = true;
  };
  surface.onpointerup = (e) => {
    if (!useHand() && e.pointerType !== "mouse") input.active = false;
  };
  surface.onpointerleave = surface.onpointercancel = () => {
    if (!useHand()) input.active = false;
  };

  for (const button of document.querySelectorAll("#steer button")) {
    button.onpointerdown = (e) => {
      if (!isPlaying()) return;
      button.setPointerCapture(e.pointerId);
      input.active = false;
      if (button.dataset.axis) held.set(e.pointerId, Number(button.dataset.axis));
      else input.jump = true;
    };
    button.onlostpointercapture =
      button.onpointercancel =
      button.onpointerup =
        (e) => held.delete(e.pointerId);
  }
  const jumps = ["Space", "ArrowUp", "KeyW"];
  const left = ["KeyA", "ArrowLeft"],
    right = ["KeyD", "ArrowRight"];
  addEventListener("keydown", (e) => {
    if (!isPlaying() || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code === "KeyP" || e.code === "Escape") {
      e.preventDefault();
      if (!e.repeat) pause();
      return;
    }
    if (!isSky() || ![...jumps, ...left, ...right].includes(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (jumps.includes(e.code)) input.jump = true;
    else if (!useHand()) input.active = false;
    keys.add(e.code);
  });
  addEventListener("keyup", (e) => keys.delete(e.code));
  addEventListener("blur", () => {
    keys.clear();
    held.clear();
  });
  return {
    reset,
    frame(hand) {
      input.active = hand.active;
      if (hand.active) {
        input.x = hand.x;
        input.y = hand.y;
        seen = performance.now();
        if (hand.pinch && !pinched && isPlaying()) input.jump = true;
      }
      pinched = hand.pinch;
    },
    lostFor() {
      return performance.now() - seen;
    },
    consume() {
      input.jump = false;
    },
    poll() {
      if (useHand() && performance.now() - seen > 260) input.active = false;
      const down = (codes) => codes.some((code) => keys.has(code));
      input.axis = Number(down(right)) - Number(down(left));
      for (const dir of held.values()) input.axis += dir;
      return input;
    },
  };
}
