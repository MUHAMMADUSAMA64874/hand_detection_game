// A pilot is a small set of art choices. Never persist camera pixels, URLs,
// coordinates, model output or measurements. The same recipe works in 2D and 3D.
const key = "motion.pilot.v1";
const clamp = (v, a, b) => Math.max(a, Math.min(v, b));
const tone = ["#ffe0be", "#ffcc96", "#f5ae72", "#d98c5d", "#b76a43", "#8c4a32", "#623326"];
const shades = ["#222038", "#503031", "#864132", "#bc5931", "#efb549", "#c8c2bc"];
export const choices = {
  cut: ["Quiff", "Waves", "Short", "Swept", "Long", "Shaved"],
  beard: ["None", "Stubble", "Full", "Goatee", "Moustache"],
  color: ["Midnight", "Espresso", "Chestnut", "Copper", "Golden", "Silver"],
  tone: ["1", "2", "3", "4", "5", "6", "7"],
  specs: ["Off", "On"],
  mood: ["Grin", "Smile", "Determined"],
};
const limits = {
  ...Object.fromEntries(Object.entries(choices).map(([k, v]) => [k, v.length])),
  width: 3,
  eyes: 3,
  brow: 3,
  length: 3,
};
export function validateStyle(value) {
  if (!value || Object.keys(value).length !== Object.keys(limits).length) return null;
  for (const [k, n] of Object.entries(limits)) {
    if (!Number.isInteger(value[k]) || value[k] < 0 || value[k] >= n) return null;
  }
  return value;
}
export function loadStyle() {
  try {
    return validateStyle(JSON.parse(localStorage.getItem(key)));
  } catch {
    return null;
  }
}
export function saveStyle(style) {
  try {
    if (style == null) localStorage.removeItem(key);
    else if (validateStyle(style)) localStorage.setItem(key, JSON.stringify(style));
    else return false;
    return true;
  } catch {
    return false;
  } // A blocked store still allows the current session.
}

// Input is a mirrored, square crop. Take small samples relative to the eye line
// so the wall and shirt don't color the pilot. Manual crops can omit points.
export function pilotStyle(pixels, points = []) {
  const w = Math.sqrt(pixels.length / 4);
  if (!Number.isInteger(w) || w < 8) throw new RangeError("Expected a square portrait");
  const valid =
    points.length >= 4 && points.slice(0, 4).every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y));
  const [a, b, , mouth] = valid
    ? points
    : [{ x: 0.35, y: 0.46 }, { x: 0.65, y: 0.46 }, null, { x: 0.5, y: 0.72 }];
  const left = a.x < b.x ? a : b,
    right = a.x < b.x ? b : a;
  const cx = clamp((a.x + b.x) / 2, 0.3, 0.7),
    cy = clamp((a.y + b.y) / 2, 0.28, 0.65);
  const dx = clamp(right.x - left.x, 0.21, 0.46),
    dy = clamp(right.y - left.y, -0.12, 0.12);
  const lip = clamp((mouth.y - cy) / dx, 0.58, 1.13);
  function mean(x, y, rx = 0.095, ry = 0.085) {
    const col = [0, 0, 0];
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) {
        const u = x + (i * rx) / 2,
          v = y + (j * ry) / 2;
        const ix = clamp(Math.floor((cx + dx * u - dy * v) * w), 0, w - 1);
        const iy = clamp(Math.floor((cy + dy * u + dx * v) * w), 0, w - 1);
        const at = (iy * w + ix) * 4;
        for (let c = 0; c < 3; c++) col[c] += pixels[at + c] / 25;
      }
    return col;
  }
  const light = ([r, g, b]) => r * 0.3 + g * 0.56 + b * 0.14;
  const sample = (...args) => light(mean(...args));
  const both = (x, y) => (sample(-x, y) + sample(x, y)) / 2;
  const cheek = both(0.54, 0.34);
  const skin = Math.max(cheek, sample(0, -0.33), sample(0, 0.24));
  const exposed = Math.max(cheek, skin * 0.92, 18);
  const [r, g, bl] = mean(0, -0.94, 0.23, 0.1);
  // Bright backgrounds can wash out the top of a dark hairstyle. Sample
  // above the temples too and prefer a short cut when the signal is weak.
  const backlit = (sample(-1.45, -0.48) + sample(1.45, -0.48)) / 2 > exposed * 1.65;
  const hair = Math.min(light([r, g, bl]), both(0.62, -0.85), both(0.76, -0.65));
  const color =
    hair < 62 || (hair < 95 && bl >= r * 0.96)
      ? 0
      : hair < 95
        ? 1
        : r > g * 1.35
          ? 3
          : hair < 142
            ? 2
            : bl > r * 0.86
              ? 5
              : 4;
  const shade = (x, y) => both(x, y) / exposed;
  const side = shade(0.63, lip + 0.04);
  const chin = shade(0.24, lip + 0.3);
  const upper = shade(0.22, lip - 0.105);
  const beard =
    (side < 0.69 && chin < 0.7) || (backlit && side < 0.82 && chin < 0.8 && upper < 0.87)
      ? 2
      : chin < 0.59 && upper < 0.78
        ? 3
        : side < 0.82 && chin < 0.8
          ? 1
          : upper < 0.59 && side > 0.81
            ? 4
            : 0;
  const high = shade(0.36, -1.04),
    fringe = shade(0.43, -0.57);
  const cut =
    shade(1.04, 0.76) < 0.49 && shade(1.04, 0.16) < 0.57
      ? 4
      : backlit && hair < 98 && exposed < 124
        ? 0
        : hair > exposed * 0.92 && fringe > 0.85 && !backlit
          ? 5
          : high > 0.85
            ? 2
            : Math.abs(sample(-0.57, -0.71) - sample(0.57, -0.71)) > exposed * 0.32
              ? 3
              : fringe < 0.66
                ? 1
                : 0;
  const jaw = shade(0.79, lip);
  const brow = shade(0.46, -0.21);
  const lum = clamp(skin + (backlit && skin < 155 ? (155 - skin) * 0.53 : 0), 0, 255);
  return {
    cut,
    beard,
    color,
    tone: clamp(Math.round((218 - lum) / 28), 0, 6),
    specs: 0,
    mood: lip > 0.91 ? 0 : 1,
    width: jaw < 0.54 ? 0 : jaw > 1.25 ? 1 : 2,
    eyes: dx < 0.28 ? 0 : dx > 0.335 ? 2 : 1,
    brow: brow < 0.68 ? 2 : brow < 0.85 ? 1 : 0,
    length: lip < 0.74 ? 0 : lip > 0.91 ? 2 : 1,
  };
}

function mix(a, b, t) {
  const channel = (s, i) => parseInt(s.slice(i, i + 2), 16);
  return (
    "#" +
    [1, 3, 5]
      .map((i) =>
        Math.round(channel(a, i) * (1 - t) + channel(b, i) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

// Original cel-shaded artwork. Only rasterize once per appearance change.
export function drawPilot(style) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 160;
  canvas.setAttribute("aria-label", "Your cartoon pilot");
  canvas.setAttribute("role", "img");
  const c = canvas.getContext("2d");
  const ink = "#141931",
    white = "#fffbef",
    skin = tone[style.tone],
    hair = shades[style.color];
  const shadow = mix(skin, "#91233a", 0.3),
    glow = mix(skin, "#fff4c2", 0.36);
  const edge = mix(hair, ink, 0.46),
    streak = mix(hair, "#ffe1a1", 0.22);
  c.lineJoin = c.lineCap = "round";
  function paint(p, fill, width = 0, line = ink) {
    if (fill) {
      c.fillStyle = fill;
      c.fill(p);
    }
    if (width) {
      c.strokeStyle = line;
      c.lineWidth = width;
      c.stroke(p);
    }
  }
  function path(d, ...colors) {
    paint(new Path2D(d), ...colors);
  }
  function oval(x, y, rx, ry, ...colors) {
    const p = new Path2D();
    p.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    paint(p, ...colors);
  }
  function pair(draw) {
    for (const dir of [-1, 1]) {
      c.save();
      c.translate(80, 0);
      c.scale(dir, 1);
      draw(dir);
      c.restore();
    }
  }
  const w = 0.93 + style.width * 0.053;
  c.translate(80, 81);
  c.scale(w, 0.96 + style.length * 0.036);
  c.translate(-80, -81);
  const long = style.cut === 4;
  if (long)
    path(
      "M24 47 Q4 85 14 118 L7 134 Q24 150 49 142 L113 142 Q143 150 153 129 L146 123 Q155 83 136 47Z",
      hair,
      5,
    );
  pair(() => {
    oval(56, 101, 13, 16, skin, 5);
    oval(58, 104, 6, 9, shadow);
  });
  const jaw = "M25 74 Q23 26 80 26 Q137 26 135 74 L133 104 Q132 133 110 143 Q80 158 50 143 Q28 133 27 104Z";
  path(jaw, skin, 5);
  c.save();
  c.clip(new Path2D(jaw));
  path("M15 18 H150 V155 H22 L21 88 Q33 135 78 140 Q122 138 123 90 L122 64 Q71 50 28 75Z", shadow);
  oval(56, 73, 19, 8, glow);
  pair(() => {
    oval(38, 110, 10, 5, mix(skin, "#fa4545", 0.39));
    oval(37, 108, 4, 1.7, glow);
  });
  const fuzz = style.beard;
  if (fuzz === 1 || fuzz === 2) {
    path(
      "M23 77 L34 92 Q37 111 54 115 Q60 117 65 124 L95 124 Q100 116 106 115 Q123 111 126 91 L137 76 V159 H20Z",
      fuzz === 2 ? hair : mix(shadow, hair, 0.45),
    );
    if (fuzz === 2) path("M22 107 Q42 137 65 141 L60 137 Q98 148 131 115 L130 154 H20Z", edge);
  }
  if (fuzz === 3) path("M59 124 Q80 132 101 124 L98 150 H62Z", hair);
  c.restore();
  path(jaw, null, 5);
  const cuts = [
    "M27 93 Q9 62 23 41 L11 33 33 31 Q29 12 60 11 L51 3 Q88 2 101 15 L101 6 Q145 17 138 54 L131 91 123 66 118 47 Q104 60 67 58 L77 49 Q57 60 39 57Z",
    "M28 94 Q10 82 19 60 Q3 46 24 32 Q18 9 49 17 Q60 -2 80 11 Q105 -2 115 18 Q141 12 137 36 Q154 46 138 65 L131 92 122 61 Q97 68 87 52 Q74 70 55 57 L40 62Z",
    "M27 89 Q7 40 39 23 Q80 3 122 26 Q146 42 133 90 L120 57 101 50 69 54 47 51 36 64Z",
    "M26 102 Q11 75 18 43 L10 47 Q23 9 67 10 L109 10 100 17 Q145 14 141 64 L132 96 119 60 104 43 Q94 65 56 67 L64 57 Q43 73 32 67Z",
    "M22 110 Q-2 49 34 21 Q54 5 87 13 Q149 1 143 85 L135 118 119 75 112 55 Q87 63 76 49 Q66 67 37 72Z",
    "M26 81 Q16 17 80 17 Q144 17 134 81 L122 62 Q80 40 35 62Z",
  ];
  path(cuts[style.cut], style.cut === 5 ? skin : hair, 5);
  if (style.cut !== 5) {
    c.save();
    c.clip(new Path2D(cuts[style.cut]));
    path("M17 33 Q31 10 68 14 L58 8 Q84 10 95 23 Q70 18 50 27 L56 20Z", streak);
    path("M113 42 Q130 65 145 34 V95 L125 96Z", edge);
    c.restore();
  }
  // Blue flight goggles rest on the hair, leaving the brows and eyes visible.
  c.save();
  c.translate(80, 40);
  c.rotate(-0.048);
  c.translate(-80, -40);
  path("M19 47 Q80 30 141 47", null, 11, ink);
  pair(() => {
    path("M4 36 Q4 27 13 26 L44 24 Q54 24 54 34 L51 49 Q50 55 41 56 L15 55 Q4 54 4 47Z", "#2350a9", 5);
    path("M10 35 Q10 31 17 31 L46 29 45 44 Q44 49 38 49 L12 48Z", "#19c6fb");
    path("M11 36 L45 32 46 29 15 30Z", "#9ffffc");
    path("M18 48 28 30 36 30 26 48Z", "#a7ffff");
  });
  c.restore();
  const gap = 21 + style.eyes * 3;
  pair((dir) => {
    c.translate(gap, 0);
    oval(0, 93, 14, 16, white, 3.6);
    oval(-2, 94, 9.6, 13, ink);
    oval(-2, 100, 6, 5, mix(hair, "#c45d27", 0.52));
    oval(-2 - 3 * dir, 89, 4.2, 4.2, "#ffffff");
    oval(-2 + 3 * dir, 97, 1.8, 1.8, "#fff4c6");
    const tip = style.mood === 2 ? 76 : 70 + dir;
    path("M-13 " + tip + " Q-1 64 14 69", null, 4 + style.brow * 1.7, edge);
    if (style.specs) {
      const lens = new Path2D();
      lens.roundRect(-20, 74, 41, 37, 11);
      paint(lens, "#6bdfff26", 4.6);
      path("M-13 82 H-6", null, 3, "#ffffff");
    }
  });
  if (style.specs) path("M74 87 Q80 83 86 87", null, 4.5);
  path("M80 99 L74 111 Q80 116 87 110", shadow, 2.4, mix(shadow, ink, 0.32));
  if (fuzz >= 2)
    path("M80 119 Q61 110 50 129 Q61 126 67 131 L80 126 95 131 110 128 Q99 110 80 119Z", hair, 2, edge);
  const grin = style.mood === 0;
  const lipColor = fuzz === 2 || fuzz === 3 ? mix(skin, "#ffd596", 0.8) : ink;
  if (grin) {
    path("M62 122 Q80 126 98 121 Q94 141 78 140 Q65 139 62 122Z", "#602143", 3, lipColor);
    path("M66 124 Q78 127 94 123 L91 129 Q79 132 68 129Z", white);
    path("M71 136 Q82 130 87 136 Q79 141 71 136Z", "#ff6e70");
  } else {
    path(style.mood === 1 ? "M65 124 Q79 137 96 121" : "M69 127 Q84 129 95 121", null, 4.8, lipColor);
  }
  return canvas;
}
