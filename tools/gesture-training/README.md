# Training the Skybound gesture classifier

The browser uses a pretrained MediaPipe Hand Landmarker for image-to-joint detection.
This directory trains a separate three-class logistic regression **from zero weights**
on the returned joints. It does not retrain MediaPipe. It also does not estimate
motion, trigger a jump or store player data. The game handles those steps separately.

The model uses nine features. For each finger except the thumb it computes radial
progress beyond the middle joint, straightness and radial gain along the whole finger.
For each metric it uses the minimum across the index and middle fingers, plus
the minimum and maximum across the ring and little fingers. Coordinates are
corrected for camera aspect. A player can hold their thumb close to the index
finger or keep the index and middle fingers together. Low-confidence poses are
neutral. The score cutoffs are 0.72 for a palm and 0.90 for a jump pose.

## Reproduce offline

Use Python 3.12 with NumPy 2.x and Node 24. Download the two original Kaggle
version 1 archives to a local data directory outside this repository and name
them as in the example. Their SHA-256 digests are pinned in `train.py`.
No photos or dataset rows are packaged with the game.

- **Training** uses [Boris Graudt, ASL Alphabet Hand Landmarks](https://www.kaggle.com/datasets/borisgraudt/asl-alphabet-hand-landmarks), version 1, listed as CC0.
- **Evaluation only** uses [Utsav2407, ASL Static & Dynamic Gesture Landmarks](https://www.kaggle.com/datasets/utsav2407/asl-static-and-dynamic-gesture-landmarks), version 1, listed as Apache 2.0.

```sh
python tools/gesture-training/train.py /data/borisgraudt.zip --evaluate /data/utsav2407.zip --check
node --test tests/pose-model.test.js
```

Omit `--check` to regenerate `src/pose-weights.js`. The second archive is optional.
A new run starts from scratch, uses fixed random seeds and compares the browser
feature calculations against the trainer. Different numerical libraries can
produce small rounding differences.

## Labels and limitations

These are proxy labels for finger extension. B represents a palm, U and V represent
two raised fingers. A, C, D, E, F, G, I, L, M, N, O, S, T, W, X and Y serve as
negative examples. The remaining letters involve motion or potentially ambiguous
finger patterns and are excluded. The labels are for gameplay, not ASL recognition.

Training uses 7,674 recorded rows (6,463 other, 400 palm, 811 two fingers), with
aspect and noise augmentation. A further 5,760 generated poses cover all 16
finger extension patterns at varied joint angles. The stress test uses a new
seed, wider hand tilts and more landmark noise. Scoring runs the JavaScript
classifier including its confidence cutoffs. A copy of each sample is centered
and scaled into the camera plane to check that the default game filter agrees
with the classifier before any personal calibration.

| Evaluation | Expected | Predicted other | Predicted palm | Predicted two fingers |
| --- | --- | ---: | ---: | ---: |
| Separate source | Other | 1,598 | 2 | 0 |
| Separate source | Palm | 0 | 100 | 0 |
| Separate source | Two fingers | 0 | 0 | 200 |
| Generated stress | Other | 1,399 | 0 | 1 |
| Generated stress | Palm | 0 | 100 | 0 |
| Generated stress | Two fingers | 4 | 0 | 96 |

The separate-source test assumes a 4:3 camera. Nearby frames may represent
the same person. These are static landmark results. They cannot measure
webcam detection failures, motion blur, wrong-hand switches, latency, or
the accuracy of live gameplay. Test physical devices separately.
