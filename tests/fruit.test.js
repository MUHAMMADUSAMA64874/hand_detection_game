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
