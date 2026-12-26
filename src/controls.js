import { createSteering } from "./hand-motion.js";
import { createPath } from "./swipe-path.js";
import { $ } from "./ui.js";

export function controls({ isPlaying, isSky, useHand, pause }) {
  const keys = new Set(),
    held = new Map();
  const path = createPath();
  const input = { samples: path.samples, hand: false, x: 0.5, y: 0.5, active: false, axis: 0, jump: false };
  let steer = createSteering(),
    seen = 0;
  function reset(centre = 0.5) {
    keys.clear();
    held.clear();
    input.active = input.jump = input.victory = input.palm = false;
    steer = createSteering(centre);
    path.reset();
    input.axis = 0;
    seen = performance.now();
  }
  function point(e) {
    if (useHand() || !isPlaying() || !e.isPrimary) return;
    if (e.pointerType === "touch" && isSky()) return;
    const moves = isSky() ? null : e.getCoalescedEvents?.();
    for (const move of moves?.length ? moves : [e]) {
      input.active = true;
      input.x = move.clientX / innerWidth;
      input.y = move.clientY / innerHeight;
      if (!isSky()) path.add(input, move.timeStamp);
    }
  }
  const surface = $("#surface");
  surface.onpointermove = point;
  surface.onpointerdown = (e) => {
    point(e);
    if (isPlaying() && isSky() && !useHand()) input.jump = true;
  };
  function clearPointer(e) {
    if (useHand() || !e.isPrimary) return;
    input.active = false;
    if (!isSky()) path.add(input, e.timeStamp);
  }
  surface.onpointerup = (e) => {
    if (e.pointerType !== "mouse") {
      point(e);
      clearPointer(e);
    }
  };
  surface.onpointerleave = surface.onpointercancel = clearPointer;

  for (const button of document.querySelectorAll("#steer button")) {
    button.onpointerdown = (e) => {
      if (!isPlaying() || useHand()) return;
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
    if (useHand() || !isSky() || ![...jumps, ...left, ...right].includes(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (jumps.includes(e.code)) input.jump = true;
    else input.active = false;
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
      if (isSky()) {
        const movement = steer(hand);
        input.axis = movement.axis;
        input.victory = hand.victory;
        input.palm = hand.palm;
        if (isPlaying() && movement.jump) input.jump = true;
      } else if (isPlaying()) path.add(hand, hand.time ?? performance.now());
      input.active = hand.active;
      if (hand.active) {
        input.x = isSky() ? hand.palmX : hand.x;
        input.y = isSky() ? hand.palmY : hand.y;
        seen = performance.now();
      }
    },
    lostFor() {
      return performance.now() - seen;
    },
    consume() {
      path.consume();
      input.jump = false;
    },
    poll() {
      input.hand = useHand();
      if (input.hand && input.active && performance.now() - seen > 180) {
        input.active = false;
        if (!isSky()) path.add(input, performance.now());
      }
      if (input.hand) {
        if (performance.now() - seen > 140) input.axis = 0;
        return input;
      }
      const down = (codes) => codes.some((code) => keys.has(code));
      input.axis = Number(down(right)) - Number(down(left));
      for (const dir of held.values()) input.axis += dir;
      return input;
    },
  };
}
