import test from "node:test";
import assert from "node:assert/strict";
import { createSteering } from "../src/hand-motion.js";
import { newRun } from "../src/sky-world.js";

// Simulate a player steering to the right and timing jumps just before the
// lips of the islands or when a bug approaches. No teleports for full runs.
function cross(state, fps, keyboard = false, stopAt = Infinity) {
  for (let i = 0; i < fps * 45 && !state.over && state.hero.x < stopAt; i++) {
    const h = state.hero;
    const nearLedge = h.ground && h.ground.right - h.x < 0.65;
    const approaching = h.ground && state.bugs.some((b) => !b.gone && b.x > h.x && b.x - h.x < 2);
    state.step(1 / fps, {
      jump: !!(nearLedge || approaching),
      ...(keyboard ? { axis: 1 } : { x: 0.85, active: true }),
    });
  }
}
for (const rate of [10, 30, 60, 120, 144])
  test("Skybound is winnable with gesture controls at " + rate + " fps", () => {
    const sounds = [];
    const s = newRun((key) => sounds.push(key));
    cross(s, rate);
    assert.deepEqual(s.getState(), { score: 4420, lives: 3, coins: 34, progress: 1, won: true, over: true });
    assert.equal(sounds.filter((key) => key === "win").length, 1);
    const final = s.getState();
    s.step(0.1, { jump: true, axis: -1 });
    assert.deepEqual(s.getState(), final);
  });

test("A flag saves progress and coins on a fall", () => {
  const s = newRun();
  const post = s.islands[4];
  cross(s, 60, true, post.mid + 0.2);
  assert.equal(s.atFlag, 4);
  const collected = s.collected;
  for (let i = 0; i < 100 && s.lives === 3; i++) s.step(1 / 60, { axis: 1 });
  assert.equal(s.lives, 2);
  assert.equal(s.hero.x, post.mid);
  assert.equal(s.hero.ground, post);
  assert.equal(s.collected, collected);
  const best = s.getState().progress;
  s.step(0.1, { axis: -1 });
  assert.equal(s.getState().progress, best);
  cross(s, 60, true);
  assert.equal(s.won, true);
});

test("A missed platform costs one life and a third fall ends play", () => {
  const events = [];
  const s = newRun((key) => events.push(key));
  for (let i = 0; i < 600; i++) s.step(1 / 60, { active: true, x: 1 });
  assert.equal(events.filter((key) => key === "hit").length, 3);
  assert.equal(s.lives, 0);
  assert.equal(s.over, true);
  assert.equal(s.won, false);
});

test("Gesture dead zone, missing tracking, and explicit axes", () => {
  const s = newRun();
  for (const input of [{ active: true, x: 0.57 }, { active: false, x: 0.8 }, { active: true, x: NaN }, {}])
    s.step(0.1, input);
  assert.equal(s.hero.x, 0);
  s.step(0.08, { axis: -1, active: true, x: 1 });
  assert.ok(s.hero.x < 0);
  assert.equal(s.hero.face, -1);
  s.step(0.15, { active: true, x: 0.85 });
  assert.ok(s.hero.vx > 0);
});

test("Late jump, no double jump, and buffered landing", () => {
  const events = [];
  const s = newRun((key) => events.push(key));
  for (let i = 0; i < 50 && s.hero.ground; i++) s.step(1 / 60, { axis: 1 });
  assert.equal(s.hero.ground, null);
  s.step(1 / 60, { axis: 1, jump: true });
  assert.ok(s.hero.vy > 0);
  s.step(0.1, { axis: 1, jump: true });
  assert.equal(events.filter((key) => key === "jump").length, 1);
  for (let i = 0; i < 48; i++) {
    s.step(1 / 60, { axis: 1, jump: s.hero.vy < 0 && s.hero.y < 1.3 });
    if (events.filter((key) => key === "jump").length === 2) break;
  }
  assert.equal(s.lives, 3);
  assert.equal(events.filter((key) => key === "jump").length, 2);
});

test("A bug bounces the runner from above and costs a heart from the side", () => {
  for (const stomp of [true, false]) {
    const s = newRun();
    const b = s.bugs[0];
    Object.assign(s.hero, {
      x: b.x,
      y: b.y + (stomp ? 0.81 : 0),
      vy: stomp ? -4 : 0,
      ground: stomp ? null : s.islands[2],
    });
    s.step(1 / 60);
    assert.equal(s.lives, stomp ? 3 : 2);
    assert.equal(b.gone, stomp);
    if (stomp) assert.ok(s.hero.vy > 0);
  }
});

test("Touching a flag while airborne counts exactly once", () => {
  const s = newRun();
  const post = s.islands[4];
  Object.assign(s.hero, { x: post.mid, y: post.y + 1, vy: 1, ground: null });
  s.step(0.1);
  assert.equal(s.hero.ground, null);
  assert.equal(s.atFlag, 4);
  assert.equal(s.point, 50);
});

test("open-palm steering and two-finger jumps clear the whole course using only camera samples", () => {
  for (const fps of [10, 15, 30]) {
    const s = newRun();
    const steer = createSteering();
    let axis = 0,
      holdUntil = -1,
      jumps = 0;
    for (let frame = 0; frame < 60 * 45 && !s.over; frame++) {
      let jump = false;
      // The 60 Hz display holds direction between camera frames. A jump is
      // consumed once, even if the player keeps showing two fingers.
      if (frame % (60 / fps) === 0) {
        const time = (frame * 1000) / 60;
        const h = s.hero;
        const nearLedge = h.ground && h.ground.right - h.x < 1;
        const approaching = h.ground && s.bugs.some((b) => !b.gone && b.x > h.x && b.x - h.x < 2.4);
        if (nearLedge || approaching) holdUntil = time + 120;
        const victory = time <= holdUntil;
        ({ axis, jump } = steer({ active: true, time, palmX: 0.62, palm: !victory, victory }));
        if (jump) jumps++;
      }
      s.step(1 / 60, { hand: true, active: true, axis, jump });
    }
    assert.equal(s.won, true, `${fps} fps camera`);
    assert.equal(s.lives, 3);
    assert.equal(jumps, s.islands.length - 1 + s.bugs.length);
  }
});

test("a neutral hand axis ignores an off-centre fingertip on either side", () => {
  for (const x of [0.18, 0.82]) {
    const s = newRun();
    const steer = createSteering(0.56);
    for (let i = 0; i < 30; i++) {
      const motion = steer({ time: i * 40, active: true, palm: true, palmX: 0.56 });
      assert.equal(motion.axis, 0);
      s.step(0.04, { hand: true, active: true, x, ...motion });
    }
    assert.equal(s.hero.x, 0);
    assert.equal(s.hero.vx, 0);
  }
});
