# Motion Arcade · v2

Slice fruit with your fingertip or jump across floating islands as a hero wearing your own photo. Both games run in a browser. You can play with a camera, mouse or touchscreen.

![Motion Arcade game selection](docs/arcade.jpg)

## Pick a game

| Game | Goal | Hand tracking | Other controls |
| --- | --- | --- | --- |
| Fruit Frenzy | Chain slices within a second. Bombs cost one of three lives. Survive 60 seconds. | Sweep your index finger across fruit. | Move the mouse or drag a finger. |
| Skybound | Cross 20 islands, collect 34 coins and get past five bugs. Four flags save your position during a run. | Move left or right, center to stop, pinch thumb and index finger to jump. Release between jumps. | Mouse or A/D or arrows to run, click or Space to jump. On a touchscreen use the arrow buttons. |

<p><img width="49%" alt="Fruit Frenzy combo" src="docs/fruit.jpg"> <img width="49%" alt="Skybound at the first island" src="docs/skybound.jpg"></p>

Select **Play** and **Enable camera**, then hold an open palm in view for half a second. For Skybound, jump near the white arrows and land on bugs from above. To play as yourself, choose **Make your hero** before starting, select a photo or take a selfie, reposition the crop and save it. The default character works without a photo.

Pause with **P**, **Esc** or the pause button. If tracking is lost, play pauses and you can switch to mouse or touch. The trophy on each card shows your best completed score on this browser.

## Run locally

Use Node.js 22 or 24 with npm. In the project directory run

```sh
npm ci
npm run build
npm run preview -- --base /hand_detection_game/ --port 4186
```

Open [the local arcade](http://127.0.0.1:4186/hand_detection_game/). On Windows, **Play-Arcade.cmd** can start the preview after installing dependencies. It uses the existing build when available. Run `npm run build` again after changing code, or use `npm run dev` for development.

## Camera and privacy

- The camera requires a secure browser context such as HTTPS or localhost. **Play without camera** is available even when permission is denied.
- Hand tracking and selfie capture request video only. Frames, landmarks and the cropped photo stay in the browser. Returning to the game menu clears the optional avatar. Scores and mute preference use local storage.
- Pausing releases the camera. Resuming with hand controls starts calibration again. Closing the selfie preview, hiding the page or leaving a round also releases capture.

## Performance and static hosting

Vite builds a relative-path site in `dist/`. The complete folder can be served from a GitHub Pages project subdirectory. Keep `assets/`, `models/` and `wasm/` together. The browser runs the entire game without an application backend. The repository does not publish on build.

GSAP animates the menu. Fruit Frenzy reuses Canvas sprites. Skybound loads Three.js only on WebGL 2 devices and uses a Canvas renderer elsewhere. It caps render resolution and batches the geometry for each model. Sounds are generated with Web Audio.

MediaPipe loads only when you start hand control. Inference processes one frame at a time in a worker with a main-thread fallback. The WebAssembly runtime and [Google Hand Landmarker model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) are served alongside the game. The first hand session loads a model and one compatible WASM binary. See `dist/third-party-notices.txt` for dependency notices after building.

## Tests

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The Node tests exercise swipe detection, gesture filtering, camera cancellation, scoring, checkpoints and complete simulated platform runs. Playwright serves the production build at `/hand_detection_game/` and checks gameplay, camera privacy, controls, avatar editing and fallback rendering. To use an installed Chrome on Windows set `$env:PW_CHANNEL = "chrome"` in PowerShell.

The three real inference tests use a synthetic video stream created from a local open-palm JPEG. Set `HAND_TEST_IMAGE` to its absolute path to include these tests. They skip when no fixture is present. The tests never request a physical webcam.

## Credits

Motion Arcade continues [Hand Focus Fruit Ninja Web by Muhammad Usama](https://github.com/MUHAMMADUSAMA64874/hand_detection_game). The cover illustrations and background were created for this version with AI assistance. The platform character, game worlds and effects are rendered in code. See [LICENSE.md](LICENSE.md) for the project's personal and commercial terms. Third-party dependencies and model assets retain their own terms.
