import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const play = async (page: Page, name: string) => button(page, "Play " + name).click();
const pointer = async (page: Page) => page.getByText("Mouse / Touch").click();

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});
test("The lobby loads only local assets and remembers mute across reloads", async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto("./");
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator(".cartridge")).toHaveCount(2);
  await button(page, "Mute sound").click();
  await page.reload();
  await expect(button(page, "Unmute sound")).toBeVisible();
  await button(page, "How to play").click();
  await expect(page.getByRole("dialog")).toContainText("Space");
  await button(page, "Got it").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(requests.every((url) => url.startsWith(baseURL!))).toBeTruthy();
  expect(
    requests.filter((url) => /skybound-|tracking-|\.wasm|\.task|\/assets\/fruit-[^/]+\.js$/i.test(url)),
  ).toEqual([]);
});
test("A denied camera can be retried or bypassed with pointer controls", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async () => {
          throw new DOMException("Blocked", "NotAllowedError");
        },
      },
    });
  });
  await page.goto("./");
  await play(page, "Fruit Frenzy");
  for (let n = 0; n < 2; n++) {
    await button(page, "Enable camera").click();
    await expect(page.getByRole("alert")).toContainText("denied");
  }
  await button(page, "Play without camera").click();
  await expect(page.locator("#surface canvas")).toBeVisible();
  await button(page, "Pause game").click();
  await button(page, "Game menu").click();
  await expect(page.locator("#surface canvas")).toHaveCount(0);
  await expect(page.locator("input[value=pointer]")).toBeChecked();
});
test("Fruit Frenzy slices, pauses, ends after 60 seconds, saves the best and restarts", async ({ page }) => {
  test.setTimeout(115000);
  await page.setViewportSize({ width: 800, height: 500 });
  await page.clock.install({ time: new Date(2025, 1, 1, 12) });
  await page.goto("./");
  await pointer(page);
  await play(page, "Fruit Frenzy");
  await page.clock.pauseAt(new Date(2025, 1, 1, 12, 1));
  await button(page, "Start game").click();
  await expect(page.locator("#surface canvas")).toBeVisible();
  await page.clock.runFor(1520);
  await page.mouse.move(60, 270);
  await page.clock.runFor(32);
  await page.mouse.move(740, 270);
  await page.clock.runFor(32);
  const points = Number(await page.locator("#score").textContent());
  expect(points).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Paused" })).toBeVisible();
  await page.clock.runFor(2000);
  await expect(page.locator("#metric")).toHaveText("60s");
  await button(page, "Resume").click();
  await page.clock.runFor(61700);
  await expect(button(page, "Play again")).toBeVisible();
  await button(page, "Play again").click();
  await expect(page.locator("#score")).toHaveText("0");
  await button(page, "Pause game").click();
  await button(page, "Game menu").click();
  await page.reload();
  await expect(page.locator("[data-best=fruit]")).toHaveText(String(points));
});
test("WebGL Skybound remembers a cartoon from a manual crop and lets the player remove it", async ({
  page,
}) => {
  test.setTimeout(45000);
  await page.setViewportSize({ width: 900, height: 540 });
  await page.goto("./");
  await pointer(page);
  await play(page, "Skybound");
  await button(page, "Make your hero").click();
  const file = page.locator("input[type=file]");
  await file.setInputFiles({ name: "corrupt.png", mimeType: "image/png", buffer: Buffer.from("invalid") });
  await expect(page.getByRole("status")).toContainText("Try another");
  await file.setInputFiles(fileURLToPath(new URL("../src/art/fruit.webp", import.meta.url)));
  await button(page, "Save avatar").click();
  await expect(page.locator(".hero canvas")).toHaveAttribute("width", "160");
  await button(page, "Start game").click();
  const canvas = page.locator("#surface canvas");
  await expect(canvas).toBeVisible({ timeout: 20000 });
  await expect(page.locator("#count")).toBeHidden({ timeout: 15000 });
  expect(await canvas.evaluate((c: HTMLCanvasElement) => c.getContext("webgl2")?.getError())).toBe(0);
  await page.keyboard.down("ArrowRight");
  await expect(page.locator("#score")).not.toHaveText("0");
  await page.keyboard.up("ArrowRight");
  await button(page, "Pause game").click();
  await button(page, "Game menu").click();
  await play(page, "Skybound");
  await expect(button(page, "Edit hero")).toBeVisible();
  await button(page, "Edit hero").click();
  await page.getByLabel("Facial hair").selectOption({ label: "Full" });
  await button(page, "Save hero").click();
  await expect(page.locator(".hero canvas")).toBeVisible();
  await button(page, "Edit hero").click();
  await expect(page.getByLabel("Facial hair")).toHaveValue("2");
  await button(page, "Cancel").click();
  await button(page, "Remove").click();
  await expect(button(page, "Make your hero")).toBeVisible();
  await expect(page.locator(".hero canvas")).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("avatar")))).toEqual(
    [],
  );
});
async function noWebGL(page: Page) {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: any[]
    ) {
      return type.startsWith("webgl") ? null : Reflect.apply(get, this, [type, ...args]);
    } as typeof get;
  });
}
test("Canvas Skybound reuses a cartoon after returning to the menu", async ({ page }) => {
  await noWebGL(page);
  await page.goto("./");
  await pointer(page);
  await play(page, "Skybound");
  await button(page, "Make your hero").click();
  await page
    .locator("input[type=file]")
    .setInputFiles(fileURLToPath(new URL("../src/art/fruit.webp", import.meta.url)));
  await button(page, "Save avatar").click();
  for (let i = 0; i < 2; i++) {
    await button(page, "Start game").click();
    await expect(page.locator("#surface canvas")).toBeVisible();
    await button(page, "Pause game").click();
    await button(page, "Game menu").click();
    await play(page, "Skybound");
    await expect(page.locator(".hero canvas")).toHaveAttribute("width", "160");
  }
});
test("Fallback Skybound keeps mouse steering while Space jumps, then handles loss and replay", async ({
  page,
}) => {
  test.setTimeout(65000);
  await noWebGL(page);
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.setViewportSize({ width: 800, height: 500 });
  await page.clock.install({ time: new Date(2025, 1, 1, 12) });
  await page.goto("./");
  await pointer(page);
  await play(page, "Skybound");
  await page.clock.pauseAt(new Date(2025, 1, 1, 12, 1));
  await button(page, "Start game").click();
  const canvas = page.locator("#surface canvas");
  await expect(canvas).toBeVisible();
  expect(await canvas.evaluate((c: HTMLCanvasElement) => Boolean(c.getContext("2d")))).toBe(true);
  expect(requests.filter((url) => /sky-renderer-|three-core-|tracking-|\.wasm|\.task/i.test(url))).toEqual(
    [],
  );
  await page.clock.runFor(1550);
  await page.mouse.move(740, 270);
  await page.clock.runFor(540);
  await page.keyboard.press("Space");
  await page.clock.runFor(950);
  await expect(page.locator("#metric")).toHaveText("3");
  await expect(page.locator("#lives")).toHaveAttribute("aria-label", "3 lives");
  await page.clock.runFor(9000);
  await expect(page.getByRole("heading", { name: "Out of lives" })).toBeVisible();
  await button(page, "Play again").click();
  await expect(page.locator("#metric")).toHaveText("0");
  await expect(page.locator("#lives")).toHaveAttribute("aria-label", "3 lives");
});
test.describe("Phones", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test("The menu fits portrait and landscape and touch controls steer Skybound", async ({ page }) => {
    await noWebGL(page);
    await page.goto("./");
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [360, 640],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(page.locator(".controls")).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await pointer(page);
    await play(page, "Skybound");
    await button(page, "Start game").tap();
    const right = button(page, "Move right");
    await expect(right).toBeVisible();
    await expect(page.locator("#count")).toBeHidden();
    const r = await right.boundingBox();
    await page.mouse.move(r!.x + r!.width / 2, r!.y + r!.height / 2);
    await page.mouse.down();
    await expect(page.locator("#score")).not.toHaveText("0");
    await page.mouse.up();
    await button(page, "Jump").tap();
    await button(page, "Pause game").tap();
    await button(page, "Restart").tap();
    await expect(page.locator("#count")).toBeVisible();
    await expect(page.locator("#score")).toHaveText("0");
  });
});
