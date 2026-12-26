// A start can finish after pagehide, after a retry, or after a failed video.play().
export function createCameraSession(video, requestStream) {
  let generation = 0;

  function release(stream) {
    if (video.srcObject === stream) video.srcObject = null;
    for (const track of stream.getTracks()) track.stop();
  }

  function stop() {
    generation += 1;
    if (video.srcObject) release(video.srcObject);
  }

  async function start(width, height) {
    stop();
    const id = generation;
    let stream;
    try {
      stream = await requestStream({
        video: {
          width: { ideal: width },
          height: { ideal: height },
          frameRate: { ideal: 60 },
          facingMode: "user",
        },
        audio: false,
      });
      if (id !== generation) {
        release(stream);
        return false;
      }
      video.srcObject = stream;
      await video.play();
      return id === generation;
    } catch (error) {
      if (id !== generation) return false;
      if (stream) release(stream);
      throw error;
    }
  }

  return { start, stop };
}
