import { gsap } from "gsap";
import {
  createElement,
  Trophy,
  Play,
  Hand,
  Mouse,
  MoveHorizontal,
  ArrowBigUp,
  ArrowRight,
  ArrowLeft,
  ArrowUp,
  Volume2,
  VolumeX,
  Expand,
  Shrink,
  Star,
  Clock3,
  Heart,
  Pause,
  X,
  ImagePlus,
  Coins,
  Camera,
  House,
} from "lucide";

const icons = {
  trophy: Trophy,
  play: Play,
  hand: Hand,
  mouse: Mouse,
  swipe: MoveHorizontal,
  jump: ArrowBigUp,
  left: ArrowLeft,
  right: ArrowRight,
  up: ArrowUp,
  star: Star,
  heart: Heart,
  pause: Pause,
  x: X,
  clock: Clock3,
  coins: Coins,
  photo: ImagePlus,
  camera: Camera,
  home: House,
};
export const $ = (selector) => document.querySelector(selector);
export const icon = (name) => '<i aria-hidden="true" data-icon="' + name + '"></i>';
export function fillIcons(parent) {
  for (const slot of parent.querySelectorAll("i[data-icon]")) {
    slot.replaceChildren(createElement(icons[slot.dataset.icon]));
  }
}

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
export function pop(node) {
  if (reduced.matches) return;
  gsap.fromTo(
    node,
    { scale: 0.91 },
    { scale: 1, duration: 0.32, ease: "back.out(1.8)", overwrite: true, clearProps: "scale,transform" },
  );
}

let muted = false,
  audio;
export function primeAudio() {
  if (muted || !window.AudioContext) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") audio.resume().catch(() => {});
  } catch {
    /* Sound is optional. */
  }
}

// Short synthesized effects. No samples or audio downloads.
const fx = {
  slice: [750, 180, 0.1],
  combo: [490, 1260, 0.12],
  hit: [170, 46, 0.2],
  jump: [230, 640, 0.13],
  coin: [840, 1410, 0.1],
  win: [370, 1270, 0.38],
  tap: [560, 370, 0.065],
};
export function sound(name) {
  if (muted || audio?.state !== "running") return;
  const [start, end, duration] = fx[name] || fx.tap;
  const osc = audio.createOscillator(),
    gain = audio.createGain(),
    t = audio.currentTime;
  osc.type = "triangle";
  osc.frequency.setValueAtTime(start, t);
  osc.frequency.exponentialRampToValueAtTime(end, t + duration);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.12, t + 0.009);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + duration + 0.01);
}

export function read(key) {
  try {
    return localStorage.getItem("motion-arcade:" + key);
  } catch {
    return null;
  }
}
export function write(key, value) {
  try {
    localStorage.setItem("motion-arcade:" + key, value);
  } catch {
    /* Private browsing */
  }
}
export function soundLabel() {
  return muted ? "Unmute sound" : "Mute sound";
}
function showSound() {
  $("#sound").replaceChildren(createElement(muted ? VolumeX : Volume2));
  $("#sound").setAttribute("aria-label", soundLabel());
}
export function toggleSound() {
  muted = !muted;
  showSound();
  write("mute", muted);
  primeAudio();
  sound("tap");
}

export function setupLobby() {
  fillIcons(document);
  muted = read("mute") === "true";
  showSound();
  $("#sound").onclick = toggleSound;
  const expand = $("#expand");
  const update = () => {
    expand.replaceChildren(createElement(document.fullscreenElement ? Shrink : Expand));
    expand.setAttribute("aria-label", document.fullscreenElement ? "Exit fullscreen" : "Enter fullscreen");
  };
  update();
  expand.hidden = !document.fullscreenEnabled;
  document.addEventListener("fullscreenchange", update);
  expand.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      expand.hidden = true;
    }
  };
  if (reduced.matches) return;
  const cards = document.querySelectorAll(".cartridge");
  gsap.from(cards, { y: 38, scale: 0.92, opacity: 0, duration: 0.5, stagger: 0.08, ease: "back.out(1.55)" });
  gsap.from(".controls", { y: 16, opacity: 0, duration: 0.38, delay: 0.2 });
  for (const [x, y, size] of [
    [28, 15, 29],
    [69, 19, 14],
    [13, 44, 24],
    [88, 36, 33],
    [84, 40, 11],
    [24, 88, 21],
    [76, 83, 28],
    [40, 6, 16],
  ]) {
    const glint = document.createElement("i");
    glint.style.cssText =
      "top:" +
      y +
      "%;left:" +
      x +
      "%;width:" +
      size +
      "px;height:" +
      size +
      "px;animation-delay:-" +
      x / 18 +
      "s";
    $(".sparkles").append(glint);
  }
  if (!matchMedia("(hover:hover) and (pointer:fine)").matches) return;
  for (const card of cards) {
    const quick = (key) => gsap.quickTo(card, key, { duration: 0.32, ease: "power2.out" });
    const tiltX = quick("rotationX"),
      tiltY = quick("rotationY"),
      lift = quick("y");
    card.onpointermove = (e) => {
      const rect = card.getBoundingClientRect();
      tiltX((0.5 - (e.clientY - rect.top) / rect.height) * 7);
      tiltY(((e.clientX - rect.left) / rect.width - 0.5) * 9);
      lift(-6);
    };
    card.onpointerleave = card.onblur = () => {
      tiltX(0);
      tiltY(0);
      lift(0);
    };
  }
}
