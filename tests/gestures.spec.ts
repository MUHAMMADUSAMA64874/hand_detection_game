import { expect, test, type Page } from "@playwright/test";

type Pose = "palm" | "victory" | "fist" | "point";

declare global {
  interface Window {
    gestureFixture: {
      pose: Pose;
      x: number;
      swipe?: "palm" | "index";
      frames: number;
      tracks: MediaStreamTrack[];
    };
  }
}

// Only replace camera hardware and the landmark worker. The real classifier,
// trainer, filter, video frame pump, game controls and simulation stay in use.
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 520 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    window.gestureFixture = { pose: "palm", x: 0.5, frames: 0, tracks: [] };
    const hand = window.gestureFixture;
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        async getUserMedia() {
          const canvas = document.createElement("canvas");
          canvas.width = 640;
          canvas.height = 480;
          const ctx = canvas.getContext("2d")!;
          const stream = canvas.captureStream(30);
          const [track] = stream.getVideoTracks();
          hand.tracks.push(track);
          function paint(t: number) {
            if (track.readyState === "ended") return;
            ctx.fillStyle = Math.floor(t / 30) % 2 ? "#263749" : "#283849";
            ctx.fillRect(0, 0, 640, 480);
            requestAnimationFrame(paint);
          }
          paint(0);
          return stream;
        },
      },
    });

    function landmarks() {
      const n = { palm: 4, victory: 2, fist: 0, point: 1 }[hand.pose];
      // The camera sees a mirrored version of the intended horizontal motion.
      const x = hand.swipe ? 0.5 + 0.21 * Math.sin(hand.frames * 0.54) : 1 - hand.x;
      const dy = hand.swipe === "index" ? 0.17 : hand.pose === "point" ? 0.28 : 0;
      const points = [
        { x, y: 0.64 },
        { x: x + 0.05, y: 0.59 },
        { x: x + 0.07, y: 0.56 },
        { x: x + 0.09, y: 0.52 },
        { x: x + 0.11, y: 0.47 },
      ];
      for (let i = 0; i < 4; i++) {
        const joints = i < n ? [0.46, 0.38, 0.3, 0.22] : [0.46, 0.4, 0.44, 0.51];
        for (const y of joints) points.push({ x: x + 0.06 - i * 0.04, y });
      }
      return points.map((p) => ({ ...p, y: p.y + dy }));
    }
    class LandmarkWorker {
      onmessage?: (event: MessageEvent) => void;
      postMessage({ frame }: { frame?: VideoFrame | ImageBitmap }) {
        frame?.close();
        if (frame) hand.frames++;
        const data = frame ? { hand: landmarks() } : { ready: true };
        queueMicrotask(() => this.onmessage?.(new MessageEvent("message", { data })));
      }
      terminate() {
        this.onmessage = undefined;
      }
    }
    Object.defineProperty(window, "Worker", { value: LandmarkWorker });
  });
  await page.goto("./");
});

async function show(page: Page, pose: Pose, x = 0.5) {
  await page.evaluate(({ pose, x }) => Object.assign(window.gestureFixture, { pose, x }), { pose, x });
}

const play = (page: Page, game: string) => page.getByRole("button", { name: "Play " + game }).click();
const profile = (page: Page) => page.evaluate(() => localStorage.getItem("motion-arcade:hand-v1"));
const tracks = (page: Page) => page.evaluate(() => window.gestureFixture.tracks.map((t) => t.readyState));

test("Personal hand training survives a reload, works across games and can be reset", async ({ page }) => {
  await play(page, "Fruit Frenzy");
  await show(page, "fist");
  await page.locator("#train").click();
  const poses: Pose[] = ["palm", "victory", "fist", "point"];
  for (const [i, pose] of poses.entries()) {
    await expect(page.locator("#step")).toContainText(i + 1 + " / 4", { timeout: 12000 });
    expect(await profile(page)).toBeNull();
    await show(page, pose);
  }
  await expect(page.getByRole("heading", { name: "Hand trained" })).toBeVisible();
  const saved = await profile(page);
  expect(saved).toBeTruthy();
  const values = JSON.parse(saved!);
  expect(values.centres).toHaveLength(4);
  expect(values.origin).toEqual([0.5, 0.52, 0.44, 0.5]);
  expect(Object.keys(values).sort()).toEqual(["centres", "noise", "origin"]);
  await page.locator("#done").click();
  await expect(page.locator("#start")).toBeVisible();
  expect(await tracks(page)).toEqual(["ended"]);
  await page.reload();
  await play(page, "Skybound");
  expect(await profile(page)).toEqual(saved);
  await expect(page.locator("#train")).toBeVisible();
  await page.locator("#reset-training").click();
  expect(await profile(page)).toBeNull();
  await page.reload();
  await play(page, "Fruit Frenzy");
  await expect(page.locator("#reset-training")).toBeHidden();
  expect(await tracks(page)).toEqual([]);
});

for (const tool of ["palm", "index"] as const) {
  test("Fruit Frenzy remembers and slices with the " + tool + " blade", async ({ page }) => {
    await play(page, "Fruit Frenzy");
    const radio = (value: string) => page.locator("input[name=blade][value=" + value + "]");
    // Exercise both changes even when the selected tool is the default.
    for (const value of [tool === "palm" ? "index" : "palm", tool]) {
      await radio(value).evaluate((el: HTMLInputElement) => el.click());
      await expect(radio(value)).toBeChecked();
    }
    expect(await page.evaluate(() => localStorage.getItem("motion-arcade:blade"))).toBe(tool);
    await page.reload();
    await play(page, "Fruit Frenzy");
    await expect(radio(tool)).toBeChecked();
    await page.locator("#start").click();
    await expect(page.locator("#arena")).toBeVisible({ timeout: 15000 });
    // Hold a fist for a palm swipe and point for an index swipe.
    await page.evaluate((tool) => {
      window.gestureFixture.swipe = tool;
      window.gestureFixture.pose = tool === "palm" ? "fist" : "point";
    }, tool);
    await expect(page.locator("#score")).toHaveText(/^[1-9]\d*$/, { timeout: 9000 });
    await page.locator("#pause").click();
    expect(await tracks(page)).toEqual(["ended"]);
  });
}

test("Skybound obeys palm steering and V jump, ignoring mouse and keys in hand mode", async ({ page }) => {
  await play(page, "Skybound");
  await page.locator("#auto-face").uncheck();
  await page.locator("#start").click();
  const indicator = page.locator("#hand-indicator span");
  await expect(indicator).toBeVisible({ timeout: 20000 });
  await expect(indicator).toContainText("Center");
  const progress = page.locator("#distance div");
  const initial = await progress.getAttribute("style");
  await page.mouse.click(720, 270);
  await page.keyboard.down("ArrowRight");
  await page.keyboard.press("Space");
  const frames = await page.evaluate(() => window.gestureFixture.frames);
  await page.waitForFunction((n) => window.gestureFixture.frames >= n + 14, frames);
  await page.keyboard.up("ArrowRight");
  await expect(indicator).toContainText("Center");
  expect(await progress.getAttribute("style")).toBe(initial);
  await expect(page.locator("#score")).toHaveText("0");
  await show(page, "palm", 0.62);
  await expect(indicator).toContainText("Right");
  await expect(page.locator("#score")).not.toHaveText("0");
  await show(page, "victory");
  await expect(indicator).toContainText("Jump");
  await show(page, "palm", 0.38);
  await expect(indicator).toContainText("Left");
  await show(page, "palm");
  await expect(indicator).toContainText("Center");
  await page.locator("#pause").click();
  expect(await tracks(page)).toEqual(["ended"]);
});
