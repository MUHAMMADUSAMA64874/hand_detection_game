import { gzipSync } from "node:zlib";
import { defineConfig } from "vite";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export default defineConfig({
  base: "./",
  worker: { format: "es" },
  build: {
    copyPublicDir: false,
    target: "es2020",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith("/three/build/three.core.js")) return "three-core";
        },
      },
    },
  },
  plugins: [
    {
      name: "arcade-static-assets",
      apply: "build",
      writeBundle({ dir }) {
        // Keep the original demo and unused v1 media out of the Pages build.
        for (const folder of ["models", "wasm"]) {
          cpSync(resolve("public", folder), resolve(dir, folder), { recursive: true });
        }
        for (const path of [
          "wasm/vision_wasm_module_internal.wasm",
          "wasm/vision_wasm_internal.wasm",
          "models/hand_landmarker.task",
        ]) {
          writeFileSync(resolve(dir, path + ".gz"), gzipSync(readFileSync(resolve(dir, path)), { level: 7 }));
        }
        const notices = [
          "GSAP | https://gsap.com/standard-license/",
          "MediaPipe Tasks Vision | Apache License 2.0 (text below)",
          "BlazeFace Short Range | https://ai.google.dev/edge/mediapipe/solutions/vision/face_detector",
          "Hand Landmarker | https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker",
        ];
        for (const name of [
          "three",
          "lucide",
          "@fontsource/lilita-one",
          "@fontsource-variable/nunito",
          "@fontsource/luckiest-guy",
        ]) {
          notices.push(name + "\n" + readFileSync(resolve("node_modules", name, "LICENSE"), "utf8"));
        }
        writeFileSync(resolve(dir, "third-party-notices.txt"), notices.join("\n\n"));
      },
    },
  ],
});
