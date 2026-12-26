import { clamp } from "./sky-world.js";

// A tiled panorama shared by the GPU and Canvas renderers, baked once per run.
export function makeSky() {
  const sky = document.createElement("canvas");
  sky.width = 2304;
  sky.height = 960;
  const ctx = sky.getContext("2d"),
    w = sky.width,
    h = sky.height;
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  for (const [y, tint] of [
    [0, "#3299ed"],
    [0.42, "#6be5ff"],
    [0.61, "#fff9cf"],
    [0.9, "#88f4de"],
    [1, "#30c6d7"],
  ])
    grad.addColorStop(y, tint);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  function poly(col, ...p) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.closePath();
    ctx.fill();
  }
  function disc(x, y, r, col) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const sun = ctx.createRadialGradient(1560, 296, 18, 1560, 296, 360);
  sun.addColorStop(0, "#fffed8f0");
  sun.addColorStop(1, "#fffcdb00");
  ctx.fillStyle = sun;
  ctx.fillRect(1200, 0, 720, 720);
  disc(1560, 296, 69, "#ffffdd");
  for (let i = 0; i < 24; i++) {
    const angle = (i * Math.PI) / 12;
    poly(
      "#ffffff15",
      1560,
      296,
      1560 + Math.cos(angle) * 1500,
      296 + Math.sin(angle) * 1500,
      1560 + Math.cos(angle + 0.145) * 1500,
      296 + Math.sin(angle + 0.145) * 1500,
    );
  }
  let seed = 84;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Wrapping all artwork on both ends keeps the horizon seamless during travel.
  function tile(x, y, draw) {
    const start = seed;
    for (const off of [-w, 0, w]) {
      ctx.save();
      ctx.translate(x + off, y);
      seed = start;
      draw();
      ctx.restore();
    }
  }
  function cloud(size) {
    ctx.scale(size, size);
    for (const [x, y, r] of [
      [-116, -22, 34],
      [-61, -44, 56],
      [-3, -77, 88],
      [57, -44, 58],
      [111, -31, 45],
      [162, -15, 24],
    ]) {
      disc(x, y + 9, r, "#c9f7ff");
      disc(x, y - 5, r, "#fbfffd");
      disc(x - 9, y - 6, r * 0.79, "#ffffff");
    }
    poly("#e1faff", -176, 8, -116, -10, 124, -6, 190, 8, 86, 24, -79, 24);
    poly("#ffffff", -203, 8, -135, 0, 133, 0, 207, 8, 103, 12, -160, 12);
  }
  for (let i = 0; i < 20; i++) {
    const size = 0.24 + rnd() * 0.76;
    tile((i * w) / 20, 218 + rnd() * 236, () => cloud(size));
  }
  for (let i = 0; i < 21; i++) {
    const r = rnd() * 3 + 4;
    tile(rnd() * w, 160 + 220 * rnd(), () => {
      ctx.scale(r, r);
      poly("#498bb8", -2, -0.6, -1, -0.6, 0, -0.13, 1, -0.78, 2, -0.9, 1, -0.5, 0, 0.23, -1, -0.32);
    });
  }
  for (let level = 0; level < 3; level++) {
    const step = w / (16 - level * 3);
    const [l, m, d] = [
      ["#bbf5ef", "#94dee7", "#7fcae6"],
      ["#89e4dc", "#5cc8ce", "#58afc4"],
      ["#55c9be", "#3cabb5", "#3297a9"],
    ][level];
    for (let i = 0; i < Math.round(w / step); i++) {
      tile(i * step, 675 + level * 127, () => {
        const h = 135 + 240 * rnd(),
          base = step * 0.85,
          cap = base * (0.16 + rnd() * 0.22);
        poly(m, -base, 0, -cap, -h, cap, -h, base, 0, base, 320, -base, 320);
        poly(d, 0, -h, cap, -h, base, 0, base * 0.18, 0, base * 0.14, -h * 0.48);
        poly(l, -base, 0, -cap, -h, 0, -h, -base * 0.27, -h * 0.56, -base * 0.33, -h * 0.35);
        poly(d, 0, -h * 0.6, -base * 0.25, -h * 0.5, -base * 0.34, 0);
        for (let j = 0; j < 8; j++) {
          const x = rnd() * cap * 2 - cap,
            y = -h + (rnd() - 0.5) * 12;
          disc(x, y, 12 + rnd() * 17, x > 0 ? m : l);
        }
        if (i % 3 === 1) {
          poly("#b6fbff", -cap * 0.7, -h, -cap * 0.3, -h, -cap * 0.3, h, -cap, h);
          poly("#e3ffff", -cap * 0.7, -h, -cap * 0.53, -h, -cap * 0.7, h, -cap, h);
        }
      });
    }
  }
  const mist = ctx.createLinearGradient(0, 510, 0, 960);
  mist.addColorStop(0, "#cbffff00");
  mist.addColorStop(1, "#b7faffbd");
  ctx.fillStyle = mist;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 0.53;
  for (let i = 0; i < 8; i++) tile(i * 288, 920 + rnd() * 85, () => cloud(1.05 + rnd() * 0.47));
  return sky;
}

function ellipse(ctx, x, y, w, h, tint) {
  ctx.fillStyle = tint;
  ctx.beginPath();
  ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  ctx.fill();
}
function drawIsland(ctx, p, s) {
  ctx.save();
  ctx.translate(p.left, p.y);
  const w = p.width;
  ctx.fillStyle = "#603b53";
  ctx.fillRect(0, -1.3, w, 1.24);
  ctx.fillStyle = "#b3614a";
  ctx.fillRect(0.04, -1.13, w - 0.08, 1.1);
  for (let i = 0; i < Math.ceil(w); i++) {
    const a = w / Math.ceil(w);
    ctx.fillStyle = i % 2 ? "#8e4845" : "#6b3d4b";
    ctx.fillRect(i * a + 0.15, -1.32 + Math.sin(i * 3) * 0.2, a * 0.77, 0.46);
    ctx.fillStyle = i % 2 ? "#ee9454" : "#cb7046";
    ctx.fillRect(i * a + 0.01, -0.8, a - 0.1, 0.36);
    ctx.fillStyle = "#518c39";
    ctx.fillRect(i * a + 0.07, -0.54, a - 0.19, 0.47);
  }
  if (p.kind !== "finish") {
    ctx.lineWidth = 0.061;
    ctx.strokeStyle = "#ffffb4";
    for (const x of [w - 0.85, w - 0.55]) {
      ctx.beginPath();
      ctx.moveTo(x, -0.46);
      ctx.lineTo(x + 0.16, -0.62);
      ctx.lineTo(x, -0.78);
      ctx.stroke();
    }
  }
  ctx.fillStyle = "#319953";
  ctx.fillRect(0, -0.35, w, 0.35);
  ctx.fillStyle = "#86d833";
  ctx.fillRect(0, -0.22, w, 0.22);
  ctx.fillStyle = "#d6fb59";
  ctx.fillRect(0, -0.095, w, 0.095);
  if (p.kind === "flag" || p.kind === "finish") {
    const finish = p.kind === "finish";
    ctx.fillStyle = "#5a3447";
    ctx.fillRect(w / 2, -0.04, 0.1, 2.4);
    ctx.fillStyle = s.islands[s.atFlag].mid >= p.mid ? "#00d9bc" : "#ff574d";
    ctx.fillRect(w / 2, 1.6, 1.2, 0.75);
    if (finish)
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 3; j++) {
          ctx.fillStyle = (i + j) % 2 ? "#cfefff" : "#122746";
          ctx.fillRect(w / 2 + i * 0.31, 1.55 + j * 0.28, 0.31, 0.28);
        }
    ellipse(ctx, w / 2 + 0.05, 2.45, 0.14, 0.14, "#ffee5d");
  }
  ctx.restore();
}

// Compose once at the crop's native resolution. The entire 160px square
// sits below the goggles. Both renderers reuse the same local helmet art.
export function makeHelmet(avatar) {
  const image = document.createElement("canvas");
  image.width = 224;
  image.height = 228;
  const ctx = image.getContext("2d");
  function plate(x, y, w, h, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }
  const ink = "#0d2452";
  for (const x of [0, 190]) {
    plate(x, 93, 34, 72, 12, ink);
    plate(x + 5, 98, 24, 62, 8, "#e93c25");
    plate(x + 5, 100, 24, 40, 7, "#ff9227");
    plate(x + 7, 102, 17, 8, 4, "#ffdd87");
  }
  plate(14, 16, 196, 212, 32, ink);
  plate(19, 20, 186, 202, 27, "#1455b8");
  plate(19, 20, 186, 188, 27, "#1f9dfb");
  plate(23, 39, 178, 178, 17, "#d4f6ff");
  plate(27, 43, 170, 170, 13, ink);
  ctx.drawImage(avatar, 32, 48, 160, 160);
  for (const x of [34, 114]) {
    plate(x, 0, 76, 45, 9, ink);
    plate(x + 5, 5, 66, 34, 5, "#1d53eb");
    plate(x + 10, 10, 56, 24, 3, "#25cbff");
    ctx.save();
    ctx.transform(1, 0, -0.42, 1, x + 31, 10);
    ctx.fillStyle = "#a1fbff";
    ctx.fillRect(0, 0, 12, 24);
    ctx.fillRect(16, 0, 4, 24);
    ctx.restore();
  }
  const scale = 1.26 / 160;
  return { image, width: image.width * scale, height: image.height * scale };
}

// Ease the taller helmet away from the HUD at the top of a jump.
// Portrait screens already have plenty of headroom.
export function portraitCameraY(s, v) {
  const rise = clamp(s.hero.y - s.cy, 0, 3);
  return v.cy + 0.18 * rise * rise * clamp(12 - v.height, 0, 1);
}

function drawHero(ctx, s, helmet) {
  const h = s.hero;
  ctx.save();
  ctx.translate(h.x, h.y);
  if (h.flash > 0) ctx.globalAlpha = 0.68;
  ctx.scale(h.face, 1 - h.squash);
  const wave = h.ground ? (Math.sin(h.gait) * Math.abs(h.vx)) / 6 : 0.78;
  ctx.fillStyle = "#fb3836";
  ctx.fillRect(-1, 0.78, 0.98, 0.17);
  for (const dir of [-1, 1]) {
    const x = dir * (0.17 + wave * (helmet ? 0.11 : 0.2));
    ctx.fillStyle = "#193662";
    ctx.fillRect(x - 0.14, 0.03 + Math.max(0, dir * wave * 0.14), 0.31, 0.34);
    ctx.fillStyle = "#ff761b";
    ctx.fillRect(x - 0.1, 0.24, 0.24, 0.29);
  }
  ctx.fillStyle = "#ed6320";
  ctx.fillRect(-0.31, 0.36, 0.65, 0.62);
  ctx.fillStyle = "#ff3a2c";
  ctx.fillRect(-0.42, 0.79, 0.78, 0.21);
  if (helmet) {
    ctx.fillStyle = "#12254a";
    ctx.fillRect(-0.31, 0.4, 0.65, 0.12);
    ctx.fillStyle = "#ffca29";
    ctx.fillRect(-0.06, 0.4, 0.21, 0.12);
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(dir * 0.32, 0.77);
      ctx.rotate(dir * (h.ground ? 0.45 - wave * 0.51 : 1.52));
      ctx.fillStyle = "#ff9b22";
      ctx.fillRect(-0.1, -0.3, 0.21, 0.32);
      ctx.fillStyle = "#fff7db";
      ctx.fillRect(-0.11, -0.39, 0.23, 0.11);
      ctx.fillStyle = "#ffb073";
      ctx.fillRect(-0.1, -0.55, 0.22, 0.17);
      ctx.restore();
    }
    // Undo the body's squash and direction flip before drawing the portrait.
    ctx.restore();
    ctx.save();
    ctx.translate(h.x + 0.025 * h.vx, h.y + 0.91 * (1 - h.squash) + helmet.height / 2);
    ctx.rotate(-h.vx * 0.008);
    ctx.scale(1, -1);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(helmet.image, -helmet.width / 2, -helmet.height / 2, helmet.width, helmet.height);
    ctx.restore();
    return;
  }
  ctx.fillStyle = "#532236";
  ctx.fillRect(-0.57, 1.1, 1.19, 0.97);
  for (let k = 0; k < 6; k++) {
    ctx.fillStyle = k % 2 ? "#783128" : "#572037";
    ctx.fillRect(-0.57 + k * 0.19, 1.9, 0.2, 0.37 - 0.04 * Math.abs(3 - k));
  }
  ctx.fillStyle = "#ffc083";
  ctx.fillRect(-0.48, 0.94, 1.02, 0.84);
  for (const x of [-0.17, 0.27]) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x - 0.12, 1.23, 0.25, 0.31);
    ctx.fillStyle = "#411f2b";
    ctx.fillRect(x - 0.065, 1.23, 0.16, 0.24);
    ctx.fillRect(x - 0.1, 1.57, 0.24, 0.07);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x - 0.06, 1.36, 0.064, 0.073);
  }
  ctx.fillStyle = "#611a2d";
  ctx.fillRect(-0.1, 1.06, 0.31, 0.11);
  ctx.fillStyle = "#fa4650";
  ctx.fillRect(-0.03, 1.06, 0.18, 0.04);
  for (const x of [-0.27, 0.33]) {
    ctx.fillStyle = "#173870";
    ctx.fillRect(x - 0.28, 1.73, 0.57, 0.43);
    ctx.fillStyle = "#3465ea";
    ctx.fillRect(x - 0.25, 1.78, 0.5, 0.35);
    ctx.fillStyle = "#34bcff";
    ctx.fillRect(x - 0.19, 1.82, 0.38, 0.26);
    ctx.fillStyle = "#8cfaff";
    ctx.fillRect(x - 0.12, 1.82, 0.11, 0.26);
  }
  ctx.restore();
}

// A low-cost renderer for browsers that have disabled hardware acceleration.
export function flatView(canvas, sky, avatar) {
  const ctx = canvas.getContext("2d", { alpha: false });
  const helmet = avatar && makeHelmet(avatar);
  return {
    render(s, v) {
      if (canvas.width !== v.w || canvas.height !== v.h) {
        canvas.width = v.w;
        canvas.height = v.h;
      }
      const scale = v.w / v.width;
      const sw = (sky.height * v.width) / v.height;
      const offset = (((0.32 + s.cx * 0.011) % 1) + 1) % 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (let x = -offset * sky.width; x < sw; x += sky.width)
        ctx.drawImage(sky, (x / sw) * v.w, 0, (sky.width / sw) * v.w, v.h);
      const cy = helmet ? portraitCameraY(s, v) : v.cy;
      ctx.setTransform(scale, 0, 0, -scale, v.w / 2 - v.cx * scale, v.h / 2 + cy * scale);
      const left = v.cx - v.width * 0.5 - 1;
      const right = v.cx + v.width * 0.5 + 1;
      for (const p of s.islands) if (p.right >= left && p.left <= right) drawIsland(ctx, p, s);
      for (const c of s.coins)
        if (!c.got && c.x >= left && c.x <= right) {
          const w = 0.16 + Math.abs(Math.sin(s.elapsed * 3 + c.x)) * 0.15;
          const y = c.y + Math.sin(c.x + s.elapsed * 4) * 0.09;
          ellipse(ctx, c.x, y, w, 0.35, "#e47813");
          ellipse(ctx, c.x, y + 0.02, w * 0.83, 0.3, "#ffdf27");
          ellipse(ctx, c.x - w * 0.29, y + 0.13, w * 0.3, 0.085, "#ffffab");
        }
      for (const b of s.bugs)
        if (!b.gone && b.x >= left && b.x <= right) {
          ellipse(ctx, b.x, b.y + 0.42, 0.52, 0.42, "#b01b51");
          ellipse(ctx, b.x, b.y + 0.49, 0.51, 0.36, "#ff4072");
          for (const dx of [-0.16, 0.16]) {
            ellipse(ctx, b.x + dx, b.y + 0.44, 0.13, 0.16, "#fff");
            ellipse(ctx, b.x + dx - 0.02, b.y + 0.42, 0.063, 0.106, "#1e1337");
          }
        }
      for (const q of s.particles) {
        const r = clamp(q.life, 0.03, 0.11);
        ctx.fillStyle = "#" + q.color.toString(16).padStart(6, "0");
        ctx.fillRect(q.x, q.y, r, r);
      }
      drawHero(ctx, s, helmet);
    },
    dispose() {
      if (helmet) helmet.image.width = helmet.image.height = 0;
    },
  };
}
