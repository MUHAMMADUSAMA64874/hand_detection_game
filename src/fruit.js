// The simulation uses seconds and normalized flight paths, independent of screen size.
const TAU = Math.PI * 2;
const FRUIT = {
  apple: { points: 10, colors: ["#ffb058", "#ff3140", "#c90940", "#750932"], juice: "#ff3856" },
  orange: { points: 20, colors: ["#fff18a", "#ffad00", "#fb6008", "#b92b08"], juice: "#ffac00" },
  watermelon: { points: 30, colors: ["#ecff8a", "#9bea20", "#35bf35", "#086940"], juice: "#fc385e" },
  pineapple: { points: 50, colors: ["#fffda9", "#ffe238", "#ffac00", "#d77402"], juice: "#ffe23c" },
  bomb: { points: 0, colors: ["#7684b3", "#333a5e", "#171932", "#080e1f"], juice: "#ff4a25" },
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fruitRadius = (w, h) => Math.min(w * 0.088, h * 0.087, 102);
const flightWidth = { apple: 1, orange: 1, watermelon: 1.1, pineapple: 0.96, bomb: 0.93 };

function position(item, time, w, h) {
  const u = (time - item.start) / item.duration;
  const r = fruitRadius(w, h) * flightWidth[item.kind];
  const base = h + r * 1.6;
  const apex = Math.max(item.apex * h, Math.min(0.46 * h, 78 + r));
  return {
    x: w * (item.lane + (u - 0.5) * item.drift),
    y: base - 4 * u * (1 - u) * (base - apex),
    angle: item.tilt + (u - 0.5) * item.spin,
    r,
  };
}

// A camera sample can skip straight over a fruit. Test the relative movement of
// the fingertip and the fruit, including the two endpoints of the swipe.
function intersects(start, end, before, after, reach) {
  const x = start.x - before.x,
    y = start.y - before.y;
  const dx = end.x - after.x - x,
    dy = end.y - after.y - y;
  const t = clamp(-(x * dx + y * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return (x + t * dx) ** 2 + (y + t * dy) ** 2 < reach * reach;
}

export function createRound({ random = Math.random, sound = () => {}, now = () => performance.now() } = {}) {
  let w = 0,
    h = 0,
    score = 0,
    lives = 3,
    elapsed = 0,
    next = 1.08;
  let pointer = null,
    lastSample = -1,
    combo = 0,
    lastCut = -1,
    hitAt = -1,
    wave = 0;
  const objects = [],
    effects = [],
    trail = [],
    cursor = { x: 0, y: 0, alpha: 0 };
  const over = () => lives === 0 || elapsed >= 60;
  const won = () => elapsed >= 60 && lives > 0 && score > 0;

  // Three easy shots are in view as the round begins.
  ["apple", "watermelon", "orange"].forEach((kind, i) => {
    objects.push({
      kind,
      lane: 0.26 + 0.24 * i,
      start: i === 1 ? -0.72 : -0.48,
      apex: i === 1 ? 0.245 : 0.31,
      duration: 2.16,
      tilt: (i - 1) * 0.3,
      spin: (1 - i) * 1.1,
      drift: (1 - i) * 0.035,
    });
  });

  // Reserve the hazard's lane for one wave on each side of its flight.
  // Two waves take longer than any flight, even at the fastest tempo.
  const lanes = [0.125, 0.375, 0.625, 0.875];
  let reserved = -1,
    previousBomb = -1;
  function spawn(at) {
    const difficulty = at / 60;
    const hasBomb = wave >= 4 && wave % 2 === 0;
    if (wave >= 3 && !hasBomb) {
      const choices = lanes.filter((x) => x !== previousBomb);
      reserved = choices[Math.floor(random() * choices.length)];
    }
    if (hasBomb) {
      previousBomb = reserved;
      reserved = -1;
    }
    const available = lanes.filter((x) => x !== reserved && x !== previousBomb);
    const count = Math.min(available.length, 2 + Number(random() < 0.27 + difficulty * 0.44));
    for (let i = 0; i < count; i++) {
      const bomb = hasBomb && i === 0;
      const roll = random();
      const kind = bomb
        ? "bomb"
        : roll < 0.09
          ? "pineapple"
          : roll < 0.36
            ? "watermelon"
            : roll < 0.68
              ? "orange"
              : "apple";
      const lane = bomb ? previousBomb : available.splice(Math.floor(random() * available.length), 1)[0];
      const nearBomb = [previousBomb, reserved].some((x) => Math.abs(x - lane) === 0.25);
      const edge = lane === lanes[0] || lane === lanes[lanes.length - 1];
      const travel = bomb ? 0.02 : edge || nearBomb ? 0.12 : 0.32;
      objects.push({
        kind,
        lane,
        start: at + random() * 0.13,
        duration: 1.99 - difficulty * 0.45 + random() * 0.2,
        apex: 0.225 + random() * 0.26,
        tilt: random() - 0.5,
        spin: (random() - 0.5) * (bomb ? 1.5 : 5),
        drift: (random() - 0.5) * travel,
      });
    }
    wave++;
    next = at + 1.27 - difficulty * 0.3 + random() * 0.28;
  }

  function burst(kind, p, angle) {
    const bomb = kind === "bomb";
    let label;
    if (bomb) {
      lives--;
      combo = 0;
      hitAt = elapsed;
      sound("hit");
      label = "-1";
    } else {
      lastCut = elapsed;
      combo++;
      const points = FRUIT[kind].points + 5 * Math.min(combo - 1, 10);
      score += points;
      label = "+" + points;
      sound(combo > 1 ? "combo" : "slice");
      for (const sign of [-1, 1]) {
        const direction = angle + (sign * Math.PI) / 2;
        effects.push({
          type: "half",
          kind,
          ...p,
          angle: direction,
          life: 0.78,
          start: elapsed,
          vx: Math.cos(direction) * 3.6,
          vy: Math.sin(direction) * 3.6 - 3.75,
          spin: sign * (1 + random() * 2),
        });
      }
    }
    const flash = { ...p, angle, kind, start: elapsed };
    effects.push({ ...flash, type: "flash", life: 0.24 });
    effects.push({ ...flash, type: "label", life: 0.73, label, combo });
    for (let i = 0; i < (bomb ? 28 : 18); i++) {
      const dir = random() * TAU;
      const speed = (bomb ? 13 : 9) * (0.48 + 0.85 * random());
      effects.push({
        ...flash,
        type: i % 5 ? "drop" : "star",
        life: 0.27 + random() * 0.32,
        vx: Math.cos(dir) * speed,
        vy: Math.sin(dir) * speed - 2,
        color: bomb ? (i % 2 ? "#ff9530" : "#ff4833") : FRUIT[kind].juice,
        size: 0.045 + 0.1 * random(),
      });
    }
  }

  function resetInput() {
    breakPath();
    cursor.alpha = 0;
  }

  function breakPath() {
    pointer = null;
    lastSample = -1;
    trail.length = 0;
  }

  function resize(width, height) {
    if (width === w && height === h) return;
    w = width;
    h = height;
    resetInput();
    effects.length = 0;
  }

  function slice(from, to, hand, lag) {
    const since = Math.max(from.at, to.at - 0.08);
    for (let i = objects.length - 1; i >= 0; i--) {
      const item = objects[i];
      if (to.at < item.start || to.at > item.start + item.duration) continue;
      const bomb = item.kind === "bomb";
      const p = position(item, to.at, w, h);
      const reach = p.r * (hand ? (bomb ? 0.82 : 1.14) : 1.06);
      const before = position(item, since, w, h);
      if (!intersects(from, to, before, p, reach)) {
        // A camera frame can arrive after the fruit has moved. Also check the
        // recent path, but never extend a hazard or predict the player's hand.
        if (!hand || bomb || to.at - item.start < lag) continue;
        const earlier = position(item, Math.max(item.start, since - lag), w, h);
        const later = position(item, to.at - lag, w, h);
        if (!intersects(from, to, earlier, later, reach)) continue;
      }
      objects.splice(i, 1);
      burst(item.kind, p, Math.atan2(to.y - from.y, to.x - from.x));
      if (!lives) return;
    }
  }

  function trace(point, at, hand, held, lag) {
    if (!point?.active || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      // A missed camera frame always breaks the collision segment. Keep the
      // ring briefly so a single dropped detection doesn't flash the cursor.
      breakPath();
      return;
    }
    if (point.breakStroke) breakPath();
    if (hand && held && pointer) return;
    if (hand && at - lastSample > 0.18) breakPath();
    lastSample = at;
    const x = w * clamp(point.x, 0, 1),
      y = h * clamp(point.y, 0, 1);
    if (pointer) {
      // Anchor to the last accepted position. Tiny noise must not make a
      // visible scribble, but a sequence of small deliberate steps still cuts.
      const threshold = hand ? clamp(fruitRadius(w, h) * 0.1, 2.5, 8) : 0.5;
      if ((x - pointer.x) ** 2 + (y - pointer.y) ** 2 < threshold * threshold) return;
    } else {
      cursor.x = x;
      cursor.y = y;
    }
    const end = { x, y, at };
    trail.push(end);
    if (pointer) slice(pointer, end, hand, lag);
    pointer = end;
  }

  function moveCursor(dt, hand) {
    if (!pointer) {
      cursor.alpha = hand ? Math.max(0, cursor.alpha - dt / 0.095) : 0;
      return;
    }
    cursor.alpha = 1;
    // Only the visible marker eases between detections. At high render rates
    // it settles over the next few frames without extrapolating, overshooting,
    // or pulling the rendered tip more than a small fraction of a fruit behind.
    const dx = cursor.x - pointer.x,
      dy = cursor.y - pointer.y;
    const residual = hand
      ? Math.min(Math.exp(-dt / 0.011), (fruitRadius(w, h) * 0.14) / (Math.hypot(dx, dy) || 1))
      : 0;
    cursor.x = pointer.x + dx * residual;
    cursor.y = pointer.y + dy * residual;
  }

  function update(dt, input = {}) {
    if (over() || !(dt > 0) || !Number.isFinite(dt)) return;
    const previous = elapsed;
    elapsed = Math.min(60, elapsed + dt);
    if (60 - elapsed < 1e-8) elapsed = 60;
    if (elapsed - lastCut >= 1 - 1e-8) combo = 0;
    while (next <= elapsed && next < 59.4) spawn(next);

    // Preserve actual turns and timing even when a slow animation frame
    // contains a burst of samples. Camera timestamps use the performance
    // clock, so only the offsets within this batch belong in simulation time.
    if (dt > 0.14) resetInput();
    const samples = dt <= 0.14 ? input.samples : null;
    const count = samples?.length ?? 0;
    const last = samples?.[count - 1];
    const ended =
      last && last.active === input.active && (!last.active || (last.x === input.x && last.y === input.y));
    // Anchor the batch to its final capture time. A slow camera can deliver
    // a swipe after a fast fruit has moved several diameters on a phone.
    // Keep the sensor allowance for low latency or untrusted timestamps.
    const age = input.hand && Number.isFinite(last?.time) ? (now() - last.time) / 1000 : 0;
    const lag = age > 0.06 && age <= 0.18 ? age : 0.06;
    const span = last?.time - samples?.[0]?.time;
    const scale =
      ended && Number.isFinite(span) && span > 0 ? Math.min(0.001, (elapsed - previous) / span) : 0;
    for (let i = 0; i < count && lives; i++) {
      const point = samples[i];
      const at =
        scale && Number.isFinite(point?.time)
          ? clamp(elapsed - (last.time - point.time) * scale, previous, elapsed)
          : previous + ((i + 1) * (elapsed - previous)) / (count + (ended ? 0 : 1));
      trace(point, at, input.hand, false, lag);
    }
    if (lives && !ended) trace(input, elapsed, input.hand, samples?.length === 0, lag);
    moveCursor(dt, input.hand);

    for (let i = objects.length - 1; i >= 0; i--) {
      if (elapsed > objects[i].start + objects[i].duration) objects.splice(i, 1);
    }
    while (trail.length > 1 && (elapsed - trail[1].at > 0.17 || trail.length > 16)) trail.shift();
    for (let i = effects.length - 1; i >= 0; i--) {
      if (elapsed - effects[i].start >= effects[i].life) effects.splice(i, 1);
    }
    if (won()) sound("win");
  }

  return {
    update,
    resize,
    objects,
    effects,
    trail,
    cursor,
    resetInput,
    get elapsed() {
      return elapsed;
    },
    get damage() {
      return Math.max(0, 1 - (elapsed - hitAt) / 0.26);
    },
    state: () => ({ score, lives, time: 60 - elapsed, over: over(), won: won(), combo }),
  };
}

// Bake all fruit detail once. The hot path only rotates and draws the bitmaps.
const dark = "#172339";
const shine = "rgba(255,255,255,.88)";

function paint(ctx, path, fill, stroke, width) {
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill(path);
  }
  if (stroke) {
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke(path);
  }
}
function shape(ctx, d, ...style) {
  paint(ctx, new Path2D(d), ...style);
}
function oval(ctx, x, y, rx, ry, color, angle = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
  ctx.fill();
}
let glint;
function star(ctx, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  glint ??= new Path2D("M0 -1 Q.12 -.12 1 0 Q.12 .12 0 1 Q-.12 .12 -1 0 Q-.12 -.12 0 -1");
  paint(ctx, glint, color);
  ctx.restore();
}
function radial(ctx, colors) {
  const gradient = ctx.createRadialGradient(-41, -52, 0, -22, -23, 142);
  colors.forEach((c, n) => gradient.addColorStop(n / (colors.length - 1), c));
  return gradient;
}
function leaf(ctx) {
  shape(ctx, "M-7 -73 Q-18 -102 -6 -118 L7 -114 Q-3 -93 4 -75Z", "#854215", dark, 5);
  shape(ctx, "M0 -91 Q12 -139 72 -125 Q56 -72 0 -91Z", "#50cb27", "#123c30", 6);
  shape(ctx, "M2 -95 Q20 -135 68 -123 Q31 -116 2 -95", "#bcfb43");
  shape(ctx, "M2 -92 Q18 -105 51 -116 Q16 -95 2 -90", "#188a43");
}
function drawHazard(ctx) {
  // A high-contrast, monochrome warning symbol remains clear in motion.
  shape(ctx, "M-13 -88 L-14 -113 H16 V-87Z", "#53627e", dark, 7);
  shape(ctx, "M0 -113 Q0 -145 42 -125", null, dark, 14);
  shape(ctx, "M0 -113 Q0 -145 42 -125", null, "#ffc362", 7);
  shape(
    ctx,
    "M41 -152 L48 -136 L70 -138 L57 -123 L71 -108 L49 -111 L39 -94 L35 -115 L15 -115 L29 -127 L20 -147 L37 -138Z",
    "#ffbd14",
    "#fb4337",
    5,
  );
  star(ctx, 43, -127, 16, "#fffddc");
  shape(
    ctx,
    "M-32 40 Q-89 -37 0 -50 Q87 -37 32 40 H23 V53 H11 V42 H6 V53 H-6 V42 H-11 V53 H-23 V40Z",
    "#ffefe6",
    "#160f23",
    4,
  );
  shape(ctx, "M-36 -18 L-6 -2 Q-29 22 -36 -18 M36 -18 L6 -2 Q29 22 36 -18 M0 10 L8 24 L-8 24Z", "#1d1632");
}

function whole(ctx, kind) {
  const skin = radial(ctx, FRUIT[kind].colors);
  const outline = new Path2D();
  if (kind === "apple") {
    outline.addPath(
      new Path2D("M0 -73 C-81 -113 -124 -32 -74 62 Q-48 107 0 87 Q42 105 74 62 C124 -32 81 -113 0 -73Z"),
    );
  } else {
    const rx = kind === "pineapple" ? 81 : 93;
    outline.ellipse(0, 0, rx, kind === "watermelon" ? 88 : 93, 0, 0, TAU);
  }
  ctx.shadowColor = "#0a123d77";
  ctx.shadowOffsetY = 8;
  ctx.shadowBlur = 7;
  paint(ctx, outline, skin, kind === "bomb" ? "#ff5239" : dark, 8);
  ctx.shadowColor = "transparent";
  ctx.save();
  ctx.clip(outline);
  if (kind === "watermelon") {
    const stripe = radial(ctx, ["#7ad735", "#36b12a", "#0c8632", "#075040"]);
    for (let i = -2; i <= 2; i++) {
      const bend = i * 44;
      shape(
        ctx,
        `M${i * 6 - 3} -95 Q${bend * 2 - 19} -26 ${bend - 8} 5 Q${bend * 1.3 - 13} 49 ${i * 5 - 3} 95
        Q${bend * 1.8 + 17} 48 ${bend + 9} 0 Q${bend * 1.3 + 9} -46 ${i * 6 + 3} -95`,
        stripe,
      );
    }
  } else if (kind === "orange") {
    for (let i = 0; i < 142; i++) {
      const x = 90 * Math.cos(i * 18.2),
        y = 90 * Math.sin(i * 7.95);
      oval(ctx, x, y + 2.5, 2, 2, "#ffed7f59");
      oval(ctx, x, y, 1.8, 1.7, "#cd520738");
    }
  } else if (kind === "pineapple") {
    for (let i = -200; i <= 200; i += 43) {
      for (const dir of [1, -1]) {
        shape(ctx, `M${i - dir * 90} -95 l${dir * 180} 190`, null, "#d36b16aa", 5);
        shape(ctx, `M${i - dir * 90} -100 l${dir * 180} 190`, null, "#fff793ab", 3);
      }
    }
  }
  // Reflected sunlight and a broad specular highlight give volume as fruit spin.
  shape(ctx, "M-60 52 Q15 110 82 8 Q55 112 -60 52", "#fff1a13b");
  shape(ctx, "M-74 -9 Q-87 -73 0 -78 Q-33 -76 -47 -38 Q-57 -12 -74 -9", "#fff8ea36");
  oval(ctx, -49, -44, 24, 10, "#ffffffaf", -0.7);
  oval(ctx, -68, -16, 5, 7, "#ffffff8b", 0.4);
  ctx.restore();
  paint(ctx, outline, null, kind === "bomb" ? "#ff7c49" : "#1323439a", 3.5);
  if (kind === "bomb") {
    drawHazard(ctx);
  } else {
    if (kind === "apple" || kind === "orange") leaf(ctx);
    if (kind === "pineapple") {
      shape(
        ctx,
        "M-16 -65 Q-37 -89 -68 -112 Q-33 -114 -21 -98 L-26 -143 Q3 -124 2 -99 Q17 -137 44 -144 L31 -105 Q44 -118 67 -109 L18 -66Z",
        "#36b950",
        dark,
        6,
      );
      shape(
        ctx,
        "M-16 -65 L-51 -106 L-10 -81 L-19 -123 L5 -89 L35 -131 L17 -83 L46 -104 L13 -67Z",
        "#a6ef44",
      );
    }
    star(ctx, -29, -54, 16, shine);
  }
}

function half(ctx, kind) {
  const orange = kind === "orange";
  const melon = kind === "watermelon";
  const core = melon ? "#fc3853" : orange ? "#ff990d" : kind === "apple" ? "#fff0b8" : "#ffdd36";
  shape(ctx, "M19 -92 C126 -92 126 92 19 92Z", radial(ctx, FRUIT[kind].colors), dark, 6);
  // The fresh cut is an angled disk. The second copy is rotated by pi.
  ctx.translate(19, 0);
  ctx.scale(0.57, 1);
  oval(ctx, 0, 0, 97, 97, dark);
  oval(ctx, 0, 0, 92, 92, FRUIT[kind].colors[2]);
  oval(ctx, 0, 0, 86, 86, "#fff7cb");
  oval(ctx, 0, 0, 76, 76, core);
  if (orange) {
    for (let i = 0; i < 9; i++) {
      shape(ctx, "M0 0 L0 -78", null, "#fff1c1", 4);
      shape(ctx, "M4 -69 Q25 -69 38 -56", null, "#ffdb62", 5);
      ctx.rotate(TAU / 9);
    }
    oval(ctx, 0, 0, 14, 14, "#fff8cb");
  } else if (melon) {
    oval(ctx, 0, 0, 31, 31, "#ff5566");
    for (let i = 0; i < 12; i++) {
      oval(ctx, 0, i % 2 ? 46 : 58, 4, 8, "#42192d");
      ctx.rotate(TAU / 12);
    }
  } else if (kind === "apple") {
    oval(ctx, 0, 0, 32, 27, "#ffda80");
    oval(ctx, -12, 0, 6, 13, "#693110", -0.32);
    oval(ctx, 12, 0, 6, 13, "#693110", 0.32);
  } else {
    oval(ctx, 0, 0, 27, 27, "#fff4ae");
    for (let i = 0; i < 18; i++) {
      shape(ctx, "M0 43 L0 78", null, "#ffc12b", 4);
      ctx.rotate(TAU / 18);
    }
  }
  star(ctx, -35, -47, 14, shine);
}

function makeSprites(doc) {
  const sprites = {};
  for (const kind of Object.keys(FRUIT)) {
    for (const cut of kind === "bomb" ? [false] : [false, true]) {
      const sheet = doc.createElement("canvas");
      sheet.width = sheet.height = 320;
      const ctx = sheet.getContext("2d");
      ctx.translate(160, 160);
      ctx.lineJoin = ctx.lineCap = "round";
      if (cut) half(ctx, kind);
      else whole(ctx, kind);
      sprites[kind + (cut ? "Half" : "")] = sheet;
    }
  }
  return sprites;
}

function sprite(ctx, image, p) {
  const side = 3.2 * p.r;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle);
  ctx.drawImage(image, -side / 2, -side / 2, side, side);
  ctx.restore();
}

function drawEffect(ctx, sprites, e, elapsed) {
  const t = elapsed - e.start,
    f = t / e.life;
  const { x, y, r } = e;
  ctx.globalAlpha = Math.min(1, (1 - f) * 3);
  if (e.type === "flash") {
    const bomb = e.kind === "bomb";
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(e.angle);
    ctx.globalAlpha = (1 - f) * 0.85;
    const extent = (1.14 + 1.2 * f) * r;
    if (bomb) {
      for (let i = 0; i < 14; i++) {
        ctx.rotate(TAU / 14);
        const height = extent * (1 + (i % 2) * 0.4);
        ctx.fillStyle = "#ff7031";
        ctx.beginPath();
        ctx.moveTo(-r * 0.6, 0);
        ctx.lineTo(0, -height);
        ctx.lineTo(r * 0.6, 0);
        ctx.fill();
      }
      oval(ctx, 0, 0, extent * 0.52, extent * 0.52, "#ffffc8");
    } else {
      oval(ctx, 0, 0, extent * 1.4, r * 0.12 * (1 - f), "#ffffff");
    }
    ctx.strokeStyle = bomb ? "#ffd64d" : "#fffde7";
    ctx.lineWidth = r * 0.08 * (1 - f);
    ctx.beginPath();
    ctx.arc(0, 0, extent, 0, TAU);
    ctx.stroke();
    ctx.restore();
  } else if (e.type === "label") {
    const bomb = e.kind === "bomb";
    const fontSize = clamp(r * 0.8, 22, 64);
    ctx.save();
    ctx.translate(x, y - r * (0.38 + 1.45 * f));
    const bounce = 1 + 0.32 * Math.sin(Math.min(1, f * 4) * Math.PI);
    ctx.scale(bounce, bounce);
    ctx.rotate(-0.11);
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    ctx.font = `400 ${fontSize}px "Lilita One", "Arial Black", sans-serif`;
    ctx.strokeStyle = dark;
    ctx.lineWidth = fontSize * 0.23;
    ctx.strokeText(e.label, 0, 0);
    ctx.fillStyle = bomb ? "#ff565c" : "#ffffff";
    ctx.fillText(e.label, 0, 0);
    if (e.combo > 1) {
      const text = `${e.combo}× COMBO`;
      ctx.font = `400 ${fontSize * 0.53}px "Lilita One", "Arial Black", sans-serif`;
      ctx.strokeText(text, 0, fontSize * 0.7);
      ctx.fillStyle = "#ffde35";
      ctx.fillText(text, 0, fontSize * 0.7);
    }
    ctx.restore();
  } else {
    const tx = x + e.vx * t * r,
      ty = y + (e.vy * t + 10 * t * t) * r;
    if (e.type === "half") {
      sprite(ctx, sprites[e.kind + "Half"], { x: tx, y: ty, r, angle: e.angle + t * e.spin });
    } else {
      const size = e.size * r * (1 - f);
      if (e.type === "drop") {
        const angle = Math.atan2(e.vy + 20 * t, e.vx);
        oval(ctx, tx, ty, 1.54 * size, size, e.color, angle);
        oval(ctx, tx - size * 0.29, ty - size * 0.44, size * 0.43, size * 0.25, shine);
      } else {
        star(ctx, tx, ty, size * 2.8, "#fff6a2");
      }
    }
  }
  ctx.globalAlpha = 1;
}

function drawTrail(ctx, trail, pointer, elapsed, r) {
  if (!pointer.alpha) return;
  ctx.save();
  ctx.globalAlpha = pointer.alpha;
  ctx.lineCap = "round";
  for (const [stroke, factor] of [
    ["#009ff3bb", 0.32],
    ["#7dfff9", 0.22],
    ["#fff", 0.1],
  ]) {
    ctx.strokeStyle = stroke;
    for (let i = 1; i < trail.length; i++) {
      const from = trail[i - 1],
        to = i === trail.length - 1 ? pointer : trail[i];
      // Age, rather than sample count, controls taper at uneven camera rates.
      const weight = 1 - (elapsed - trail[i].at) / 0.17;
      if (weight <= 0) continue;
      ctx.lineWidth = weight * factor * r;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#fff";
  ctx.beginPath();
  ctx.arc(pointer.x, pointer.y, Math.max(11, r * 0.24), 0, TAU);
  ctx.stroke();
  oval(ctx, pointer.x, pointer.y, r * 0.16, r * 0.16, "#0488bf");
  oval(ctx, pointer.x, pointer.y, r * 0.11, r * 0.11, "#fff");
  ctx.restore();
}

export function createGame({ canvas, sound }) {
  const ctx = canvas.getContext("2d", { alpha: true });
  const round = createRound({ sound });
  let sprites,
    w,
    h,
    dpr,
    renderedAt = -1,
    hand = false,
    disposed = false;
  function resize() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    // Reserve bandwidth for hand inference. Only the effects layer is
    // downsampled, leaving the HUD and painted backdrop at native resolution.
    const budget = hand ? 1_350_000 : 2_400_000;
    const scale = Math.min(globalThis.devicePixelRatio || 1, 2, Math.sqrt(budget / (width * height)));
    if (w === width && h === height && dpr === scale) return;
    w = width;
    h = height;
    dpr = scale;
    renderedAt = -1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    round.resize(w, h);
  }
  resize();

  function render() {
    if (disposed) return;
    resize();
    const { elapsed, damage, trail, effects } = round;
    if (renderedAt === elapsed) return; // Countdown or paused frame.
    renderedAt = elapsed;
    sprites ??= makeSprites(canvas.ownerDocument);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    if (damage) {
      ctx.globalAlpha = 0.19 * damage;
      ctx.fillStyle = "#ff173f";
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      ctx.translate(6 * damage * Math.cos(110 * elapsed), 4 * damage * Math.sin(124 * elapsed));
    }
    for (const e of effects) if (e.type !== "label") drawEffect(ctx, sprites, e, elapsed);
    for (const item of round.objects) {
      if (elapsed < item.start) continue;
      const p = position(item, elapsed, w, h);
      if (item.kind === "bomb") {
        ctx.strokeStyle = "#ff784a";
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.58 + Math.sin(16 * elapsed) * 0.25;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (1.17 + Math.sin(16 * elapsed) * 0.06), 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      sprite(ctx, sprites[item.kind], p);
    }
    for (const e of effects) if (e.type === "label") drawEffect(ctx, sprites, e, elapsed);
    ctx.restore();
    drawTrail(ctx, trail, round.cursor, elapsed, fruitRadius(w, h));
  }

  return {
    render,
    update(dt, input) {
      if (disposed) return;
      hand = !!input?.hand;
      round.update(dt, input);
    },
    getState: round.state,
    resetInput() {
      renderedAt = -1;
      round.resetInput();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      round.objects.length = round.trail.length = round.effects.length = 0;
      sprites = null;
    },
  };
}
