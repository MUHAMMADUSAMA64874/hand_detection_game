# Motion Arcade · v2

[Play Motion Arcade](https://handdetectiongamecamera.vercel.app/) · Slice fruit with your fingertip or jump across floating islands as a cartoon pilot styled from your photo. Both games run in a browser. You can play with a camera, mouse or touchscreen.

![Motion Arcade game selection](docs/arcade.jpg)

## Pick a game

| Game | Goal | Hand tracking | Other controls |
| --- | --- | --- | --- |
| Fruit Frenzy | Chain slices within a second. Bombs cost one of three lives. Survive 60 seconds. | Choose **Index finger** (default) or **Palm** and sweep across fruit. | Move the mouse or drag a finger. |
| Skybound | Cross 20 islands, collect 34 coins and get past five bugs. Four flags save your position during a run. | Move an open palm slightly left or right. Center to stop. Show the index and middle fingers to jump. Reopen your palm between jumps. | Mouse or A/D or arrows to run, click or Space to jump. On a touchscreen use the arrow buttons. |

<p><img width="49%" alt="Fruit Frenzy combo" src="docs/fruit.jpg"> <img width="49%" alt="Skybound at the first island" src="docs/skybound.jpg"></p>

Select **Play** and **Enable camera**, then hold an open palm in view for half a second. For Skybound, jump near the white arrows and land on bugs from above. To play as yourself, leave **Use my face on the hero** checked in Skybound. Choose Allow in the browser once prompted. Look at the camera until your cartoon appears, then raise your palm. The game uses the same camera for your hand. Uncheck the option or press **Skip** to use the standard hero. **Edit hero** changes the haircut, hair color, facial hair, skin tone, glasses and expression without another photo. **Make your hero** accepts a local picture or a manually cropped selfie. Keep your eyes just above the center of a manual crop.

Pause with **P**, **Esc** or the pause button. If tracking is lost, play pauses and you can switch to mouse or touch. The trophy on each card shows your best completed score on this browser.

## Train your hand

Hand control works out of the box. For a personalized center and gestures, select **Train my hand** in either game's camera setup. Keep one hand in view with a light in front of you. Follow the yellow dot in the mirrored preview and hold each pose until the progress bar fills.

1. Open your palm and line its center up with the target.
2. Raise your index and middle fingers. Fold your ring and little fingers.
3. Close your fist with your wrist in view.
4. Point up and put your index fingertip on the target.

**Hand trained** confirms both games are ready. The browser stores four sets of finger reach ratios, two center positions and a jitter estimate. **Retrain hand** replaces them after all four steps succeed. **Reset training** clears them. Browser storage restrictions can limit training to the current tab. Training never takes a hero photo.

In Fruit Frenzy the last selected blade is remembered. In **Index finger** mode, keep your index straight. Lowering it into a fist breaks the cut. **Palm** follows the hand center even with bent fingers. Use small, continuous movements. A brief gap breaks a stroke so that returning to view cannot draw a line through a bomb. In Skybound the indicator shows direction, stop and jump feedback. In hand mode only gestures drive the hero. Switch to manual mode for pointer, keyboard or touch controls.

The [gesture classifier and training notes](tools/gesture-training/README.md) describe the recorded and generated examples used to train the pose model from zero. MediaPipe still detects the hand joints. Very fast motion in dim light, occlusion or a second hand can interrupt tracking.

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
- Hand tracking and selfie capture request video only. Frames, landmarks and the cropped photo stay in the browser. Browser storage can contain the cartoon's ten cosmetic choices, optional hand measurements, preferences and scores. Skybound restores the cartoon settings across games and reloads on the same origin. **Remove** clears the saved appearance and disables automatic capture until re-enabled. If browser storage is blocked, the cartoon lasts for the current tab session only. Browser camera permissions for hand control are separate.
- Automatic portraits use the eye and mouth positions in a single-person crop to sample colors and choose hand-drawn features during setup. The result is an approximation and lighting can affect it. The temporary images and positions are discarded. The face detector stops before gameplay. If it cannot isolate one face in time, the default character remains available.
- Pausing releases the camera. Resuming with hand controls starts calibration again. Closing the selfie preview, hiding the page or leaving a round also releases capture.

## Performance and static hosting

Vite builds a relative-path site in `dist/`. The complete folder can be served from a GitHub Pages project subdirectory. Keep `assets/`, `models/` and `wasm/` together. The browser runs the entire game without an application backend. The repository does not publish on build. Vercel should serve the contents of `dist/` from the domain root. `vercel.json` defines cache rules and limits camera requests to this origin.

GSAP animates the menu. Fruit Frenzy reuses Canvas sprites. Skybound loads Three.js only on WebGL 2 devices and uses a Canvas renderer elsewhere. It caps render resolution and batches the geometry for each model. Sounds are generated with Web Audio.

MediaPipe loads only when you start hand control. Inference processes one frame at a time in a worker with a main-thread fallback. The WebAssembly runtime and [Google Hand Landmarker model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) are served alongside the game. The first hand session loads a model and one compatible WASM binary. The production build includes precompressed assets for browsers with native gzip decompression. The camera session shares the runtime blob across workers to avoid duplicate WASM downloads, and the capture window begins after downloading the shared assets. Browsers without this capability keep the original MediaPipe loader. With the face option enabled, Skybound also loads the [BlazeFace short-range detector](https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite) for calibration. Fruit Frenzy keeps intermediate swipe points until the next rendered frame and breaks the path after signal loss. See `dist/third-party-notices.txt` for dependency notices after building.

## Tests

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The Node tests exercise swipe detection, gesture filtering, camera cancellation, scoring, checkpoints and complete simulated platform runs. Playwright serves the production build at `/hand_detection_game/` and checks gameplay, camera privacy, controls, avatar editing and fallback rendering. To use an installed Chrome on Windows set `$env:PW_CHANNEL = "chrome"` in PowerShell.

Five inference tests use simulated video. Set `HAND_TEST_IMAGE` to the absolute path of an open-palm JPEG. Two of those tests also need `FACE_TEST_IMAGE` pointing to a single-person portrait JPEG. Tests skip when their required fixture is missing. Additional tests inject generated hand landmarks into the camera pipeline to check training, both blade choices, steering and jumping. The tests never request a physical webcam.

## Credits

Motion Arcade continues [Hand Focus Fruit Ninja Web by Muhammad Usama](https://github.com/MUHAMMADUSAMA64874/hand_detection_game). The cover illustrations and background were created for this version with AI assistance. The platform character, game worlds and effects are rendered in code. See [LICENSE.md](LICENSE.md) for the project's personal and commercial terms. Third-party dependencies and model assets retain their own terms.
