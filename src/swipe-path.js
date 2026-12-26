// A swipe may turn or end several times before the next animation frame.
// Store only normalized coordinates, with explicit gaps on loss or cancellation.
export function createPath(limit = 64) {
  const samples = [];
  let last = -Infinity;
  const gap = () => {
    if (!samples.length || samples.at(-1).active) samples.push({ active: false });
  };
  return {
    samples,
    add(point, time) {
      if (samples.length >= limit - 1) {
        samples.length = 0;
        gap();
      }
      if (time - last > 180) gap();
      last = time;
      if (!point.active) gap();
      else samples.push({ active: true, x: point.x, y: point.y });
    },
    consume() {
      samples.length = 0;
    },
    reset() {
      samples.length = 0;
      last = -Infinity;
    },
  };
}
