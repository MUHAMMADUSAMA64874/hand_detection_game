import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4289/hand_detection_game/";
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  use: {
    baseURL,
    channel: process.env.PW_CHANNEL || undefined,
    screenshot: "only-on-failure",
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  webServer: {
    command: "npm run preview -- --base /hand_detection_game/ --port 4289 --strictPort",
    url: baseURL,
    reuseExistingServer: false,
  },
});
