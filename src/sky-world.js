// All gameplay uses world units and seconds. Neither the camera nor refresh rate
// has any effect on jump reach, contact tests, or checkpoint placement.
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const speed = 6.1,
  gravity = 28,
  jumpSpeed = 11.45;
const foot = 0.22;
const course = [
  // gap, width, height, optional inhabitant
  [0, 8, 0],
  [1.35, 4.7, 0.4],
  [1.7, 10.8, 0.9, "bug"],
  [1.5, 4.45, 0.4],
  [1.4, 5.4, 1.2, "flag"],
  [1.7, 4.45, 2],
  [2, 10.8, 1.3, "bug"],
  [2.1, 4, 0.5],
  [1.65, 6, 0.9, "flag"],
  [2, 10.8, 1.6, "bug"],
  [2.25, 4.45, 2.1],
  [1.6, 4.4, 2.9],
  [1.65, 6, 2.3, "flag"],
  [2.4, 10.8, 1.3, "bug"],
  [1.85, 4.45, 2.1],
  [2.2, 4.45, 2.8],
  [1.85, 6, 2, "flag"],
  [2, 10.8, 2.5, "bug"],
  [2.1, 4.45, 3.2],
  [2.25, 7, 4, "finish"],
];

export function newRun(sound = () => {}) {
  const islands = [],
    coins = [],
    bugs = [];
  let edge = -4;
  for (const [gap, width, y, kind] of course) {
    const left = edge + gap,
      right = left + width,
      mid = (left + right) / 2;
    islands.push({ left, right, mid, width, y, kind });
    if (gap) {
      coins.push({ x: edge + gap / 2, y: Math.max(y, islands[islands.length - 2].y) + 2.7 });
    }
    if (kind === "bug") {
      bugs.push({ origin: mid + 0.3, x: mid + 0.3, y, gone: false });
      coins.push({ x: mid + 0.3, y: y + 2.6 });
    } else if (!kind) {
      coins.push({ x: gap ? mid : mid + 2, y: y + 0.87 });
    }
    edge = right;
  }
  const hero = { x: 0, y: 0, vx: 0, vy: 0, face: 1, ground: islands[0], flash: 0, squash: 0, gait: 0 };
  const finish = islands.at(-1).mid;
  const flags = islands.filter((p) => p.kind === "flag");
  const particles = [];
  const s = {
    hero,
    finish,
    islands,
    bugs,
    coins,
    particles,
    elapsed: 0,
    point: 0,
    best: 0,
    atFlag: 0,
    lives: 3,
    won: false,
    over: false,
    collected: 0,
    cx: 1.8,
    cy: 0,
    shake: 0,
    step,
    getState() {
      return {
        score: s.point + Math.floor(s.best) * 2,
        lives: s.lives,
        coins: s.collected,
        progress: s.best / finish,
        over: s.over,
        won: s.won,
      };
    },
  };
  let grace = 0.13,
    queued = 0,
    stun = 0;
  function pop(x, y, color, n = 12) {
    for (let i = 0; i < n && particles.length < 96; i++) {
      particles.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 7,
        vy: 2 + Math.random() * 5,
        z: 0.45 + Math.random() * 0.9,
        life: 0.28 + Math.random() * 0.35,
        color: i % 3 ? color : 0xffffff,
      });
    }
  }
  function damage() {
    if (hero.flash > 0 && hero.y > s.cy - 3) return;
    sound("hit");
    s.lives--;
    s.shake = 0.35;
    pop(hero.x, hero.y + 1, 0xff467a);
    if (!s.lives) {
      s.over = true;
      return;
    }
    const spot = islands[s.atFlag];
    Object.assign(hero, {
      x: spot.mid,
      y: spot.y,
      vx: 0,
      vy: 0,
      ground: spot,
      flash: 1.15,
      squash: 0,
      face: 1,
    });
    grace = 0.13;
    queued = 0;
    stun = 0.28;
    s.cx = spot.mid + 1.8;
    s.cy = spot.y;
  }
  function physics(dt, axis) {
    s.elapsed += dt;
    const h = hero;
    h.flash = Math.max(0, h.flash - dt);
    h.squash *= Math.exp(-13 * dt);
    s.shake *= Math.exp(-10 * dt);
    stun = Math.max(0, stun - dt);
    for (let i = particles.length - 1; i >= 0; i--) {
      const q = particles[i];
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vy -= 17 * dt;
      q.life -= dt;
      if (q.life <= 0) particles.splice(i, 1);
    }
    for (const b of bugs) b.x = b.origin + 0.42 * Math.sin(s.elapsed * 2.6 + b.origin);
    if (stun) return;
    const target = axis * speed;
    const accel = (target === 0 ? 49 : h.ground ? 42 : 35) * dt;
    h.vx += clamp(target - h.vx, -accel, accel);
    if (axis) h.face = Math.sign(axis);
    if (h.ground) {
      grace = 0.13;
      h.gait += Math.abs(h.vx) * dt * 2.8;
    } else grace -= dt;
    if (queued > 0 && grace > 0) {
      h.vy = jumpSpeed;
      h.ground = null;
      h.squash = -0.12;
      grace = queued = 0;
      sound("jump");
      pop(h.x, h.y + 0.1, 0xb2f462, 5);
    }
    queued -= dt;
    h.x = clamp(h.x + h.vx * dt, islands[0].left + 0.65, finish);
    const prev = h.y,
      grounded = h.ground;
    h.vy -= gravity * dt;
    h.y += h.vy * dt;
    h.ground = null;
    // One-way platforms: crossing an island's top from above counts as landing.
    if (h.vy <= 0)
      for (const p of islands) {
        if (h.x < p.left - foot || h.x > p.right + foot || prev < p.y || h.y > p.y) continue;
        h.y = p.y;
        h.vy = 0;
        h.ground = p;
        if (!grounded) h.squash = 0.18;
        if (p.kind === "finish" && h.x >= finish) {
          s.won = s.over = true;
          s.point += 500;
          s.best = finish;
          sound("win");
          return;
        }
        break;
      }
    if (h.y < s.cy - 4.5) {
      damage();
      return;
    }
    // Touching a post in mid-jump should save a checkpoint, too.
    for (const p of flags) {
      if (p.mid <= islands[s.atFlag].mid || Math.abs(h.x - p.mid) > 0.32 || h.y < p.y) continue;
      s.atFlag = islands.indexOf(p);
      pop(p.mid, p.y + 1.65, 0x18ffd3, 22);
      sound("coin");
      s.point += 50;
    }
    for (const b of bugs) {
      if (b.gone || Math.abs(h.x - b.x) > 0.68 || h.y > b.y + 0.79 || h.y + 1.25 < b.y) continue;
      if (prev >= b.y + 0.64 && h.vy < 0) {
        h.vy = 9.5;
        h.ground = null;
        b.gone = true;
        pop(b.x, b.y + 0.45, 0xff477f, 18);
        s.point += 150;
        sound("jump");
      } else {
        damage();
        return;
      }
    }
    for (const c of coins)
      if (!c.got && Math.abs(c.x - h.x) < 0.69 && Math.abs(c.y - h.y - 0.8) < 1.15) {
        c.got = true;
        s.collected++;
        s.point += 100;
        pop(c.x, c.y, 0xffc42a);
        sound("coin");
      }
    s.best = Math.max(s.best, h.x);
    s.cx += (h.x + 1.8 - s.cx) * (1 - Math.exp(-10 * dt));
    if (h.ground) s.cy += (h.y - s.cy) * (1 - Math.exp(-7 * dt));
  }
  function step(dt, input = {}) {
    if (s.over || !Number.isFinite(dt) || dt <= 0) return;
    const dx = !input.hand && input.active && Number.isFinite(input.x) ? input.x - 0.5 : 0;
    const axis = clamp(
      input.axis || (Math.abs(dx) > 0.085 ? Math.sign(dx) * clamp(Math.abs(dx) * 5, 0.65, 1) : 0),
      -1,
      1,
    );
    if (input.jump) queued = 0.16;
    let t = Math.min(dt, 0.15);
    while (t > 1e-8 && !s.over) {
      const slice = Math.min(t, 1 / 120);
      physics(slice, axis);
      t -= slice;
    }
  }
  return s;
}
