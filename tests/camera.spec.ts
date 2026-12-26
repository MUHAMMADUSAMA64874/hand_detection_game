import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Optional local JPEG of an open palm. Real inference is exercised without
// checking a person's photo into source control or fetching it during tests.
const handPhoto =
  process.env.HAND_TEST_IMAGE ||
  fileURLToPath(new URL("../node_modules/.tracking-checks/hand.jpg", import.meta.url));

declare global {
  interface Window {
    mockCamera: { tracks: MediaStreamTrack[]; audioRequested: boolean };
  }
}

async function installCamera(page: Page, photo = "", fallback = false) {
  await page.addInitScript(
    ({ photo, fallback }) => {
      if (fallback) Object.defineProperty(window, "Worker", { value: undefined });
      window.mockCamera = { tracks: [], audioRequested: false };
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          async getUserMedia(constraints: MediaStreamConstraints) {
            if (constraints.audio !== false) window.mockCamera.audioRequested = true;
            const canvas = document.createElement("canvas");
            canvas.width = 640;
            canvas.height = 480;
            const ctx = canvas.getContext("2d")!;
            const image = new Image();
            if (photo) {
              image.src = photo;
              await image.decode();
            }
            const stream = canvas.captureStream(30);
            const [track] = stream.getVideoTracks();
            window.mockCamera.tracks.push(track);
            function draw() {
              if (track.readyState === "ended") return;
              if (photo) ctx.drawImage(image, 0, 0, 640, 480);
              else {
                // Asymmetric pattern lets the selfie test check mirroring.
                ctx.fillStyle = "red";
                ctx.fillRect(0, 0, 320, 480);
                ctx.fillStyle = "blue";
                ctx.fillRect(320, 0, 320, 480);
              }
              requestAnimationFrame(draw);
            }
            draw();
            return stream;
          },
        },
      });
    },
    { photo, fallback },
  );
}

async function checkCamera(page: Page, ...expected: MediaStreamTrackState[]) {
  const camera = await page.evaluate(() => ({
    states: window.mockCamera.tracks.map((track) => track.readyState),
    audio: window.mockCamera.audioRequested,
  }));
  expect(camera).toEqual({ states: expected, audio: false });
}

for (const fallback of [false, true]) {
  const mode = fallback ? "main-thread fallback" : "worker";
  test(`Fruit Frenzy starts on a real palm detection using the ${mode} and releases camera on pause`, async ({
    page,
  }) => {
    test.skip(!existsSync(handPhoto), "Set HAND_TEST_IMAGE to a local open-palm JPEG.");
    test.setTimeout(60_000);
    await installCamera(page, "data:image/jpeg;base64," + readFileSync(handPhoto, "base64"), fallback);
    const assets = new Set<string>();
    page.context().on("response", (response) => {
      if (response.ok() && /\.(wasm|task)$/.test(new URL(response.url()).pathname)) {
        assets.add(response.url());
      }
    });

    await page.goto("./");
    await page.getByRole("button", { name: "Play Fruit Frenzy" }).click();
    await checkCamera(page);
    expect(assets.size).toBe(0);
    await page.getByRole("button", { name: "Enable camera" }).click();
    await expect(page.locator("#arena")).toBeVisible({ timeout: 45_000 });
    await checkCamera(page, "live");
    await page.locator("#pause").click();
    await checkCamera(page, "ended");

    const binary = fallback ? "vision_wasm_internal.wasm" : "vision_wasm_module_internal.wasm";
    expect(assets).toEqual(
      new Set([
        new URL("models/hand_landmarker.task", page.url()).href,
        new URL("wasm/" + binary, page.url()).href,
      ]),
    );
  });
}

test("Skybound mirrors a selfie and stops capture before cropping or saving", async ({ page }) => {
  await installCamera(page);
  await page.goto("./");
  await page.getByRole("button", { name: "Play Skybound" }).click();
  await page.getByRole("button", { name: "Make your hero" }).click();
  await checkCamera(page);
  await page.getByRole("button", { name: "Use camera" }).click();
  const snapshot = page.getByRole("button", { name: "Take selfie" });
  await expect(snapshot).toBeVisible();
  await checkCamera(page, "live");
  await snapshot.click();
  await checkCamera(page, "ended");
  const crop = page.getByRole("img", { name: /Photo crop/ });
  const [red, , blue] = await crop.evaluate((canvas: HTMLCanvasElement) =>
    Array.from(canvas.getContext("2d")!.getImageData(50, 160, 1, 1).data),
  );
  expect(red).toBeLessThan(20);
  expect(blue).toBeGreaterThan(235);
  const zoom = page.getByRole("slider", { name: "Zoom" });
  await zoom.press("End");
  await expect(zoom).toHaveValue("4");
  await crop.press("ArrowLeft");
  await page.getByRole("button", { name: "Save avatar" }).click();
  await expect(crop).toBeHidden();
  await checkCamera(page, "ended");
});

test("Closing Skybound's selfie preview releases the camera", async ({ page }) => {
  await installCamera(page);
  await page.goto("./");
  await page.getByRole("button", { name: "Play Skybound" }).click();
  await page.getByRole("button", { name: "Make your hero" }).click();
  await page.getByRole("button", { name: "Use camera" }).click();
  await expect(page.getByRole("button", { name: "Take selfie" })).toBeVisible();
  await checkCamera(page, "live");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Take selfie" })).toBeHidden();
  await checkCamera(page, "ended");
});

test("Skybound pauses on hand loss, stops video and can continue without a camera", async ({ page }) => {
  test.skip(!existsSync(handPhoto), "Set HAND_TEST_IMAGE to a local open-palm JPEG.");
  test.setTimeout(75000);
  await page.setViewportSize({ width: 720, height: 480 });
  await installCamera(page, "data:image/jpeg;base64," + readFileSync(handPhoto, "base64"));
  await page.goto("./");
  await page.getByRole("button", { name: "Play Skybound" }).click();
  await page.getByRole("button", { name: "Enable camera" }).click();
  await expect(page.locator("#arena")).toBeVisible({ timeout: 45000 });
  await checkCamera(page, "live");
  await page.evaluate(() => {
    window.mockCamera.tracks[0].enabled = false;
  });
  await expect(page.getByRole("heading", { name: "Paused" })).toBeVisible({ timeout: 15000 });
  await checkCamera(page, "ended");
  await page.getByRole("button", { name: "Continue without camera" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await checkCamera(page, "ended");
  await page.locator("#pause").click();
  await page.getByRole("button", { name: "Game menu" }).click();
});
