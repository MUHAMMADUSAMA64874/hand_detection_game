import test from "node:test";
import assert from "node:assert/strict";
import { createGame, createRound } from "../src/fruit.js";

test("A new pointer after a pause cannot slice across the old position", () => {
  const game = createRound();
  game.resize(1000, 700);
  game.update(1 / 60, { x: 0, y: 0.56, active: true });
  game.resetInput();
  game.update(1 / 60, { x: 1, y: 0.56, active: true });
  assert.equal(game.state().score, 0);
  game.update(1 / 60, { x: 0, y: 0.56, active: true });
  assert.ok(game.state().score > 0);
});

const control = (x, y = 0.53) => ({ x, y, active: true });
const still = { active: false };
function round(width = 1000, height = 700) {
  const sounds = [];
  const game = createRound({ random: () => 0.5, sound: (name) => sounds.push(name) });
  game.resize(width, height);
  return { game, sounds };
}

test("a fast swipe across a fruit scores even if both endpoints miss", () => {
  const { game, sounds } = round();
  game.update(0.01, control(0.12));
  game.update(0.01, control(0.36));
  assert.equal(game.state().score, 10);
  game.update(0.01, control(0.12));
  assert.equal(game.state().score, 10);
  assert.deepEqual(sounds, ["slice"]);
  assert.equal(game.effects.filter((e) => e.type === "half").length, 2);
});

test("combo bonus expires and the timer is measured in seconds", () => {
  const { game, sounds } = round();
  game.update(0.01, control(0.12));
  game.update(0.01, control(0.36));
  game.update(0.01, control(0.62, 0.23));
  assert.equal(game.state().combo, 2);
  assert.equal(game.state().score, 45);
  assert.deepEqual(sounds, ["slice", "combo"]);
  for (let n = 0; n < 120; n++) game.update(1 / 120, still);
  assert.equal(game.state().combo, 0);
  assert(Math.abs(game.state().time - 58.97) < 1e-8);
});

test("losing a landmark, resizing or keeping a still pointer never draws a phantom slash", () => {
  const { game } = round();
  game.update(0.01, control(0.09));
  game.update(0.01, still);
  game.update(0.01, control(0.38));
  game.resize(360, 800);
  game.update(0.01, control(0.09));
  game.update(0.01, control(NaN));
  game.update(0.01, control(0.26));
  for (let n = 0; n < 80; n++) game.update(0.02, control(0.26));
  assert.equal(game.state().score, 0);
  assert.equal(game.state().lives, 3);
});

test("on a phone the same normalized swipe slices the fruit", () => {
  const { game } = round(320, 680);
  game.update(0.01, control(0.1));
  game.update(0.01, control(0.37));
  assert.equal(game.state().score, 10);
});

test("three hazard contacts end the game and freeze the result", () => {
  const { game, sounds } = round();
  const fruit = game.objects[0];
  for (let i = 0; i < 3; i++) {
    game.objects.splice(0, game.objects.length, { ...fruit, kind: "bomb" });
    game.update(0.005, control(0.1));
    game.update(0.005, control(0.39));
    game.update(0.005, still);
  }
  const end = game.state();
  assert.equal(end.lives, 0);
  assert.equal(end.over, true);
  assert.equal(end.won, false);
  assert.deepEqual(sounds, ["hit", "hit", "hit"]);
  game.update(1, control(0.5));
  assert.deepEqual(game.state(), end);
});

test("round works at low and high frame rates and never leaks old objects", () => {
  for (const fps of [24, 60, 144]) {
    const { game, sounds } = round();
    game.update(1 / fps, control(0.1));
    game.update(1 / fps, control(0.36));
    for (let i = 2; i < fps * 60; i++) {
      game.update(1 / fps, still);
      assert(game.objects.length <= 16);
    }
    assert.equal(game.state().time, 0);
    assert.equal(game.state().won, true);
    assert.equal(game.effects.length, 0);
    assert.equal(sounds.at(-1), "win");
  }
});

test("the shell contract accepts a resize and cleanup with no active camera", () => {
  const canvas = { clientWidth: 1280, clientHeight: 720, getContext: () => ({}) };
  const game = createGame({ canvas });
  assert.equal(game.getState().time, 60);
  game.update(0.5, still);
  assert.equal(game.getState().time, 59.5);
  game.dispose();
  game.dispose();
});

test("hazard lanes stay clear, including across consecutive waves", () => {
  for (const value of [0, 0.5, 0.999]) {
    const game = createRound({ random: () => value });
    game.resize(320, 740);
    let samples = 0;
    for (let i = 0; i < 1800; i++) {
      game.update(1 / 30, still);
      const bomb = game.objects.find((item) => item.kind === "bomb");
      if (!bomb) continue;
      samples++;
      for (const fruit of game.objects) {
        if (fruit === bomb) continue;
        const minimum =
          Math.abs(fruit.lane - bomb.lane) - 0.5 * (Math.abs(bomb.drift) + Math.abs(fruit.drift));
        assert(minimum > 0.19);
      }
    }
    assert(samples > 300);
  }
});

test("a complete out-and-back swipe between animation frames still cuts exactly once", () => {
  for (const fps of [12, 30, 60, 144]) {
    const { game, sounds } = round();
    const left = control(0.1), right = control(0.38);
    game.update(1 / fps, { ...left, hand: true, samples: [left, right, left] });
    assert.equal(game.state().score, 10);
    assert.deepEqual(sounds, ["slice"]);
    assert.equal(game.trail.at(-1).x, 100);
  }
});

test("an authoritative endpoint can finish a stroke or release a touch within one frame", () => {
  const { game } = round();
  game.update(0.02, { ...control(0.4), samples: [control(0.1)] });
  assert.equal(game.state().score, 10);
  game.update(0.02, { ...still, samples: [control(0.61), control(0.9)] });
  assert.equal(game.state().score, 35);
  assert.equal(game.trail.length, 0);
});

function singleTarget(kind = "apple", props = {}) {
  const { game } = round();
  game.objects.splice(0, game.objects.length, {
    ...game.objects[0], kind, lane: 0.5, drift: 0, apex: 0.5, start: -1, duration: 2, ...props,
  });
  return game;
}

test("a curved gesture follows the actual path around a bomb instead of cutting the chord", () => {
  const game = singleTarget("bomb");
  game.update(0.01, control(0.36, 0.5));
  game.update(0.03, {
    ...control(0.64, 0.5), hand: true,
    samples: [control(0.36, 0.35), control(0.64, 0.35)],
  });
  assert.equal(game.state().lives, 3);
  game.update(0.01, { ...control(0.36, 0.5), hand: true });
  assert.equal(game.state().lives, 2);
});

test("tracking interruptions within a batch break the stroke without dropping the next swipe", () => {
  for (const missing of [still, control(NaN), null]) {
    const game = singleTarget();
    const left = control(0.37, 0.5), right = control(0.63, 0.5);
    game.update(0.01, { ...left, hand: true });
    game.update(0.02, { ...right, hand: true, samples: [left, missing, right] });
    assert.equal(game.state().score, 0);
    assert.equal(game.trail.length, 1);
    game.update(0.03, { ...left, hand: true, samples: [left] });
    assert.equal(game.state().score, 10);
  }
});

test("a stalled camera and repeated RAFs do not generate a swipe on recovery", () => {
  const game = singleTarget();
  const left = control(0.4, 0.54), right = control(0.6, 0.54);
  game.update(0.02, { ...left, hand: true, samples: [left] });
  for (let i = 0; i < 15; i++) game.update(0.016, { ...left, hand: true, samples: [] });
  assert.equal(game.trail.length, 1);
  game.update(0.02, { ...right, hand: true, samples: [right] });
  assert.equal(game.state().score, 0);
  game.update(0.02, { ...left, hand: true, samples: [left] });
  assert.equal(game.state().score, 10);
});

test("camera jitter does not score, while small deliberate movements accumulate", () => {
  const game = singleTarget();
  for (let i = 0; i < 10; i++) {
    game.update(0.01, { ...control(i % 2 ? 0.499 : 0.501, 0.5), hand: true });
  }
  assert.equal(game.state().score, 0);
  for (let i = 0; i < 12; i++) {
    game.update(0.01, { ...control(0.5 + i * 0.001, 0.5), hand: true });
  }
  assert.equal(game.state().score, 10);
});

test("camera lag compensation catches rising fruit without growing bomb hitboxes", () => {
  for (const hand of [false, true]) {
    for (const kind of ["apple", "bomb"]) {
      const game = singleTarget(kind, { start: -0.26, duration: 1.6, apex: 0.225 });
      game.update(0.02, { ...control(0.39, 0.74), hand });
      game.update(0.02, { ...control(0.61, 0.74), hand });
      assert.equal(game.state().score, kind === "apple" && hand ? 10 : 0);
      assert.equal(game.state().lives, 3);
    }
    const bomb = singleTarget("bomb");
    bomb.update(0.01, { ...control(0.4, 0.575), hand });
    bomb.update(0.01, { ...control(0.6, 0.575), hand });
    assert.equal(bomb.state().lives, hand ? 3 : 2);
  }
});

test("holding still keeps one trail point ready for the next visible swipe", () => {
  const game = singleTarget();
  const left = control(0.39, 0.55);
  for (let i = 0; i < 14; i++) {
    game.update(0.02, { ...left, hand: true, samples: i % 2 ? [] : [left] });
  }
  assert.equal(game.trail.length, 1);
  assert.equal(game.state().score, 0);
  game.update(0.02, { ...control(0.61, 0.55), hand: true });
  assert.equal(game.trail.length, 2);
  assert.equal(game.state().score, 10);
});

test("small hand jitter leaves the visible trail stable between camera samples", () => {
  const game = singleTarget();
  for (let n = 0; n < 18; n++) {
    const p = control(n % 2 ? 0.5 : 0.502, 0.5);
    game.update(1 / 120, { ...p, hand: true, samples: [p] });
    game.update(1 / 120, { ...p, hand: true, samples: [] });
  }
  assert.equal(game.state().score, 0);
  assert.equal(game.trail.length, 1);
  assert.equal(game.cursor.x, 502);
});

test("the ring eases between measurements while the actual swipe scores immediately", () => {
  const game = singleTarget();
  const left = control(0.35, 0.5);
  const right = control(0.65, 0.5);
  game.update(1 / 120, { ...left, hand: true, samples: [left] });
  game.update(1 / 120, { ...right, hand: true, samples: [right] });
  assert.equal(game.state().score, 10);
  assert.equal(game.trail.at(-1).x, 650);
  const first = game.cursor.x;
  assert.ok(first >= 640 && first < 650);
  for (let i = 0; i < 6; i++) game.update(1 / 120, { ...right, hand: true, samples: [] });
  assert.ok(game.cursor.x > first && game.cursor.x <= 650);
  assert.ok(650 - game.cursor.x < 0.25);
  assert.equal(game.trail.length, 2);
});

test("brief loss fades the cursor but instantly breaks all scoring and drawing connections", () => {
  const game = singleTarget("bomb");
  game.update(0.02, { ...control(0.1), hand: true });
  game.update(0.016, { ...still, hand: true });
  assert.ok(game.cursor.alpha > 0 && game.cursor.alpha < 1);
  assert.equal(game.trail.length, 0);
  game.update(0.016, { ...control(0.9), hand: true });
  assert.equal(game.state().lives, 3);
  assert.equal(game.cursor.x, 900);
  assert.equal(game.cursor.alpha, 1);
  for (let n = 0; n < 10; n++) game.update(0.016, { ...still, hand: true });
  assert.equal(game.cursor.alpha, 0);
  game.update(0.01, control(0.33));
  assert.equal(game.cursor.x, 330);
  game.resetInput();
  assert.equal(game.cursor.alpha, 0);
});


test("a delayed hand flick catches a rising fruit at slow and fast display rates", () => {
  for (const [width, height, y] of [
    [1280, 720, 0.71],
    [360, 800, 0.67],
  ]) {
    for (const fps of [12.5, 15, 24, 30, 60]) {
      for (const latency of [30, 60, 90, 120, 140]) {
        let clock = 5000;
        const dt = 1 / fps;
        const game = createRound({ now: () => clock });
        game.resize(width, height);
        game.update(0.4, still);
        // The apple is 220 ms into its flight as the camera sees the
        // finger cross its lane. Inference delivers the samples later.
        const start = 0.4 + 1.5 * dt - latency / 1000 - 0.22;
        game.objects.splice(0, game.objects.length, {
          ...game.objects[0], lane: 0.5, drift: 0, start, duration: 1.6, apex: 0.225,
        });
        for (const x of [0.27, 0.73]) {
          clock += dt * 1000;
          const p = { ...control(x, y), time: clock - latency };
          game.update(dt, { ...p, hand: true, samples: [p] });
        }
        assert.equal(game.state().score, 10, `${width}px / ${fps} fps / ${latency} ms`);
      }
    }
  }
});

test("camera timestamps never rewind bombs or expand the compensation window for stale samples", () => {
  for (const [kind, latency] of [
    ["bomb", 140],
    ["apple", 350],
  ]) {
    let clock = 5000;
    const game = createRound({ now: () => clock });
    game.resize(360, 800);
    game.update(0.4, still);
    game.objects.splice(0, game.objects.length, {
      ...game.objects[0], kind, lane: 0.5, drift: 0, start: 0.16, duration: 1.6, apex: 0.225,
    });
    for (const x of [0.27, 0.73]) {
      clock += 80;
      const p = { ...control(x, 0.67), time: clock - latency };
      game.update(0.08, { ...p, hand: true, samples: [p] });
    }
    assert.equal(game.state().score, 0);
    assert.equal(game.state().lives, 3);
  }
});
