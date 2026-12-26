import { expect, test } from "@playwright/test";

declare global {
  interface Window {
    grantCamera: () => void;
    testVideoTrack: MediaStreamTrack;
  }
}

// Leave the permission prompt pending until the test chooses to answer it.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: () =>
          new Promise<MediaStream>((resolve) => {
            window.grantCamera = () => {
              const canvas = document.createElement("canvas");
              const stream = canvas.captureStream(30);
              [window.testVideoTrack] = stream.getVideoTracks();
              canvas.getContext("2d")!.fillRect(0, 0, 300, 150);
              resolve(stream);
            };
          }),
      },
    });
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Play Skybound" }).click();
  await page.getByRole("button", { name: "Enable camera" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Choose Allow in your browser/ })).toBeVisible();
  await expect(page.locator('.hand-guide [data-icon="camera"] svg')).toBeVisible();
  await expect(page.getByLabel("Mirrored camera preview")).toBeHidden();
  await expect(page.getByRole("button", { name: "Skip" })).toBeHidden();
  await expect(page.locator("#portrait")).toBeHidden();
});

test("The camera prompt gives way to a preview and a working Skip button after permission", async ({
  page,
}) => {
  await page.evaluate(() => window.grantCamera());
  await expect(page.getByLabel("Mirrored camera preview")).toBeVisible();
  await expect(page.getByText(/Choose Allow in your browser/)).toBeHidden();
  await expect(page.locator('.hand-guide [data-icon="camera"]')).toBeHidden();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByRole("button", { name: "Skip" })).toBeHidden();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => window.testVideoTrack.readyState)).toBe("ended");
});

test("A late permission grant after closing the dialog releases the camera and stays in setup", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Close", exact: true }).click();
  const setup = page.getByRole("button", { name: "Enable camera" });
  await expect(setup).toBeVisible();
  await page.evaluate(() => window.grantCamera());
  await expect.poll(() => page.evaluate(() => window.testVideoTrack.readyState)).toBe("ended");
  await expect(setup).toBeVisible();
  await expect(page.getByLabel("Mirrored camera preview")).toHaveCount(0);
});
