// A swipe may turn or end several times before the next animation frame.
// Keep timestamps and explicit gaps so a reacquisition never joins a past cut.
export function createPath(limit = 64) {
  const samples = [];
  let last = -Infinity;
  const gap = (time) => {
    if (!samples.length || samples.at(-1).active) samples.push({ active: false, time });
  };
  return {
    samples,
    add(point, time) {
      if (samples.length >= limit - 1) {
        samples.length = 0;
        gap(time);
      }
      if (!Number.isFinite(time) || time < last || time - last > 180 || point.breakStroke) gap(time);
      last = Number.isFinite(time) ? time : -Infinity;
      if (!point.active) gap(time);
      else samples.push({ active: true, x: point.x, y: point.y, time });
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
