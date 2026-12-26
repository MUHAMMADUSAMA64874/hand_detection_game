"""Fit only the game action classifier. No camera, photos, network or remote services."""
import argparse
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import zipfile

os.environ["OPENBLAS_NUM_THREADS"] = "1"
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "src" / "pose-weights.js"
PIN = "6314f5693f512d6ea193b76d2f88b0c0b62ccbb8909011839a66ad8348394685"
EVAL_PIN = "66b1724eb3679c40b438fed721c17c9ce58a3b3ae144ebc4e557564531a53699"
NAMES = ("other", "palm", "victory")
# Pose proxies, not a letter recognizer. B has four extended fingers. U and V
# present index + middle, together or apart. Ignore the thumb in both cases.
LABEL = {**dict.fromkeys("ACDEFGILMNOSTWXY", 0), "B": 1, "U": 2, "V": 2}


def load(path, external=False):
    expected = EVAL_PIN if external else PIN
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError("Expected the unmodified source ZIP at the documented revision")
    records = []
    with zipfile.ZipFile(path) as archive:
        if external:
            with archive.open("ASL_Dataset_Utsav/Gesture_data.csv") as f:
                for i, row in enumerate(csv.reader(io.TextIOWrapper(f, encoding="utf8"))):
                    if row[-1] in LABEL:
                        records.append((row[-1], i, np.asarray(row[:-1], float).reshape(21, 3)))
        else:
            for name in archive.namelist():
                m = re.fullmatch(r"landmarks/([A-Z])/frame_(\d+)\.npy", name)
                if m and m[1] in LABEL:
                    xyz = np.load(io.BytesIO(archive.read(name)), allow_pickle=False)
                    records.append((m[1], int(m[2]), xyz.reshape(21, 3)))
    records.sort(key=lambda item: item[:2])
    poses = np.asarray([row[2] for row in records], float)
    if not np.isfinite(poses).all() or len({row.tobytes() for row in poses}) != len(records):
        raise ValueError("Unexpected duplicate or invalid poses")
    return poses, np.asarray([LABEL[row[0]] for row in records])


def synthetic(rng, per_shape, stress=False):
    """Project bent and straight fingers, including all 16 extension patterns."""
    shape = np.repeat(np.arange(16), per_shape)
    n = len(shape)
    poses = np.zeros((n, 21, 3))
    for f in range(4):
        base = 5 + 4*f
        fan = rng.uniform(.05, .42, n) * (f - 1.35)
        poses[:, base, 0] = (f - 1.5) * rng.uniform(.23, .34, n)
        poses[:, base, 1] = [-.89, -1, -.93, -.78][f]
        length = [.93, 1, .91, .77][f] * rng.uniform(.85, 1.13, n)
        straight = (shape & (1 << f)) > 0
        flex = rng.uniform(-.09, .23, n)
        for j, part in enumerate((.45, .32, .23)):
            flex += np.where(straight, rng.uniform(-.07, .13, n),
                             rng.uniform(*[(.60, 1.30), (1.02, 1.70), (.45, 1.06)][j], n))
            step = np.stack([np.sin(fan)*np.cos(flex), -np.cos(fan)*np.cos(flex), -np.sin(flex)], 1)
            poses[:, base+j+1] = poses[:, base+j] + step * (length*part)[:, None]
    for i, j in ((1, 2), (0, 2), (0, 1)):
        limit = np.pi if j == 1 else (.7 if stress else .48)
        angle = rng.uniform(-limit, limit, (n, 1))
        a, b = poses[:, :, i].copy(), poses[:, :, j].copy()
        poses[:, :, i] = a * np.cos(angle) - b * np.sin(angle)
        poses[:, :, j] = b * np.cos(angle) + a * np.sin(angle)
    poses += rng.normal(0, .016 if stress else .009, poses.shape)
    return poses, np.where(shape == 15, 1, np.where(shape == 3, 2, 0))


def features(points):
    """Same scale- and rotation-independent ratios as src/pose-model.js."""
    def d(i, j):
        return np.linalg.norm(points[:, i, :2] - points[:, j, :2], axis=-1)
    tip = np.array([8, 12, 16, 20])
    distal = d(tip, tip-1) + d(tip-1, tip-2)
    reach = (d(tip, [0]) - d(tip-2, [0])) / np.maximum(distal, 1e-8)
    length = distal + d(tip-2, tip-3)
    straight = d(tip, tip-3) / np.maximum(length, 1e-8)
    gain = (d(tip, [0]) - d(tip-3, [0])) / np.maximum(length, 1e-8)
    return np.column_stack([a[:, :2].min(1) if group == 0 else
                            a[:, 2:].min(1) if group == 1 else a[:, 2:].max(1)
                            for a in (reach, straight, gain) for group in range(3)])


def fit(x, y):
    # Three-class multinomial logistic regression. Start at zero and optimize
    # balanced cross entropy with a small L2 penalty using full-batch Adam.
    x = np.column_stack([x, np.ones(len(x))])
    target = np.eye(3)[y]
    scale = (1 / (3 * np.bincount(y)[y]))[:, None]
    weights = np.zeros((x.shape[1], 3))
    m = v = 0
    for step in range(1, 1201):
        logit = x @ weights
        prob = np.exp(logit - logit.max(1, keepdims=True))
        prob /= prob.sum(1, keepdims=True)
        grad = x.T @ ((prob - target) * scale)
        grad[:-1] += .00004 * weights[:-1]
        m = .9*m + .1*grad
        v = .999*v + .001*grad**2
        weights -= .10 * (m / (1-.9**step)) / (np.sqrt(v / (1-.999**step)) + 1e-8)
    return weights.T.round(6)


def report(title, points, y):
    # Score the actual JS classifier. Validate its features against the trainer.
    script = """
import {classifyPose, poseFeatures} from './src/pose-model.js';
import {createGestureFilter} from './src/tracking.js';
import {readFileSync} from 'node:fs';
const rows = JSON.parse(readFileSync(0, 'utf8')).map(row=>{
  const p = row.map(([x,y,z])=>({x,y,z}));
  const prediction = classifyPose(p);
  // The archives have arbitrary origins and scales. Place a copy in the
  // camera plane to check that downstream controls respect the classifier.
  const size = Math.max(...p.map(q => Math.hypot(q.x-p[0].x, q.y-p[0].y)));
  const screen = p.map(q => ({
    x: .5 + .36 * (q.x-p[0].x) / size,
    y: .6 + .36 * (q.y-p[0].y) / size
  }));
  const frame = createGestureFilter({tool: 'palm'})(screen, 0);
  const action = frame.palm ? 'palm' : frame.victory ? 'victory' : 'other';
  if (!frame.active || prediction !== action) throw Error('Unexpected game gesture override');
  return [prediction, poseFeatures(p)];
});
console.log(JSON.stringify(rows));
"""
    rows = subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT,
                          input=json.dumps(points.tolist()), text=True, capture_output=True, check=True)
    result = json.loads(rows.stdout)
    valid = [i for i, (_, row) in enumerate(result) if row is not None]
    np.testing.assert_allclose([result[i][1] for i in valid], features(points[valid]), atol=1e-7)
    pred = np.asarray([NAMES.index(label) for label, _ in result])
    counts = np.zeros((3, 3), dtype=int)
    np.add.at(counts, (y, pred), 1)
    print(title, f"{counts.trace()}/{len(y)}")
    print(counts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--evaluate", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    rng = np.random.default_rng(14806)
    x, y = load(args.archive)
    # Vary effective camera aspect and landmark noise before computing features.
    x[:, :, 0] *= rng.uniform(.85, 1.75, (len(x), 1))
    sizes = np.linalg.norm(x[:, 9] - x[:, 0], axis=-1)
    x += rng.normal(0, .009, x.shape) * sizes[:, None, None]
    extra, labels = synthetic(rng, 360)
    print("Training counts in other, palm, victory order")
    print("Real", np.bincount(y), "Generated", np.bincount(labels))
    weights = fit(features(np.concatenate([x, extra])), np.concatenate([y, labels]))
    text = "// Generated by tools/gesture-training/train.py. Rows: other, palm, victory.\n"
    text += "export const poseWeights = [\n"
    text += "".join("  " + json.dumps(row.tolist()) + ",\n" for row in weights)
    text += "];\n"
    if args.check:
        if OUTPUT.read_text(encoding="utf8") != text:
            raise ValueError("Weights differ from the committed model")
    else:
        OUTPUT.write_text(text, encoding="utf8", newline="\n")
    print("Rows are expected and columns are predicted: other, palm, victory")
    report("Generated stress set", *synthetic(np.random.default_rng(3891), 100, True))
    if args.evaluate:
        external, labels = load(args.evaluate, external=True)
        external[:, :, 0] *= 4/3
        report("Separate source", external, labels)


if __name__ == "__main__":
    main()
