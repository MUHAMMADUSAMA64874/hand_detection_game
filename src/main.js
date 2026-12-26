import { prepareVision } from "./vision-assets.js";
import "./styles.css";
import "./play.css";
import {
  $,
  icon,
  fillIcons,
  pop,
  setupLobby,
  primeAudio,
  sound,
  read,
  write,
  toggleSound,
  soundLabel,
} from "./ui.js";
import { createCameraSession } from "./camera-session.js";
import { startTracking } from "./tracking.js";
import { mountEditor } from "./avatar.js";
import { loadStyle, saveStyle, pilotStyle, choices, drawPilot } from "./pilot.js";
import { poses, trainer, validProfile } from "./hand-motion.js";
import { controls } from "./controls.js";

const lobby = $("#lobby"),
  arena = $("#arena"),
  panel = $("#panel"),
  sheet = $("#sheet");
const surface = $("#surface"),
  video = $("#camera");
const camera = createCameraSession(video, (options) => navigator.mediaDevices.getUserMedia(options));
const pointing = matchMedia("(any-pointer:coarse)");
const sky = () => selected === "sky";
const playing = () => phase === "playing" || phase === "countdown";
const names = { fruit: "Fruit Frenzy", sky: "Skybound" };
const best = { fruit: 0, sky: 0 };
let phase = "menu",
  selected,
  hand = true,
  game,
  avatar;
let fruitTool = read("blade") === "palm" ? "palm" : "index";
let profile = null;
try {
  const saved = JSON.parse(read("hand-v1"));
  if (validProfile(saved)) profile = saved;
} catch {
  /* Invalid local data falls back to the built-in model. */
}
let jumpUntil = 0;
let autoFace = read("auto-face") !== "off";
// Only the cartoon settings survive a visit. No crop or facial landmarks.
let pilot = loadStyle();
let remembered = true;
if (pilot) avatar = drawPilot(pilot);
function setCapture(enabled) {
  autoFace = enabled;
  write("auto-face", enabled ? "on" : "off");
}
function keepPilot(style) {
  pilot = style;
  avatar = style ? drawPilot(style) : null;
  remembered = saveStyle(style);
  if (!style) setCapture(false);
}

function customize() {
  const next = { ...pilot };
  const labels = {
    cut: "Hair",
    color: "Hair color",
    tone: "Skin tone",
    beard: "Facial hair",
    specs: "Glasses",
    mood: "Expression",
  };
  const fields = Object.entries(labels)
    .map(
      ([k, label]) =>
        "<label>" +
        label +
        '<select name="' +
        k +
        '">' +
        choices[k]
          .map(
            (value, i) =>
              '<option value="' + i + '"' + (next[k] === i ? " selected" : "") + ">" + value + "</option>",
          )
          .join("") +
        "</select></label>",
    )
    .join("");
  dialog(
    "Edit hero",
    '<div id="pilot-look"></div><div class="pilot-fields">' +
      fields +
      "</div>" +
      button("save-look", "Save hero") +
      button("new-photo", "Use another photo", "photo", "secondary") +
      button("cancel-look", "Cancel", "", "link"),
    showSetup,
  );
  $("#pilot-look").replaceChildren(drawPilot(next));
  $(".pilot-fields").onchange = ({ target }) => {
    next[target.name] = Number(target.value);
    $("#pilot-look").replaceChildren(drawPilot(next));
  };
  $("#save-look").onclick = () => {
    keepPilot(next);
    showSetup();
  };
  $("#cancel-look").onclick = () => showSetup();
  $("#new-photo").onclick = editor;
}

let capture,
  closeEditor,
  onDismiss,
  requestId,
  generation = 0;
let startTime, lastTime, previous;

const input = controls({ isSky: sky, isPlaying: playing, useHand: () => hand, pause });
setupLobby();
for (const key of Object.keys(best)) {
  const score = Number(read(key));
  if (Number.isSafeInteger(score) && score > 0) best[key] = score;
}
function scores() {
  for (const target of document.querySelectorAll("[data-best]")) {
    const value = best[target.dataset.best];
    target.textContent = value;
    target.parentElement.title = "Best score: " + value;
  }
}
scores();

function mode(value) {
  hand = value;
  $("input[value=" + (hand ? "hand" : "pointer") + "]").checked = true;
  $("#jump-hint").textContent = hand ? "Two fingers to jump" : "Move & tap to jump";
}
$(".controls").onchange = (e) => mode(e.target.value === "hand");

function button(id, label, symbol = "", style = "yellow") {
  return (
    '<button id="' + id + '" class="' + style + '">' + (symbol ? icon(symbol) : "") + label + "</button>"
  );
}
function dialog(title, body, dismiss = home) {
  closeEditor?.();
  closeEditor = null;
  $("#close").hidden = false;
  onDismiss = dismiss;
  if ($("#align")) $("#align").srcObject = null;
  sheet.innerHTML = '<h2 tabindex="-1" id="panel-title">' + title + "</h2>" + body;
  fillIcons(sheet);
  if (!panel.open) panel.showModal();
  $("#panel-title").focus({ preventScroll: true });
  panel.scrollTop = 0;
  pop(sheet);
}
function hide() {
  closeEditor?.();
  closeEditor = null;
  if ($("#align")) $("#align").srcObject = null;
  panel.close();
  sheet.replaceChildren();
}
$("#close").onclick = () => onDismiss();
panel.oncancel = (e) => {
  e.preventDefault();
  onDismiss();
};

function stop() {
  generation++;
  cancelAnimationFrame(requestId);
  capture?.abort();
  capture = null;
  camera.stop();
  game?.resetInput?.();
  input.reset();
}
function releaseGame() {
  game?.dispose();
  game = null;
  surface.replaceChildren();
  arena.hidden = true;
}
function home() {
  stop();
  releaseGame();
  phase = "menu";
  lobby.hidden = false;
  hide();
  scores();
}
function instructions(useHand = hand) {
  if (sky()) {
    return (
      (useHand
        ? "Move your open palm a little left or right. Center to stop. Raise index and middle fingers to jump. Open your palm again for the next jump."
        : "Steer with your mouse or arrow keys. Click or press Space to jump. On touchscreens, use the arrow buttons.") +
      " Jump at the white arrows, dodge or stomp the bugs and reach the checkered flag."
    );
  }
  return (
    (useHand
      ? "Swipe through fruit with the selected control. Keep one hand in view."
      : "Sweep your mouse or drag a finger through the fruit.") +
    " Chain slices within a second for a bonus. Avoid the bombs. You have 60 seconds and three lives."
  );
}
$("#help").onclick = () => {
  dialog(
    "How to play",
    '<div class="box"><h3>Fruit Frenzy</h3>Slice with your index finger or palm. Mouse and touch work in manual mode. Chain fruit for extra points. Bombs cost a life.</div>' +
      '<div class="box"><h3>Skybound</h3>Move your open palm sideways to run. Center to stop. Show two fingers to jump, then reopen your palm. In manual mode use arrows and Space, or tap the on-screen controls. Create a cartoon pilot from one photo.</div>' +
      '<p class="fine">Pause with P or Esc. Photos stay in memory during setup. Cartoon settings, hand training, preferences and scores stay in this browser.</p>' +
      button("ok", "Got it"),
  );
  $("#ok").onclick = home;
};

for (const card of document.querySelectorAll("[data-pick]")) {
  card.onclick = () => {
    selected = card.dataset.pick;
    primeAudio();
    sound("tap");
    showSetup();
  };
}

function editor() {
  phase = "editor";
  dialog("Make your hero", '<div id="edit"></div>', showSetup);
  closeEditor = mountEditor($("#edit"), {
    onSave: (photo) => {
      const pixels = photo.getContext("2d").getImageData(0, 0, 160, 160).data;
      keepPilot(pilotStyle(pixels));
      photo.width = photo.height = 0;
      showSetup();
    },
    onCancel: showSetup,
  });
}
function bladePicker() {
  return (
    '<fieldset class="blade"><legend>Slice with</legend>' +
    [
      ["index", "Index finger"],
      ["palm", "Palm"],
    ]
      .map(
        ([value, title]) =>
          '<label><input type="radio" name="blade" value="' +
          value +
          '" ' +
          (fruitTool === value ? "checked" : "") +
          "><span>" +
          title +
          "</span></label>",
      )
      .join("") +
    "</fieldset>"
  );
}

function showSetup(error = "") {
  phase = "setup";
  const hero =
    '<div class="hero">' +
    button("photo", avatar ? "Edit hero" : "Make your hero", "photo", "secondary") +
    (avatar ? button("remove", "Remove", "", "link") : "") +
    "</div>";
  dialog(
    names[selected],
    (sky() ? hero : hand ? bladePicker() : "") +
      (sky() && avatar && !remembered
        ? '<p class="fine">Storage unavailable. Your hero will last for this tab.</p>'
        : "") +
      (sky() && hand && !avatar
        ? '<label class="auto-face"><input id="auto-face" type="checkbox" ' +
          (autoFace ? "checked" : "") +
          "><span>Use my face on the hero<small>Make a cartoon once. Only its style is saved here.</small></span></label>"
        : "") +
      '<p class="description">' +
      instructions() +
      "</p>" +
      (error ? '<p role="alert" class="error">' + error + "</p>" : "") +
      (hand ? '<p class="fine">Video stays on this device. No microphone.</p>' : "") +
      '<div class="stack">' +
      (hand
        ? button("start", "Enable camera", "camera") +
          button("switch", "Play without camera", "mouse", "secondary") +
          '<div class="training-actions">' +
          button("train", profile ? "Retrain hand" : "Train my hand", "hand", "link") +
          (profile ? button("reset-training", "Reset training", "", "link") : "") +
          "</div>"
        : button("start", "Start game", "play") +
          button("switch", "Use hand tracking", "hand", "secondary")) +
      "</div>",
  );
  if (sky()) {
    $("#photo").onclick = avatar ? customize : editor;
    if ($("#auto-face"))
      $("#auto-face").onchange = (e) => {
        setCapture(e.target.checked);
      };
    if (avatar) {
      $(".hero").prepend(avatar);
      $("#remove").onclick = () => {
        keepPilot(null);
        showSetup();
      };
    }
  }
  if (hand) {
    if (!sky())
      $(".blade").onchange = (event) => {
        fruitTool = event.target.value;
        write("blade", fruitTool);
      };
    $("#train").onclick = () => begin("train");
    if (profile)
      $("#reset-training").onclick = () => {
        profile = null;
        try {
          localStorage.removeItem("motion-arcade:hand-v1");
        } catch {
          /* Session only */
        }
        showSetup();
      };
  }
  $("#start").onclick = begin;
  $("#switch").onclick = () => {
    mode(!hand);
    if (hand) showSetup();
    else begin();
  };
}

function failed(message) {
  if (game) pause(message);
  else {
    stop();
    showSetup(message);
  }
}
// Share the hand camera stream. No second permission request or face
// inference in the render loop. A manual photo always takes priority.
function prepareHero(signal, assets) {
  const row = $("#portrait");
  if (!row) return null;
  const local = new AbortController();
  const cancel = () => local.abort();
  signal.addEventListener("abort", cancel, { once: true });
  const progress = $("#portrait-note");
  progress.textContent = "Look at the camera to make your cartoon.";
  const skip = $("#skip-photo");
  let done = false;
  function finish(style) {
    if (done || signal.aborted) return;
    done = true;
    clearTimeout(timer);
    cancel();
    signal.removeEventListener("abort", cancel);
    if (style) {
      keepPilot(style);
      row.prepend(avatar);
      progress.textContent = remembered
        ? "Hero saved! Show your palm to play."
        : "Your hero is ready for this tab.";
      skip.textContent = "Remove";
      skip.onclick = () => {
        avatar.remove();
        keepPilot(null);
        row.hidden = true;
      };
    } else {
      progress.textContent = "Playing with the default hero.";
      skip.hidden = true;
    }
  }
  const timer = setTimeout(() => finish(null), 60000);
  local.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  skip.onclick = () => {
    setCapture(false);
    finish(null);
  };
  import("./portrait.js")
    .then(({ gameFace }) => {
      if (local.signal.aborted) return;
      return gameFace(
        video,
        local.signal,
        (text) => {
          if (!done && !signal.aborted) progress.textContent = text;
        },
        assets,
      );
    })
    .then(finish, () => finish(null));
  return () => done;
}

function trained(result) {
  stop();
  phase = "setup";
  if (!validProfile(result))
    return showSetup("Couldn’t save those poses. Try again with your whole hand in view.");
  profile = result;
  const stored = JSON.stringify(profile);
  write("hand-v1", stored);
  dialog(
    "Hand trained",
    '<p>Both games now use your gestures and center position.</p><p class="fine">' +
      (read("hand-v1") === stored
        ? "Saved in this browser. Reset training anytime in game setup."
        : "Browser storage is unavailable. Your training lasts for this tab.") +
      "</p>" +
      button("done", "Back to " + names[selected], "play"),
    showSetup,
  );
  $("#done").onclick = () => showSetup();
}

async function begin(intent) {
  const learn = intent === "train" ? trainer() : null;
  primeAudio();
  stop();
  if (!hand) return launch();
  phase = "loading";
  capture = new AbortController();
  const { signal } = capture;
  const needsPhoto = !learn && sky() && !game && !avatar && autoFace;
  dialog(
    learn ? "Train my hand" : "Hand tracking",
    '<div class="hand-guide">' +
      icon("camera") +
      '<video id="align" hidden muted playsinline autoplay aria-label="Mirrored camera preview"></video>' +
      '<span id="dot" hidden></span></div>' +
      (learn
        ? '<div class="lesson" hidden><span id="step"></span><h3 id="pose"></h3><progress id="hold" max="1" value="0" aria-label="Hold gesture"></progress></div>'
        : "") +
      (needsPhoto
        ? '<div id="portrait" role="status" hidden><span id="portrait-note">Preparing your hero…</span>' +
          button("skip-photo", "Skip", "", "link") +
          "</div>"
        : "") +
      '<p id="status" role="status">Choose <strong>Allow</strong> in your browser’s camera prompt to see your preview.</p>' +
      (learn
        ? '<p class="fine">Only hand measurements are saved in this browser. No photos or video.</p>' +
          button("fallback", "Cancel training", "", "secondary")
        : button("fallback", "Play without camera", "mouse", "secondary")),
    () => {
      stop();
      if (game) pause();
      else showSetup();
    },
  );
  $("#fallback").onclick = () => {
    if (learn) return onDismiss();
    mode(false);
    begin();
  };
  const message = $("#status"),
    dot = $("#dot");
  try {
    if (!(await camera.start(640, 480)) || signal.aborted) return;
    const fault = () => {
      if (!signal.aborted) failed("The camera stopped. Reconnect it or play without camera.");
    };
    video.srcObject.getVideoTracks()[0].addEventListener("ended", fault, { signal });
    $(".hand-guide [data-icon]").remove();
    $(".hand-guide").style.aspectRatio = video.videoWidth + " / " + video.videoHeight;
    $("#align").srcObject = video.srcObject;
    $("#align").hidden = false;
    message.textContent = "Loading local camera controls… The first run may take a moment.";
    if (needsPhoto) {
      $("#portrait").hidden = false;
      $("#skip-photo").onclick = () => {
        setCapture(false);
        $("#portrait").remove();
      };
    }
    const assets = await prepareVision(signal);
    if (signal.aborted) return;
    const portraitReady = prepareHero(signal, assets);
    message.textContent = "Getting the hand tracker ready…";
    let palmSince,
      lastPalm = -Infinity;
    let lessonStep = -1;
    const usePalm = !!learn || sky() || fruitTool === "palm";
    await startTracking(video, {
      options: {
        tool: usePalm ? "palm" : "index",
        profile: learn ? null : profile,
        shortReach: !learn && !sky(),
      },
      assets,
      signal,
      onError: fault,
      onFrame(frame) {
        if (signal.aborted) return;
        if (!learn) input.frame(frame);
        if (phase !== "calibrating") return;
        if (learn) {
          const result = learn(frame);
          if (result.profile) return trained(result.profile);
          if (result.i !== lessonStep) {
            lessonStep = result.i;
            $("#step").textContent = lessonStep + 1 + " / " + poses.length;
            $("#pose").textContent = poses[lessonStep].title;
            $(".hand-guide").classList.toggle("target", lessonStep === 0 || lessonStep === 3);
            pop($("#pose"));
          }
          $("#hold").value = result.progress;
          if (message.textContent !== result.hint) message.textContent = result.hint;
        }
        dot.hidden = !frame.active;
        if (frame.active) {
          const palm = usePalm && lessonStep !== 3;
          dot.style.left = (palm ? frame.palmX : frame.tipX) * 100 + "%";
          dot.style.top = (palm ? frame.palmY : frame.tipY) * 100 + "%";
        }
        if (learn) return;
        if (portraitReady && !portraitReady()) return;
        const now = performance.now();
        if (!frame.palm) {
          if (now - lastPalm > 115) palmSince = undefined;
          return;
        }
        if (now - lastPalm > 360) palmSince = undefined;
        lastPalm = now;
        palmSince ??= now;
        if (now - palmSince >= 400) launch();
      },
    });
    if (signal.aborted) return;
    phase = "calibrating";
    if (learn) $(".lesson").hidden = false;
    message.textContent = learn ? "Keep one hand in view." : "Show an open palm and hold it still to start.";
  } catch (e) {
    if (!signal.aborted)
      failed(
        e.name === "NotAllowedError"
          ? "Camera permission denied. Allow access in your browser or play without camera."
          : "Hand tracking is unavailable. Check your camera or play without it.",
      );
  }
}

async function launch() {
  phase = "launching";
  const id = generation;
  if (!game) {
    dialog("Get ready", "<p>Loading " + names[selected] + "…</p>");
    try {
      const module = await (sky() ? import("./skybound.js") : import("./fruit.js"));
      if (generation !== id) return;
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-label", names[selected]);
      surface.replaceChildren(canvas);
      const next = await module.createGame({ canvas, avatar: sky() ? avatar : null, sound });
      if (generation !== id) {
        next.dispose();
        return;
      }
      game = next;
    } catch {
      if (generation !== id) return;
      stop();
      releaseGame();
      showSetup("Couldn’t load the game. Check the connection and try again.");
      return;
    }
  }
  lobby.hidden = true;
  arena.hidden = false;
  hide();
  previous = {};
  jumpUntil = 0;
  input.reset(profile?.origin[0]);
  $("#steer").hidden = hand || !sky() || !pointing.matches;
  $("#distance").hidden = !sky();
  $("#hand-indicator").hidden = true;
  $("#tip").hidden = false;
  $("#tip").textContent = sky()
    ? hand
      ? "Palm to steer · Two fingers to jump"
      : pointing.matches
        ? "Hold ← or → to run · Tap ↑ to jump"
        : "← → or mouse to run · Space or click to jump"
    : hand
      ? (fruitTool === "palm" ? "Swipe your palm" : "Swipe your index finger") + " · Avoid bombs"
      : "Swipe to slice · Avoid bombs";
  $("#metric").innerHTML = icon(sky() ? "coins" : "clock") + "<span></span>";
  fillIcons($("#metric"));
  $("#metric").classList.remove("urgent");
  $("#count").hidden = false;
  $("#count").textContent = "3";
  $("#hand-indicator").classList.remove("lost");
  $("#hand-indicator span").textContent = "Tracking";
  phase = "countdown";
  game.render();
  hud(game.getState());
  lastTime = startTime = performance.now();
  requestId = requestAnimationFrame(tick);
}

const score = $("#score"),
  lives = $("#lives"),
  timer = $("#metric"),
  tip = $("#tip");
const counter = $("#count"),
  indicator = $("#hand-indicator"),
  progress = $("#distance div");
function hud(s) {
  if (previous.score !== s.score) {
    score.textContent = s.score;
    if (s.score) pop(score);
  }
  if (previous.lives !== s.lives) {
    lives.innerHTML = icon("heart").repeat(3);
    fillIcons(lives);
    for (let n = s.lives; n < 3; n++) lives.children[n].classList.add("lost");
    lives.setAttribute("aria-label", s.lives + (s.lives === 1 ? " life" : " lives"));
    pop(lives);
  }
  if (sky()) {
    if (s.progress !== previous.progress) progress.style.transform = "scaleX(" + s.progress + ")";
    if (s.coins !== previous.coins) timer.lastChild.textContent = s.coins;
  } else if (Math.ceil(s.time) !== Math.ceil(previous.time)) {
    timer.lastChild.textContent = Math.max(0, Math.ceil(s.time)) + "s";
    timer.classList.toggle("urgent", s.time <= 10);
  }
  previous = s;
}

function tick(now) {
  const dt = Math.max(0, Math.min((now - lastTime) / 1000, 0.08));
  lastTime = now;
  const elapsed = now - startTime;
  if (elapsed < 1500) {
    const digit = String(3 - Math.floor(elapsed / 500));
    if (counter.textContent !== digit) counter.textContent = digit;
  } else {
    if (phase === "countdown") input.consume();
    phase = "playing";
    if (!counter.hidden) {
      if (elapsed > 1890) counter.hidden = true;
      else counter.textContent = "GO!";
    }
    if (hand && input.lostFor() > 1600)
      return pause("Hand lost. Show your open palm again after pressing Resume.");
    if (elapsed >= 2950 && !tip.hidden) {
      tip.hidden = true;
      indicator.hidden = !hand;
    }
    const state = input.poll();
    if (hand) {
      if (state.jump) jumpUntil = now + 360;
      const label = !state.active
        ? !sky() && fruitTool === "index"
          ? "Show your index finger"
          : "Show your hand"
        : !sky()
          ? fruitTool === "index"
            ? "Index finger"
            : "Palm"
          : now < jumpUntil
            ? "Jump!"
            : state.victory
              ? "Open palm to reset"
              : !state.palm
                ? "Open your palm"
                : state.axis < 0
                  ? "← Left"
                  : state.axis > 0
                    ? "Right →"
                    : "Center";
      if (indicator.lastElementChild.textContent !== label) {
        indicator.classList.toggle("lost", !state.active);
        indicator.lastElementChild.textContent = label;
      }
    }
    game.update(dt, state);
    input.consume();
  }
  game.render();
  const status = game.getState();
  hud(status);
  if (status.over) return finish(status);
  requestId = requestAnimationFrame(tick);
}

function finish(status) {
  stop();
  phase = "finished";
  const record = status.score > best[selected];
  if (record) {
    best[selected] = status.score;
    write(selected, status.score);
    scores();
  }
  dialog(
    status.won ? (sky() ? "You made it!" : "Time’s up!") : status.lives ? "Time’s up!" : "Out of lives",
    '<div class="scorecard">' +
      (record ? "New best!" : names[selected]) +
      "<b>" +
      status.score +
      "</b>" +
      icon("trophy") +
      " Best " +
      best[selected] +
      "</div>" +
      (sky() ? "<p>Collected " + status.coins + " of 34 coins</p>" : "") +
      button("again", "Play again", "play") +
      button("back", "Game menu", "home", "secondary"),
  );
  $("#again").onclick = restart;
  $("#back").onclick = home;
}
function restart() {
  stop();
  releaseGame();
  lobby.hidden = false;
  begin();
}
function pause(reason) {
  if (!game || phase === "finished") return;
  stop();
  phase = "paused";
  dialog(
    "Paused",
    (reason ? '<p role="status">' + reason + "</p>" : "") +
      '<p class="fine">' +
      instructions() +
      "</p>" +
      button("resume", "Resume", "play") +
      (hand ? button("no-camera", "Continue without camera", "mouse", "secondary") : "") +
      button("restart", "Restart", "", "secondary") +
      button("back", "Game menu", "home", "secondary") +
      button("audio", soundLabel(), "", "link"),
    hand ? () => {} : begin,
  );
  $("#close").hidden = hand;
  $("#resume").onclick = begin;
  if (hand)
    $("#no-camera").onclick = () => {
      mode(false);
      begin();
    };
  $("#restart").onclick = restart;
  $("#back").onclick = home;
  $("#audio").onclick = () => {
    toggleSound();
    $("#audio").textContent = soundLabel();
  };
}
$("#pause").onclick = () => pause();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  if (game && phase !== "finished" && phase !== "paused") pause();
  else if (capture || phase === "launching") {
    stop();
    showSetup();
  }
});
window.addEventListener("pagehide", home);
