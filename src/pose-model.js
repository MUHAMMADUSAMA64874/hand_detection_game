import { poseWeights } from "./pose-weights.js";

// Compare the two leading fingers with the ring/little pair. Work in the
// camera plane, correcting for non-square video. Thumb position is irrelevant.
export function poseFeatures(points, aspect = 1) {
  if (points?.length !== 21 || !Number.isFinite(aspect) || aspect <= 0) return null;
  for (const p of points) if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) return null;
  const d = (i, j) => Math.hypot((points[i].x - points[j].x) * aspect, points[i].y - points[j].y);
  const size = Math.max(d(0, 9), d(5, 17));
  if (size < 0.035) return null;
  const x = [1, 1, -1, 1, 1, -1, 1, 1, -1];
  for (let i = 8; i <= 20; i += 4) {
    const distal = d(i, i - 1) + d(i - 1, i - 2);
    const length = distal + d(i - 2, i - 3);
    if (distal < size * 0.038 || length < size * 0.13 || length > size * 2.7) return null;
    const tip = d(i, 0);
    // Progress beyond the middle joint, straightness and net radial gain.
    const metrics = [(tip - d(i - 2, 0)) / distal, d(i, i - 3) / length, (tip - d(i - 3, 0)) / length];
    for (let j = 0; j < 3; j++) {
      const offset = j * 3 + Number(i > 12);
      x[offset] = Math.min(x[offset], metrics[j]);
      if (i > 12) x[offset + 1] = Math.max(x[offset + 1], metrics[j]);
    }
  }
  return x;
}

const labels = ["other", "palm", "victory"];
export function classifyPose(points, aspect = 1) {
  const x = poseFeatures(points, aspect);
  if (!x) return "other";
  const scores = poseWeights.map((row) => {
    let sum = row[x.length];
    for (let i = 0; i < x.length; i++) sum += row[i] * x[i];
    return sum;
  });
  const best = Math.max(...scores),
    label = scores.indexOf(best);
  if (label < 1) return "other";
  const confidence = 1 / scores.reduce((total, score) => total + Math.exp(score - best), 0);
  // Treat ambiguous transitions as neutral. A jump costs more than a missed step.
  return confidence >= (label === 2 ? 0.9 : 0.72) ? labels[label] : "other";
}
